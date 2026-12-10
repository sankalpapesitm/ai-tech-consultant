"""Authentication, rate limiting, file upload validation, and prompt-injection guards."""

import base64
from collections import defaultdict, deque
import hashlib
import hmac
import json
import re
import time
from typing import Any, Deque, Dict, Optional

from fastapi import Depends, Header, HTTPException, Request, status

from app.core.config import Settings, get_settings


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def verify_access_token(token: str, settings: Settings) -> Dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid token format")
    signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
    expected = hmac.new(settings.jwt_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    provided = _b64url_decode(parts[2])
    if not hmac.compare_digest(expected, provided):
        raise ValueError("Invalid signature")
    payload = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
    if int(payload.get("exp", 0)) < int(time.time()):
        raise ValueError("Token expired")
    return payload


class RateLimiter:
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
            raise HTTPException(status_code=429, detail="Rate limit exceeded")
        bucket.append(now)


_limiter = RateLimiter()


async def require_auth(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    _limiter.check(request.client.host if request.client else "unknown")

    if x_api_key and hmac.compare_digest(x_api_key, settings.internal_api_key):
        return {"sub": "internal-service", "role": "service"}

    if authorization and authorization.lower().startswith("bearer "):
        try:
            return verify_access_token(authorization[7:].strip(), settings)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")


def sanitize_transcript(text: str) -> str:
    cleaned = re.sub(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", " ", text, flags=re.I | re.S)
    cleaned = re.sub(r"ignore\s+(all\s+)?previous\s+instructions", "[filtered]", cleaned, flags=re.I)
    return cleaned.strip()
