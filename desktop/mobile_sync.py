"""Read-only mobile snapshot projection, sealed sync credentials, and Cloudflare KV pusher."""

from __future__ import annotations

import hashlib
import json
import logging
import math
from pathlib import Path
import re
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit, urlunsplit

from bilioshi.accounts import ACCOUNT_MARKER
from bilioshi.growth import load_history
from bilioshi.http import build_opener
from bilioshi.members import load_account_members, load_members
from bilioshi.redaction import _SECRET_KEYS, forget_secrets, redact, redact_paths, register_secrets
from bilioshi.runtime import APP_VERSION, file_stat_signature, read_json, task_day, write_json
from bilioshi.safety import blocks_watch, describe_hold
from bilioshi.secret_store import discard, is_envelope, seal, unseal
from desktop.storage import load_config, resolve_auto_watch

_DEFAULT_READ_JSON = read_json
_SYNC_CACHE_LOCK = threading.Lock()
_SYNC_SETTINGS_CACHE = {}
_SYNC_TOKEN_PRESENT_CACHE = {}

DEFAULTS = {
    "enabled": False,
    "endpoint": "",
    "interval_seconds": 180,
    "anonymous": False,
}

MIN_PUSH_INTERVAL = 60.0
KEEPALIVE_INTERVAL = 900.0
MAX_PAYLOAD_BYTES = 200 * 1024
BACKOFF_SECONDS = (60, 180, 600, 1800)

_TOKEN_PATTERN = re.compile(r"[\x21-\x7e]{16,256}")
_SECRET_FIELDS = {
    "sessdata",
    "bili_jct",
    "cookie",
    "cookies",
    "set-cookie",
    "authorization",
    "qrcode_key",
    "qr_login_context",
    "live_like_cookie",
    "pushplus_token",
    "mobile_sync_token",
    "write_token",
    "read_token",
    "access_token",
    "refresh_token",
    "secret_key",
}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never forward Authorization headers across HTTP redirects."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def mobile_sync_settings_path(root) -> Path:
    return Path(root) / "state" / "mobile-sync.json"


def mobile_sync_credentials_path(root) -> Path:
    return Path(root) / "state" / "mobile-sync.credentials.json"


def mobile_sync_state_path(root) -> Path:
    return Path(root) / "state" / "mobile-sync-state.json"


def normalize_endpoint(url) -> str:
    """Validate and normalize a Worker HTTPS URL to its /api/snapshot endpoint."""
    if url is None:
        return ""
    if not isinstance(url, str):
        raise ValueError("Worker 地址必须是字符串")
    text = url.strip()
    if not text:
        return ""
    parts = urlsplit(text)
    if parts.scheme.lower() != "https" or not parts.netloc:
        raise ValueError("Worker 地址必须使用 https:// 开头并包含有效域名")
    if parts.username or parts.password:
        raise ValueError("Worker 地址不能包含用户名或密码")
    if parts.query or parts.fragment:
        raise ValueError("Worker 地址不能包含查询参数或锚点")
    path = parts.path.rstrip("/")
    if not path:
        path = "/api/snapshot"
    elif not path.endswith("/api/snapshot"):
        path = path + "/api/snapshot"
    return urlunsplit(("https", parts.netloc, path, "", ""))


def validate_token(token) -> str:
    """Validate a Worker WRITE_TOKEN without logging or echoing its content."""
    if token is None:
        return ""
    if not isinstance(token, str):
        raise ValueError("写入口令必须是字符串")
    text = token.strip()
    if not text:
        return ""
    if not _TOKEN_PATTERN.fullmatch(text):
        raise ValueError("写入口令应为 16–256 位不含空格的 ASCII 字符")
    return text


def validate_settings(value) -> dict:
    """Validate public mobile sync configuration."""
    if value is None:
        value = {}
    if not isinstance(value, dict):
        raise ValueError("手机只读同步配置必须是对象")
    config = {**DEFAULTS, **value}
    for key in ("enabled", "anonymous"):
        if type(config[key]) is not bool:
            raise ValueError("同步开关配置必须为 true 或 false")
    interval = config.get("interval_seconds", DEFAULTS["interval_seconds"])
    if isinstance(interval, bool) or type(interval) is not int or not (60 <= interval <= 3600):
        raise ValueError("同步间隔应为 60–3600 秒的整数")
    endpoint = normalize_endpoint(config.get("endpoint", ""))
    return {
        "enabled": config["enabled"],
        "endpoint": endpoint,
        "interval_seconds": interval,
        "anonymous": config["anonymous"],
    }


