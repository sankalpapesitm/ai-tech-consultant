import { useEffect, useState } from "react";
import { Database, KeyRound, Mail, Settings as SettingsIcon, ShieldCheck } from "lucide-react";
import { api } from "../services/api";
import type { KnowledgeStatus } from "../types";
import { Badge, Card, ErrorBanner, LoadingState } from "../components/ui";

export function SettingsPage() {
  const [kb, setKb] = useState<KnowledgeStatus | null>(null);
  const [meetingStats, setMeetingStats] = useState<{
    ai_mode: string;
    rates: { engineering: number; architecture: number; qa: number; pm: number };
  } | null>(null);
  const [inboxStats, setInboxStats] = useState<{ ai_mode: string; active_prompt_version: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [k, m, i] = await Promise.all([
          api.kbStatus() as Promise<KnowledgeStatus>,
          api.meetingStats() as Promise<{ ai_mode: string; rates: { engineering: number; architecture: number; qa: number; pm: number } }>,
          api.inboxStats() as Promise<{ ai_mode: string; active_prompt_version: string }>,
        ]);
        setKb(k);
        setMeetingStats(m);
        setInboxStats(i);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) return <LoadingState label="Loading system configuration..." />;
  if (error) return <ErrorBanner message={error} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">System Configuration &amp; Governance</h1>
        <p className="text-sm text-slate-400">
          Environment-backed model, database, crawler, email provider, and rate settings. Secrets are never exposed to the browser.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <KeyRound className="h-4 w-4 text-violet-400" /> AI Model &amp; Credentials Status
          </h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Active AI Mode</span>
              <Badge tone={kb?.ai_mode === "live" ? "emerald" : "amber"}>{kb?.ai_mode ?? "mock"}</Badge>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Primary Claude Model</span>
              <span className="font-mono text-xs text-blue-300">{kb?.primary_model}</span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Secondary Comparison Model</span>
              <span className="font-mono text-xs text-slate-300">{kb?.secondary_model}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">ANTHROPIC_API_KEY Status</span>
              <Badge tone={kb?.ai_mode === "live" ? "emerald" : "slate"}>
                {kb?.ai_mode === "live" ? "Configured (Masked)" : "Not Set — Mock Active"}
              </Badge>
            </div>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Database className="h-4 w-4 text-blue-400" /> Database &amp; Knowledge Scheduling
          </h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Database Dialect</span>
              <Badge tone="emerald">{kb?.database_dialect ?? "postgresql"} (connected)</Badge>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Sitemap Source</span>
              <span className="text-xs text-slate-300 truncate max-w-[240px]">
                support.brilliantdirectories.com/support/sitemap.xml
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Daily Sync Schedule</span>
              <span className="text-slate-200">{kb?.scheduler_enabled ? kb.scheduler_cron : "Disabled"}</span>
            </div>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Mail className="h-4 w-4 text-emerald-400" /> Inbox Agent &amp; Safety Thresholds
          </h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Active Prompt Version</span>
              <Badge tone="purple">{inboxStats?.active_prompt_version ?? "v1.0"}</Badge>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Auto-Send Eligibility Threshold</span>
              <span className="text-slate-200">20 consecutive unchanged approvals</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Sensitive Category Lock</span>
              <Badge tone="rose">Refunds &amp; Complaints Always Require Human Approval</Badge>
            </div>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <SettingsIcon className="h-4 w-4 text-amber-400" /> Meeting Intelligence Hourly Rates
          </h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Solutions Architecture</span>
              <span>${meetingStats?.rates.architecture ?? 185}/hr</span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">Software Engineering</span>
              <span>${meetingStats?.rates.engineering ?? 150}/hr</span>
            </div>
            <div className="flex justify-between border-b border-slate-800 pb-2">
              <span className="text-slate-400">QA &amp; Regression Testing</span>
              <span>${meetingStats?.rates.qa ?? 120}/hr</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Project Management / Cutover</span>
              <span>${meetingStats?.rates.pm ?? 135}/hr</span>
            </div>
          </div>
        </Card>
      </div>

      <Card className="flex items-center gap-3 text-xs text-slate-400">
        <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0" />
        <span>
          To switch from Mock Mode to Live Claude Mode or configure SMTP credentials, set <code>AI_MODE=live</code> and{" "}
          <code>ANTHROPIC_API_KEY</code> in your server <code>.env</code> file and restart Docker Compose.
        </span>
      </Card>
    </div>
  );
}
