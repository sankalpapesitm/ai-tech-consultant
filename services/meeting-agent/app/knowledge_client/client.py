"""HTTP client consuming Task 1 Knowledge Brain API."""

from typing import Any, Dict
import httpx

from app.core.config import Settings


class KnowledgeBrainClient:
    def __init__(self, settings: Settings) -> None:
        self.base_url = settings.knowledge_brain_url.rstrip("/")
        self.api_key = settings.internal_api_key

    async def query(self, question: str, top_k: int = 4, session_id: str = "meeting-agent") -> Dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    f"{self.base_url}/api/v1/knowledge/query",
                    headers={"X-API-Key": self.api_key},
                    json={"query": question, "top_k": top_k, "session_id": session_id, "include_images": False},
                )
                resp.raise_for_status()
                return resp.json()
        except Exception as exc:
            return {
                "answer": f"Knowledge Brain unreachable: {exc}",
                "citations": [],
                "confidence": 0.0,
                "insufficient_evidence": True,
                "model_used": "knowledge-client-fallback",
                "simulated": True,
            }
