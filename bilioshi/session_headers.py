"""One account-bound session header builder for all authenticated modules."""

import threading

from . import runtime as _runtime
from .runtime import credentials_path, file_stat_signature, read_json, session_fingerprint, write_json
from .login_fields import login_context, parse_cookie_header
from .redaction import register_secrets

_DEFAULT_READ_JSON = read_json
_CACHE_LOCK = threading.Lock()
_CACHE_LIMIT = 32
_DEVICE_CACHE = {}
_LOGIN_CTX_CACHE = {}
_HEADER_COOKIE_CACHE = {}

DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def _cache_set(cache, key, value):
    if len(cache) >= _CACHE_LIMIT:
        cache.clear()
    cache[key] = value


def _invalidate_path_caches(path_str):
    with _CACHE_LOCK:
        for cache in (_DEVICE_CACHE, _LOGIN_CTX_CACHE, _HEADER_COOKIE_CACHE):
            for k in [k for k in cache if k[0] == path_str]:
                cache.pop(k, None)
        _HEADER_COOKIE_CACHE.clear()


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
    dev_path = device_session_path(cred_path)
    fp = session_fingerprint(sessdata)
    use_cache = read_json is _DEFAULT_READ_JSON
    dev_sig = None
    cache_key = None
    if use_cache:
        dev_sig = file_stat_signature(dev_path)
        if dev_sig is None:
            return {}
        cache_key = (str(dev_path), dev_sig, fp, id(_runtime.unseal))
        with _CACHE_LOCK:
            cached = _DEVICE_CACHE.get(cache_key)
            if cached is not None:
                return dict(cached)
    try:
        cached_raw = read_json(dev_path, {})
    except (OSError, ValueError, RuntimeError):
        return {}
    if not isinstance(cached_raw, dict) or cached_raw.get("fingerprint") != fp:
        extra = {}
    else:
        extra = {}
        for key in ("buvid3", "buvid4", "b_nut", "LIVE_BUVID"):
            val = cached_raw.get(key)
            if isinstance(val, str):
                stripped = val.strip()
                if stripped and stripped != "[REDACTED]":
                    extra[key] = stripped
    if use_cache:
        new_sig = file_stat_signature(dev_path)
        if new_sig == dev_sig and new_sig is not None:
            with _CACHE_LOCK:
                _cache_set(_DEVICE_CACHE, cache_key, dict(extra))
    return extra


def _saved_login_context(sessdata, bili_jct="", cred_path=None):
    if not sessdata:
        return None
    cred_file = cred_path or credentials_path()
    fp_sess = session_fingerprint(sessdata)
    fp_jct = session_fingerprint(bili_jct) if bili_jct else ""
    use_cache = read_json is _DEFAULT_READ_JSON
    cred_sig = None
    cache_key = None
    if use_cache:
        cred_sig = file_stat_signature(cred_file)
        if cred_sig is None:
            return None
        cache_key = (str(cred_file), cred_sig, fp_sess, fp_jct, id(_runtime.unseal))
        with _CACHE_LOCK:
            if cache_key in _LOGIN_CTX_CACHE:
                cached = _LOGIN_CTX_CACHE[cache_key]
                return None if cached is None else (dict(cached[0]), cached[1])
    try:
        saved = read_json(cred_file, {})
    except (OSError, ValueError, RuntimeError):
        return None
    result = None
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
            normalized = login_context(context.get("cookies"), context.get("user_agent"))
            result = (dict(normalized["cookies"]), normalized["user_agent"])
    if use_cache:
        new_sig = file_stat_signature(cred_file)
        if new_sig == cred_sig and new_sig is not None:
            with _CACHE_LOCK:
                _cache_set(
                    _LOGIN_CTX_CACHE,
                    cache_key,
                    None if result is None else (dict(result[0]), result[1]),
                )
    return None if result is None else (dict(result[0]), result[1])


def _saved_login_cookies(sessdata, bili_jct="", cred_path=None):
    try:
        ctx = _saved_login_context(sessdata, bili_jct, cred_path)
    except ValueError:
        return {}
    return dict(ctx[0]) if ctx is not None else {}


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
    dev_path = device_session_path(cred_path)
    payload = {"fingerprint": session_fingerprint(sessdata), **merged}
    try:
        write_json(dev_path, payload)
        _invalidate_path_caches(str(dev_path))
        return True
    except (OSError, ValueError, RuntimeError):
        return False


def _build_header_dict(cookie_header, ua, referer):
    return {
        "User-Agent": ua,
        "Cookie": cookie_header,
        "Referer": referer,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Accept-Encoding": "gzip, deflate",
        "Sec-Fetch-Site": "same-site",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Dest": "empty",
    }


def session_headers(sessdata, bili_jct, referer="https://www.bilibili.com/"):
    cred_file = credentials_path()
    dev_path = device_session_path(cred_file)
    use_cache = read_json is _DEFAULT_READ_JSON and bool(sessdata)
    cred_sig = None
    dev_sig = None
    cache_key = None
    if use_cache:
        cred_sig = file_stat_signature(cred_file)
        dev_sig = file_stat_signature(dev_path)
        cache_key = (
            str(cred_file),
            cred_sig,
            dev_sig,
            session_fingerprint(sessdata),
            session_fingerprint(bili_jct) if bili_jct else "",
            id(_runtime.unseal),
        )
        with _CACHE_LOCK:
            cached = _HEADER_COOKIE_CACHE.get(cache_key)
            if cached is not None:
                return _build_header_dict(cached[0], cached[1], referer)

    parts = {"SESSDATA": sessdata, "bili_jct": bili_jct}
    ua = DEFAULT_UA
    ctx = _saved_login_context(sessdata, bili_jct, cred_file)
    if ctx is not None:
        ctx_cookies, ctx_ua = ctx
        if (
            ctx_cookies.get("SESSDATA") != sessdata
            or ctx_cookies.get("bili_jct") != bili_jct
        ):
            raise ValueError("登录会话与当前账号不匹配，请重新登录")
        parts, ua = ctx_cookies, ctx_ua
    for key, val in load_device_cookies(sessdata, cred_file).items():
        parts.setdefault(key, val)
    ua = normalize_user_agent(ua)
    # Validate direct CLI credentials too, before any header is sent.
    parts = login_context(parts, ua)["cookies"]
    register_secrets(parts)
    cookie_header = "; ".join(f"{k}={v}" for k, v in sorted(parts.items()))
    if use_cache:
        if file_stat_signature(cred_file) == cred_sig and file_stat_signature(dev_path) == dev_sig:
            with _CACHE_LOCK:
                _cache_set(_HEADER_COOKIE_CACHE, cache_key, (cookie_header, ua))
    return _build_header_dict(cookie_header, ua, referer)
