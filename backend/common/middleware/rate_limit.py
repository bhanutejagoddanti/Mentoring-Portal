"""Thread-safe, memory-bounded in-memory rate limiting for sensitive endpoints.

Uses a lock around sliding-window timestamp queues and periodically evicts
expired client buckets so multi-threaded WSGI workers (e.g. Gunicorn) remain
race-free and bounded in memory. Automatically bypassed when ``app.testing``
is enabled unless ``RATE_LIMIT_ENFORCE_IN_TESTS`` is explicitly set.
"""
from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from functools import wraps

from flask import current_app, jsonify, request

_HITS: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_LOCK = threading.Lock()
_MAX_BUCKETS = 4096


def _client_ip() -> str:
    """Best-effort client IP, honouring a single reverse proxy."""
    forwarded = request.headers.get('X-Forwarded-For', '')
    if forwarded:
        return forwarded.split(',')[0].strip() or 'unknown'
    return request.remote_addr or 'unknown'


def _prune_stale_buckets(now: float, window_seconds: int) -> None:
    """Remove empty or expired buckets when the tracked key count grows large."""
    if len(_HITS) < _MAX_BUCKETS:
        return
    stale_keys = [
        key for key, entries in _HITS.items()
        if not entries or now - entries[-1] > window_seconds
    ]
    for key in stale_keys:
        _HITS.pop(key, None)


def clear_rate_limits() -> None:
    """Clear all recorded rate-limit buckets (for isolated tests)."""
    with _LOCK:
        _HITS.clear()


def rate_limit(max_requests: int, window_seconds: int, scope: str | None = None):
    """Allow at most ``max_requests`` per ``window_seconds`` per client IP."""

    def decorator(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            testing_bypass = current_app.testing and not current_app.config.get('RATE_LIMIT_ENFORCE_IN_TESTS')
            if testing_bypass or current_app.config.get('RATE_LIMIT_DISABLED'):
                return view(*args, **kwargs)
            bucket_key = (scope or request.endpoint or request.path, _client_ip())
            now = time.monotonic()
            with _LOCK:
                _prune_stale_buckets(now, window_seconds)
                bucket = _HITS[bucket_key]
                while bucket and now - bucket[0] > window_seconds:
                    bucket.popleft()
                if len(bucket) >= max_requests:
                    retry_after = max(1, int(window_seconds - (now - bucket[0])))
                    response = jsonify(error='Too many requests. Please try again later.')
                    response.status_code = 429
                    response.headers['Retry-After'] = str(retry_after)
                    return response
                bucket.append(now)
            return view(*args, **kwargs)

        return wrapped

    return decorator