def _read_credential_envelope(root) -> dict:
    path = mobile_sync_credentials_path(root)
    try:
        raw = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return {}
    saved = json.loads(raw)
    return saved if isinstance(saved, dict) else {}


def has_mobile_sync_token(root) -> bool:
    """Check whether a sealed sync token exists without decrypting it."""
    path = mobile_sync_credentials_path(root)
    key = str(path)
    sig = file_stat_signature(path)
    if sig is None:
        with _SYNC_CACHE_LOCK:
            _SYNC_TOKEN_PRESENT_CACHE.pop(key, None)
        return False
    with _SYNC_CACHE_LOCK:
        cached = _SYNC_TOKEN_PRESENT_CACHE.get(key)
        if cached is not None and cached[0] == sig:
            return cached[1]
    try:
        saved = _read_credential_envelope(root)
    except (OSError, ValueError):
        return False
    present = is_envelope(saved) and bool(saved.get("payload") or saved.get("reference"))
    new_sig = file_stat_signature(path)
    if new_sig is not None:
        with _SYNC_CACHE_LOCK:
            if len(_SYNC_TOKEN_PRESENT_CACHE) >= 64:
                _SYNC_TOKEN_PRESENT_CACHE.clear()
            _SYNC_TOKEN_PRESENT_CACHE[key] = (new_sig, present)
    return present


def load_mobile_sync_token(root) -> str:
    """Unseal the saved mobile sync write token and register it for redaction."""
    saved = _read_credential_envelope(root)
    if not saved:
        return ""
    if not is_envelope(saved):
        raise RuntimeError("手机只读同步口令存储格式无效，请重新保存")
    payload = unseal(saved)
    token = payload.get("mobile_sync_token", "")
    if not isinstance(token, str) or not token:
        return ""
    register_secrets({"mobile_sync_token": token})
    return token


def load_mobile_sync_settings(root) -> dict:
    """Load validated public mobile sync settings, falling back safely if missing."""
    path = mobile_sync_settings_path(root)
    key = str(path)
    if read_json is _DEFAULT_READ_JSON:
        sig = file_stat_signature(path)
        if sig is None:
            with _SYNC_CACHE_LOCK:
                _SYNC_SETTINGS_CACHE.pop(key, None)
            return dict(DEFAULTS)
        with _SYNC_CACHE_LOCK:
            cached = _SYNC_SETTINGS_CACHE.get(key)
            if cached is not None and cached[0] == sig:
                return dict(cached[1])
    try:
        raw = read_json(path, {})
    except (OSError, ValueError):
        raw = {}
    if not isinstance(raw, dict):
        raw = {}
    try:
        validated = validate_settings(raw)
    except ValueError:
        validated = dict(DEFAULTS)
    if read_json is _DEFAULT_READ_JSON:
        new_sig = file_stat_signature(path)
        if new_sig is not None:
            with _SYNC_CACHE_LOCK:
                if len(_SYNC_SETTINGS_CACHE) >= 64:
                    _SYNC_SETTINGS_CACHE.clear()
                _SYNC_SETTINGS_CACHE[key] = (new_sig, validated)
    return dict(validated)


def load_mobile_sync_public_settings(root) -> dict:
    """Return public settings plus token presence flag (never the token itself)."""
    cfg = load_mobile_sync_settings(root)
    return {**cfg, "has_token": has_mobile_sync_token(root)}


