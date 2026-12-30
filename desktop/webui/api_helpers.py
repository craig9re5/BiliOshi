"""Shared JSON sanitization, identifier validation, and PNG helpers for WebUI API."""

import base64
from functools import lru_cache
import io
import math
from pathlib import Path
import re

from bilioshi.redaction import _SECRET_KEYS, redact
from bilioshi.runtime import file_stat_signature, read_json, update_json

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
CLOSE_BEHAVIORS = ("ask", "tray", "exit")


def ui_prefs_path(root=None) -> Path:
    if root is not None:
        return Path(root) / "ui-prefs.json"
    from bilioshi.runtime import data_dir

    return data_dir() / "ui-prefs.json"


def load_ui_prefs(root=None) -> dict:
    path = ui_prefs_path(root)
    try:
        raw = read_json(path, {})
    except (OSError, ValueError):
        raw = {}
    if not isinstance(raw, dict):
        raw = {}
    close_behavior = raw.get("close_behavior", "ask")
    if close_behavior not in CLOSE_BEHAVIORS:
        close_behavior = "ask"
    hint = raw.get("theme_bg_hint", "")
    if isinstance(hint, str) and _HEX_COLOR_RE.match(hint):
        hint = hint.lower()
    else:
        hint = ""
    return {
        "close_behavior": close_behavior,
        "theme_bg_hint": hint,
    }


def save_ui_prefs(root=None, **updates) -> dict:
    path = ui_prefs_path(root)
    allowed = {}
    if "close_behavior" in updates:
        val = updates["close_behavior"]
        if val not in CLOSE_BEHAVIORS:
            raise ValueError("关闭窗口行为无效，请选择每次询问、隐藏到托盘或直接退出。")
        allowed["close_behavior"] = val
    if "theme_bg_hint" in updates:
        val = updates["theme_bg_hint"]
        if val in ("", None):
            allowed["theme_bg_hint"] = ""
        elif isinstance(val, str) and _HEX_COLOR_RE.match(val):
            allowed["theme_bg_hint"] = val.lower()
        else:
            raise ValueError("主题背景色格式无效。")

    def _apply(current):
        base = dict(current) if isinstance(current, dict) else {}
        base.update(allowed)
        return base

    update_json(path, _apply, {})
    return load_ui_prefs(root)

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
