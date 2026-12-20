"""One account-bound session header builder for all authenticated modules."""

from .runtime import credentials_path, read_json, session_fingerprint, write_json
from .login_fields import login_context, parse_cookie_header
from .redaction import register_secrets

DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def normalize_user_agent(ua):
    """Repair legacy Chrome UAs missing '(KHTML, like Gecko)' while preserving custom UAs."""
    if isinstance(ua, str) and "AppleWebKit/537.36 Chrome/" in ua:
        return ua.replace(
            "AppleWebKit/537.36 Chrome/",
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/",
            1,
        )
    return ua


def device_session_path(cred_path=None):
    base = (cred_path or credentials_path()).parent
    return base / "state" / "device-session.json"


def load_device_cookies(sessdata, cred_path=None):
    if not sessdata:
        return {}
    try:
        cached = read_json(device_session_path(cred_path), {})
    except (OSError, ValueError, RuntimeError):
        return {}
    if not isinstance(cached, dict) or cached.get("fingerprint") != session_fingerprint(sessdata):
        return {}
    extra = {}
    for key in ("buvid3", "buvid4", "b_nut", "LIVE_BUVID"):
        val = cached.get(key)
        if isinstance(val, str):
            stripped = val.strip()
            if stripped and stripped != "[REDACTED]":
                extra[key] = stripped
    return extra


def _saved_login_cookies(sessdata, bili_jct="", cred_path=None):
    if not sessdata:
        return {}
    cred_file = cred_path or credentials_path()
    try:
        saved = read_json(cred_file, {})
    except (OSError, ValueError, RuntimeError):
        saved = {}
    if isinstance(saved, dict) and saved.get("SESSDATA") == sessdata and (
        not bili_jct or saved.get("bili_jct") == bili_jct
    ):
        context = saved.get("qr_login_context")
        if context is None and saved.get("live_like_cookie"):
            context = {
                "cookies": parse_cookie_header(saved["live_like_cookie"]),
                "user_agent": saved.get("live_like_user_agent"),
            }
        if isinstance(context, dict):
            try:
                return dict(login_context(context.get("cookies"), context.get("user_agent"))["cookies"])
            except ValueError:
                return {}
    return {}


DEVICE_COOKIE_KEYS = ("buvid3", "buvid4", "b_nut")


def saved_device_cookies(sessdata, bili_jct="", cred_path=None):
    """Return existing buvid3/buvid4/b_nut from login context + device-session.json (never auth cookies)."""
    if not sessdata:
        return {}
    cred_file = cred_path or credentials_path()
    login_cookies = _saved_login_cookies(sessdata, bili_jct, cred_file)
    device_cache = load_device_cookies(sessdata, cred_file)
    found = {}
    for key in DEVICE_COOKIE_KEYS:
        val = login_cookies.get(key) or device_cache.get(key)
        if isinstance(val, str):
            stripped = val.strip()
            if stripped and stripped != "[REDACTED]":
                found[key] = stripped
    return found


def has_device_cookies(sessdata, bili_jct="", cred_path=None, *, require=("buvid3", "b_nut")):
    """Return True if all required device cookies exist in login context or device cache."""
    if not sessdata:
        return False
    cred_file = cred_path or credentials_path()
    found = _saved_login_cookies(sessdata, bili_jct, cred_file)
    for key, val in load_device_cookies(sessdata, cred_file).items():
        found.setdefault(key, val)
    return all(found.get(name) for name in require)


def has_device_buvid(sessdata, bili_jct="", cred_path=None):
    """Return True if a cached or login-bound buvid3 already exists for this session."""
    return has_device_cookies(sessdata, bili_jct, cred_path, require=("buvid3",))


def persist_device_cookies(sessdata, buvid3=None, buvid4=None, b_nut=None, cred_path=None):
    """Persist SPI/web-issued device cookies into state/device-session.json, preserving prior fields."""
    if not sessdata:
        return False
    merged = load_device_cookies(sessdata, cred_path)
    for key, raw in (("buvid3", buvid3), ("buvid4", buvid4), ("b_nut", b_nut)):
        val = str(raw or "").strip()
        if val and val != "[REDACTED]":
            merged[key] = val
    if not merged:
        return False
    payload = {"fingerprint": session_fingerprint(sessdata), **merged}
    try:
        write_json(device_session_path(cred_path), payload)
        return True
    except (OSError, ValueError, RuntimeError):
        return False


def session_headers(sessdata, bili_jct, referer="https://www.bilibili.com/"):
    parts = {"SESSDATA": sessdata, "bili_jct": bili_jct}
    ua = DEFAULT_UA
    cred_file = credentials_path()
    try:
        saved = read_json(cred_file, {})
    except RuntimeError:
        # An explicitly supplied new login can be verified; existing callers cannot
        # obtain an unreadable stored credential pair in the first place.
        saved = {}
    if saved.get("SESSDATA") == sessdata and saved.get("bili_jct") == bili_jct:
        context = saved.get("qr_login_context")
        if context is None and saved.get("live_like_cookie"):
            context = {
                "cookies": parse_cookie_header(saved["live_like_cookie"]),
                "user_agent": saved.get("live_like_user_agent"),
            }
        if context is not None:
            context = login_context(context.get("cookies"), context.get("user_agent"))
            if (
                context["cookies"].get("SESSDATA") != sessdata
                or context["cookies"].get("bili_jct") != bili_jct
            ):
                raise ValueError("登录会话与当前账号不匹配，请重新登录")
            parts, ua = context["cookies"], context["user_agent"]
    for key, val in load_device_cookies(sessdata, cred_file).items():
        parts.setdefault(key, val)
    ua = normalize_user_agent(ua)
    # Validate direct CLI credentials too, before any header is sent.
    parts = login_context(parts, ua)["cookies"]
    register_secrets(parts)
    return {
        "User-Agent": ua,
        "Cookie": "; ".join(f"{k}={v}" for k, v in sorted(parts.items())),
        "Referer": referer,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Accept-Encoding": "gzip, deflate",
        "Sec-Fetch-Site": "same-site",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Dest": "empty",
    }