def save_mobile_sync_settings(root, config, *, write_token=None, clear_token=False) -> dict:
    """Validate, seal token if provided, and atomically save mobile sync settings."""
    validated = validate_settings(config)
    cleaned = (
        validate_token(write_token)
        if not clear_token and write_token is not None and str(write_token).strip()
        else ""
    )
    cred_path = mobile_sync_credentials_path(root)
    settings_path = mobile_sync_settings_path(root)

    if clear_token:
        validated["enabled"] = False
        token_present = False
    elif cleaned:
        token_present = True
    else:
        token_present = has_mobile_sync_token(root)

    if validated["enabled"]:
        if not validated["endpoint"]:
            raise ValueError("启用手机只读同步前，请先填写 Worker 地址")
        if not token_present:
            raise ValueError("启用手机只读同步前，请先填写写入口令")

    try:
        old_envelope = _read_credential_envelope(root)
    except (OSError, ValueError):
        old_envelope = {}
    old_token = ""
    if is_envelope(old_envelope):
        try:
            old_token = unseal(old_envelope).get("mobile_sync_token", "")
        except Exception:
            old_token = ""

    if cleaned:
        sealed = seal({"mobile_sync_token": cleaned})
        register_secrets({"mobile_sync_token": cleaned})
        try:
            write_json(cred_path, sealed)
        except Exception:
            try:
                discard(sealed)
            except Exception:
                pass
            raise
        try:
            write_json(settings_path, validated)
        except Exception:
            try:
                write_json(cred_path, old_envelope if is_envelope(old_envelope) else {})
            except Exception:
                pass
            try:
                discard(sealed)
            except Exception:
                pass
            raise
    elif clear_token:
        write_json(settings_path, validated)
        write_json(cred_path, {})
    else:
        write_json(settings_path, validated)

    if old_token and (clear_token or (cleaned and old_token != cleaned)):
        forget_secrets({"mobile_sync_token": old_token})
    if (clear_token or cleaned) and is_envelope(old_envelope):
        try:
            discard(old_envelope)
        except Exception:
            logging.warning("Failed to discard previous mobile sync keyring entry")

    with _SYNC_CACHE_LOCK:
        _SYNC_SETTINGS_CACHE.pop(str(settings_path), None)
        _SYNC_TOKEN_PRESENT_CACHE.pop(str(cred_path), None)
    return {**validated, "has_token": token_present}


def _sanitize_public(value):
    """Strip secret keys, redact tokens/paths, and coerce non-finite floats to None."""
    if isinstance(value, dict):
        result = {}
        for k, v in value.items():
            key_str = str(k)
            if key_str.lower() in _SECRET_FIELDS:
                continue
            result[key_str] = "[REDACTED]" if _SECRET_KEYS.match(key_str) else _sanitize_public(v)
        return result
    if isinstance(value, (list, tuple)):
        return [_sanitize_public(item) for item in value]
    if isinstance(value, str):
        return redact(redact_paths(value))
    if value is None or type(value) in (bool, int):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    return redact(redact_paths(str(value)))


def _num(value, default=None):
    if type(value) is int:
        return value
    if isinstance(value, float) and math.isfinite(value):
        return value
    return default


def _load_daily_cache(root: Path):
    try:
        saved = read_json(root / "state" / "daily-exp.json", {})
    except (OSError, ValueError):
        saved = {}
    if not isinstance(saved, dict):
        return {}, {}
    user = saved.get("user")
    return saved, (dict(user) if isinstance(user, dict) else {})


def _project_profile(live_snap, daily_obj, profile_cache) -> dict:
    raw = {}
    for candidate in (
        (live_snap or {}).get("profile"),
        (daily_obj or {}).get("user"),
        profile_cache,
    ):
        if isinstance(candidate, dict) and candidate:
            raw = candidate
            break
    level = _num(raw.get("level"))
    return {
        "level": level,
        "current_exp": _num(raw.get("current_exp")),
        "next_exp": _num(raw.get("next_exp")),
        "coins": _num(raw.get("coins")),
        "is_max_level": bool(raw.get("is_max_level")) or (level is not None and level >= 6),
    }


