export const KNOWLEDGE_URL = import.meta.env.VITE_KNOWLEDGE_API_URL ?? "http://localhost:8001";
export const INBOX_URL = import.meta.env.VITE_INBOX_API_URL ?? "http://localhost:8002";
export const MEETING_URL = import.meta.env.VITE_MEETING_API_URL ?? "http://localhost:8003";

const TOKEN_KEY = "atc_auth_token";
const USER_KEY = "atc_user_email";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): string | null {
  return localStorage.getItem(USER_KEY);
}

export function setAuthSession(token: string, email: string): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, email);
}

export function clearAuthSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const errText = await res.text();
    let message = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText) as { detail?: string; error?: string };
      message = parsed.detail ?? parsed.error ?? message;
    } catch {
      if (errText) message = errText;
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const api = {
  login: async (email: string, password: string) => {
    const data = await requestJson<{ access_token: string; email: string; role: string }>(
      `${KNOWLEDGE_URL}/api/v1/auth/login`,
      { method: "POST", body: JSON.stringify({ email, password }) }
    );
    setAuthSession(data.access_token, data.email);
    return data;
  },

  healthAll: async () => {
    const check = async (url: string) => {
      try {
        const r = await fetch(`${url}/health`);
        return r.ok;
      } catch {
        return false;
      }
    };
    const [kb, inbox, meeting] = await Promise.all([
      check(KNOWLEDGE_URL),
      check(INBOX_URL),
      check(MEETING_URL),
    ]);
    return { kb, inbox, meeting };
  },

  // Knowledge Brain
  kbStatus: () => requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/status`),
  kbQuery: (payload: { query: string; top_k?: number; category?: string; session_id?: string }) =>
    requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/query`, { method: "POST", body: JSON.stringify(payload) }),
  kbArticles: (search = "", category = "") => {
    const q = new URLSearchParams();
    if (search) q.set("search", search);
    if (category) q.set("category", category);
    return requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/articles?${q.toString()}`);
  },
  kbSync: (mode: "seed" | "live_sitemap", max_articles = 25) =>
    requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/sync`, {
      method: "POST",
      body: JSON.stringify({ mode, max_articles }),
    }),
  kbSyncHistory: () => requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/sync/history`),
  kbReviews: () => requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/reviews`),
  kbSubmitExpertAnswer: (payload: {
    review_task_id: string;
    title: string;
    category: string;
    expert_answer: string;
    expert_name: string;
  }) =>
    requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/expert-answer`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  kbFeedback: (payload: { query: string; rating: "helpful" | "unhelpful"; comment?: string; session_id?: string }) =>
    requestJson(`${KNOWLEDGE_URL}/api/v1/knowledge/feedback`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Inbox Agent
  inboxStats: () => requestJson(`${INBOX_URL}/api/v1/inbox/stats`),
  inboxEmails: (filters?: { category?: string; status?: string; priority?: string }) => {
    const q = new URLSearchParams();
    if (filters?.category) q.set("category", filters.category);
    if (filters?.status) q.set("status", filters.status);
    if (filters?.priority) q.set("priority", filters.priority);
    return requestJson(`${INBOX_URL}/api/v1/inbox/emails?${q.toString()}`);
  },
  inboxEmailDetail: (id: string) => requestJson(`${INBOX_URL}/api/v1/inbox/emails/${id}`),
  inboxReceiveEmail: (payload: {
    sender_name: string;
    sender_email: string;
    subject: string;
    body: string;
  }) => requestJson(`${INBOX_URL}/api/v1/inbox/emails`, { method: "POST", body: JSON.stringify(payload) }),
  inboxGenerateDraft: (id: string) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/emails/${id}/draft`, { method: "POST", body: JSON.stringify({}) }),
  inboxEditDraft: (id: string, edited_draft: string) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/emails/${id}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ edited_draft }),
    }),
  inboxApprove: (id: string, payload: { edited_draft?: string; quality_score?: number; notes?: string; send_immediately?: boolean }) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/emails/${id}/approve`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  inboxReject: (id: string, reason: string) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/emails/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  inboxSend: (id: string) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/emails/${id}/send`, { method: "POST", body: JSON.stringify({}) }),
  inboxAutomation: () => requestJson(`${INBOX_URL}/api/v1/inbox/automation`),
  inboxToggleAutomation: (category: string, payload: { auto_send_enabled: boolean; dry_run?: boolean; override_reason?: string }) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/automation/${encodeURIComponent(category)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  inboxFeedback: () => requestJson(`${INBOX_URL}/api/v1/inbox/feedback`),
  inboxPrompts: () => requestJson(`${INBOX_URL}/api/v1/inbox/prompts`),
  inboxImprovePrompt: (notes: string) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/prompts/improve`, { method: "POST", body: JSON.stringify({ notes }) }),
  inboxRollbackPrompt: (version: string) =>
    requestJson(`${INBOX_URL}/api/v1/inbox/prompts/${encodeURIComponent(version)}/rollback`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  inboxAuditLogs: () => requestJson(`${INBOX_URL}/api/v1/inbox/audit-logs`),

  // Meeting Agent
  meetingStats: () => requestJson(`${MEETING_URL}/api/v1/meetings/stats`),
  meetingSamples: () => requestJson(`${MEETING_URL}/api/v1/meetings/samples`),
  meetingProjects: () => requestJson(`${MEETING_URL}/api/v1/meetings/projects`),
  meetingProjectDetail: (id: string) => requestJson(`${MEETING_URL}/api/v1/meetings/projects/${id}`),
  meetingCreateProject: (payload: {
    name: string;
    client_name: string;
    client_email?: string;
    context?: string;
    budget_cap?: number | null;
    transcript_text: string;
  }) => requestJson(`${MEETING_URL}/api/v1/meetings/projects`, { method: "POST", body: JSON.stringify(payload) }),
  meetingUploadProject: (formData: FormData) =>
    requestJson(`${MEETING_URL}/api/v1/meetings/projects/upload`, { method: "POST", body: formData }),
  meetingFollowup: (projectId: string, transcript_text: string) =>
    requestJson(`${MEETING_URL}/api/v1/meetings/projects/${projectId}/followup`, {
      method: "POST",
      body: JSON.stringify({ transcript_text }),
    }),
  meetingApproveVersion: (projectId: string, versionId: string, status: "approved" | "rejected", notes = "") =>
    requestJson(`${MEETING_URL}/api/v1/meetings/projects/${projectId}/versions/${versionId}/approve`, {
      method: "POST",
      body: JSON.stringify({ status, notes }),
    }),
  meetingDownloadExport: async (projectId: string, versionId: string, format: "pdf" | "docx", filename: string) => {
    const token = getStoredToken();
    const res = await fetch(
      `${MEETING_URL}/api/v1/meetings/projects/${projectId}/versions/${versionId}/export/${format}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
};
