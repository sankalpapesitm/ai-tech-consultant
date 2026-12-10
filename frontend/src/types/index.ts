export interface Citation {
  article_id: string;
  title: string;
  url: string;
  category: string;
  heading: string;
  score: number;
  snippet: string;
  images?: Array<{ url: string; description: string }>;
}

export interface KnowledgeQueryResponse {
  answer: string;
  citations: Citation[];
  confidence: number;
  insufficient_evidence: boolean;
  review_task_id: string | null;
  model_used: string;
  simulated: boolean;
  latency_ms: number;
}

export interface KnowledgeStatus {
  service: string;
  status: string;
  ai_mode: string;
  primary_model: string;
  secondary_model: string;
  database_dialect: string;
  active_articles: number;
  active_chunks: number;
  pending_reviews: number;
  last_sync: {
    id: string;
    mode: string;
    status: string;
    added: number;
    updated: number;
    deleted: number;
    unchanged: number;
    errors: number;
    completed_at: string | null;
    notes: string;
  } | null;
  scheduler_enabled: boolean;
  scheduler_cron: string;
}

export interface ArticleSummary {
  id: string;
  url: string;
  title: string;
  category: string;
  headings: string[];
  source_type: string;
  is_active: boolean;
  image_count: number;
  chunk_count: number;
  updated_at: string;
}

export interface ReviewTask {
  id: string;
  question: string;
  reason: string;
  status: "pending" | "resolved";
  expert_answer: string | null;
  expert_name: string | null;
  created_article_id: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface EmailRecord {
  id: string;
  thread_id: string;
  sender_name: string;
  sender_email: string;
  subject: string;
  body: string;
  category: string;
  priority: "low" | "medium" | "high" | "urgent";
  intent: string;
  is_malicious: boolean;
  status: "new" | "draft_ready" | "needs_review" | "approved" | "rejected" | "sent";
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
  created_at: string;
  updated_at: string;
}

export interface AutomationPolicy {
  category: string;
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
}

export interface FeedbackItem {
  id: string;
  email_id: string;
  category: string;
  original_draft: string;
  edited_draft: string;
  was_unchanged: boolean;
  edit_distance: number;
  diff_summary: string;
  approval_status: string;
  quality_score: number;
  notes: string;
  prompt_version: string;
  created_at: string;
}

export interface PromptVersion {
  version: string;
  instructions: string;
  derived_from_feedback_count: number;
  is_active: boolean;
  notes: string;
  created_at: string;
}

export interface MeetingProjectSummary {
  id: string;
  name: string;
  client_name: string;
  client_email: string;
  context: string;
  budget_cap: number | null;
  current_version: number;
  versions: Array<{
    id: string;
    version_number: number;
    label: string;
    meeting_type: string;
    approval_status: string;
    model_used: string;
    simulated: boolean;
    created_at: string;
  }>;
}

export interface MeetingProjectDetail {
  id: string;
  name: string;
  client_name: string;
  client_email: string;
  context: string;
  budget_cap: number | null;
  current_version: number;
  versions: Array<{
    id: string;
    version_number: number;
    label: string;
    meeting_type: string;
    transcript_text: string;
    agent_trace: Array<{
      agent_name: string;
      role: string;
      status: string;
      duration_ms: number;
      summary: string;
    }>;
    deliverables: Record<string, unknown>;
    change_report: Record<string, unknown> | null;
    approval_status: string;
    approved_by: string | null;
    approval_notes: string;
    model_used: string;
    simulated: boolean;
    created_at: string;
  }>;
}
