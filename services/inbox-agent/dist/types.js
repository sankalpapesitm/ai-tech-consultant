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
];
export const SENSITIVE_CATEGORIES = new Set([
    "Refund requests",
    "Complaints",
]);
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
