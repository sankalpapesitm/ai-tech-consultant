import {
  EMAIL_CATEGORIES,
  SENSITIVE_CATEGORIES,
  type AutomationPolicyRecord,
  type EmailCategory,
  type EmailRecord,
} from "../types.js";

/**
 * Normalize line endings and outer whitespace so accidental CRLF/LF differences
 * do not misclassify an unedited draft, while any actual character or wording
 * change resets the consecutive unchanged counter.
 */
export function normalizeDraftForComparison(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

export function isDraftUnchanged(originalDraft: string, finalDraft: string): boolean {
  return normalizeDraftForComparison(originalDraft) === normalizeDraftForComparison(finalDraft);
}

export function createDefaultPolicies(threshold: number, dryRun: boolean): AutomationPolicyRecord[] {
  const now = new Date().toISOString();
  return EMAIL_CATEGORIES.map((category) => ({
    category,
    consecutive_unchanged: 0,
    total_approved: 0,
    total_edited: 0,
    total_rejected: 0,
    threshold,
    eligible: false,
    auto_send_enabled: false,
    safety_locked: SENSITIVE_CATEGORIES.has(category),
    dry_run: dryRun,
    last_revoked_reason: null,
    updated_at: now,
  }));
}

export function evaluateAutomationAfterHumanDecision(
  policy: AutomationPolicyRecord,
  decision: {
    approved: boolean;
    wasUnchanged: boolean;
    qualityScore: number;
    email: EmailRecord;
  }
): AutomationPolicyRecord {
  const now = new Date().toISOString();
  const next: AutomationPolicyRecord = { ...policy, updated_at: now };

  if (decision.approved) {
    next.total_approved += 1;
    if (decision.wasUnchanged && !decision.email.is_malicious && decision.qualityScore >= 4) {
      next.consecutive_unchanged += 1;
    } else {
      next.total_edited += decision.wasUnchanged ? 0 : 1;
      if (next.auto_send_enabled) {
        next.auto_send_enabled = false;
        next.last_revoked_reason = decision.wasUnchanged
          ? "Quality score dropped below 4/5 or security flag triggered."
          : "Human edited AI draft; consecutive unchanged streak reset.";
      }
      next.consecutive_unchanged = 0;
    }
  } else {
    next.total_rejected += 1;
    next.consecutive_unchanged = 0;
    if (next.auto_send_enabled) {
      next.auto_send_enabled = false;
      next.last_revoked_reason = "Draft rejected by human reviewer; automation revoked.";
    }
  }

  if (next.safety_locked) {
    next.eligible = false;
    next.auto_send_enabled = false;
  } else {
    next.eligible = next.consecutive_unchanged >= next.threshold;
  }

  return next;
}

export function canAutoSendEmail(policy: AutomationPolicyRecord, email: EmailRecord): {
  allowed: boolean;
  reason: string;
} {
  if (policy.safety_locked || SENSITIVE_CATEGORIES.has(email.category)) {
    return { allowed: false, reason: `Category '${email.category}' requires human approval.` };
  }
  if (email.is_malicious || email.needs_human_review || !email.factual_check_passed) {
    return { allowed: false, reason: "Email flagged for security or insufficient knowledge evidence." };
  }
  if (!policy.eligible) {
    return {
      allowed: false,
      reason: `Requires ${policy.threshold} consecutive unchanged approvals (current: ${policy.consecutive_unchanged}).`,
    };
  }
  if (!policy.auto_send_enabled) {
    return { allowed: false, reason: "Automatic sending is disabled by policy toggle." };
  }
  return { allowed: true, reason: policy.dry_run ? "Eligible (dry-run mode active)" : "Eligible for auto-send" };
}
