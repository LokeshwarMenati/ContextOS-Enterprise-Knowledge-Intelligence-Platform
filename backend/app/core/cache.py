"""Lightweight in-memory TTL cache with stats (pluggable for Redis later)."""

import hashlib
import threading
import time
from typing import Any, Dict, Optional, Tuple


class TTLCache:
    def __init__(self, max_size: int = 512, default_ttl_seconds: int = 300) -> None:
        self._store: Dict[str, Tuple[float, Any]] = {}
        self._lock = threading.Lock()
        self.max_size = max_size
        self.default_ttl = default_ttl_seconds
        self.hits = 0
        self.misses = 0

    @staticmethod
    def make_key(*parts: Any) -> str:
        raw = "|".join(str(p) for p in parts)
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]

    def get(self, key: str) -> Optional[Any]:
        now = time.time()
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                self.misses += 1
                return None
            expires_at, value = entry
            if expires_at < now:
                self._store.pop(key, None)
                self.misses += 1
                return None
            self.hits += 1
            return value

    def set(self, key: str, value: Any, ttl_seconds: Optional[int] = None) -> None:
        expires_at = time.time() + (ttl_seconds if ttl_seconds is not None else self.default_ttl)
        with self._lock:
            if len(self._store) >= self.max_size:
                # Evict oldest expiry
                oldest_key = min(self._store.items(), key=lambda item: item[1][0])[0]
                self._store.pop(oldest_key, None)
            self._store[key] = (expires_at, value)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()

    def stats(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "size": len(self._store),
                "max_size": self.max_size,
                "hits": self.hits,
                "misses": self.misses,
                "hit_rate": round(self.hits / max(1, self.hits + self.misses), 4),
            }


query_cache = TTLCache(max_size=256, default_ttl_seconds=300)
