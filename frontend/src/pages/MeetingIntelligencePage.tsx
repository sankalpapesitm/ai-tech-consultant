import { useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Download,
  FilePlus2,
  GitCompare,
  Layers,
  Upload,
} from "lucide-react";
import { api } from "../services/api";
import type { MeetingProjectDetail, MeetingProjectSummary } from "../types";
import { Badge, Button, Card, ErrorBanner, LoadingState, ToastBanner } from "../components/ui";

export function MeetingIntelligencePage() {
  const [projects, setProjects] = useState<MeetingProjectSummary[]>([]);
  const [selected, setSelected] = useState<MeetingProjectDetail | null>(null);
  const [activeVersionIdx, setActiveVersionIdx] = useState(0);
  const [samples, setSamples] = useState<Array<{ filename: string; content: string }>>([]);

  // New project form
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState("");
  const [clientName, setClientName] = useState("");
  const [budgetCap, setBudgetCap] = useState("");
  const [context, setContext] = useState("");
  const [transcript, setTranscript] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Follow-up form
  const [showFollowup, setShowFollowup] = useState(false);
  const [followupText, setFollowupText] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadProjects = async (selectId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, sampRes] = await Promise.all([
        api.meetingProjects() as Promise<{ projects: MeetingProjectSummary[] }>,
        api.meetingSamples() as Promise<{ samples: Array<{ filename: string; content: string }> }>,
      ]);
      setProjects(projRes.projects);
      setSamples(sampRes.samples);
      const targetId = selectId ?? selected?.id ?? projRes.projects[0]?.id;
      if (targetId) {
        const detail = (await api.meetingProjectDetail(targetId)) as MeetingProjectDetail;
        setSelected(detail);
        setActiveVersionIdx(Math.max(0, detail.versions.length - 1));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleSelectProject = async (id: string) => {
    setBusy(true);
    try {
      const detail = (await api.meetingProjectDetail(id)) as MeetingProjectDetail;
      setSelected(detail);
      setActiveVersionIdx(Math.max(0, detail.versions.length - 1));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let createdId = "";
      if (uploadFile) {
        const fd = new FormData();
        fd.append("name", name);
        fd.append("client_name", clientName);
        fd.append("context", context);
        if (budgetCap) fd.append("budget_cap", budgetCap);
        fd.append("file", uploadFile);
        const res = (await api.meetingUploadProject(fd)) as { project_id: string };
        createdId = res.project_id;
      } else {
        const res = (await api.meetingCreateProject({
          name,
          client_name: clientName,
          context,
          budget_cap: budgetCap ? Number(budgetCap) : null,
          transcript_text: transcript,
        })) as { project_id: string };
        createdId = res.project_id;
      }
      setShowNew(false);
      setName("");
      setClientName("");
      setBudgetCap("");
      setContext("");
      setTranscript("");
      setUploadFile(null);
      setToast("6-agent pipeline completed and generated Scope of Work v1.0!");
      await loadProjects(createdId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleFollowup = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !followupText.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.meetingFollowup(selected.id, followupText);
      setShowFollowup(false);
      setFollowupText("");
      setToast("Follow-up processed! New version created with Scope Change Report.");
      await loadProjects(selected.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (status: "approved" | "rejected") => {
    if (!selected || !currentVersion) return;
    setBusy(true);
    try {
      await api.meetingApproveVersion(selected.id, currentVersion.id, status, "Reviewed in Meeting Intelligence console");
      setToast(`Proposal ${currentVersion.label} marked as ${status}.`);
      await loadProjects(selected.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const currentVersion = selected?.versions[activeVersionIdx] ?? null;
  const deliv = (currentVersion?.deliverables ?? {}) as Record<string, any>;
  const changeReport = (currentVersion?.change_report ?? null) as Record<string, any> | null;
  const tasks = (deliv.task_breakdown ?? []) as Array<Record<string, any>>;
  const cost = (deliv.cost_estimate ?? {}) as Record<string, any>;
  const hours = (deliv.developer_hour_estimates ?? {}) as Record<string, any>;

  if (loading) return <LoadingState label="Loading meeting projects..." />;

  return (
    <div className="space-y-6">
      {toast && <ToastBanner message={toast} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Meeting Intelligence (6-Agent SOW Engine)</h1>
          <p className="text-sm text-slate-400">
            Converts client transcripts into 18-section Scopes of Work, estimates, and follow-up scope change reports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selected && (
            <Button variant="secondary" onClick={() => setShowFollowup((v) => !v)}>
              <GitCompare className="h-4 w-4" /> Process Follow-Up Meeting
            </Button>
          )}
          <Button onClick={() => setShowNew((v) => !v)}>
            <FilePlus2 className="h-4 w-4" /> New Project / Transcript
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {showNew && (
        <Card className="border-violet-500/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Process Meeting Transcript (TXT, MD, PDF, or Paste)</h2>
            <div className="flex flex-wrap gap-2">
              {samples
                .filter((s) => !s.filename.includes("followup"))
                .map((s) => (
                  <button
                    key={s.filename}
                    type="button"
                    onClick={() => {
                      setName(s.filename.replace(/\.(txt|md)$/, "").replace(/_/g, " "));
                      setClientName("Sample Client");
                      setTranscript(s.content);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-blue-300 hover:border-violet-500"
                  >
                    Load {s.filename}
                  </button>
                ))}
            </div>
          </div>
          <form onSubmit={handleCreateProject} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                placeholder="Project Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
              />
              <input
                required
                placeholder="Client Organization"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
              />
              <input
                type="number"
                placeholder="Budget Cap USD (optional)"
                value={budgetCap}
                onChange={(e) => setBudgetCap(e.target.value)}
                className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <input
              placeholder="Project Context (optional)"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
            />
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <Upload className="h-4 w-4 text-violet-400" />
              <input
                type="file"
                accept=".txt,.md,.pdf"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              />
              <span>or paste transcript below:</span>
            </div>
            <textarea
              rows={6}
              required={!uploadFile}
              placeholder="Paste meeting transcript here..."
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowNew(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Running 6-Agent Pipeline..." : "Run 6-Agent Pipeline"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {showFollowup && selected && (
        <Card className="border-blue-500/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">
              Upload / Paste Follow-Up Meeting for &ldquo;{selected.name}&rdquo;
            </h2>
            {samples
              .filter((s) => s.filename.includes("followup"))
              .map((s) => (
                <button
                  key={s.filename}
                  type="button"
                  onClick={() => setFollowupText(s.content)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-blue-300 hover:border-blue-500"
                >
                  Load {s.filename}
                </button>
              ))}
          </div>
          <form onSubmit={handleFollowup} className="space-y-3">
            <textarea
              required
              rows={5}
              value={followupText}
              onChange={(e) => setFollowupText(e.target.value)}
              placeholder="Paste follow-up meeting transcript to detect added, changed, or removed requirements..."
              className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowFollowup(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Comparing Scope..." : "Generate New Version & Scope Diff"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Project & Version Selector */}
        <Card className="lg:col-span-4 space-y-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Layers className="h-4 w-4 text-violet-400" /> Client Projects ({projects.length})
          </h2>
          <div className="space-y-2">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectProject(p.id)}
                className={`w-full text-left rounded-xl border p-3 transition ${
                  selected?.id === p.id
                    ? "border-violet-500 bg-violet-500/10"
                    : "border-slate-800 bg-navy-950/60 hover:border-slate-700"
                }`}
              >
                <div className="font-semibold text-sm text-white">{p.name}</div>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                  <span>{p.client_name}</span>
                  <Badge tone="blue">{p.versions.length} version(s)</Badge>
                </div>
              </button>
            ))}
          </div>

          {selected && (
            <div className="border-t border-slate-800 pt-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Version History</div>
              <div className="flex flex-wrap gap-2">
                {selected.versions.map((v, idx) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setActiveVersionIdx(idx)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium ${
                      activeVersionIdx === idx
                        ? "border-violet-500 bg-violet-500/20 text-white"
                        : "border-slate-700 bg-slate-900 text-slate-300"
                    }`}
                  >
                    {v.label} ({v.meeting_type})
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* Agent Pipeline & Deliverables */}
        <div className="lg:col-span-8 space-y-6">
          {selected && currentVersion ? (
            <>
              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-white">
                      {selected.name} — {currentVersion.label}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      <Badge tone={currentVersion.approval_status === "approved" ? "emerald" : "amber"}>
                        {currentVersion.approval_status}
                      </Badge>
                      <Badge tone={currentVersion.simulated ? "amber" : "blue"}>
                        {currentVersion.model_used}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      onClick={() =>
                        api.meetingDownloadExport(
                          selected.id,
                          currentVersion.id,
                          "pdf",
                          `${selected.name}-${currentVersion.label}.pdf`
                        )
                      }
                    >
                      <Download className="h-4 w-4" /> Export PDF
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        api.meetingDownloadExport(
                          selected.id,
                          currentVersion.id,
                          "docx",
                          `${selected.name}-${currentVersion.label}.docx`
                        )
                      }
                    >
                      <Download className="h-4 w-4" /> Export DOCX
                    </Button>
                    <Button
                      disabled={busy || currentVersion.approval_status === "approved"}
                      onClick={() => handleApprove("approved")}
                    >
                      <CheckCircle2 className="h-4 w-4" /> Approve Proposal
                    </Button>
                  </div>
                </div>

                {/* 6-Agent Workflow Visualization */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {currentVersion.agent_trace.map((step, i) => (
                    <div key={i} className="rounded-xl border border-slate-800 bg-navy-950/75 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-violet-300">{step.agent_name}</span>
                        <span className="text-slate-500">{step.duration_ms} ms</span>
                      </div>
                      <p className="mt-1 text-slate-300 line-clamp-2">{step.summary}</p>
                    </div>
                  ))}
                </div>
              </Card>

              {/* Follow-up Change Report */}
              {changeReport && (
                <Card className="border-amber-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-amber-200">
                      Follow-Up Scope Change Report ({changeReport.previous_version} → {changeReport.new_version})
                    </h3>
                    <Badge tone={changeReport.scope_creep_detected ? "rose" : "emerald"}>
                      {changeReport.scope_creep_detected ? "Scope Creep Detected" : "Within Baseline"}
                    </Badge>
                  </div>
                  <p className="text-sm text-slate-200">{changeReport.summary}</p>
                  <p className="text-xs text-amber-300">{changeReport.timeline_impact}</p>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3">
                      <div className="font-semibold text-emerald-300 mb-1">Newly Requested</div>
                      {(changeReport.newly_requested_requirements ?? []).map((r: string) => (
                        <div key={r}>+ {r}</div>
                      ))}
                    </div>
                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 p-3">
                      <div className="font-semibold text-rose-300 mb-1">Removed</div>
                      {(changeReport.removed_requirements ?? []).map((r: string) => (
                        <div key={r}>- {r}</div>
                      ))}
                    </div>
                    <div className="rounded-xl bg-slate-800/60 border border-slate-700 p-3">
                      <div className="font-semibold text-slate-300 mb-1">Unchanged</div>
                      {(changeReport.unchanged_requirements ?? []).map((r: string) => (
                        <div key={r}>• {r}</div>
                      ))}
                    </div>
                  </div>
                </Card>
              )}

              {/* Executive Summary & Estimates */}
              <Card className="space-y-4">
                <h3 className="text-base font-semibold text-white">Executive Summary &amp; Cost</h3>
                <p className="text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">{deliv.executive_summary}</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-center">
                  <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
                    <div className="text-lg font-bold text-white">
                      {hours.total_hours_expected ?? 0} hrs
                    </div>
                    <div className="text-xs text-slate-400">
                      Range: {hours.total_hours_min ?? 0}–{hours.total_hours_max ?? 0} hrs
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
                    <div className="text-lg font-bold text-emerald-300">
                      ${Number(cost.total_cost_expected ?? 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-slate-400">
                      Range: ${Number(cost.total_cost_min ?? 0).toLocaleString()}–${Number(cost.total_cost_max ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
                    <div className="text-lg font-bold text-blue-300">
                      {cost.over_budget ? "Over Budget Cap" : "Within Cap / Open"}
                    </div>
                    <div className="text-xs text-slate-400">
                      Cap: {cost.budget_cap ? `$${Number(cost.budget_cap).toLocaleString()}` : "Not Set"}
                    </div>
                  </div>
                </div>

                {/* Task Estimate Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 uppercase text-slate-400">
                      <tr>
                        <th className="py-2 pr-3">ID</th>
                        <th className="py-2 pr-3">Task</th>
                        <th className="py-2 pr-3">Workstream</th>
                        <th className="py-2 pr-3">Hours (Min/Exp/Max)</th>
                        <th className="py-2">Expected Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {tasks.map((t) => (
                        <tr key={t.task_id}>
                          <td className="py-2 pr-3 font-mono text-slate-400">{t.task_id}</td>
                          <td className="py-2 pr-3 text-slate-100">{t.title}</td>
                          <td className="py-2 pr-3">
                            <Badge tone="purple">{t.workstream}</Badge>
                          </td>
                          <td className="py-2 pr-3 text-slate-300">
                            {t.hours_min} / {t.hours_expected} / {t.hours_max}
                          </td>
                          <td className="py-2 font-medium text-emerald-300">
                            ${Number(t.cost_expected ?? 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Native vs Custom + Proposal */}
              <Card className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3.5 space-y-1.5">
                    <div className="font-semibold text-emerald-300">Existing Product Features (Configure First)</div>
                    {(deliv.existing_product_features ?? []).map((f: string, idx: number) => (
                      <div key={idx} className="text-slate-300">• {f}</div>
                    ))}
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3.5 space-y-1.5">
                    <div className="font-semibold text-violet-300">Custom Development Requirements</div>
                    {(deliv.custom_development_requirements ?? []).map((c: string, idx: number) => (
                      <div key={idx} className="text-slate-300">• {c}</div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-sm font-semibold text-white">Client-Ready Proposal Preview</div>
                  <pre className="rounded-xl border border-slate-800 bg-navy-950 p-4 text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                    {deliv.client_proposal}
                  </pre>
                </div>
              </Card>
            </>
          ) : (
            <Card>
              <p className="text-sm text-slate-400">Select or create a project to view generated deliverables.</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
