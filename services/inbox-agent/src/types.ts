import { z } from "zod";

export const EMAIL_CATEGORIES = [
  "Product questions",
  "Technical support",
  "Refund requests",
  "Complaints",
  "New project requests",
  "Pricing inquiries",
  "Follow-ups",
  "Other",
] as const;

export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export const SENSITIVE_CATEGORIES: ReadonlySet<EmailCategory> = new Set([
  "Refund requests",
  "Complaints",
]);

export type PriorityLevel = "low" | "medium" | "high" | "urgent";
export type DraftStatus = "new" | "draft_ready" | "needs_review" | "approved" | "rejected" | "sent";

export interface EmailRecord {
  id: string;
  external_id: string | null;
  thread_id: string;
  sender_name: string;
  sender_email: string;
  subject: string;
  body: string;
  category: EmailCategory;
  priority: PriorityLevel;
  intent: string;
  is_malicious: boolean;
  status: DraftStatus;
  original_ai_draft: string | null;
  edited_draft: string | null;
  final_sent_reply: string | null;
  citations: Array<{ title: string; url: string; score: number }>;
  factual_check_passed: boolean;
  needs_human_review: boolean;
  review_reason: string | null;
  prompt_version: string;
  model_used: string | null;
  simulated: boolean;
  follow_up_due_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeedbackRecord {
  id: string;
  email_id: string;
  category: EmailCategory;
  original_draft: string;
  edited_draft: string;
  final_reply: string;
  was_unchanged: boolean;
  edit_distance: number;
  diff_summary: string;
  approval_status: "approved" | "rejected" | "sent";
  quality_score: number;
  notes: string;
  prompt_version: string;
  created_at: string;
}

export interface PromptVersionRecord {
  version: string;
  instructions: string;
  derived_from_feedback_count: number;
  is_active: boolean;
  notes: string;
  created_at: string;
}

export interface AutomationPolicyRecord {
  category: EmailCategory;
  consecutive_unchanged: number;
  total_approved: number;
  total_edited: number;
  total_rejected: number;
  threshold: number;
  eligible: boolean;
  auto_send_enabled: boolean;
  safety_locked: boolean;
  dry_run: boolean;
  last_revoked_reason: string | null;
  updated_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor: string;
  action: string;
  target_id: string;
  details: string;
  created_at: string;
}

export const ReceiveEmailSchema = z.object({
  sender_name: z.string().min(1).max(200),
  sender_email: z.string().email().max(256),
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(20000),
  thread_id: z.string().max(128).optional(),
  external_id: z.string().max(128).optional(),
  auto_process: z.boolean().default(true),
});

export const EditDraftSchema = z.object({
  edited_draft: z.string().min(5).max(20000),
  editor: z.string().min(1).max(120).default("consultant"),
});

export const ApproveEmailSchema = z.object({
  edited_draft: z.string().min(5).max(20000).optional(),
  quality_score: z.number().min(1).max(5).default(5),
  notes: z.string().max(1000).default(""),
  send_immediately: z.boolean().default(false),
  reviewer: z.string().min(1).max(120).default("consultant"),
});

export const RejectEmailSchema = z.object({
  reason: z.string().min(3).max(1000),
  quality_score: z.number().min(1).max(5).default(1),
  reviewer: z.string().min(1).max(120).default("consultant"),
});

export const AutomationToggleSchema = z.object({
  auto_send_enabled: z.boolean(),
  dry_run: z.boolean().optional(),
  override_reason: z.string().max(500).default(""),
});

export const PromptImproveSchema = z.object({
  notes: z.string().max(1000).default("Incorporate recent human edit patterns"),
});
