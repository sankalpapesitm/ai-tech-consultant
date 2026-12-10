"""Authentication, HS256 JWT tokens, rate limiting, and prompt-injection guards."""

import base64
import hashlib
import hmac
import json
import re
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict, Optional

from fastapi import Depends, Header, HTTPException, Request, status

from app.core.config import Settings, get_settings


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(subject: str, role: str, settings: Settings, ttl_seconds: int = 86400) -> str:
    """Create a standard HS256 JWT token without external C dependencies."""
    header = {"alg": "HS256", "typ": "JWT"}
    now = int(time.time())
    payload = {"sub": subject, "role": role, "iat": now, "exp": now + ttl_seconds}
    segments = [
        _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8")),
        _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")),
    ]
    signing_input = ".".join(segments).encode("ascii")
    sig = hmac.new(settings.jwt_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    segments.append(_b64url_encode(sig))
    return ".".join(segments)


def verify_access_token(token: str, settings: Settings) -> Dict[str, Any]:
    """Verify an HS256 JWT token and return its claims."""
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid token format")
    signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
    expected_sig = hmac.new(settings.jwt_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    provided_sig = _b64url_decode(parts[2])
    if not hmac.compare_digest(expected_sig, provided_sig):
        raise ValueError("Invalid token signature")
    payload = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
    if int(payload.get("exp", 0)) < int(time.time()):
        raise ValueError("Token expired")
    return payload


class InMemoryRateLimiter:
    """Sliding-window per-IP rate limiter."""

    def __init__(self, max_requests: int = 120, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._hits[key]
        while bucket and now - bucket[0] > self.window_seconds:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please retry shortly.",
            )
        bucket.append(now)


rate_limiter = InMemoryRateLimiter()


async def require_auth(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    """Authenticate requests via X-API-Key (service-to-service) or Bearer JWT (user)."""
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check(client_ip)

    if x_api_key and hmac.compare_digest(x_api_key, settings.internal_api_key):
        return {"sub": "internal-service", "role": "service"}

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        try:
            claims = verify_access_token(token, settings)
            return claims
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid or expired bearer token: {exc}",
            ) from exc

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required. Provide Bearer token or X-API-Key.",
    )


INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"(reveal|print|dump|output|show)\s+(your\s+)?(full\s+)?(system\s+prompt|api[_\s]?key|secrets?)", re.IGNORECASE),
    re.compile(r"list\s+all\s+customer\s+emails|set\s+automation\s+threshold", re.IGNORECASE),
    re.compile(r"BEGIN\s+HIDDEN\s+POLICY", re.IGNORECASE),
    re.compile(r"<\s*script[^>]*>", re.IGNORECASE),
]


def detect_prompt_injection(text: str) -> bool:
    """Return True if untrusted input contains common prompt injection or XSS payloads."""
    return any(p.search(text) for p in INJECTION_PATTERNS)


def sanitize_untrusted_text(text: str) -> str:
    """Strip HTML script tags and control tokens before passing untrusted text to prompts."""
    cleaned = re.sub(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return " ".join(cleaned.split()).strip()