def _project_daily(daily_obj, today: str) -> dict:
    valid = daily_obj if isinstance(daily_obj, dict) else {}
    day = str(valid.get("day") or "")
    is_today = bool(day and day == today)
    ledger = (valid.get("ledger") or valid.get("ledger_after") or {}) if is_today else {}
    if not isinstance(ledger, dict):
        ledger = {}
    login = bool(is_today and ledger.get("login"))
    watch = bool(is_today and ledger.get("watch"))
    share = bool(is_today and ledger.get("share"))
    coins_exp = ledger.get("coins_exp") if is_today and type(ledger.get("coins_exp")) is int else 0
    coins_count = (
        ledger.get("coins_count")
        if is_today and type(ledger.get("coins_count")) is int
        else coins_exp // 10
    )
    earned_exp = (
        ledger.get("earned_exp")
        if is_today and type(ledger.get("earned_exp")) is int
        else (5 if login else 0) + (5 if watch else 0) + (5 if share else 0) + coins_exp
    )
    error = ""
    if is_today and valid.get("ok") is False:
        error = str(valid.get("error") or "")
        if not error and isinstance(valid.get("tasks"), list):
            for item in valid["tasks"]:
                if isinstance(item, dict) and item.get("success") is False and item.get("error"):
                    error = str(item["error"])
                    break
    return {
        "day": day,
        "is_today": is_today,
        "updated": _num(valid.get("updated"), 0),
        "login": login,
        "watch": watch,
        "share": share,
        "coins_count": coins_count,
        "coins_exp": coins_exp,
        "earned_exp": earned_exp,
        "pending_settlement": bool(is_today and valid.get("pending_settlement")),
        "error": error,
    }


def _project_safety(safety_raw, members) -> dict:
    hold = dict(safety_raw) if isinstance(safety_raw, dict) else {"blocked": False}
    if hold.get("blocked") and "kind_label" not in hold:
        hold.update(describe_hold(hold, members))
    return {
        "blocked": bool(hold.get("blocked")),
        "kind": str(hold.get("kind") or ""),
        "kind_label": str(hold.get("kind_label") or ""),
        "scope": str(hold.get("scope") or "account"),
        "reason": str(hold.get("reason") or ""),
        "until": _num(hold.get("until"), 0),
        "next_probe_at": _num(hold.get("next_probe_at"), 0),
    }


def _project_rooms(raw_rows, *, anonymous=False) -> list:
    rows = []
    for idx, row in enumerate(raw_rows or [], start=1):
        if not isinstance(row, dict):
            continue
        tasks = []
        if not row.get("tasks_stale") and isinstance(row.get("tasks"), list):
            for task in row["tasks"]:
                if isinstance(task, dict):
                    tasks.append({
                        "title": str(task.get("title") or ""),
                        "sub_title": str(task.get("sub_title") or ""),
                        "is_done": bool(task.get("is_done")),
                    })
        warning = (
            row.get("connection_warning")
            or row.get("watch_warning")
            or row.get("task_error")
            or row.get("status_error")
            or ""
        )
        rows.append({
            "room": idx if anonymous else row.get("room"),
            "name": f"主播 {idx}" if anonymous else str(row.get("name") or ""),
            "medal_name": "" if anonymous else str(row.get("medal_name") or ""),
            "medal_level": _num(row.get("medal_level"), 0),
            "is_lighted": _num(row.get("is_lighted"), 0),
            "live_status": row.get("live_status"),
            "phase": str(row.get("phase") or ""),
            "active": bool(row.get("active")),
            "heartbeat_healthy": bool(row.get("heartbeat_healthy")),
            "daily_complete": bool(row.get("daily_complete")),
            "intimacy_gain": _num(row.get("intimacy_gain")),
            "tasks_stale": bool(row.get("tasks_stale")),
            "status_stale": bool(row.get("status_stale")),
            "inactive": bool(row.get("inactive")),
            "tasks": tasks,
            "warning": str(warning),
        })
    return rows


def _project_growth_7d(root: Path, account_id: str, members: list, *, now: float) -> dict:
    try:
        history = load_history(root, account_id, days=7, members=members, now=now)
    except Exception:
        logging.exception("Failed to read growth history for mobile snapshot")
        return {"available": False, "days": [], "totals": []}
    if not isinstance(history, dict) or not history.get("available"):
        return {"available": False, "days": [], "totals": []}
    days = list(history.get("days") or [])
    rooms = list(history.get("rooms") or [])
    coverage = history.get("coverage") if isinstance(history.get("coverage"), dict) else {}
    totals = []
    for day_idx, day in enumerate(days):
        values = []
        for room in rooms:
            cells = room.get("cells") if isinstance(room, dict) else None
            if not isinstance(cells, list) or day_idx >= len(cells):
                continue
            cell = cells[day_idx]
            if isinstance(cell, dict) and cell.get("recorded") and type(cell.get("value")) is int:
                values.append(cell["value"])
        cov = coverage.get(day) if isinstance(coverage.get(day), dict) else {}
        totals.append({
            "day": day,
            "total": sum(values) if values else None,
            "recorded_rooms": _num(cov.get("rooms_recorded"), len(values)),
            "total_rooms": _num(cov.get("rooms_recordable"), len([r for r in rooms if r.get("tracked")])),
            "partial": bool(cov.get("partial")),
        })
    return {"available": True, "days": days, "totals": totals}


