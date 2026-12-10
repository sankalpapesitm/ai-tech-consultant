import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import type { InboxConfig } from "../config.js";
import { createDefaultPolicies } from "../automation/policy.js";
import type {
  AuditLogRecord,
  AutomationPolicyRecord,
  EmailCategory,
  EmailRecord,
  FeedbackRecord,
  PromptVersionRecord,
} from "../types.js";

export interface InboxRepository {
  init(): Promise<void>;
  close(): Promise<void>;
  countEmails(): Promise<number>;
  listEmails(filters?: { category?: string; status?: string; priority?: string }): Promise<EmailRecord[]>;
  getEmail(id: string): Promise<EmailRecord | null>;
  getThread(threadId: string): Promise<EmailRecord[]>;
  upsertEmail(email: EmailRecord): Promise<void>;
  listFeedback(): Promise<FeedbackRecord[]>;
  addFeedback(record: FeedbackRecord): Promise<void>;
  listPromptVersions(): Promise<PromptVersionRecord[]>;
  getActivePromptVersion(): Promise<PromptVersionRecord>;
  savePromptVersion(version: PromptVersionRecord, deactivateOthers: boolean): Promise<void>;
  activatePromptVersion(versionStr: string): Promise<PromptVersionRecord | null>;
  listPolicies(): Promise<AutomationPolicyRecord[]>;
  getPolicy(category: EmailCategory): Promise<AutomationPolicyRecord>;
  savePolicy(policy: AutomationPolicyRecord): Promise<void>;
  listAuditLogs(limit?: number): Promise<AuditLogRecord[]>;
  addAuditLog(log: AuditLogRecord): Promise<void>;
}

const DEFAULT_PROMPT_INSTRUCTIONS =
  "Draft polite, accurate, concise consulting replies grounded strictly in Knowledge Brain citations. " +
  "Never invent refund approvals, custom pricing discounts, or SLA commitments. " +
  "If documentation evidence is insufficient or the request involves financial/legal action, request human review.";

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

export class SqliteInboxRepository implements InboxRepository {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private db: any;
  private readonly dbPath: string;
  private readonly config: InboxConfig;

  constructor(config: InboxConfig) {
    this.config = config;
    const stripped = config.databaseUrl.replace(/^sqlite:(\/\/)?/, "");
    this.dbPath = stripped || "./inbox_agent.db";
  }

