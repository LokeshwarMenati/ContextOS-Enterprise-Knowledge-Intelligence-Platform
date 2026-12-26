"""Distributed Redis-backed rate limiting with atomic Lua operations and trusted-proxy IP extraction."""

import ipaddress
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Any, Deque, Dict, List, Optional, Tuple, Union

from fastapi import HTTPException, Request, Response

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_IPNetwork = Union[ipaddress.IPv4Network, ipaddress.IPv6Network]

# Atomic fixed-window counter script executed server-side in Redis.
# KEYS[1] = rate-limit key, ARGV[1] = window_ms
# Returns {current_count, pttl_ms}
_LUA_RATE_LIMIT = """
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return {current, pttl}
"""


@dataclass
class RateLimitResult:
    allowed: bool
    limit: int
    remaining: int
    retry_after: int
    backend: str  # "redis" | "memory"


def parse_trusted_proxies(raw: str) -> List[_IPNetwork]:
    nets: List[_IPNetwork] = []
    for item in (raw or "").split(","):
        token = item.strip()
        if not token:
            continue
        try:
            if "/" in token:
                nets.append(ipaddress.ip_network(token, strict=False))
            else:
                addr = ipaddress.ip_address(token)
                prefix = 32 if addr.version == 4 else 128
                nets.append(ipaddress.ip_network(f"{addr}/{prefix}", strict=False))
        except ValueError:
            logger.warning("Ignoring invalid TRUSTED_PROXY_IPS entry")
    return nets


def _is_trusted(ip_str: str, trusted_nets: List[_IPNetwork]) -> bool:
    if not trusted_nets:
        return False
    try:
        addr = ipaddress.ip_address(ip_str.strip())
    except ValueError:
        return False
    return any(addr in net for net in trusted_nets)


def get_client_ip(request: Request, trusted_proxy_raw: Optional[str] = None) -> str:
    """
    Resolve client IP safely.
    Only trusts X-Forwarded-For / X-Real-IP when the immediate peer is inside TRUSTED_PROXY_IPS.
    Walks X-Forwarded-For right-to-left and returns the first untrusted address.
    """
    peer = (request.client.host if request.client else "") or "unknown"
    raw = get_settings().trusted_proxy_ips if trusted_proxy_raw is None else trusted_proxy_raw
    trusted_nets = parse_trusted_proxies(raw)
    if not _is_trusted(peer, trusted_nets):
        return peer

    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        chain = [part.strip() for part in xff.split(",") if part.strip()]
        for candidate in reversed(chain):
            try:
                ipaddress.ip_address(candidate)
            except ValueError:
                continue
            if not _is_trusted(candidate, trusted_nets):
                return candidate
        if chain:
            return chain[0]

    real_ip = request.headers.get("x-real-ip", "").strip()
    if real_ip:
        try:
            ipaddress.ip_address(real_ip)
            return real_ip
        except ValueError:
            pass
    return peer