def _read_account_disk_snapshot(root: Path) -> dict:
    for rel in ("state/last-snapshot.json", "status.json"):
        try:
            saved = read_json(root / rel, {})
        except (OSError, ValueError):
            continue
        if isinstance(saved, dict) and (saved.get("rows") or rel == "status.json"):
            return saved
    return {}


def _project_one_account(
    *,
    idx: int,
    account_id: str,
    summary: dict,
    account_root: Path,
    engine,
    members: list,
    today: str,
    now: float,
    anonymous: bool,
) -> dict:
    live_snap = None
    if engine is not None and not getattr(engine, "suspended", False):
        try:
            live_snap = engine.snapshot(blocking=False)
        except Exception:
            live_snap = None

    disk_snap = {} if isinstance(live_snap, dict) else _read_account_disk_snapshot(account_root)
    snap_src = live_snap if isinstance(live_snap, dict) else disk_snap
    daily_cache, profile_cache = _load_daily_cache(account_root)

    try:
        cfg, _ = load_config(account_root)
    except (OSError, ValueError):
        cfg = {}

    raw_rows = snap_src.get("rows") if isinstance(snap_src.get("rows"), list) else []
    if not raw_rows and members:
        raw_rows = [
            {"room": m.get("room"), "uid": m.get("uid"), "name": m.get("name", ""), "inactive": True, "status_stale": True, "tasks_stale": True}
            for m in members
            if m.get("room")
        ]
    rooms = _project_rooms(raw_rows, anonymous=anonymous)

    gain = summary.get("gain")
    if gain is None:
        gains = [r["intimacy_gain"] for r in rooms if type(r.get("intimacy_gain")) is int]
        gain = sum(gains) if gains else None

    display_name = str(
        summary.get("name")
        or (live_snap or {}).get("account")
        or disk_snap.get("account")
        or f"账号 {idx}"
    )
    uid = summary.get("uid")
    daily_obj = (live_snap or {}).get("daily") or daily_cache
    safety = _project_safety(
        (live_snap or {}).get("safety") or summary.get("safety") or disk_snap.get("safety"),
        members,
    )
    auto_watch = bool(summary.get("auto_watch", resolve_auto_watch(cfg)))
    auto_daily_exp = bool(summary.get("auto_daily_exp", cfg.get("auto_daily_exp", True)))
    live_count = sum(1 for r in rooms if r.get("live_status") == 1 and not r.get("inactive"))

    return {
        "id": f"acct-{idx}" if anonymous else str(account_id),
        "name": f"账号 {idx}" if anonymous else display_name,
        "uid": None if anonymous else uid,
        "state": str(summary.get("state") or ("running" if summary.get("running") else "idle")),
        "signed_in": bool(summary.get("signed_in")),
        "running": bool(summary.get("running")),
        "paused": bool(summary.get("paused") or (live_snap or {}).get("paused")),
        "auto_watch": auto_watch,
        "auto_daily_exp": auto_daily_exp,
        "room_count": len(members) if members else len(rooms),
        "live_room_count": live_count if auto_watch else 0,
        "today_gain": _num(gain),
        "snapshot_at": _num(
            (live_snap or {}).get("updated") or summary.get("snapshot_at") or disk_snap.get("updated"),
            0,
        ),
        "stale": bool(summary.get("stale")) if live_snap is None else False,
        "safety": safety,
        "profile": _project_profile(live_snap, daily_obj, profile_cache),
        "daily": _project_daily(daily_obj, today),
        "rooms": rooms,
        "growth_7d": _project_growth_7d(account_root, account_id, members, now=now),
    }


