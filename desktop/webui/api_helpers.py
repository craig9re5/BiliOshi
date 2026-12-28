"""Shared JSON sanitization, identifier validation, and PNG helpers for WebUI API."""

import base64
from functools import lru_cache
import io
import math
import re

from bilioshi.redaction import _SECRET_KEYS, redact
from bilioshi.runtime import file_stat_signature

_EXCEPTION_NAME = re.compile(r"[（(][\w.]*?(?:Error|Exception)[）)]|[：:]\s*[\w.]*?(?:Error|Exception)\b")
_SECRET_FIELDS = {
    "sessdata", "bili_jct", "cookie", "cookies", "set-cookie", "authorization",
    "qrcode_key", "qr_login_context", "live_like_cookie", "pushplus_token",
    "mobile_sync_token", "write_token", "read_token",
    "access_token", "refresh_token", "secret_key",
}
_SETTING_FLAGS = (
    "auto_watch", "auto_revive", "auto_danmaku_intimacy", "auto_like", "auto_wear",
    "auto_daily_exp", "do_coin", "prefer_medals", "coin_with_like",
    "notify_on_live", "autostart", "auto_update", "paused",
)


@lru_cache(maxsize=512)
def _classify_key(key_str: str) -> int:
    """0=safe, 1=drop secret field, 2=redact value."""
    if key_str.lower() in _SECRET_FIELDS:
        return 1
    if _SECRET_KEYS.match(key_str):
        return 2
    return 0


def _public(value, *, sanitize_exceptions=True):
    """Only JSON data crosses the boundary; secrets and raw exception names do not."""
    value_type = type(value)
    if value_type is str:
        if not value:
            return value
        cleaned = redact(value)
        if sanitize_exceptions and ("Error" in cleaned or "Exception" in cleaned):
            return _EXCEPTION_NAME.sub("（详情见日志）", cleaned)
        return cleaned
    if value is None or value_type is bool or value_type is int:
        return value
    if value_type is float:
        return value if math.isfinite(value) else None
    if value_type is dict or isinstance(value, dict):
        result = {}
        for key, item in value.items():
            key_str = key if type(key) is str else str(key)
            kind = _classify_key(key_str)
            if kind == 1:
                continue
            result[key_str] = (
                "[REDACTED]"
                if kind == 2
                else _public(item, sanitize_exceptions=sanitize_exceptions)
            )
        return result
    if value_type is list or value_type is tuple or isinstance(value, (list, tuple)):
        return [_public(item, sanitize_exceptions=sanitize_exceptions) for item in value]
    raise TypeError("Bridge responses must contain JSON data")


def _positive_id(value):
    if type(value) is int and value > 0:
        return value
    if isinstance(value, str) and value.isascii() and value.isdigit() and int(value) > 0:
        return int(value)
    raise ValueError("Invalid identifier")


def _signature(path):
    return file_stat_signature(path)


def _png_bytes_uri(raw: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")


def _png_uri(image):
    stream = io.BytesIO()
    image.save(stream, format="PNG")
    return _png_bytes_uri(stream.getvalue())


def _qr_data_uri(url):
    import qrcode
    from qrcode.image.pil import PilImage

    return _png_uri(qrcode.make(url, box_size=8, border=3, image_factory=PilImage))
