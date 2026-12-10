import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BookOpen, CheckCircle, Clock, FileText, Inbox, ShieldCheck, Sparkles } from "lucide-react";
import { api } from "../services/api";
import type { AutomationPolicy, KnowledgeStatus } from "../types";
import { Badge, Card, ErrorBanner, LoadingState } from "../components/ui";

interface InboxStats {
  total_emails: number;
  waiting_approval: number;
  sent_count: number;
  malicious_flagged: number;
  by_category: Record<string, number>;
  eligible_categories: string[];
  active_prompt_version: string;
  feedback_count: number;
}

interface MeetingStats {
  projects: number;
  versions_generated: number;
  approved_proposals: number;
}

export function DashboardPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kb, setKb] = useState<KnowledgeStatus | null>(null);
  const [inbox, setInbox] = useState<InboxStats | null>(null);
  const [meeting, setMeeting] = useState<MeetingStats | null>(null);
  const [policies, setPolicies] = useState<AutomationPolicy[]>([]);
  const [logs, setLogs] = useState<Array<{ id: string; actor: string; action: string; details: string; created_at: string }>>([]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [kbRes, inbRes, mtgRes, polRes, logRes] = await Promise.all([
          api.kbStatus() as Promise<KnowledgeStatus>,
          api.inboxStats() as Promise<InboxStats>,
          api.meetingStats() as Promise<MeetingStats>,
          api.inboxAutomation() as Promise<{ policies: AutomationPolicy[] }>,
          api.inboxAuditLogs() as Promise<{ logs: Array<{ id: string; actor: string; action: string; details: string; created_at: string }> }>,
        ]);
        setKb(kbRes);
        setInbox(inbRes);
        setMeeting(mtgRes);
        setPolicies(polRes.policies);
        setLogs(logRes.logs.slice(0, 8));
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) return <LoadingState label="Loading system telemetry..." />;
  if (error) return <ErrorBanner message={error} />;

  const categoryChartData = Object.entries(inbox?.by_category ?? {}).map(([name, count]) => ({
    name: name.replace(" requests", "").replace(" questions", ""),
    count,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Executive Operations Overview</h1>
          <p className="text-sm text-slate-400">
            Real-time telemetry across Knowledge Brain, Inbox Agent, and Meeting Intelligence.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="purple">Prompt {inbox?.active_prompt_version ?? "v1.0"}</Badge>
          <Badge tone={kb?.last_sync?.status === "completed" ? "emerald" : "amber"}>
            Sync: {kb?.last_sync?.status ?? "Ready"}
          </Badge>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Knowledge Articles Indexed</span>
            <BookOpen className="h-4 w-4 text-blue-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-white">{kb?.active_articles ?? 0}</div>
          <div className="mt-1 text-xs text-slate-400">
            {kb?.active_chunks ?? 0} semantic chunks • {kb?.pending_reviews ?? 0} pending reviews
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Processed Emails</span>
            <Inbox className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-white">{inbox?.total_emails ?? 0}</div>
          <div className="mt-1 text-xs text-amber-300">
            {inbox?.waiting_approval ?? 0} waiting approval • {inbox?.sent_count ?? 0} sent
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Meetings & Proposals</span>
            <FileText className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-white">{meeting?.projects ?? 0}</div>
          <div className="mt-1 text-xs text-slate-400">
            {meeting?.versions_generated ?? 0} SOW versions • {meeting?.approved_proposals ?? 0} approved
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Automation & Safety</span>
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-white">
            {inbox?.eligible_categories.length ?? 0} / {policies.length}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Eligible categories (20-streak) • {inbox?.malicious_flagged ?? 0} threats blocked
          </div>
        </Card>
      </div>

      {/* Charts + Automation Progress */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Inbox Volume by Category</h2>
            <Badge tone="blue">{inbox?.feedback_count ?? 0} human reviews recorded</Badge>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12 }}
                />
                <Bar dataKey="count" fill="#7c3aed" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <h2 className="mb-4 text-base font-semibold text-white">Auto-Send Eligibility (20-Streak)</h2>
          <div className="space-y-3">
            {policies.map((p) => {
              const pct = Math.min(100, Math.round((p.consecutive_unchanged / p.threshold) * 100));
              return (
                <div key={p.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 truncate max-w-[160px]">{p.category}</span>
                    <span className="text-slate-400">
                      {p.safety_locked ? "Locked" : `${p.consecutive_unchanged}/${p.threshold}`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-800">
                    <div
                      className={`h-1.5 rounded-full ${
                        p.safety_locked ? "bg-rose-500/70" : p.eligible ? "bg-emerald-400" : "bg-violet-500"
                      }`}
                      style={{ width: `${p.safety_locked ? 100 : pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Recent Activity + Sync Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
            <Clock className="h-4 w-4 text-blue-400" /> Recent Audit Activity
          </h2>
          {logs.length === 0 ? (
            <p className="text-sm text-slate-400">No audit events recorded yet. Process an email or draft to see live events.</p>
          ) : (
            <div className="space-y-2.5">
              {logs.map((l) => (
                <div key={l.id} className="rounded-xl border border-slate-800/80 bg-navy-950/60 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-violet-300">{l.action}</span>
                    <span className="text-slate-500">{new Date(l.created_at).toLocaleTimeString()}</span>
                  </div>
                  <p className="mt-1 text-slate-300">{l.details}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
            <Sparkles className="h-4 w-4 text-violet-400" /> Knowledge Brain Synchronization Status
          </h2>
          <div className="space-y-3 text-sm text-slate-300">
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Database Engine</span>
              <span>{kb?.database_dialect ?? "sqlite"}</span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Primary Model</span>
              <span className="font-mono text-xs text-blue-300">{kb?.primary_model}</span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Daily Sync Schedule</span>
              <span>{kb?.scheduler_enabled ? kb.scheduler_cron : "Disabled"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Last Sync Result</span>
              <span className="flex items-center gap-1 text-emerald-300">
                <CheckCircle className="h-3.5 w-3.5" />
                {kb?.last_sync ? `+${kb.last_sync.added} / ~${kb.last_sync.updated} / -${kb.last_sync.deleted}` : "Seeded"}
              </span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
