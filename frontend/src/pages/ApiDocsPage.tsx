import { ExternalLink } from "lucide-react";
import { INBOX_URL, KNOWLEDGE_URL, MEETING_URL } from "../services/api";
import { Badge, Card } from "../components/ui";

export function ApiDocsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">API Documentation &amp; Service Architecture</h1>
        <p className="text-sm text-slate-400">
          Interactive OpenAPI docs and inter-service REST contracts. Tasks 2 and 3 consume Task 1 over HTTP using X-API-Key.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white">Task 1: Knowledge Brain</h2>
            <Badge tone="blue">FastAPI :8001</Badge>
          </div>
          <p className="text-xs text-slate-400">
            RAG query, sitemap sync, article index, expert review queue, and authentication.
          </p>
          <a
            href={`${KNOWLEDGE_URL}/docs`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-violet-300 hover:underline"
          >
            Open Swagger UI <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white">Task 2: Inbox Agent</h2>
            <Badge tone="purple">TypeScript :8002</Badge>
          </div>
          <p className="text-xs text-slate-400">
            Email ingestion, classification, drafting via Knowledge Brain, human feedback, and 20-streak automation.
          </p>
          <div className="text-xs font-mono text-slate-300">{INBOX_URL}/api/v1/inbox/*</div>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white">Task 3: Meeting Agent</h2>
            <Badge tone="emerald">FastAPI :8003</Badge>
          </div>
          <p className="text-xs text-slate-400">
            6-agent transcript pipeline, Knowledge Brain grounding, follow-up diffs, PDF &amp; DOCX exports.
          </p>
          <a
            href={`${MEETING_URL}/docs`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-violet-300 hover:underline"
          >
            Open Swagger UI <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Card>
      </div>
    </div>
  );
}
