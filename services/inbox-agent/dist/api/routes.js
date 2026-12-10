import crypto from "node:crypto";
import fs from "node:fs";
import { Router } from "express";
import { canAutoSendEmail, evaluateAutomationAfterHumanDecision, isDraftUnchanged, } from "../automation/policy.js";
import { computeWordEditDistance, summarizeDraftDiff, synthesizePromptImprovement, } from "../feedback/learning.js";
import { ApproveEmailSchema, AutomationToggleSchema, EMAIL_CATEGORIES, EditDraftSchema, PromptImproveSchema, ReceiveEmailSchema, RejectEmailSchema, SENSITIVE_CATEGORIES, } from "../types.js";
export async function seedDatasetEmails(ctx) {
    const existingCount = await ctx.repo.countEmails();
    if (existingCount > 0)
        return 0;
    if (!fs.existsSync(ctx.config.seedEmailsPath))
        return 0;
    const raw = JSON.parse(fs.readFileSync(ctx.config.seedEmailsPath, "utf8"));
    let inserted = 0;
    const baseTime = Date.now() - raw.emails.length * 60000;
    for (let i = 0; i < raw.emails.length; i++) {
        const item = raw.emails[i];
        const ts = new Date(baseTime + i * 60000).toISOString();
        const classified = ctx.aiAgent.classifyHeuristic(item.subject, item.body);
        const rec = {
            id: item.id,
            external_id: item.id,
            thread_id: `thread-${item.id}`,
            sender_name: item.sender_name,
            sender_email: item.sender_email,
            subject: item.subject,
            body: item.body,
            category: classified.category,
            priority: classified.priority,
            intent: classified.intent,
            is_malicious: item.is_malicious,
            status: "new",
            original_ai_draft: null,
            edited_draft: null,
            final_sent_reply: null,
            citations: [],
            factual_check_passed: !item.is_malicious,
            needs_human_review: item.is_malicious || SENSITIVE_CATEGORIES.has(classified.category),
            review_reason: item.is_malicious
                ? "Untrusted input flagged by security scanner."
                : SENSITIVE_CATEGORIES.has(classified.category)
                    ? `Sensitive category '${classified.category}' requires human approval.`
                    : null,
            prompt_version: "v1.0",
            model_used: null,
            simulated: ctx.config.aiMode === "mock",
            follow_up_due_at: classified.category === "Follow-ups" ? new Date(Date.now() + 86400000).toISOString() : null,
            created_at: ts,
            updated_at: ts,
        };
        await ctx.repo.upsertEmail(rec);
        inserted += 1;
    }
    return inserted;
}
export function createInboxRouter(ctx) {
    const router = Router();
    router.get("/stats", async (_req, res) => {
        const emails = await ctx.repo.listEmails();
        const policies = await ctx.repo.listPolicies();
        const feedback = await ctx.repo.listFeedback();
        const activePrompt = await ctx.repo.getActivePromptVersion();
        const byStatus = {};
        const byCategory = {};
        for (const e of emails) {
            byStatus[e.status] = (byStatus[e.status] ?? 0) + 1;
            byCategory[e.category] = (byCategory[e.category] ?? 0) + 1;
        }
        res.json({
            total_emails: emails.length,
            waiting_approval: emails.filter((e) => e.status === "draft_ready" || e.status === "needs_review").length,
            sent_count: emails.filter((e) => e.status === "sent").length,
            malicious_flagged: emails.filter((e) => e.is_malicious).length,
            by_status: byStatus,
            by_category: byCategory,
            eligible_categories: policies.filter((p) => p.eligible).map((p) => p.category),
            auto_send_categories: policies.filter((p) => p.auto_send_enabled).map((p) => p.category),
            active_prompt_version: activePrompt.version,
            feedback_count: feedback.length,
            ai_mode: ctx.config.aiMode,
        });
    });
    router.post("/seed", async (_req, res) => {
        const count = await seedDatasetEmails(ctx);
        res.json({ seeded: count });
    });
    router.get("/emails", async (req, res) => {
        const category = typeof req.query.category === "string" ? req.query.category : undefined;
        const status = typeof req.query.status === "string" ? req.query.status : undefined;
        const priority = typeof req.query.priority === "string" ? req.query.priority : undefined;
        const emails = await ctx.repo.listEmails({ category, status, priority });
        res.json({ emails, total: emails.length });
    });
    router.get("/emails/:id", async (req, res) => {
        const email = await ctx.repo.getEmail(String(req.params.id));
        if (!email) {
            res.status(404).json({ error: "Email not found" });
            return;
        }
        const thread = await ctx.repo.getThread(email.thread_id);
        const policy = await ctx.repo.getPolicy(email.category);
        res.json({ email, thread, automation_policy: policy });
    });
    router.post("/emails", async (req, res) => {
        const parsed = ReceiveEmailSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: "Invalid email payload", details: parsed.error.flatten() });
            return;
        }
        const input = parsed.data;
        const now = new Date().toISOString();
        const id = `EM-${crypto.randomUUID().slice(0, 8)}`;
        const activePrompt = await ctx.repo.getActivePromptVersion();
        let email = {
            id,
            external_id: input.external_id ?? null,
            thread_id: input.thread_id ?? `thread-${id}`,
            sender_name: input.sender_name,
            sender_email: input.sender_email,
            subject: input.subject,
            body: input.body,
            category: "Other",
            priority: "medium",
            intent: "Pending classification",
            is_malicious: false,
            status: "new",
            original_ai_draft: null,
            edited_draft: null,
            final_sent_reply: null,
            citations: [],
            factual_check_passed: true,
            needs_human_review: false,
            review_reason: null,
            prompt_version: activePrompt.version,
            model_used: null,
            simulated: ctx.config.aiMode === "mock",
            follow_up_due_at: null,
            created_at: now,
            updated_at: now,
        };
        if (input.auto_process) {
            const thread = await ctx.repo.getThread(email.thread_id);
            const result = await ctx.aiAgent.processEmail(email, thread, activePrompt);
            email = {
                ...email,
                category: result.category,
                priority: result.priority,
                intent: result.intent,
                is_malicious: result.is_malicious,
                original_ai_draft: result.draft,
                edited_draft: result.draft,
                citations: result.citations,
                factual_check_passed: result.factual_check_passed,
                needs_human_review: result.needs_human_review,
                review_reason: result.review_reason,
                model_used: result.model_used,
                simulated: result.simulated,
                status: result.needs_human_review ? "needs_review" : "draft_ready",
                updated_at: new Date().toISOString(),
            };
            const policy = await ctx.repo.getPolicy(email.category);
            const gate = canAutoSendEmail(policy, email);
            if (gate.allowed && !policy.dry_run) {
                const sendRes = await ctx.emailProvider.sendReply({
                    to: email.sender_email,
                    subject: `Re: ${email.subject}`,
                    body: email.original_ai_draft ?? "",
                    dryRun: false,
                });
                email.status = "sent";
                email.final_sent_reply = email.original_ai_draft;
                await ctx.repo.addAuditLog({
                    id: crypto.randomUUID(),
                    actor: "autonomous-sender",
                    action: "AUTO_SEND_EMAIL",
                    target_id: email.id,
                    details: `Auto-sent ${email.category} reply (${sendRes.messageId})`,
                    created_at: new Date().toISOString(),
                });
            }
            else if (gate.allowed && policy.dry_run) {
                await ctx.repo.addAuditLog({
                    id: crypto.randomUUID(),
                    actor: "autonomous-sender",
                    action: "AUTO_SEND_DRY_RUN",
                    target_id: email.id,
                    details: `Dry-run: would have auto-sent ${email.category} reply`,
                    created_at: new Date().toISOString(),
                });
            }
        }
        await ctx.repo.upsertEmail(email);
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: "system",
            action: "RECEIVE_EMAIL",
            target_id: email.id,
            details: `Received '${email.subject}' (${email.category}, status=${email.status})`,
            created_at: new Date().toISOString(),
        });
        res.status(201).json({ email });
    });
    router.post("/emails/:id/draft", async (req, res) => {
        const email = await ctx.repo.getEmail(String(req.params.id));
        if (!email) {
            res.status(404).json({ error: "Email not found" });
            return;
        }
        const activePrompt = await ctx.repo.getActivePromptVersion();
        const thread = await ctx.repo.getThread(email.thread_id);
        const modelOverride = typeof req.body?.model_override === "string" ? req.body.model_override : undefined;
        const result = await ctx.aiAgent.processEmail(email, thread, activePrompt, modelOverride);
        const updated = {
            ...email,
            category: result.category,
            priority: result.priority,
            intent: result.intent,
            is_malicious: result.is_malicious,
            original_ai_draft: result.draft,
            edited_draft: result.draft,
            citations: result.citations,
            factual_check_passed: result.factual_check_passed,
            needs_human_review: result.needs_human_review,
            review_reason: result.review_reason,
            prompt_version: activePrompt.version,
            model_used: result.model_used,
            simulated: result.simulated,
            status: result.needs_human_review ? "needs_review" : "draft_ready",
            updated_at: new Date().toISOString(),
        };
        await ctx.repo.upsertEmail(updated);
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: "ai-agent",
            action: "GENERATE_DRAFT",
            target_id: updated.id,
            details: `Generated draft using ${updated.prompt_version} (${updated.model_used})`,
            created_at: new Date().toISOString(),
        });
        res.json({ email: updated });
    });
    router.patch("/emails/:id/draft", async (req, res) => {
        const email = await ctx.repo.getEmail(String(req.params.id));
        if (!email) {
            res.status(404).json({ error: "Email not found" });
            return;
        }
        const parsed = EditDraftSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: "Invalid draft edit", details: parsed.error.flatten() });
            return;
        }
        const updated = {
            ...email,
            edited_draft: parsed.data.edited_draft,
            status: email.status === "new" ? "draft_ready" : email.status,
            updated_at: new Date().toISOString(),
        };
        await ctx.repo.upsertEmail(updated);
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: parsed.data.editor,
            action: "EDIT_DRAFT",
            target_id: updated.id,
            details: summarizeDraftDiff(updated.original_ai_draft ?? "", parsed.data.edited_draft),
            created_at: new Date().toISOString(),
        });
        res.json({ email: updated });
    });
    router.post("/emails/:id/approve", async (req, res) => {
        const email = await ctx.repo.getEmail(String(req.params.id));
        if (!email) {
            res.status(404).json({ error: "Email not found" });
            return;
        }
        const parsed = ApproveEmailSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            res.status(400).json({ error: "Invalid approval payload", details: parsed.error.flatten() });
            return;
        }
        const originalDraft = email.original_ai_draft ?? "";
        const finalDraft = parsed.data.edited_draft ?? email.edited_draft ?? originalDraft;
        if (!finalDraft.trim()) {
            res.status(400).json({ error: "Generate or provide a draft before approving." });
            return;
        }
        const unchanged = isDraftUnchanged(originalDraft, finalDraft);
        const editDistance = computeWordEditDistance(originalDraft, finalDraft);
        const diffSummary = summarizeDraftDiff(originalDraft, finalDraft);
        const now = new Date().toISOString();
        const updated = {
            ...email,
            edited_draft: finalDraft,
            status: parsed.data.send_immediately ? "sent" : "approved",
            final_sent_reply: parsed.data.send_immediately ? finalDraft : email.final_sent_reply,
            needs_human_review: false,
            updated_at: now,
        };
        if (parsed.data.send_immediately) {
            await ctx.emailProvider.sendReply({
                to: updated.sender_email,
                subject: `Re: ${updated.subject}`,
                body: finalDraft,
                dryRun: false,
            });
        }
        await ctx.repo.upsertEmail(updated);
        const policy = await ctx.repo.getPolicy(updated.category);
        const nextPolicy = evaluateAutomationAfterHumanDecision(policy, {
            approved: true,
            wasUnchanged: unchanged,
            qualityScore: parsed.data.quality_score,
            email: updated,
        });
        await ctx.repo.savePolicy(nextPolicy);
        await ctx.repo.addFeedback({
            id: crypto.randomUUID(),
            email_id: updated.id,
            category: updated.category,
            original_draft: originalDraft,
            edited_draft: finalDraft,
            final_reply: updated.final_sent_reply ?? finalDraft,
            was_unchanged: unchanged,
            edit_distance: editDistance,
            diff_summary: diffSummary,
            approval_status: parsed.data.send_immediately ? "sent" : "approved",
            quality_score: parsed.data.quality_score,
            notes: parsed.data.notes,
            prompt_version: updated.prompt_version,
            created_at: now,
        });
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: parsed.data.reviewer,
            action: parsed.data.send_immediately ? "APPROVE_AND_SEND" : "APPROVE_DRAFT",
            target_id: updated.id,
            details: `${diffSummary} Automation streak for ${updated.category}: ${nextPolicy.consecutive_unchanged}/${nextPolicy.threshold}.`,
            created_at: now,
        });
        res.json({ email: updated, automation_policy: nextPolicy, was_unchanged: unchanged });
    });
    router.post("/emails/:id/reject", async (req, res) => {
        const email = await ctx.repo.getEmail(String(req.params.id));
        if (!email) {
            res.status(404).json({ error: "Email not found" });
            return;
        }
        const parsed = RejectEmailSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: "Invalid rejection payload", details: parsed.error.flatten() });
            return;
        }
        const now = new Date().toISOString();
        const updated = {
            ...email,
            status: "rejected",
            needs_human_review: true,
            review_reason: parsed.data.reason,
            updated_at: now,
        };
        await ctx.repo.upsertEmail(updated);
        const policy = await ctx.repo.getPolicy(updated.category);
        const nextPolicy = evaluateAutomationAfterHumanDecision(policy, {
            approved: false,
            wasUnchanged: false,
            qualityScore: parsed.data.quality_score,
            email: updated,
        });
        await ctx.repo.savePolicy(nextPolicy);
        await ctx.repo.addFeedback({
            id: crypto.randomUUID(),
            email_id: updated.id,
            category: updated.category,
            original_draft: updated.original_ai_draft ?? "",
            edited_draft: updated.edited_draft ?? "",
            final_reply: "",
            was_unchanged: false,
            edit_distance: 0,
            diff_summary: `Rejected: ${parsed.data.reason}`,
            approval_status: "rejected",
            quality_score: parsed.data.quality_score,
            notes: parsed.data.reason,
            prompt_version: updated.prompt_version,
            created_at: now,
        });
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: parsed.data.reviewer,
            action: "REJECT_DRAFT",
            target_id: updated.id,
            details: `Rejected (${parsed.data.reason}). Automation streak reset to 0.`,
            created_at: now,
        });
        res.json({ email: updated, automation_policy: nextPolicy });
    });
    router.post("/emails/:id/send", async (req, res) => {
        const email = await ctx.repo.getEmail(String(req.params.id));
        if (!email) {
            res.status(404).json({ error: "Email not found" });
            return;
        }
        if (email.status !== "approved") {
            res.status(400).json({ error: "Email must be approved by a human before sending." });
            return;
        }
        const body = email.edited_draft ?? email.original_ai_draft ?? "";
        const sendRes = await ctx.emailProvider.sendReply({
            to: email.sender_email,
            subject: `Re: ${email.subject}`,
            body,
            dryRun: false,
        });
        const updated = {
            ...email,
            status: "sent",
            final_sent_reply: body,
            updated_at: new Date().toISOString(),
        };
        await ctx.repo.upsertEmail(updated);
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: "consultant",
            action: "SEND_EMAIL",
            target_id: updated.id,
            details: `Sent via ${sendRes.provider} (${sendRes.messageId})`,
            created_at: new Date().toISOString(),
        });
        res.json({ email: updated, delivery: sendRes });
    });
    router.get("/feedback", async (_req, res) => {
        const feedback = await ctx.repo.listFeedback();
        res.json({ feedback });
    });
    router.get("/prompts", async (_req, res) => {
        const versions = await ctx.repo.listPromptVersions();
        res.json({ versions });
    });
    router.post("/prompts/improve", async (req, res) => {
        const parsed = PromptImproveSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            res.status(400).json({ error: "Invalid request" });
            return;
        }
        const current = await ctx.repo.getActivePromptVersion();
        const versions = await ctx.repo.listPromptVersions();
        const feedback = await ctx.repo.listFeedback();
        const notesList = feedback.slice(0, 10).map((f) => f.notes || f.diff_summary);
        const nextNum = versions.length + 1;
        const nextVersion = {
            version: `v${nextNum}.0`,
            instructions: synthesizePromptImprovement(current.instructions, notesList, feedback.length),
            derived_from_feedback_count: feedback.length,
            is_active: true,
            notes: parsed.data.notes,
            created_at: new Date().toISOString(),
        };
        await ctx.repo.savePromptVersion(nextVersion, true);
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: "consultant",
            action: "PROMPT_VERSION_UPGRADE",
            target_id: nextVersion.version,
            details: `Created & activated ${nextVersion.version} from ${feedback.length} feedback entries`,
            created_at: new Date().toISOString(),
        });
        res.json({ active_version: nextVersion });
    });
    router.post("/prompts/:version/rollback", async (req, res) => {
        const versionStr = String(req.params.version);
        const activated = await ctx.repo.activatePromptVersion(versionStr);
        if (!activated) {
            res.status(404).json({ error: `Prompt version ${versionStr} not found` });
            return;
        }
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: "consultant",
            action: "PROMPT_ROLLBACK",
            target_id: versionStr,
            details: `Rolled back active prompt to ${versionStr}`,
            created_at: new Date().toISOString(),
        });
        res.json({ active_version: activated });
    });
    router.get("/automation", async (_req, res) => {
        const policies = await ctx.repo.listPolicies();
        res.json({ policies });
    });
    router.patch("/automation/:category", async (req, res) => {
        const category = decodeURIComponent(String(req.params.category));
        if (!EMAIL_CATEGORIES.includes(category)) {
            res.status(400).json({ error: "Unknown email category" });
            return;
        }
        const parsed = AutomationToggleSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: "Invalid automation update", details: parsed.error.flatten() });
            return;
        }
        const current = await ctx.repo.getPolicy(category);
        if (current.safety_locked && parsed.data.auto_send_enabled) {
            res.status(400).json({
                error: `Safety lock active: '${category}' cannot be enabled for automatic sending.`,
            });
            return;
        }
        if (parsed.data.auto_send_enabled && !current.eligible) {
            res.status(400).json({
                error: `Category '${category}' is not yet eligible (${current.consecutive_unchanged}/${current.threshold} unchanged approvals).`,
            });
            return;
        }
        const updated = {
            ...current,
            auto_send_enabled: parsed.data.auto_send_enabled,
            dry_run: parsed.data.dry_run ?? current.dry_run,
            updated_at: new Date().toISOString(),
        };
        await ctx.repo.savePolicy(updated);
        await ctx.repo.addAuditLog({
            id: crypto.randomUUID(),
            actor: "consultant",
            action: "UPDATE_AUTOMATION_POLICY",
            target_id: category,
            details: `auto_send=${updated.auto_send_enabled}, dry_run=${updated.dry_run}. ${parsed.data.override_reason}`,
            created_at: new Date().toISOString(),
        });
        res.json({ policy: updated });
    });
    router.get("/audit-logs", async (_req, res) => {
        const logs = await ctx.repo.listAuditLogs(100);
        res.json({ logs });
    });
    return router;
}
