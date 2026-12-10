import type { InboxConfig } from "../config.js";

export interface KnowledgeCitation {
  article_id: string;
  title: string;
  url: string;
  category: string;
  heading: string;
  score: number;
  snippet: string;
}

export interface KnowledgeQueryResult {
  answer: string;
  citations: KnowledgeCitation[];
  confidence: number;
  insufficient_evidence: boolean;
  review_task_id: string | null;
  model_used: string;
  simulated: boolean;
}

export class KnowledgeBrainClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(config: InboxConfig) {
    this.baseUrl = config.knowledgeBrainUrl;
    this.apiKey = config.internalApiKey;
  }

  async query(question: string, topK = 4, sessionId = "inbox-agent"): Promise<KnowledgeQueryResult> {
    try {
      const response = await fetch(`${this.baseUrl}/api/v1/knowledge/query`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": this.apiKey,
        },
        body: JSON.stringify({
          query: question,
          top_k: topK,
          session_id: sessionId,
          include_images: false,
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Knowledge Brain HTTP ${response.status}: ${text}`);
      }

      return (await response.json()) as KnowledgeQueryResult;
    } catch (err) {
      return {
        answer: `Knowledge Brain unavailable (${(err as Error).message}). Escalate to human review.`,
        citations: [],
        confidence: 0,
        insufficient_evidence: true,
        review_task_id: null,
        model_used: "knowledge-client-fallback",
        simulated: true,
      };
    }
  }
}
