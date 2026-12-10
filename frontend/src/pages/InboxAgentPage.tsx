import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  History,
  MailPlus,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  XCircle,
} from "lucide-react";
import { api } from "../services/api";
import type { AutomationPolicy, EmailRecord, FeedbackItem, PromptVersion } from "../types";
import { Badge, Button, Card, ErrorBanner, LoadingState, ToastBanner } from "../components/ui";

const CATEGORIES = [
  "Product questions",
  "Technical support",
  "Refund requests",
  "Complaints",
  "New project requests",
  "Pricing inquiries",
  "Follow-ups",
  "Other",
];

export function InboxAgentPage() {
  const [tab, setTab] = useState<"inbox" | "automation" | "feedback">("inbox");
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [selected, setSelected] = useState<EmailRecord | null>(null);
  const [editedDraft, setEditedDraft] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [policies, setPolicies] = useState<AutomationPolicy[]>([]);
  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [prompts, setPrompts] = useState<PromptVersion[]>([]);
  const [showCompose, setShowCompose] = useState(false);
  const [newEmail, setNewEmail] = useState({ sender_name: "", sender_email: "", subject: "", body: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [emRes, polRes, fbRes, prRes] = await Promise.all([
        api.inboxEmails({ category: categoryFilter || undefined, priority: priorityFilter || undefined }) as Promise<{ emails: EmailRecord[] }>,
        api.inboxAutomation() as Promise<{ policies: AutomationPolicy[] }>,
        api.inboxFeedback() as Promise<{ feedback: FeedbackItem[] }>,
        api.inboxPrompts() as Promise<{ versions: PromptVersion[] }>,
      ]);
      setEmails(emRes.emails);
      setPolicies(polRes.policies);
      setFeedback(fbRes.feedback);
      setPrompts(prRes.versions);
      if (selected) {
        const refreshed = emRes.emails.find((e) => e.id === selected.id) ?? emRes.emails[0] ?? null;
        setSelected(refreshed);
        setEditedDraft(refreshed?.edited_draft ?? refreshed?.original_ai_draft ?? "");
      } else if (emRes.emails[0]) {
        setSelected(emRes.emails[0]);
        setEditedDraft(emRes.emails[0].edited_draft ?? emRes.emails[0].original_ai_draft ?? "");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [categoryFilter, priorityFilter]);

  const selectEmail = (em: EmailRecord) => {
    setSelected(em);
    setEditedDraft(em.edited_draft ?? em.original_ai_draft ?? "");
  };

  const handleGenerateDraft = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = (await api.inboxGenerateDraft(selected.id)) as { email: EmailRecord };
      setSelected(res.email);
      setEditedDraft(res.email.edited_draft ?? res.email.original_ai_draft ?? "");
      setToast("Draft generated via Knowledge Brain API.");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!selected || !editedDraft.trim()) return;
    setBusy(true);
    try {
      await api.inboxEditDraft(selected.id, editedDraft);
      setToast("Draft edit saved.");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (sendImmediately: boolean) => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = (await api.inboxApprove(selected.id, {
        edited_draft: editedDraft || undefined,
        quality_score: 5,
        send_immediately: sendImmediately,
      })) as { was_unchanged: boolean; automation_policy: AutomationPolicy };
      setToast(
        `${sendImmediately ? "Approved & Sent" : "Approved"}! ${
          res.was_unchanged ? "Unchanged streak incremented" : "Human edit recorded (streak reset)"
        } (${res.automation_policy.consecutive_unchanged}/${res.automation_policy.threshold}).`
      );
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await api.inboxReject(selected.id, "Rejected by human reviewer due to policy or accuracy concern.");
      setToast("Draft rejected and automation streak reset.");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await api.inboxSend(selected.id);
      setToast("Approved email dispatched via Email Provider.");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateEmail = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = (await api.inboxReceiveEmail(newEmail)) as { email: EmailRecord };
      setShowCompose(false);
      setNewEmail({ sender_name: "", sender_email: "", subject: "", body: "" });
      setToast(`Processed incoming email (${res.email.category})`);
      await loadAll();
      selectEmail(res.email);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleImprovePrompt = async () => {
    setBusy(true);
    try {
      const res = (await api.inboxImprovePrompt("Refine draft structure from human edit diffs")) as {
        active_version: PromptVersion;
      };
      setToast(`Activated ${res.active_version.version}`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (version: string) => {
    setBusy(true);
    try {
      await api.inboxRollbackPrompt(version);
      setToast(`Rolled back active prompt to ${version}`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAuto = async (pol: AutomationPolicy) => {
    setBusy(true);
    setError(null);
    try {
      await api.inboxToggleAutomation(pol.category, {
        auto_send_enabled: !pol.auto_send_enabled,
        override_reason: "Toggled from Inbox Automation console",
      });
      setToast(`Updated automation for ${pol.category}`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {toast && <ToastBanner message={toast} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Inbox Agent</h1>
          <p className="text-sm text-slate-400">
            Calls Knowledge Brain API for grounded customer replies with human-in-the-loop learning and 20-streak automation gates.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={tab === "inbox" ? "primary" : "secondary"} onClick={() => setTab("inbox")}>
            Inbox ({emails.length})
          </Button>
          <Button variant={tab === "automation" ? "primary" : "secondary"} onClick={() => setTab("automation")}>
            <Shield className="h-4 w-4" /> Automation Policy
          </Button>
          <Button variant={tab === "feedback" ? "primary" : "secondary"} onClick={() => setTab("feedback")}>
            <History className="h-4 w-4" /> Feedback &amp; Prompts
          </Button>
          <Button variant="secondary" onClick={() => setShowCompose((v) => !v)}>
            <MailPlus className="h-4 w-4" /> Simulate Incoming Email
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {showCompose && (
        <Card className="border-violet-500/30">
          <form onSubmit={handleCreateEmail} className="space-y-3">
            <div className="text-sm font-semibold text-white">Simulate Incoming Customer Email</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                placeholder="Sender Name"
                value={newEmail.sender_name}
                onChange={(e) => setNewEmail({ ...newEmail, sender_name: e.target.value })}
                className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
              />
              <input
                required
                type="email"
                placeholder="sender@example.com"
                value={newEmail.sender_email}
                onChange={(e) => setNewEmail({ ...newEmail, sender_email: e.target.value })}
                className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
              />
              <input
                required
                placeholder="Subject"
                value={newEmail.subject}
                onChange={(e) => setNewEmail({ ...newEmail, subject: e.target.value })}
                className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <textarea
              required
              rows={3}
              placeholder="Customer message body..."
              value={newEmail.body}
              onChange={(e) => setNewEmail({ ...newEmail, body: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowCompose(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Classify &amp; Draft Reply
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <LoadingState label="Loading inbox workspace..." />
      ) : tab === "inbox" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Email List */}
          <Card className="lg:col-span-5 space-y-3">
            <div className="flex flex-wrap gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="flex-1 rounded-xl border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="">All Priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>

            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {emails.map((em) => (
                <button
                  key={em.id}
                  type="button"
                  onClick={() => selectEmail(em)}
                  className={`w-full text-left rounded-xl border p-3 transition ${
                    selected?.id === em.id
                      ? "border-violet-500 bg-violet-500/10"
                      : "border-slate-800 bg-navy-950/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-300 truncate">{em.sender_name}</span>
                    <Badge
                      tone={
                        em.priority === "urgent"
                          ? "rose"
                          : em.priority === "high"
                            ? "amber"
                            : em.priority === "medium"
                              ? "blue"
                              : "slate"
                      }
                    >
                      {em.priority}
                    </Badge>
                  </div>
                  <div className="mt-1 text-sm font-medium text-white line-clamp-1">{em.subject}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone="purple">{em.category}</Badge>
                    <Badge tone={em.status === "sent" || em.status === "approved" ? "emerald" : em.status === "rejected" ? "rose" : "slate"}>
                      {em.status}
                    </Badge>
                    {em.is_malicious && <Badge tone="rose">Injection Guard</Badge>}
                  </div>
                </button>
              ))}
            </div>
          </Card>

          {/* Email Detail & Side-by-Side Draft Editor */}
          <Card className="lg:col-span-7 space-y-4">
            {selected ? (
              <>
                <div className="border-b border-slate-800 pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-white">{selected.subject}</h2>
                    <div className="flex items-center gap-2">
                      <Badge tone="purple">{selected.category}</Badge>
                      <Badge tone="blue">{selected.prompt_version}</Badge>
                    </div>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    From {selected.sender_name} &lt;{selected.sender_email}&gt; • Intent: {selected.intent}
                  </div>
                  {selected.is_malicious && (
                    <div className="mt-2 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>Prompt-injection or XSS payload detected in customer email. Treated as untrusted text; human approval mandatory.</span>
                    </div>
                  )}
                  <p className="mt-3 rounded-xl bg-navy-950/80 border border-slate-800 p-3 text-sm text-slate-200 whitespace-pre-wrap">
                    {selected.body}
                  </p>
                </div>

                {/* Action bar */}
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={handleGenerateDraft} disabled={busy}>
                    <Sparkles className="h-4 w-4" />
                    {selected.original_ai_draft ? "Regenerate AI Draft" : "Generate AI Draft"}
                  </Button>
                  <Button variant="secondary" onClick={handleSaveEdit} disabled={busy || !editedDraft.trim()}>
                    Save Edit
                  </Button>
                  <Button variant="secondary" onClick={() => handleApprove(false)} disabled={busy || !editedDraft.trim()}>
                    <Check className="h-4 w-4 text-emerald-400" /> Approve
                  </Button>
                  <Button onClick={() => handleApprove(true)} disabled={busy || !editedDraft.trim()}>
                    <Send className="h-4 w-4" /> Approve &amp; Send
                  </Button>
                  {selected.status === "approved" && (
                    <Button variant="secondary" onClick={handleSend} disabled={busy}>
                      <Send className="h-4 w-4" /> Send Approved
                    </Button>
                  )}
                  <Button variant="danger" onClick={handleReject} disabled={busy}>
                    <XCircle className="h-4 w-4" /> Reject
                  </Button>
                </div>

                {/* Side-by-side Original vs Edited */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Original AI Draft
                    </div>
                    <div className="h-64 overflow-y-auto rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-xs leading-relaxed text-slate-300 whitespace-pre-wrap">
                      {selected.original_ai_draft ?? "Click 'Generate AI Draft' to query Knowledge Brain and compose a reply."}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Human-Edited Draft (Final Reply)
                    </div>
                    <textarea
                      value={editedDraft}
                      onChange={(e) => setEditedDraft(e.target.value)}
                      placeholder="Edit reply here before approval..."
                      className="h-64 w-full rounded-xl border border-slate-700 bg-navy-950 p-3 text-xs leading-relaxed text-white focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                </div>

                {selected.citations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Knowledge Brain Citations Used
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selected.citations.map((c, idx) => (
                        <a
                          key={idx}
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-blue-300 hover:underline"
                        >
                          {c.title} ({Math.round(c.score * 100)}%)
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-400">Select an email from the inbox.</p>
            )}
          </Card>
        </div>
      ) : tab === "automation" ? (
        <Card>
          <h2 className="mb-4 text-base font-semibold text-white">
            Category Automation Eligibility (20 Consecutive Unchanged Approvals Policy)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4">Category</th>
                  <th className="py-2.5 pr-4">Unchanged Streak</th>
                  <th className="py-2.5 pr-4">Approved / Edited / Rejected</th>
                  <th className="py-2.5 pr-4">Safety Status</th>
                  <th className="py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {policies.map((p) => (
                  <tr key={p.category}>
                    <td className="py-3 pr-4 font-medium text-white">{p.category}</td>
                    <td className="py-3 pr-4 text-xs">
                      <span className="font-semibold text-violet-300">{p.consecutive_unchanged}</span> / {p.threshold}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-300">
                      {p.total_approved} / {p.total_edited} / {p.total_rejected}
                    </td>
                    <td className="py-3 pr-4">
                      {p.safety_locked ? (
                        <Badge tone="rose">Safety Locked (Human Mandatory)</Badge>
                      ) : p.eligible ? (
                        <Badge tone="emerald">Eligible ({p.dry_run ? "Dry-Run" : "Live"})</Badge>
                      ) : (
                        <Badge tone="amber">Not Yet Eligible</Badge>
                      )}
                    </td>
                    <td className="py-3">
                      <Button
                        variant="secondary"
                        disabled={busy || p.safety_locked || (!p.eligible && !p.auto_send_enabled)}
                        onClick={() => handleToggleAuto(p)}
                      >
                        {p.auto_send_enabled ? "Disable Auto-Send" : "Enable Auto-Send"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Versioned Prompt Governance</h2>
              <Button onClick={handleImprovePrompt} disabled={busy}>
                Generate Improved Version
              </Button>
            </div>
            <div className="space-y-3">
              {prompts.map((pv) => (
                <div key={pv.version} className="rounded-xl border border-slate-800 bg-navy-950/70 p-3.5 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white">{pv.version}</span>
                      {pv.is_active && <Badge tone="emerald">Active</Badge>}
                    </div>
                    {!pv.is_active && (
                      <Button variant="secondary" onClick={() => handleRollback(pv.version)} disabled={busy}>
                        <RotateCcw className="h-3.5 w-3.5" /> Rollback
                      </Button>
                    )}
                  </div>
                  <p className="text-slate-300 whitespace-pre-wrap">{pv.instructions}</p>
                  <div className="text-slate-500">
                    Derived from {pv.derived_from_feedback_count} feedback entries • {pv.notes}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-base font-semibold text-white">Human Feedback &amp; Edit Diff Log ({feedback.length})</h2>
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
              {feedback.length === 0 ? (
                <p className="text-sm text-slate-400">Approve or reject an email draft to populate feedback diffs.</p>
              ) : (
                feedback.map((f) => (
                  <div key={f.id} className="rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <Badge tone={f.was_unchanged ? "emerald" : "amber"}>
                        {f.was_unchanged ? "Unchanged Approval" : `Edited (dist=${f.edit_distance})`}
                      </Badge>
                      <span className="text-slate-500">{f.prompt_version}</span>
                    </div>
                    <div className="text-slate-200">{f.diff_summary}</div>
                    {f.notes && <div className="text-slate-400">Notes: {f.notes}</div>}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
