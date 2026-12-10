export class KnowledgeBrainClient {
    baseUrl;
    apiKey;
    constructor(config) {
        this.baseUrl = config.knowledgeBrainUrl;
        this.apiKey = config.internalApiKey;
    }
    async query(question, topK = 4, sessionId = "inbox-agent") {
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
            return (await response.json());
        }
        catch (err) {
            return {
                answer: `Knowledge Brain unavailable (${err.message}). Escalate to human review.`,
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
