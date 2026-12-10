import { useEffect, useState, type FormEvent } from "react";
import {
  BookOpen,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Send,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { api } from "../services/api";
import type { ArticleSummary, KnowledgeQueryResponse, KnowledgeStatus } from "../types";
import { Badge, Button, Card, ErrorBanner, LoadingState, ToastBanner } from "../components/ui";

interface ChatTurn {
  question: string;
  response: KnowledgeQueryResponse;
}

export function KnowledgeBrainPage() {
  const [status, setStatus] = useState<KnowledgeStatus | null>(null);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [syncHistory, setSyncHistory] = useState<Array<{ id: string; mode: string; status: string; added: number; updated: number; deleted: number; notes: string; started_at: string }>>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [query, setQuery] = useState("");
  const [chat, setChat] = useState<ChatTurn[]>([]);
  const [asking, setAsking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [st, artRes, histRes] = await Promise.all([
        api.kbStatus() as Promise<KnowledgeStatus>,
        api.kbArticles(search, categoryFilter) as Promise<{ articles: ArticleSummary[] }>,
        api.kbSyncHistory() as Promise<{ syncs: Array<{ id: string; mode: string; status: string; added: number; updated: number; deleted: number; notes: string; started_at: string }> }>,
      ]);
      setStatus(st);
      setArticles(artRes.articles);
      setSyncHistory(histRes.syncs);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [categoryFilter]);

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setAsking(true);
    setError(null);
    try {
      const res = (await api.kbQuery({ query: query.trim(), session_id: "ui-session", top_k: 4 })) as KnowledgeQueryResponse;
      setChat((prev) => [...prev, { question: query.trim(), response: res }]);
      setQuery("");
      if (res.insufficient_evidence) {
        setToast("Insufficient evidence detected — a Human Knowledge Review task was created.");
      }
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAsking(false);
    }
  };

  const handleSync = async (mode: "seed" | "live_sitemap") => {
    setSyncing(true);
    setError(null);
    try {
      const res = (await api.kbSync(mode, 25)) as { status: string; added: number; updated: number };
      setToast(`Sync (${mode}) finished: ${res.status} (+${res.added}, ~${res.updated})`);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  const handleFeedback = async (q: string, rating: "helpful" | "unhelpful") => {
    try {
      await api.kbFeedback({ query: q, rating, session_id: "ui-session" });
      setToast(`Feedback recorded: ${rating}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const categories = Array.from(new Set(articles.map((a) => a.category)));

  return (
    <div className="space-y-6">
      {toast && <ToastBanner message={toast} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Knowledge Brain (RAG + Multimodal Docs)</h1>
          <p className="text-sm text-slate-400">
            Grounded Q&amp;A over Brilliant Directories documentation, screenshot descriptions, and expert answers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={syncing} onClick={() => handleSync("seed")}>
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            Refresh Seed Index
          </Button>
          <Button disabled={syncing} onClick={() => handleSync("live_sitemap")}>
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            Crawl Live Sitemap
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {/* Chat & Citations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 flex flex-col justify-between min-h-[460px]">
          <div className="space-y-4 overflow-y-auto max-h-[520px] pr-1">
            {chat.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
                <p className="font-medium text-slate-200">Ask a Brilliant Directories product question</p>
                <p className="mt-1">Try: &ldquo;How do I connect a custom domain and enable Auto-SSL?&rdquo; or test an unknown question to trigger the Human Review Queue.</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {[
                    "How do I enable Auto-SSL on a custom domain?",
                    "How do Stripe webhooks work for renewals?",
                    "What is our proprietary quantum flux pricing tier?",
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => setQuery(sample)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:border-violet-500"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              chat.map((turn, idx) => (
                <div key={idx} className="space-y-3 border-b border-slate-800 pb-4 last:border-none">
                  <div className="rounded-xl bg-violet-600/15 border border-violet-500/25 px-4 py-2.5 text-sm text-white">
                    <span className="font-semibold text-violet-300">You:</span> {turn.question}
                  </div>
                  <div className="rounded-xl bg-navy-950/80 border border-slate-800 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge tone={turn.response.insufficient_evidence ? "amber" : "emerald"}>
                          Confidence {(turn.response.confidence * 100).toFixed(0)}%
                        </Badge>
                        <Badge tone={turn.response.simulated ? "amber" : "blue"}>
                          {turn.response.model_used}
                        </Badge>
                        <span className="text-xs text-slate-500">{turn.response.latency_ms} ms</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleFeedback(turn.question, "helpful")}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-emerald-300"
                          title="Helpful"
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleFeedback(turn.question, "unhelpful")}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                          title="Unhelpful"
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{turn.response.answer}</p>

                    {turn.response.review_task_id && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                        Review Task Created: <code>{turn.response.review_task_id}</code> — open the Human Review Queue to submit an expert answer.
                      </div>
                    )}

                    {turn.response.citations.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Grounded Source Citations
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {turn.response.citations.map((c, cIdx) => (
                            <div key={cIdx} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 text-xs">
                              <a
                                href={c.url}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center gap-1 font-medium text-blue-300 hover:underline"
                              >
                                <span className="truncate">{c.title}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                              <div className="mt-1 text-[11px] text-slate-400">
                                {c.category} • Match {(c.score * 100).toFixed(0)}%
                              </div>
                              {c.images && c.images.length > 0 && (
                                <div className="mt-1.5 flex items-start gap-1 text-[11px] text-violet-300">
                                  <ImageIcon className="h-3 w-3 mt-0.5 shrink-0" />
                                  <span className="line-clamp-2">{c.images[0]?.description}</span>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAsk} className="mt-4 flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask a product or technical documentation question..."
              className="flex-1 rounded-xl border border-slate-700 bg-navy-950 px-4 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
            <Button type="submit" disabled={asking || !query.trim()}>
              <Send className="h-4 w-4" />
              {asking ? "Searching..." : "Ask"}
            </Button>
          </form>
        </Card>

        {/* Sync History & Metrics */}
        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-white">Index &amp; Sync Telemetry</h2>
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl bg-navy-950/70 p-3 border border-slate-800">
              <div className="text-xl font-bold text-white">{status?.active_articles ?? 0}</div>
              <div className="text-xs text-slate-400">Active Articles</div>
            </div>
            <div className="rounded-xl bg-navy-950/70 p-3 border border-slate-800">
              <div className="text-xl font-bold text-white">{status?.active_chunks ?? 0}</div>
              <div className="text-xs text-slate-400">Vector Chunks</div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recent Synchronizations
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {syncHistory.map((s) => (
                <div key={s.id} className="rounded-xl border border-slate-800 bg-navy-950/60 p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <Badge tone={s.status === "completed" ? "emerald" : s.status === "failed" ? "rose" : "amber"}>
                      {s.mode} • {s.status}
                    </Badge>
                    <span className="text-slate-500">{new Date(s.started_at).toLocaleDateString()}</span>
                  </div>
                  <div className="mt-1 text-slate-300">
                    +{s.added} added, ~{s.updated} updated, -{s.deleted} deleted
                  </div>
                  {s.notes && <div className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">{s.notes}</div>}
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      {/* Indexed Articles Table */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <BookOpen className="h-4 w-4 text-blue-400" /> Indexed Articles ({articles.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadData()}
                placeholder="Search articles..."
                className="rounded-xl border border-slate-700 bg-navy-950 pl-9 pr-3 py-1.5 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-1.5 text-sm text-slate-200"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <Button variant="secondary" onClick={loadData}>
              Filter
            </Button>
          </div>
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4">Title</th>
                  <th className="py-2.5 pr-4">Category</th>
                  <th className="py-2.5 pr-4">Source</th>
                  <th className="py-2.5 pr-4">Chunks / Images</th>
                  <th className="py-2.5">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {articles.map((art) => (
                  <tr key={art.id} className="hover:bg-slate-800/30">
                    <td className="py-3 pr-4 font-medium text-slate-100">{art.title}</td>
                    <td className="py-3 pr-4">
                      <Badge tone="purple">{art.category}</Badge>
                    </td>
                    <td className="py-3 pr-4">
                      <Badge tone={art.source_type === "expert" ? "emerald" : "slate"}>{art.source_type}</Badge>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-400">
                      {art.chunk_count} chunks • {art.image_count} imgs
                    </td>
                    <td className="py-3">
                      <a
                        href={art.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