  async init(): Promise<void> {
    const dir = path.dirname(this.dbPath);
    if (dir && dir !== ".") fs.mkdirSync(dir, { recursive: true });
    const sqliteMod = await import("node:sqlite");
    this.db = new sqliteMod.DatabaseSync(this.dbPath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS inbox_emails (
        id TEXT PRIMARY KEY,
        external_id TEXT,
        thread_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        category TEXT NOT NULL,
        priority TEXT NOT NULL,
        intent TEXT NOT NULL,
        is_malicious INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        original_ai_draft TEXT,
        edited_draft TEXT,
        final_sent_reply TEXT,
        citations_json TEXT NOT NULL DEFAULT '[]',
        factual_check_passed INTEGER NOT NULL DEFAULT 1,
        needs_human_review INTEGER NOT NULL DEFAULT 0,
        review_reason TEXT,
        prompt_version TEXT NOT NULL,
        model_used TEXT,
        simulated INTEGER NOT NULL DEFAULT 1,
        follow_up_due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_feedback (
        id TEXT PRIMARY KEY,
        email_id TEXT NOT NULL,
        category TEXT NOT NULL,
        original_draft TEXT NOT NULL,
        edited_draft TEXT NOT NULL,
        final_reply TEXT NOT NULL,
        was_unchanged INTEGER NOT NULL,
        edit_distance INTEGER NOT NULL,
        diff_summary TEXT NOT NULL,
        approval_status TEXT NOT NULL,
        quality_score REAL NOT NULL,
        notes TEXT NOT NULL,
        prompt_version TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_prompt_versions (
        version TEXT PRIMARY KEY,
        instructions TEXT NOT NULL,
        derived_from_feedback_count INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_automation_policies (
        category TEXT PRIMARY KEY,
        consecutive_unchanged INTEGER NOT NULL DEFAULT 0,
        total_approved INTEGER NOT NULL DEFAULT 0,
        total_edited INTEGER NOT NULL DEFAULT 0,
        total_rejected INTEGER NOT NULL DEFAULT 0,
        threshold INTEGER NOT NULL DEFAULT 20,
        eligible INTEGER NOT NULL DEFAULT 0,
        auto_send_enabled INTEGER NOT NULL DEFAULT 0,
        safety_locked INTEGER NOT NULL DEFAULT 0,
        dry_run INTEGER NOT NULL DEFAULT 1,
        last_revoked_reason TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_audit_logs (
        id TEXT PRIMARY KEY,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    await this.ensureDefaults();
  }

  private async ensureDefaults(): Promise<void> {
    const pvCount = this.db.prepare("SELECT COUNT(*) as c FROM inbox_prompt_versions").get() as { c: number };
    if (pvCount.c === 0) {
      await this.savePromptVersion(
        {
          version: "v1.0",
          instructions: DEFAULT_PROMPT_INSTRUCTIONS,
          derived_from_feedback_count: 0,
          is_active: true,
          notes: "Initial baseline consulting prompt",
          created_at: new Date().toISOString(),
        },
        true
      );
    }
    const polCount = this.db.prepare("SELECT COUNT(*) as c FROM inbox_automation_policies").get() as { c: number };
    if (polCount.c === 0) {
      for (const pol of createDefaultPolicies(this.config.automationThreshold, this.config.automationDryRun)) {
        await this.savePolicy(pol);
      }
    }
  }

  async close(): Promise<void> {
    if (this.db) this.db.close();
  }

  async countEmails(): Promise<number> {
    const row = this.db.prepare("SELECT COUNT(*) as c FROM inbox_emails").get() as { c: number };
    return Number(row.c);
  }

  private mapEmailRow(r: Record<string, unknown>): EmailRecord {
    return {
      id: String(r.id),
      external_id: r.external_id ? String(r.external_id) : null,
      thread_id: String(r.thread_id),
      sender_name: String(r.sender_name),
      sender_email: String(r.sender_email),
      subject: String(r.subject),
      body: String(r.body),
      category: String(r.category) as EmailCategory,
      priority: String(r.priority) as EmailRecord["priority"],
      intent: String(r.intent),
      is_malicious: Boolean(r.is_malicious),
      status: String(r.status) as EmailRecord["status"],
      original_ai_draft: r.original_ai_draft ? String(r.original_ai_draft) : null,
      edited_draft: r.edited_draft ? String(r.edited_draft) : null,
      final_sent_reply: r.final_sent_reply ? String(r.final_sent_reply) : null,
      citations: parseJson(r.citations_json, []),
      factual_check_passed: Boolean(r.factual_check_passed),
      needs_human_review: Boolean(r.needs_human_review),
      review_reason: r.review_reason ? String(r.review_reason) : null,
      prompt_version: String(r.prompt_version),
      model_used: r.model_used ? String(r.model_used) : null,
      simulated: Boolean(r.simulated),
      follow_up_due_at: r.follow_up_due_at ? String(r.follow_up_due_at) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    };
  }

  async listEmails(filters?: { category?: string; status?: string; priority?: string }): Promise<EmailRecord[]> {
    const clauses: string[] = [];
    const params: string[] = [];
    if (filters?.category) {
      clauses.push("category = ?");
      params.push(filters.category);
    }
    if (filters?.status) {
      clauses.push("status = ?");
      params.push(filters.status);
    }
    if (filters?.priority) {
      clauses.push("priority = ?");
      params.push(filters.priority);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db.prepare(`SELECT * FROM inbox_emails ${where} ORDER BY created_at DESC`).all(...params) as Record<
      string,
      unknown
    >[];
    return rows.map((r) => this.mapEmailRow(r));
  }

  async getEmail(id: string): Promise<EmailRecord | null> {
    const row = this.db.prepare("SELECT * FROM inbox_emails WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapEmailRow(row) : null;
  }

  async getThread(threadId: string): Promise<EmailRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM inbox_emails WHERE thread_id = ? ORDER BY created_at ASC")
      .all(threadId) as Record<string, unknown>[];
    return rows.map((r) => this.mapEmailRow(r));
  }

  async upsertEmail(e: EmailRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO inbox_emails (
          id, external_id, thread_id, sender_name, sender_email, subject, body, category, priority,
          intent, is_malicious, status, original_ai_draft, edited_draft, final_sent_reply, citations_json,
          factual_check_passed, needs_human_review, review_reason, prompt_version, model_used, simulated,
          follow_up_due_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          category=excluded.category, priority=excluded.priority, intent=excluded.intent,
          is_malicious=excluded.is_malicious, status=excluded.status,
          original_ai_draft=excluded.original_ai_draft, edited_draft=excluded.edited_draft,
          final_sent_reply=excluded.final_sent_reply, citations_json=excluded.citations_json,
          factual_check_passed=excluded.factual_check_passed, needs_human_review=excluded.needs_human_review,
          review_reason=excluded.review_reason, prompt_version=excluded.prompt_version,
          model_used=excluded.model_used, simulated=excluded.simulated,
          follow_up_due_at=excluded.follow_up_due_at, updated_at=excluded.updated_at`
      )
      .run(
        e.id,
        e.external_id,
        e.thread_id,
        e.sender_name,
        e.sender_email,
        e.subject,
        e.body,
        e.category,
        e.priority,
        e.intent,
        e.is_malicious ? 1 : 0,
        e.status,
        e.original_ai_draft,
        e.edited_draft,
        e.final_sent_reply,
        JSON.stringify(e.citations),
        e.factual_check_passed ? 1 : 0,
        e.needs_human_review ? 1 : 0,
        e.review_reason,
        e.prompt_version,
        e.model_used,
        e.simulated ? 1 : 0,
        e.follow_up_due_at,
        e.created_at,
        e.updated_at
      );
  }

  async listFeedback(): Promise<FeedbackRecord[]> {
    const rows = this.db.prepare("SELECT * FROM inbox_feedback ORDER BY created_at DESC LIMIT 100").all() as Record<
      string,
      unknown
    >[];
    return rows.map((r) => ({
      id: String(r.id),
      email_id: String(r.email_id),
      category: String(r.category) as EmailCategory,
      original_draft: String(r.original_draft),
      edited_draft: String(r.edited_draft),
      final_reply: String(r.final_reply),
      was_unchanged: Boolean(r.was_unchanged),
      edit_distance: Number(r.edit_distance),
      diff_summary: String(r.diff_summary),
      approval_status: String(r.approval_status) as FeedbackRecord["approval_status"],
      quality_score: Number(r.quality_score),
      notes: String(r.notes),
      prompt_version: String(r.prompt_version),
      created_at: String(r.created_at),
    }));
  }

  async addFeedback(f: FeedbackRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO inbox_feedback (
          id, email_id, category, original_draft, edited_draft, final_reply, was_unchanged,
          edit_distance, diff_summary, approval_status, quality_score, notes, prompt_version, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        f.id,
        f.email_id,
        f.category,
        f.original_draft,
        f.edited_draft,
        f.final_reply,
        f.was_unchanged ? 1 : 0,
        f.edit_distance,
        f.diff_summary,
        f.approval_status,
        f.quality_score,
        f.notes,
        f.prompt_version,
        f.created_at
      );
  }

  async listPromptVersions(): Promise<PromptVersionRecord[]> {
    const rows = this.db.prepare("SELECT * FROM inbox_prompt_versions ORDER BY created_at DESC").all() as Record<
      string,
      unknown
    >[];
    return rows.map((r) => ({
      version: String(r.version),
      instructions: String(r.instructions),
      derived_from_feedback_count: Number(r.derived_from_feedback_count),
      is_active: Boolean(r.is_active),
      notes: String(r.notes),
      created_at: String(r.created_at),
    }));
  }

  async getActivePromptVersion(): Promise<PromptVersionRecord> {
    const row = this.db.prepare("SELECT * FROM inbox_prompt_versions WHERE is_active = 1 LIMIT 1").get() as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      return {
        version: "v1.0",
        instructions: DEFAULT_PROMPT_INSTRUCTIONS,
        derived_from_feedback_count: 0,
        is_active: true,
        notes: "Default",
        created_at: new Date().toISOString(),
      };
    }
    return {
      version: String(row.version),
      instructions: String(row.instructions),
      derived_from_feedback_count: Number(row.derived_from_feedback_count),
      is_active: Boolean(row.is_active),
      notes: String(row.notes),
      created_at: String(row.created_at),
    };
  }

  async savePromptVersion(pv: PromptVersionRecord, deactivateOthers: boolean): Promise<void> {
    if (deactivateOthers) {
      this.db.prepare("UPDATE inbox_prompt_versions SET is_active = 0").run();
    }
    this.db
      .prepare(
        `INSERT INTO inbox_prompt_versions (version, instructions, derived_from_feedback_count, is_active, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(version) DO UPDATE SET
           instructions=excluded.instructions, is_active=excluded.is_active, notes=excluded.notes`
      )
      .run(pv.version, pv.instructions, pv.derived_from_feedback_count, pv.is_active ? 1 : 0, pv.notes, pv.created_at);
  }

  async activatePromptVersion(versionStr: string): Promise<PromptVersionRecord | null> {
    const existing = this.db
      .prepare("SELECT * FROM inbox_prompt_versions WHERE version = ?")
      .get(versionStr) as Record<string, unknown> | undefined;
    if (!existing) return null;
    this.db.prepare("UPDATE inbox_prompt_versions SET is_active = 0").run();
    this.db.prepare("UPDATE inbox_prompt_versions SET is_active = 1 WHERE version = ?").run(versionStr);
    return this.getActivePromptVersion();
  }

  async listPolicies(): Promise<AutomationPolicyRecord[]> {
    const rows = this.db.prepare("SELECT * FROM inbox_automation_policies ORDER BY category ASC").all() as Record<
      string,
      unknown
    >[];
    return rows.map((r) => ({
      category: String(r.category) as EmailCategory,
      consecutive_unchanged: Number(r.consecutive_unchanged),
      total_approved: Number(r.total_approved),
      total_edited: Number(r.total_edited),
      total_rejected: Number(r.total_rejected),
      threshold: Number(r.threshold),
      eligible: Boolean(r.eligible),
      auto_send_enabled: Boolean(r.auto_send_enabled),
      safety_locked: Boolean(r.safety_locked),
      dry_run: Boolean(r.dry_run),
      last_revoked_reason: r.last_revoked_reason ? String(r.last_revoked_reason) : null,
      updated_at: String(r.updated_at),
    }));
  }

  async getPolicy(category: EmailCategory): Promise<AutomationPolicyRecord> {
    const list = await this.listPolicies();
    const found = list.find((p) => p.category === category);
    if (!found) {
      const def = createDefaultPolicies(this.config.automationThreshold, this.config.automationDryRun)[0]!;
      return { ...def, category };
    }
    return found;
  }

  async savePolicy(p: AutomationPolicyRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO inbox_automation_policies (
          category, consecutive_unchanged, total_approved, total_edited, total_rejected, threshold,
          eligible, auto_send_enabled, safety_locked, dry_run, last_revoked_reason, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(category) DO UPDATE SET
          consecutive_unchanged=excluded.consecutive_unchanged,
          total_approved=excluded.total_approved,
          total_edited=excluded.total_edited,
          total_rejected=excluded.total_rejected,
          threshold=excluded.threshold,
          eligible=excluded.eligible,
          auto_send_enabled=excluded.auto_send_enabled,
          safety_locked=excluded.safety_locked,
          dry_run=excluded.dry_run,
          last_revoked_reason=excluded.last_revoked_reason,
          updated_at=excluded.updated_at`
      )
      .run(
        p.category,
        p.consecutive_unchanged,
        p.total_approved,
        p.total_edited,
        p.total_rejected,
        p.threshold,
        p.eligible ? 1 : 0,
        p.auto_send_enabled ? 1 : 0,
        p.safety_locked ? 1 : 0,
        p.dry_run ? 1 : 0,
        p.last_revoked_reason,
        p.updated_at
      );
  }

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM inbox_audit_logs ORDER BY created_at DESC LIMIT ?")
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      actor: String(r.actor),
      action: String(r.action),
      target_id: String(r.target_id),
      details: String(r.details),
      created_at: String(r.created_at),
    }));
  }

  async addAuditLog(log: AuditLogRecord): Promise<void> {
    this.db
      .prepare("INSERT INTO inbox_audit_logs (id, actor, action, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(log.id, log.actor, log.action, log.target_id, log.details, log.created_at);
  }
}

export class PostgresInboxRepository implements InboxRepository {
  private readonly pool: Pool;
  private readonly config: InboxConfig;

  constructor(config: InboxConfig) {
    this.config = config;
    const pgUrl = config.databaseUrl.replace("postgresql+psycopg://", "postgresql://");
    this.pool = new Pool({ connectionString: pgUrl });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS inbox_emails (
        id TEXT PRIMARY KEY,
        external_id TEXT,
        thread_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        category TEXT NOT NULL,
        priority TEXT NOT NULL,
        intent TEXT NOT NULL,
        is_malicious BOOLEAN NOT NULL DEFAULT FALSE,
        status TEXT NOT NULL,
        original_ai_draft TEXT,
        edited_draft TEXT,
        final_sent_reply TEXT,
        citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        factual_check_passed BOOLEAN NOT NULL DEFAULT TRUE,
        needs_human_review BOOLEAN NOT NULL DEFAULT FALSE,
        review_reason TEXT,
        prompt_version TEXT NOT NULL,
        model_used TEXT,
        simulated BOOLEAN NOT NULL DEFAULT TRUE,
        follow_up_due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_feedback (
        id TEXT PRIMARY KEY,
        email_id TEXT NOT NULL,
        category TEXT NOT NULL,
        original_draft TEXT NOT NULL,
        edited_draft TEXT NOT NULL,
        final_reply TEXT NOT NULL,
        was_unchanged BOOLEAN NOT NULL,
        edit_distance INTEGER NOT NULL,
        diff_summary TEXT NOT NULL,
        approval_status TEXT NOT NULL,
        quality_score DOUBLE PRECISION NOT NULL,
        notes TEXT NOT NULL,
        prompt_version TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_prompt_versions (
        version TEXT PRIMARY KEY,
        instructions TEXT NOT NULL,
        derived_from_feedback_count INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT FALSE,
        notes TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_automation_policies (
        category TEXT PRIMARY KEY,
        consecutive_unchanged INTEGER NOT NULL DEFAULT 0,
        total_approved INTEGER NOT NULL DEFAULT 0,
        total_edited INTEGER NOT NULL DEFAULT 0,
        total_rejected INTEGER NOT NULL DEFAULT 0,
        threshold INTEGER NOT NULL DEFAULT 20,
        eligible BOOLEAN NOT NULL DEFAULT FALSE,
        auto_send_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        safety_locked BOOLEAN NOT NULL DEFAULT FALSE,
        dry_run BOOLEAN NOT NULL DEFAULT TRUE,
        last_revoked_reason TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_audit_logs (
        id TEXT PRIMARY KEY,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    const pvRes = await this.pool.query("SELECT COUNT(*)::int AS c FROM inbox_prompt_versions");
    if ((pvRes.rows[0]?.c ?? 0) === 0) {
      await this.savePromptVersion(
        {
          version: "v1.0",
          instructions: DEFAULT_PROMPT_INSTRUCTIONS,
          derived_from_feedback_count: 0,
          is_active: true,
          notes: "Initial baseline consulting prompt",
          created_at: new Date().toISOString(),
        },
        true
      );
    }
    const polRes = await this.pool.query("SELECT COUNT(*)::int AS c FROM inbox_automation_policies");
    if ((polRes.rows[0]?.c ?? 0) === 0) {
      for (const pol of createDefaultPolicies(this.config.automationThreshold, this.config.automationDryRun)) {
        await this.savePolicy(pol);
      }
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async countEmails(): Promise<number> {
    const r = await this.pool.query("SELECT COUNT(*)::int AS c FROM inbox_emails");
    return Number(r.rows[0]?.c ?? 0);
  }

  async listEmails(filters?: { category?: string; status?: string; priority?: string }): Promise<EmailRecord[]> {
    const clauses: string[] = [];
    const vals: string[] = [];
    if (filters?.category) {
      vals.push(filters.category);
      clauses.push(`category = $${vals.length}`);
    }
    if (filters?.status) {
      vals.push(filters.status);
      clauses.push(`status = $${vals.length}`);
    }
    if (filters?.priority) {
      vals.push(filters.priority);
      clauses.push(`priority = $${vals.length}`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const res = await this.pool.query(`SELECT * FROM inbox_emails ${where} ORDER BY created_at DESC`, vals);
    return res.rows.map((r) => ({ ...r, citations: parseJson(r.citations_json, []) }) as EmailRecord);
  }

  async getEmail(id: string): Promise<EmailRecord | null> {
    const res = await this.pool.query("SELECT * FROM inbox_emails WHERE id = $1", [id]);
    const r = res.rows[0];
    return r ? ({ ...r, citations: parseJson(r.citations_json, []) } as EmailRecord) : null;
  }

  async getThread(threadId: string): Promise<EmailRecord[]> {
    const res = await this.pool.query("SELECT * FROM inbox_emails WHERE thread_id = $1 ORDER BY created_at ASC", [
      threadId,
    ]);
    return res.rows.map((r) => ({ ...r, citations: parseJson(r.citations_json, []) }) as EmailRecord);
  }

  async upsertEmail(e: EmailRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO inbox_emails (
        id, external_id, thread_id, sender_name, sender_email, subject, body, category, priority,
        intent, is_malicious, status, original_ai_draft, edited_draft, final_sent_reply, citations_json,
        factual_check_passed, needs_human_review, review_reason, prompt_version, model_used, simulated,
        follow_up_due_at, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22,$23,$24,$25)
      ON CONFLICT(id) DO UPDATE SET
        category=EXCLUDED.category, priority=EXCLUDED.priority, intent=EXCLUDED.intent,
        is_malicious=EXCLUDED.is_malicious, status=EXCLUDED.status,
        original_ai_draft=EXCLUDED.original_ai_draft, edited_draft=EXCLUDED.edited_draft,
        final_sent_reply=EXCLUDED.final_sent_reply, citations_json=EXCLUDED.citations_json,
        factual_check_passed=EXCLUDED.factual_check_passed, needs_human_review=EXCLUDED.needs_human_review,
        review_reason=EXCLUDED.review_reason, prompt_version=EXCLUDED.prompt_version,
        model_used=EXCLUDED.model_used, simulated=EXCLUDED.simulated,
        follow_up_due_at=EXCLUDED.follow_up_due_at, updated_at=EXCLUDED.updated_at`,
      [
        e.id,
        e.external_id,
        e.thread_id,
        e.sender_name,
        e.sender_email,
        e.subject,
        e.body,
        e.category,
        e.priority,
        e.intent,
        e.is_malicious,
        e.status,
        e.original_ai_draft,
        e.edited_draft,
        e.final_sent_reply,
        JSON.stringify(e.citations),
        e.factual_check_passed,
        e.needs_human_review,
        e.review_reason,
        e.prompt_version,
        e.model_used,
        e.simulated,
        e.follow_up_due_at,
        e.created_at,
        e.updated_at,
      ]
    );
  }

  async listFeedback(): Promise<FeedbackRecord[]> {
    const res = await this.pool.query("SELECT * FROM inbox_feedback ORDER BY created_at DESC LIMIT 100");
    return res.rows as FeedbackRecord[];
  }

  async addFeedback(f: FeedbackRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO inbox_feedback (
        id, email_id, category, original_draft, edited_draft, final_reply, was_unchanged,
        edit_distance, diff_summary, approval_status, quality_score, notes, prompt_version, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        f.id,
        f.email_id,
        f.category,
        f.original_draft,
        f.edited_draft,
        f.final_reply,
        f.was_unchanged,
        f.edit_distance,
        f.diff_summary,
        f.approval_status,
        f.quality_score,
        f.notes,
        f.prompt_version,
        f.created_at,
      ]
    );
  }

  async listPromptVersions(): Promise<PromptVersionRecord[]> {
    const res = await this.pool.query("SELECT * FROM inbox_prompt_versions ORDER BY created_at DESC");
    return res.rows as PromptVersionRecord[];
  }

  async getActivePromptVersion(): Promise<PromptVersionRecord> {
    const res = await this.pool.query("SELECT * FROM inbox_prompt_versions WHERE is_active = TRUE LIMIT 1");
    return (
      (res.rows[0] as PromptVersionRecord | undefined) ?? {
        version: "v1.0",
        instructions: DEFAULT_PROMPT_INSTRUCTIONS,
        derived_from_feedback_count: 0,
        is_active: true,
        notes: "Default",
        created_at: new Date().toISOString(),
      }
    );
  }

  async savePromptVersion(pv: PromptVersionRecord, deactivateOthers: boolean): Promise<void> {
    if (deactivateOthers) {
      await this.pool.query("UPDATE inbox_prompt_versions SET is_active = FALSE");
    }
    await this.pool.query(
      `INSERT INTO inbox_prompt_versions (version, instructions, derived_from_feedback_count, is_active, notes, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT(version) DO UPDATE SET instructions=EXCLUDED.instructions, is_active=EXCLUDED.is_active, notes=EXCLUDED.notes`,
      [pv.version, pv.instructions, pv.derived_from_feedback_count, pv.is_active, pv.notes, pv.created_at]
    );
  }

  async activatePromptVersion(versionStr: string): Promise<PromptVersionRecord | null> {
    const res = await this.pool.query("SELECT * FROM inbox_prompt_versions WHERE version = $1", [versionStr]);
    if (res.rows.length === 0) return null;
    await this.pool.query("UPDATE inbox_prompt_versions SET is_active = FALSE");
    await this.pool.query("UPDATE inbox_prompt_versions SET is_active = TRUE WHERE version = $1", [versionStr]);
    return this.getActivePromptVersion();
  }

  async listPolicies(): Promise<AutomationPolicyRecord[]> {
    const res = await this.pool.query("SELECT * FROM inbox_automation_policies ORDER BY category ASC");
    return res.rows as AutomationPolicyRecord[];
  }

  async getPolicy(category: EmailCategory): Promise<AutomationPolicyRecord> {
    const list = await this.listPolicies();
    return (
      list.find((p) => p.category === category) ?? {
        ...createDefaultPolicies(this.config.automationThreshold, this.config.automationDryRun)[0]!,
        category,
      }
    );
  }

  async savePolicy(p: AutomationPolicyRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO inbox_automation_policies (
        category, consecutive_unchanged, total_approved, total_edited, total_rejected, threshold,
        eligible, auto_send_enabled, safety_locked, dry_run, last_revoked_reason, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT(category) DO UPDATE SET
        consecutive_unchanged=EXCLUDED.consecutive_unchanged,
        total_approved=EXCLUDED.total_approved,
        total_edited=EXCLUDED.total_edited,
        total_rejected=EXCLUDED.total_rejected,
        threshold=EXCLUDED.threshold,
        eligible=EXCLUDED.eligible,
        auto_send_enabled=EXCLUDED.auto_send_enabled,
        safety_locked=EXCLUDED.safety_locked,
        dry_run=EXCLUDED.dry_run,
        last_revoked_reason=EXCLUDED.last_revoked_reason,
        updated_at=EXCLUDED.updated_at`,
      [
        p.category,
        p.consecutive_unchanged,
        p.total_approved,
        p.total_edited,
        p.total_rejected,
        p.threshold,
        p.eligible,
        p.auto_send_enabled,
        p.safety_locked,
        p.dry_run,
        p.last_revoked_reason,
        p.updated_at,
      ]
    );
  }

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    const res = await this.pool.query("SELECT * FROM inbox_audit_logs ORDER BY created_at DESC LIMIT $1", [limit]);
    return res.rows as AuditLogRecord[];
  }

  async addAuditLog(log: AuditLogRecord): Promise<void> {
    await this.pool.query(
      "INSERT INTO inbox_audit_logs (id, actor, action, target_id, details, created_at) VALUES ($1,$2,$3,$4,$5,$6)",
      [log.id, log.actor, log.action, log.target_id, log.details, log.created_at]
    );
  }
}

export function createRepository(config: InboxConfig): InboxRepository {
  if (config.databaseUrl.startsWith("sqlite")) {
    return new SqliteInboxRepository(config);
  }
  return new PostgresInboxRepository(config);
}