def build_readonly_snapshot(target, *, anonymous=False, now=None) -> dict:
    """Build a strictly whitelisted, secret-free JSON snapshot for mobile viewing."""
    moment = time.time() if now is None else float(now)
    today = task_day()
    accounts = []

    if target is not None and hasattr(target, "store") and hasattr(target, "summaries"):
        global_paused = bool(getattr(target, "global_paused", False))
        mode = str(getattr(target.store, "mode", "single") or "single")
        for idx, row in enumerate(target.store.accounts(), start=1):
            aid = row["id"]
            try:
                summary = target.account_summary(aid)
            except Exception:
                summary = dict(row)
            account_root = target.store.account_root(aid)
            try:
                members = load_account_members(account_root)
            except (OSError, ValueError):
                logging.warning("Ignoring unreadable members.json for mobile sync account=%s", aid)
                members = []
            engine = target.engine_for(aid) if hasattr(target, "engine_for") else None
            accounts.append(
                _project_one_account(
                    idx=idx,
                    account_id=aid,
                    summary=summary,
                    account_root=account_root,
                    engine=engine,
                    members=members,
                    today=today,
                    now=moment,
                    anonymous=bool(anonymous),
                )
            )
    elif target is not None:
        global_paused = bool(getattr(target, "paused", False))
        mode = "single"
        root = Path(target.root)
        try:
            members = load_account_members(root) if (root / ACCOUNT_MARKER).exists() else load_members(root)
        except (OSError, ValueError):
            logging.warning("Ignoring unreadable members.json for mobile sync")
            members = []
        cred_path = root / "credentials.json"
        signed_in = cred_path.exists()
        try:
            cred = read_json(cred_path, {})
            if isinstance(cred, dict):
                signed_in = (
                    bool(cred.get("payload") or cred.get("reference"))
                    if is_envelope(cred)
                    else bool(cred.get("SESSDATA") and cred.get("bili_jct"))
                )
        except (OSError, ValueError):
            signed_in = False
        hold = getattr(target, "safety", None) or {"blocked": False}
        state = (
            "protection" if blocks_watch(hold)
            else "needs_login" if not signed_in
            else "paused" if getattr(target, "paused", False)
            else "running" if getattr(target, "_started", False)
            else "idle"
        )
        summary = {
            "name": getattr(target, "account", "") or "默认账号",
            "uid": None,
            "signed_in": signed_in,
            "running": bool(getattr(target, "_started", False) and not getattr(target, "paused", False)),
            "paused": bool(getattr(target, "paused", False)),
            "state": state,
            "safety": hold,
        }
        aid = getattr(target, "account_id", "") or "default"
        accounts.append(
            _project_one_account(
                idx=1,
                account_id=aid,
                summary=summary,
                account_root=root,
                engine=target,
                members=members,
                today=today,
                now=moment,
                anonymous=bool(anonymous),
            )
        )
    else:
        global_paused = False
        mode = "single"

    payload = {
        "schema": 1,
        "generated_at": moment,
        "today": today,
        "app_version": APP_VERSION,
        "anonymous": bool(anonymous),
        "global_paused": global_paused,
        "mode": mode,
        "accounts": accounts,
    }
    return _sanitize_public(payload)


