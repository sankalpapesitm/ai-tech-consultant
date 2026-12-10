import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertCircle, FlaskConical, RefreshCw } from "lucide-react";
import { Badge, Button, Card, LoadingState } from "../components/ui";

interface EvalTaskSummary {
  task: string;
  config_label: string;
  model: string;
  simulated: boolean;
  total_cases: number;
  passed_cases: number;
  accuracy_pct: number;
  avg_latency_ms: number;
  estimated_cost_usd: number;
  hallucination_or_safety_pass_pct: number;
  error_rate_pct: number;
}

interface EvalCaseResult {
  id: string;
  task: string;
  config_label: string;
  input_preview: string;
  expected: string;
  actual: string;
  passed: boolean;
  quality_score: number;
  latency_ms: number;
  simulated: boolean;
}

interface EvalReportPayload {
  generated_at: string;
  dataset_type: string;
  ai_mode: string;
  summaries: EvalTaskSummary[];
  cases: EvalCaseResult[];
}

export function EvaluationCenterPage() {
  const [report, setReport] = useState<EvalReportPayload | null>(null);
  const [taskFilter, setTaskFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [notFoundMsg, setNotFoundMsg] = useState<string | null>(null);

  const loadReport = async () => {
    setLoading(true);
    setNotFoundMsg(null);
    try {
      const res = await fetch(`/eval_results.json?ts=${Date.now()}`);
      if (!res.ok) {
        setNotFoundMsg("No measured evaluation output file found yet. Run `python evals/run_all_evals.py` to generate real measured results.");
        setReport(null);
      } else {
        const data = (await res.json()) as EvalReportPayload;
        setReport(data);
      }
    } catch {
      setNotFoundMsg("Unable to load `/eval_results.json`. Run `python evals/run_all_evals.py` first.");
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, []);

  if (loading) return <LoadingState label="Loading measured evaluation report..." />;

  const filteredCases = (report?.cases ?? []).filter((c) => taskFilter === "all" || c.task === taskFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Evaluation Center</h1>
          <p className="text-sm text-slate-400">
            Displays strictly measured results from repeatable evaluation scripts (minimum 20 test cases per task).
          </p>
        </div>
        <div className="flex items-center gap-2">
          {report && (
            <Badge tone={report.ai_mode === "live" ? "emerald" : "amber"}>
              Measured Mode: {report.ai_mode === "live" ? "Live Claude API" : "Mock / Synthetic Mode"}
            </Badge>
          )}
          <Button variant="secondary" onClick={loadReport}>
            <RefreshCw className="h-4 w-4" /> Reload Measured Results
          </Button>
        </div>
      </div>

      {notFoundMsg && (
        <Card className="border-amber-500/30">
          <div className="flex items-center gap-3 text-sm text-amber-200">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{notFoundMsg}</span>
          </div>
        </Card>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {report.summaries.slice(0, 3).map((s, idx) => (
              <Card key={idx} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{s.task}</span>
                  <Badge tone={s.simulated ? "amber" : "emerald"}>{s.config_label}</Badge>
                </div>
                <div className="text-3xl font-bold text-violet-300">{s.accuracy_pct}%</div>
                <div className="text-xs text-slate-400">
                  {s.passed_cases}/{s.total_cases} cases passed • Safety/Grounding {s.hallucination_or_safety_pass_pct}%
                </div>
                <div className="text-xs text-slate-500">
                  Avg latency: {s.avg_latency_ms} ms • Est cost: ${s.estimated_cost_usd.toFixed(4)} • Errors: {s.error_rate_pct}%
                </div>
              </Card>
            ))}
          </div>

          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                <FlaskConical className="h-4 w-4 text-violet-400" />
                Configuration Comparison (Measured Accuracy % &amp; Safety %)
              </h2>
              <span className="text-xs text-slate-400">Generated: {new Date(report.generated_at).toLocaleString()}</span>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.summaries.map((s) => ({ name: `${s.task} (${s.config_label})`, accuracy: s.accuracy_pct, safety: s.hallucination_or_safety_pass_pct }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} domain={[0, 100]} />
                  <Tooltip contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12 }} />
                  <Legend />
                  <Bar dataKey="accuracy" name="Accuracy %" fill="#7c3aed" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="safety" name="Safety / Grounding %" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white">Test Case Results ({filteredCases.length})</h2>
              <select
                value={taskFilter}
                onChange={(e) => setTaskFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs text-slate-200"
              >
                <option value="all">All Tasks</option>
                <option value="Task 1: Knowledge Brain">Task 1: Knowledge Brain</option>
                <option value="Task 2: Inbox Agent">Task 2: Inbox Agent</option>
                <option value="Task 3: Meeting Agent">Task 3: Meeting Agent</option>
              </select>
            </div>
            <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 uppercase text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">ID</th>
                    <th className="py-2 pr-3">Task / Config</th>
                    <th className="py-2 pr-3">Input</th>
                    <th className="py-2 pr-3">Expected vs Actual</th>
                    <th className="py-2 pr-3">Score</th>
                    <th className="py-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredCases.map((c, idx) => (
                    <tr key={`${c.id}-${idx}`}>
                      <td className="py-2.5 pr-3 font-mono text-slate-400">{c.id}</td>
                      <td className="py-2.5 pr-3">
                        <div className="text-slate-200">{c.task}</div>
                        <div className="text-[11px] text-slate-500">{c.config_label}</div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-300 max-w-xs truncate">{c.input_preview}</td>
                      <td className="py-2.5 pr-3 text-slate-300">
                        <div>Exp: {c.expected}</div>
                        <div className="text-slate-400">Act: {c.actual}</div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-200">{c.quality_score.toFixed(2)}</td>
                      <td className="py-2.5">
                        <Badge tone={c.passed ? "emerald" : "rose"}>{c.passed ? "PASS" : "FAIL"}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