class DistributedRateLimiter:
    """Shared Redis-backed rate limiter with explicit in-memory fallback for single-worker dev."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._memory_hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._redis_client: Any = None
        self._redis_url_loaded: str = ""
        self._lua_script: Any = None
        self._last_warn_ts: float = 0.0

    def _get_redis(self) -> Any:
        redis_url = (get_settings().redis_url or "").strip()
        if not redis_url:
            return None
        with self._lock:
            if self._redis_client is not None and self._redis_url_loaded == redis_url:
                return self._redis_client
            if self._redis_client is not None:
                try:
                    self._redis_client.close()
                except Exception:
                    pass
                self._redis_client = None
                self._lua_script = None
            try:
                import redis

                client = redis.Redis.from_url(
                    redis_url,
                    decode_responses=True,
                    socket_connect_timeout=2.0,
                    socket_timeout=2.0,
                    retry_on_timeout=False,
                )
                self._redis_client = client
                self._redis_url_loaded = redis_url
                self._lua_script = client.register_script(_LUA_RATE_LIMIT)
                return self._redis_client
            except Exception as exc:
                self._warn_fallback(f"Redis initialization failed ({type(exc).__name__})")
                return None

    def _warn_fallback(self, reason: str) -> None:
        now = time.monotonic()
        if now - self._last_warn_ts >= 30.0:
            self._last_warn_ts = now
            logger.warning(
                "Rate limiter falling back to single-process in-memory mode (not distributed)",
                extra={"extra_fields": {"reason": reason, "backend": "memory"}},
            )

    def _check_memory(self, key: str, max_requests: int, window_seconds: int) -> RateLimitResult:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._memory_hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= max_requests:
                retry_after = max(1, int(window_seconds - (now - bucket[0])) + 1)
                return RateLimitResult(
                    allowed=False,
                    limit=max_requests,
                    remaining=0,
                    retry_after=retry_after,
                    backend="memory",
                )
            bucket.append(now)
            remaining = max(0, max_requests - len(bucket))
            return RateLimitResult(
                allowed=True,
                limit=max_requests,
                remaining=remaining,
                retry_after=0,
                backend="memory",
            )

    def check(
        self,
        key: str,
        max_requests: int,
        window_seconds: int = 60,
        fail_closed: bool = False,
    ) -> RateLimitResult:
        client = self._get_redis()
        redis_configured = bool((get_settings().redis_url or "").strip())

        if client is not None and self._lua_script is not None:
            try:
                window_ms = int(window_seconds * 1000)
                count, pttl_ms = self._lua_script(keys=[f"rl:{key}"], args=[window_ms])
                count = int(count)
                pttl_ms = max(0, int(pttl_ms))
                if count > max_requests:
                    retry_after = max(1, (pttl_ms + 999) // 1000)
                    return RateLimitResult(
                        allowed=False,
                        limit=max_requests,
                        remaining=0,
                        retry_after=retry_after,
                        backend="redis",
                    )
                return RateLimitResult(
                    allowed=True,
                    limit=max_requests,
                    remaining=max(0, max_requests - count),
                    retry_after=0,
                    backend="redis",
                )
            except Exception as exc:
                if fail_closed and redis_configured:
                    logger.warning(
                        "Redis unavailable; failing closed on sensitive endpoint",
                        extra={"extra_fields": {"error_type": type(exc).__name__, "key_prefix": key.split(":")[0]}},
                    )
                    raise HTTPException(
                        status_code=503,
                        detail="Authentication rate-limit service is temporarily unavailable.",
                    )
                self._warn_fallback(f"Redis check error ({type(exc).__name__})")
        elif fail_closed and redis_configured:
            raise HTTPException(
                status_code=503,
                detail="Authentication rate-limit service is temporarily unavailable.",
            )

        return self._check_memory(key, max_requests, window_seconds)

    def health(self) -> Dict[str, Any]:
        redis_url = (get_settings().redis_url or "").strip()
        if not redis_url:
            return {"configured": False, "connected": False, "backend": "memory"}
        client = self._get_redis()
        if client is None:
            return {"configured": True, "connected": False, "backend": "memory"}
        try:
            ok = bool(client.ping())
            return {"configured": True, "connected": ok, "backend": "redis" if ok else "memory"}
        except Exception:
            return {"configured": True, "connected": False, "backend": "memory"}

    def reset_memory(self) -> None:
        with self._lock:
            self._memory_hits.clear()

    def close(self) -> None:
        with self._lock:
            if self._redis_client is not None:
                try:
                    self._redis_client.close()
                except Exception:
                    pass
                self._redis_client = None
                self._lua_script = None
                self._redis_url_loaded = ""


rate_limiter = DistributedRateLimiter()


def enforce_rate_limit(
    request: Request,
    response: Optional[Response],
    bucket: str,
    max_requests: int,
    window_seconds: int = 60,
    fail_closed: bool = False,
) -> RateLimitResult:
    """Enforce per-client-IP rate limit and attach standard rate-limit headers."""
    client_ip = get_client_ip(request)
    res = rate_limiter.check(
        key=f"{bucket}:{client_ip}",
        max_requests=max_requests,
        window_seconds=window_seconds,
        fail_closed=fail_closed,
    )
    headers = {
        "X-RateLimit-Limit": str(res.limit),
        "X-RateLimit-Remaining": str(res.remaining),
        "X-RateLimit-Backend": res.backend,
    }
    if response is not None:
        for k, v in headers.items():
            response.headers[k] = v
    if not res.allowed:
        logger.info(
            "Rate limit exceeded",
            extra={
                "extra_fields": {
                    "bucket": bucket,
                    "backend": res.backend,
                    "limit": res.limit,
                    "retry_after": res.retry_after,
                }
            },
        )
        headers["Retry-After"] = str(res.retry_after)
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded. Please wait a moment and try again.",
            headers=headers,
        )
    return res
