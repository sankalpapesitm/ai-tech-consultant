import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, MessageSquareWarning, ShieldAlert } from "lucide-react";
import { api } from "../services/api";
import type { EmailRecord, ReviewTask } from "../types";
import { Badge, Button, Card, ErrorBanner, LoadingState, ToastBanner } from "../components/ui";

export function HumanReviewPage() {
  const [reviews, setReviews] = useState<ReviewTask[]>([]);
  const [flaggedEmails, setFlaggedEmails] = useState<EmailRecord[]>([]);
  const [selectedTask, setSelectedTask] = useState<ReviewTask | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Expert Verified");
  const [expertAnswer, setExpertAnswer] = useState("");
  const [expertName, setExpertName] = useState("Senior Consultant");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [revRes, emRes] = await Promise.all([
        api.kbReviews() as Promise<{ reviews: ReviewTask[] }>,
        api.inboxEmails({ status: "needs_review" }) as Promise<{ emails: EmailRecord[] }>,
      ]);
      setReviews(revRes.reviews);
      setFlaggedEmails(emRes.emails);
      const firstPending = revRes.reviews.find((r) => r.status === "pending") ?? null;
      if (firstPending && !selectedTask) {
        setSelectedTask(firstPending);
        setTitle(`Expert Guidance: ${firstPending.question.slice(0, 60)}`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleResolve = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !expertAnswer.trim() || !title.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.kbSubmitExpertAnswer({
        review_task_id: selectedTask.id,
        title: title.trim(),
        category,
        expert_answer: expertAnswer.trim(),
        expert_name: expertName.trim(),
      });
      setToast("Expert answer approved and indexed into Knowledge Brain!");
      setExpertAnswer("");
      setSelectedTask(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState label="Loading human review queue..." />;

  return (
    <div className="space-y-6">
      {toast && <ToastBanner message={toast} onClose={() => setToast(null)} />}
      <div>
        <h1 className="text-2xl font-bold text-white">Human Review Queue</h1>
        <p className="text-sm text-slate-400">
          Resolve unknown knowledge questions and review safety-flagged inbox drafts before customer delivery.
        </p>
      </div>

      {error && <ErrorBanner message={error} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <MessageSquareWarning className="h-4 w-4 text-amber-400" />
            Knowledge Brain Review Tasks ({reviews.length})
          </h2>
          {reviews.length === 0 ? (
            <p className="text-sm text-slate-400">No review tasks yet. Ask an out-of-scope question in Knowledge Brain to generate one.</p>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {reviews.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSelectedTask(r);
                    setTitle(`Expert Guidance: ${r.question.slice(0, 60)}`);
                    setExpertAnswer(r.expert_answer ?? "");
                  }}
                  className={`w-full text-left rounded-xl border p-3.5 transition ${
                    selectedTask?.id === r.id
                      ? "border-violet-500 bg-violet-500/10"
                      : "border-slate-800 bg-navy-950/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={r.status === "pending" ? "amber" : "emerald"}>{r.status}</Badge>
                    <span className="text-xs text-slate-500">{new Date(r.created_at).toLocaleString()}</span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-white">{r.question}</p>
                  <p className="mt-1 text-xs text-slate-400">{r.reason}</p>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            Submit Expert Answer to Knowledge Brain
          </h2>
          {selectedTask ? (
            <form onSubmit={handleResolve} className="space-y-3">
              <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-xs text-slate-300">
                <span className="font-semibold text-amber-300">Question:</span> {selectedTask.question}
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Knowledge Article Title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Category</label>
                  <input
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Expert Name</label>
                  <input
                    required
                    value={expertName}
                    onChange={(e) => setExpertName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Verified Answer (will be embedded &amp; indexed)</label>
                <textarea
                  required
                  rows={5}
                  value={expertAnswer}
                  onChange={(e) => setExpertAnswer(e.target.value)}
                  placeholder="Provide the authoritative answer to publish into Knowledge Brain..."
                  className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <Button type="submit" disabled={submitting || selectedTask.status === "resolved"}>
                {submitting ? "Indexing..." : selectedTask.status === "resolved" ? "Already Indexed" : "Approve & Index Answer"}
              </Button>
            </form>
          ) : (
            <p className="text-sm text-slate-400">Select a pending review task on the left to answer and index it.</p>
          )}
        </Card>
      </div>

      {/* Flagged Inbox Emails */}
      <Card>
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
          <ShieldAlert className="h-4 w-4 text-rose-400" />
          Emails Requiring Human Escalation ({flaggedEmails.length})
        </h2>
        {flaggedEmails.length === 0 ? (
          <p className="text-sm text-slate-400">No escalated emails right now.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {flaggedEmails.map((em) => (
              <div key={em.id} className="rounded-xl border border-rose-500/20 bg-navy-950/70 p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{em.subject}</span>
                  <Badge tone={em.is_malicious ? "rose" : "amber"}>
                    {em.is_malicious ? "Security Guard" : em.category}
                  </Badge>
                </div>
                <div className="text-slate-400">{em.sender_name} ({em.sender_email})</div>
                <div className="text-amber-300">{em.review_reason}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