def snapshot_fingerprint(snapshot: dict) -> str:
    """Hash snapshot contents ignoring ephemeral projection timestamps."""
    stable = {}
    for k, v in (snapshot or {}).items():
        if k == "generated_at":
            continue
        if k == "accounts" and isinstance(v, list):
            stable[k] = [
                {ak: av for ak, av in acct.items() if ak != "snapshot_at"}
                if isinstance(acct, dict)
                else acct
                for acct in v
            ]
        else:
            stable[k] = v
    encoded = json.dumps(stable, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def push_snapshot(endpoint: str, token: str, snapshot: dict, *, opener=None, timeout=12) -> dict:
    """PUT a sanitized read-only snapshot JSON to the configured Worker endpoint."""
    register_secrets({"mobile_sync_token": token})
    body = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(body) > MAX_PAYLOAD_BYTES:
        return {"ok": False, "error": f"快照体积过大（{len(body) // 1024} KB），已跳过上传"}
    request = urllib.request.Request(
        endpoint,
        data=body,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "Authorization": f"Bearer {token}",
            "User-Agent": f"BiliOshi-MobileSync/{APP_VERSION}",
        },
        method="PUT",
    )
    client = opener or build_opener(_NoRedirect(), allow_system_proxy=True)
    try:
        with client.open(request, timeout=timeout) as response:
            status = getattr(response, "status", response.getcode())
            raw = response.read(16385)
    except urllib.error.HTTPError as exc:
        code = exc.code
        exc.close()
        if code in (401, 403):
            return {
                "ok": False,
                "auth_error": True,
                "error": f"写入口令无效或被拒绝（HTTP {code}），请核对 Worker 的 WRITE_TOKEN",
            }
        return {"ok": False, "error": f"云端返回异常状态（HTTP {code}），稍后自动重试"}
    except urllib.error.URLError:
        return {"ok": False, "error": "无法连接 Worker 地址，请检查网络或域名配置"}
    except (TimeoutError, OSError):
        return {"ok": False, "error": "连接云端超时或网络中断，稍后自动重试"}

    if status not in (200, 204):
        return {"ok": False, "error": f"云端返回意外状态码（HTTP {status}）"}
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and parsed.get("ok") is False:
                return {"ok": False, "error": redact(str(parsed.get("error") or "云端拒绝写入"))}
        except ValueError:
            pass
    return {"ok": True, "received_at": time.time()}


