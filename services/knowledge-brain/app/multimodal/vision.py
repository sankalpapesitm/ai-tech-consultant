"""Multimodal image processing using Claude Vision or clearly labeled mock inspection."""

import base64
from typing import Dict, Tuple

import httpx

from app.core.config import Settings


ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024


async def describe_article_image(
    image_url: str,
    alt_text: str,
    article_title: str,
    settings: Settings,
    precomputed_description: str = "",
) -> Tuple[str, str, bool]:
    """Return (description, model_used, simulated). Never invents screenshot details."""
    if precomputed_description:
        return precomputed_description, (settings.claude_vision_model if settings.is_live_ai else "mock-vision-seed"), not settings.is_live_ai

    if not settings.is_live_ai:
        label = alt_text or image_url.rsplit("/", 1)[-1]
        return (
            f"[Simulated Vision Description] Associated image for '{article_title}' "
            f"(alt/filename: '{label}'). Live pixel inspection disabled in mock mode; "
            f"refer to the linked article screenshot at {image_url}.",
            "mock-vision",
            True,
        )

    try:
        async with httpx.AsyncClient(timeout=settings.crawl_timeout_seconds) as client:
            resp = await client.get(image_url, headers={"User-Agent": settings.crawl_user_agent})
            resp.raise_for_status()
            ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
            if ctype not in ALLOWED_IMAGE_TYPES or len(resp.content) > MAX_IMAGE_BYTES:
                return (
                    f"Image present at {image_url} (alt: '{alt_text}') skipped for multimodal analysis due to type/size policy.",
                    settings.claude_vision_model,
                    False,
                )
            b64 = base64.b64encode(resp.content).decode("ascii")

        import anthropic

        ai_client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)
        msg = await ai_client.messages.create(
            model=settings.claude_vision_model,
            max_tokens=300,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {"type": "base64", "media_type": ctype, "data": b64},
                        },
                        {
                            "type": "text",
                            "text": (
                                f"Describe only the visible UI elements, menu paths, buttons, and settings shown "
                                f"in this documentation screenshot for '{article_title}'. Do not guess or invent hidden fields."
                            ),
                        },
                    ],
                }
            ],
        )
        text = "".join(block.text for block in msg.content if getattr(block, "type", "") == "text").strip()
        return text or f"Screenshot referenced in '{article_title}' ({alt_text}).", settings.claude_vision_model, False
    except Exception as exc:
        return (
            f"Image at {image_url} (alt: '{alt_text}') could not be analyzed: {exc}",
            settings.claude_vision_model,
            False,
        )
