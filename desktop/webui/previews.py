"""In-memory, single-use authorization tickets for renderer previews."""

import copy
import secrets
import threading
import time


class PreviewStore:
    def __init__(self, *, clock=time.time, limit=64):
        self._clock = clock
        self._limit = limit
        self._lock = threading.Lock()
        self._items = {}

    def _prune_locked(self):
        now = self._clock()
        expired = [key for key, item in self._items.items() if item["expires"] <= now]
        for key in expired:
            self._items.pop(key, None)
        while len(self._items) >= self._limit:
            oldest = min(self._items, key=lambda key: self._items[key]["created"])
            self._items.pop(oldest, None)

    def issue(self, kind, scope, payload, *, ttl=300):
        token = secrets.token_urlsafe(24)
        with self._lock:
            self._prune_locked()
            self._items[token] = {
                "kind": str(kind),
                "scope": str(scope),
                "payload": copy.deepcopy(payload),
                "created": self._clock(),
                "expires": self._clock() + max(1, float(ttl)),
            }
        return token

    def peek(self, token, kind):
        if not isinstance(token, str) or not token:
            return None
        with self._lock:
            item = self._items.get(token)
            if not item or item["kind"] != kind:
                return None
            if item["expires"] <= self._clock():
                self._items.pop(token, None)
                return None
            return copy.deepcopy(item["payload"])

    def consume(self, token, kind):
        if not isinstance(token, str) or not token:
            return None
        with self._lock:
            item = self._items.get(token)
            if not item or item["kind"] != kind:
                return None
            if item["expires"] <= self._clock():
                self._items.pop(token, None)
                return None
            self._items.pop(token, None)
            return copy.deepcopy(item["payload"])