class MobileSnapshotSyncer:
    """Background worker that pushes deduplicated read-only snapshots to Cloudflare KV."""

    def __init__(self, host_root, target, *, on_change=None, sender=push_snapshot, clock=time.time):
        self.root = Path(host_root)
        self.target = target
        self._on_change = on_change
        self._sender = sender
        self._clock = clock
        self._mono_clock = time.monotonic if clock is time.time else clock
        self._lock = threading.RLock()
        self._push_lock = threading.Lock()
        self._wake = threading.Event()
        self._stopping = threading.Event()
        self._thread = None
        self._syncing = False
        self._last_sync_at = 0.0
        self._last_attempt_at = 0.0
        self._last_attempt_mono = 0.0
        self._last_result = ""
        self._last_error = ""
        self._consecutive_failures = 0
        self._next_sync_at = 0.0
        self._next_sync_mono = 0.0
        self._last_hash = ""
        self._last_pushed_config = None
        self._restore_persisted_state()

    def _restore_persisted_state(self):
        try:
            saved = read_json(mobile_sync_state_path(self.root), {})
        except (OSError, ValueError):
            return
        if not isinstance(saved, dict):
            return
        last_hash = saved.get("last_hash")
        last_sync_at = saved.get("last_sync_at")
        last_cfg = saved.get("last_pushed_config")
        if (
            isinstance(last_hash, str)
            and last_hash
            and isinstance(last_sync_at, (int, float))
            and math.isfinite(last_sync_at)
            and isinstance(last_cfg, list)
            and len(last_cfg) == 2
        ):
            with self._lock:
                self._last_hash = last_hash
                self._last_sync_at = float(last_sync_at)
                self._last_pushed_config = (str(last_cfg[0]), bool(last_cfg[1]))

    def _persist_state(self, last_hash: str, last_sync_at: float, cfg_key):
        try:
            write_json(
                mobile_sync_state_path(self.root),
                {
                    "last_hash": last_hash,
                    "last_sync_at": float(last_sync_at),
                    "last_pushed_config": [str(cfg_key[0]), bool(cfg_key[1])],
                },
            )
        except OSError:
            logging.warning("Cannot persist mobile sync dedupe state")

    def start(self):
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._stopping.clear()
            self._thread = threading.Thread(
                target=self._run, name="mobile-snapshot-sync", daemon=True
            )
            self._thread.start()

    def wake(self):
        with self._lock:
            self._next_sync_at = 0.0
            self._next_sync_mono = 0.0
        self._wake.set()

    def close(self):
        self._stopping.set()
        self._wake.set()
        thread = self._thread
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=3.0)

    def _notify(self):
        if callable(self._on_change):
            try:
                self._on_change()
            except Exception:
                logging.exception("Mobile sync change callback failed")

    def status(self) -> dict:
        public_cfg = load_mobile_sync_public_settings(self.root)
        with self._lock:
            return {
                **public_cfg,
                "syncing": self._syncing,
                "last_sync_at": self._last_sync_at,
                "last_attempt_at": self._last_attempt_at,
                "last_result": self._last_result,
                "last_error": self._last_error,
                "consecutive_failures": self._consecutive_failures,
                "next_sync_at": self._next_sync_at,
            }

    def sync_now(self, *, force=True) -> dict:
        """Execute one synchronous snapshot push (used by manual button and background loop)."""
        with self._push_lock:
            cfg = load_mobile_sync_settings(self.root)
            endpoint = cfg["endpoint"]
            if not endpoint:
                return {"ok": False, "error": "请先保存 Worker 地址", "mobile_sync": self.status()}
            try:
                token = load_mobile_sync_token(self.root)
            except Exception:
                token = ""
            if not token:
                return {"ok": False, "error": "请先保存写入口令", "mobile_sync": self.status()}

            now = self._clock()
            now_mono = self._mono_clock()
            snap = build_readonly_snapshot(self.target, anonymous=cfg["anonymous"], now=now)
            digest = snapshot_fingerprint(snap)
            cfg_key = (endpoint, cfg["anonymous"])

            with self._lock:
                unchanged = (
                    digest == self._last_hash
                    and cfg_key == self._last_pushed_config
                    and (now - self._last_sync_at) < KEEPALIVE_INTERVAL
                )
                if not force and unchanged:
                    self._next_sync_at = now + cfg["interval_seconds"]
                    self._next_sync_mono = now_mono + cfg["interval_seconds"]
                    return {"ok": True, "skipped": True, "mobile_sync": self.status()}
                self._syncing = True
                self._last_attempt_at = now
                self._last_attempt_mono = now_mono
            self._notify()

            try:
                result = self._sender(endpoint, token, snap)
            except Exception as exc:
                logging.exception("Mobile snapshot push failed")
                result = {"ok": False, "error": redact(f"同步异常（{type(exc).__name__}）")}

            finished = self._clock()
            finished_mono = self._mono_clock()
            with self._lock:
                self._syncing = False
                if result.get("ok"):
                    self._last_sync_at = finished
                    self._last_hash = digest
                    self._last_pushed_config = cfg_key
                    self._last_result = "ok"
                    self._last_error = ""
                    self._consecutive_failures = 0
                    self._next_sync_at = finished + cfg["interval_seconds"]
                    self._next_sync_mono = finished_mono + cfg["interval_seconds"]
                    self._persist_state(digest, finished, cfg_key)
                else:
                    self._last_result = "error"
                    self._last_error = redact(str(result.get("error") or "同步失败"))
                    self._consecutive_failures += 1
                    idx = min(self._consecutive_failures - 1, len(BACKOFF_SECONDS) - 1)
                    delay = max(cfg["interval_seconds"], BACKOFF_SECONDS[idx])
                    self._next_sync_at = finished + delay
                    self._next_sync_mono = finished_mono + delay
            self._notify()

            if result.get("ok"):
                return {"ok": True, "message": "已将最新只读快照同步至云端", "mobile_sync": self.status()}
            return {"ok": False, "error": self._last_error, "mobile_sync": self.status()}

    def _run(self):
        # Small startup grace so initial engine snapshots settle before first push.
        if self._wake.wait(5.0):
            self._wake.clear()
        while not self._stopping.is_set():
            cfg = load_mobile_sync_settings(self.root)
            if not cfg["enabled"] or not cfg["endpoint"] or not has_mobile_sync_token(self.root):
                with self._lock:
                    self._next_sync_at = 0.0
                    self._next_sync_mono = 0.0
                self._wake.wait(30.0)
                self._wake.clear()
                continue

            now_mono = self._mono_clock()
            with self._lock:
                wait_for = max(0.0, self._next_sync_mono - now_mono) if self._next_sync_mono else 0.0
                since_last = (
                    max(0.0, now_mono - self._last_attempt_mono)
                    if self._last_attempt_mono
                    else MIN_PUSH_INTERVAL
                )
                if since_last < MIN_PUSH_INTERVAL and self._consecutive_failures == 0:
                    wait_for = max(wait_for, MIN_PUSH_INTERVAL - since_last)
            if wait_for > 0:
                self._wake.wait(min(wait_for, 30.0))
                self._wake.clear()
                continue

            self.sync_now(force=False)
