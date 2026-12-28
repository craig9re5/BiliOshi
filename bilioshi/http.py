"""One HTTP/JSON boundary. Failures have explicit, credential-free metadata."""

from collections import deque
import gzip
import hashlib
import http.client
import json
import logging
import select
import ssl
import threading
import urllib.error
import urllib.parse
import urllib.request
import time
import zlib
from email.utils import parsedate_to_datetime
from .login_fields import parse_cookie_header
from .redaction import redact, register_secrets
from . import safety
from .proxy import build_opener
from .task_window import (
    MIN_READ_WINDOW,
    MIN_WRITE_WINDOW,
    check_window,
    require_window,
    request_timeout,
    wait,
    read_cache,
)
from .operating_mode import current_profile

NAV_URL = "https://api.bilibili.com/x/web-interface/nav"
# Stay well below Bilibili edge idle-close (~60s) so 60s POST heartbeats do not hit stale sockets.
_POOL_IDLE_TTL = 15.0
_POOL_MAX_PER_HOST = 6
_DEFAULT_SSL_CONTEXT = ssl.create_default_context()


def _socket_unusable(sock):
    try:
        readable, _, errored = select.select([sock], [], [sock], 0.0)
        return bool(readable or errored)
    except (OSError, ValueError):
        return True


class _ConnectionPool:
    """Thread-safe HTTP/1.1 keep-alive connection pool keyed by origin."""

    def __init__(self, *, idle_ttl=_POOL_IDLE_TTL, max_per_host=_POOL_MAX_PER_HOST):
        self._idle_ttl = idle_ttl
        self._max_per_host = max_per_host
        self._lock = threading.Lock()
        self._idle = {}

    def acquire(self, key):
        now = time.monotonic()
        stale = []
        chosen = None
        with self._lock:
            bucket = self._idle.get(key)
            while bucket:
                conn, returned_at = bucket.pop()
                if now - returned_at > self._idle_ttl or conn.sock is None or _socket_unusable(conn.sock):
                    stale.append(conn)
                    continue
                chosen = conn
                break
            if bucket is not None and not bucket:
                self._idle.pop(key, None)
            if len(self._idle) > 16:
                for other_key in list(self._idle):
                    if other_key == key:
                        continue
                    other = self._idle[other_key]
                    while other and now - other[0][1] > self._idle_ttl:
                        stale.append(other.popleft()[0])
                    if not other:
                        self._idle.pop(other_key, None)
        for conn in stale:
            try:
                conn.close()
            except OSError:
                pass
        return chosen

    def release(self, key, conn):
        now = time.monotonic()
        evicted = None
        with self._lock:
            bucket = self._idle.setdefault(key, deque())
            while bucket and len(bucket) >= self._max_per_host:
                old_conn, _ = bucket.popleft()
                evicted = old_conn
                break
            bucket.append((conn, now))
        if evicted is not None:
            try:
                evicted.close()
            except OSError:
                pass

    def close_all(self):
        with self._lock:
            buckets = list(self._idle.values())
            self._idle.clear()
        for bucket in buckets:
            for conn, _ in bucket:
                try:
                    conn.close()
                except OSError:
                    pass


_POOL = _ConnectionPool()


def _normalize_headers(headers):
    """Deduplicate headers case-insensitively; canonicalize cookie casing."""
    if not headers:
        return {}
    canonical = {}
    values = {}
    for key, val in headers.items():
        key_str = str(key)
        low = key_str.lower()
        if low == "cookie":
            name = "Cookie"
        elif low == "content-type":
            name = "Content-Type"
        elif low == "content-encoding":
            name = "Content-Encoding"
        else:
            name = canonical.get(low, key_str)
        canonical[low] = name
        values[low] = val
    return {canonical[low]: val for low, val in values.items()}


def _session_pool_bucket(headers) -> str:
    cookie_header = _normalize_headers(headers).get("Cookie") or ""
    if not cookie_header:
        return "anon"
    try:
        sessdata = parse_cookie_header(cookie_header).get("SESSDATA", "")
    except Exception:
        sessdata = ""
    if not sessdata:
        return "anon"
    return hashlib.sha256(sessdata.encode("utf-8")).hexdigest()[:16]


class _PooledOpenMixin:
    """Reuse persistent HTTP/1.1 connections inside urllib OpenerDirector."""

    def do_open(self, http_class, req, **http_conn_args):
        host = req.host
        if not host:
            raise urllib.error.URLError("no host given")
        if getattr(req, "_tunnel_host", None) or host != urllib.parse.urlsplit(req.full_url).netloc:
            return super().do_open(http_class, req, **http_conn_args)

        headers = dict(req.unredirected_hdrs)
        headers.update({k: v for k, v in req.headers.items() if k not in headers})
        headers = {name.title(): val for name, val in headers.items()}
        headers["Connection"] = "keep-alive"

        req_timeout = getattr(req, "timeout", None)
        timeout = req_timeout if req_timeout is not None else 10
        scheme = req.type or "http"
        bucket = _session_pool_bucket(headers)
        pool_key = (
            (scheme, host, id(http_conn_args.get("context")))
            if bucket == "anon"
            else (scheme, host, id(http_conn_args.get("context")), bucket)
        )

        conn = _POOL.acquire(pool_key)
        reused = conn is not None
        if conn is None:
            conn = http_class(host, timeout=timeout, **http_conn_args)
            conn.set_debuglevel(self._debuglevel)
        else:
            conn.timeout = timeout
            if conn.sock is not None:
                conn.sock.settimeout(timeout)

        try:
            try:
                conn.request(
                    req.get_method(),
                    req.selector,
                    req.data,
                    headers,
                    encode_chunked=req.has_header("Transfer-encoding"),
                )
                response = conn.getresponse()
            except (http.client.RemoteDisconnected, ConnectionResetError, BrokenPipeError) as err:
                conn.close()
                # Replaying a non-idempotent POST could duplicate writes; retry fresh sockets for GET only.
                if not (reused and req.get_method() == "GET"):
                    raise urllib.error.URLError(err)
                conn = http_class(host, timeout=timeout, **http_conn_args)
                conn.set_debuglevel(self._debuglevel)
                conn.request(
                    req.get_method(),
                    req.selector,
                    req.data,
                    headers,
                    encode_chunked=req.has_header("Transfer-encoding"),
                )
                response = conn.getresponse()
        except urllib.error.URLError:
            conn.close()
            raise
        except (OSError, http.client.HTTPException) as err:
            conn.close()
            raise urllib.error.URLError(err)

        response.url = req.get_full_url()
        response.msg = response.reason
        orig_close = response.close
        released = False

        def pooled_close():
            nonlocal released
            orig_close()
            if released:
                return
            released = True
            if (
                response.isclosed()
                and not response.will_close
                and 200 <= response.status < 400
                and conn.sock is not None
            ):
                _POOL.release(pool_key, conn)
            else:
                conn.close()

        response.close = pooled_close
        return response


class _PooledHTTPHandler(_PooledOpenMixin, urllib.request.HTTPHandler):
    pass


class _PooledHTTPSHandler(_PooledOpenMixin, urllib.request.HTTPSHandler):
    pass


class SameOriginRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        before, after = urllib.parse.urlsplit(request.full_url), urllib.parse.urlsplit(newurl)
        if (before.scheme, before.netloc) != (after.scheme, after.netloc):
            raise urllib.error.HTTPError(request.full_url, 403, "拒绝跨域会话重定向", headers, fp)
        return super().redirect_request(request, fp, code, message, headers, newurl)


class ApiError(RuntimeError):

    def __init__(self, code, message, *, kind="api"):
        self.code, self.kind = (code, kind)
        super().__init__(redact(message))


def _safe_url(url):
    parsed = urllib.parse.urlsplit(str(url))
    return f"{parsed.scheme}://{parsed.netloc}{parsed.path}" if parsed.netloc else str(url).split("?", 1)[0]


_AUTH_OPENER = build_opener(
    SameOriginRedirect(),
    _PooledHTTPHandler(),
    _PooledHTTPSHandler(context=_DEFAULT_SSL_CONTEXT),
    allow_system_proxy=False,
)
_PLAIN_OPENER = build_opener(
    _PooledHTTPHandler(),
    _PooledHTTPSHandler(context=_DEFAULT_SSL_CONTEXT),
    allow_system_proxy=False,
)


MAX_RESPONSE_BYTES = 4 * 1024 * 1024
MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024
_READ_CHUNK_BYTES = 65_536


def _decode_response_bytes(raw: bytes, headers=None, *, max_bytes: int = 0) -> bytes:
    encoding = str(headers.get("Content-Encoding", "") if headers else "").lower()
    if "gzip" in encoding:
        try:
            if max_bytes > 0:
                decomp = zlib.decompressobj(16 + zlib.MAX_WBITS)
                return decomp.decompress(raw, max_bytes)
            return gzip.decompress(raw)
        except (OSError, EOFError, zlib.error):
            return raw
    if "deflate" in encoding:
        try:
            if max_bytes > 0:
                return zlib.decompressobj().decompress(raw, max_bytes)
            return zlib.decompress(raw)
        except zlib.error:
            try:
                if max_bytes > 0:
                    return zlib.decompressobj(-zlib.MAX_WBITS).decompress(raw, max_bytes)
                return zlib.decompress(raw, -zlib.MAX_WBITS)
            except zlib.error:
                return raw
    return raw


def _clamp_response_timeout(response, deadline):
    if deadline is None:
        return
    left = deadline - time.monotonic()
    if left <= 0:
        raise TimeoutError("HTTP response exceeded deadline")
    fp = getattr(response, "fp", None)
    raw = getattr(fp, "raw", None)
    sock = getattr(raw, "_sock", None)
    if sock is not None and hasattr(sock, "settimeout"):
        try:
            sock.settimeout(max(0.05, left))
        except OSError:
            pass


def _make_decompressor(encoding: str, raw_deflate: bool = False):
    if "gzip" in encoding:
        return zlib.decompressobj(16 + zlib.MAX_WBITS)
    if "deflate" in encoding:
        return zlib.decompressobj(-zlib.MAX_WBITS if raw_deflate else zlib.MAX_WBITS)
    return None


def _read_response_bytes(
    response,
    *,
    max_raw: int = MAX_RESPONSE_BYTES,
    max_decoded: int = MAX_DECOMPRESSED_BYTES,
    deadline=None,
) -> bytes:
    headers = getattr(response, "headers", None)
    encoding = str(headers.get("Content-Encoding", "") if headers else "").lower()
    is_compressed = "gzip" in encoding or "deflate" in encoding
    raw_chunks = [] if is_compressed else None
    out_chunks = []
    raw_total = 0
    out_total = 0
    decomp = _make_decompressor(encoding) if is_compressed else None
    decomp_failed = False

    def _feed_decompressor(chunk):
        nonlocal out_total, decomp, decomp_failed
        if decomp is None or decomp_failed:
            out_total += len(chunk)
            if out_total > max_decoded:
                raise ValueError("服务端响应体积超过上限")
            out_chunks.append(chunk)
            return
        remaining = max_decoded - out_total + 1
        try:
            piece = decomp.decompress(chunk, remaining)
        except zlib.error:
            if "deflate" in encoding and len(raw_chunks) == 1:
                try:
                    alt = _make_decompressor(encoding, raw_deflate=True)
                    piece = alt.decompress(chunk, max_decoded + 1)
                    decomp = alt
                except zlib.error:
                    decomp_failed = True
                    out_chunks[:] = list(raw_chunks)
                    out_total = raw_total
                    return
            else:
                decomp_failed = True
                out_chunks[:] = list(raw_chunks)
                out_total = raw_total
                return
        out_total += len(piece)
        if out_total > max_decoded or decomp.unconsumed_tail:
            raise ValueError("服务端解压响应超过上限")
        out_chunks.append(piece)

    while True:
        _clamp_response_timeout(response, deadline)
        chunk = response.read(_READ_CHUNK_BYTES)
        if not chunk:
            break
        raw_total += len(chunk)
        if raw_total > max_raw:
            raise ValueError("服务端响应体积超过上限")
        if is_compressed:
            raw_chunks.append(chunk)
            _feed_decompressor(chunk)
        else:
            out_total += len(chunk)
            if out_total > max_decoded:
                raise ValueError("服务端响应体积超过上限")
            out_chunks.append(chunk)

    if decomp is not None and not decomp_failed:
        try:
            tail = decomp.flush()
        except zlib.error:
            return b"".join(raw_chunks)
        out_total += len(tail)
        if out_total > max_decoded:
            raise ValueError("服务端解压响应超过上限")
        out_chunks.append(tail)
    return b"".join(out_chunks)


def _once(url, headers=None, *, data=None, method=None, timeout=10, opener=None):
    norm_headers = _normalize_headers(headers)
    request = urllib.request.Request(url, data=data, headers=norm_headers, method=method)
    deadline = time.monotonic() + max(0.5, float(timeout))
    try:
        if opener is not None:
            open_request = opener.open if hasattr(opener, "open") else opener
        elif norm_headers.get("Cookie"):
            open_request = _AUTH_OPENER.open
        else:
            open_request = _PLAIN_OPENER.open
        with open_request(request, timeout=timeout) as response:
            raw_bytes = _read_response_bytes(response, deadline=deadline)
            value = json.loads(raw_bytes.decode("utf-8"))
        if not isinstance(value, dict):
            raise ValueError("expected JSON object")
        return value
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            raw_err = exc.read(16_384) if hasattr(exc, "read") else b""
            detail = (
                _decode_response_bytes(raw_err, getattr(exc, "headers", None), max_bytes=32_768)
                .decode("utf-8", errors="replace")
                .strip()
            )
        except Exception:
            detail = ""
        finally:
            try:
                exc.close()
            except Exception:
                pass
        logging.warning(
            "HTTP error url=%s status=%s reason=%s detail=%s",
            _safe_url(url),
            exc.code,
            redact(str(getattr(exc, "reason", ""))),
            redact(detail[:160]),
        )
        value = {"code": exc.code, "http_status": exc.code, "message": f"HTTP {exc.code}", "error_kind": "http"}
        if detail.startswith("{"):
            try:
                parsed_err = json.loads(detail)
            except ValueError:
                parsed_err = None
            if isinstance(parsed_err, dict):
                bili_code = parsed_err.get("code")
                if isinstance(bili_code, int) and not isinstance(bili_code, bool):
                    value["bili_code"] = bili_code
                bili_msg = str(parsed_err.get("message") or parsed_err.get("msg") or "").strip()
                if bili_msg:
                    value["message"] = f"HTTP {exc.code}: {bili_msg[:120]}"
        retry_after = exc.headers.get("Retry-After") if exc.headers else None
        if isinstance(retry_after, str):
            retry_after = retry_after.strip()
        if retry_after and retry_after.isascii() and retry_after.isdigit():
            value["retry_after"] = max(0, min(int(retry_after), 86400))
        elif retry_after:
            try:
                parsed_delay = int(parsedate_to_datetime(retry_after).timestamp() - time.time())
                value["retry_after"] = max(0, min(parsed_delay, 86400))
            except (TypeError, ValueError, OverflowError):
                pass
        return value
    except (OSError, urllib.error.URLError, TimeoutError, http.client.HTTPException) as exc:
        logging.warning(
            "HTTP request failed url=%s err=%s: %s",
            _safe_url(url),
            type(exc).__name__,
            redact(str(exc)),
        )
        return {"code": -1, "message": "网络请求失败", "error_kind": "network"}
    except (ValueError, UnicodeError) as exc:
        logging.warning(
            "HTTP response decode failed url=%s err=%s: %s",
            _safe_url(url),
            type(exc).__name__,
            redact(str(exc)),
        )
        return {"code": -1, "message": "服务端响应格式无效", "error_kind": "data"}


def get_json(url, headers, timeout=10, *, opener=None):
    return request_json(url, headers, timeout=timeout, opener=opener)


def request_json(
    url,
    headers=None,
    *,
    data=None,
    method=None,
    timeout=10,
    auth_probe=False,
    safety_probe=False,
    opener=None,
):
    """Retry reads only; never replay a write after an ambiguous outcome."""
    check_window()
    headers = _normalize_headers(headers)
    cookie_header = headers.get("Cookie", "")
    parts = parse_cookie_header(cookie_header) if cookie_header else {}
    register_secrets(parts)
    sessdata = parts.get("SESSDATA")
    parsed = urllib.parse.urlsplit(url)
    if sessdata and (
        parsed.scheme != "https"
        or parsed.hostname
        not in {
            "api.bilibili.com",
            "api.live.bilibili.com",
            "api.vc.bilibili.com",
            "live-trace.bilibili.com",
        }
    ):
        return {"code": -1, "message": "拒绝向非预期地址发送登录会话", "error_kind": "safety"}
    effective_method = method or ("POST" if data is not None else "GET")
    mutation = effective_method != "GET" and parsed.path not in safety.READ_POST_PATHS
    op = safety.operation(url, data, effective_method)
    if sessdata:
        hold = safety.status(sessdata)
        watch_allowed = safety.is_interaction_only(hold) and safety.is_watch_operation(
            op, mutation=mutation
        )
        may_read = (hold.get("kind") == "uncertain" or safety_probe) and not mutation
        if (
            hold["blocked"]
            and not may_read
            and not watch_allowed
            and not (auth_probe and parsed.path == "/x/web-interface/nav")
        ):
            return safety.blocked_response(hold)
        if mutation and not safety.identity(sessdata).startswith("uid-"):
            verified = request_json(NAV_URL, headers, timeout=timeout, auth_probe=True, opener=opener)
            if not safety.identity(sessdata).startswith("uid-"):
                return (
                    verified
                    if verified.get("code") != 0
                    else {
                        "code": -101,
                        "message": "无法认证账号身份，本次跳过操作",
                        "error_kind": "auth",
                    }
                )
    cache = (
        read_cache()
        if parsed.path == "/x/web-interface/nav" and not auth_probe and not safety_probe
        else None
    )
    cache_key = (sessdata, url)
    if cache is not None and cache_key in cache:
        return cache[cache_key]
    min_window = MIN_WRITE_WINDOW if mutation else MIN_READ_WINDOW
    attempt_timeout = request_timeout(timeout, minimum=min_window)
    if sessdata and mutation:
        denied = safety.reserve(sessdata, op)
        if denied:
            return denied
    delays = () if mutation else current_profile().read_retry_delays
    for attempt in range(len(delays) + 1):
        if attempt:
            attempt_timeout = request_timeout(timeout, minimum=min_window)
        response = _once(url, headers, data=data, method=method, timeout=attempt_timeout, opener=opener)
        if response.get("error_kind") != "network" or attempt == len(delays):
            break
        require_window(delays[attempt] + min(timeout, min_window))
        wait(delays[attempt])
        if sessdata:
            hold = safety.status(sessdata)
            if (
                hold["blocked"]
                and hold.get("kind") != "uncertain"
                and not safety.is_interaction_only(hold)
                and not safety_probe
            ):
                return safety.blocked_response(hold)
    if sessdata and not safety_probe:
        safety.observe(sessdata, url, response, mutation=mutation, op=op)
    if isinstance(response.get("message"), str):
        response["message"] = redact(response["message"])
    if cache is not None and response.get("code") == 0:
        cache[cache_key] = response
    return response


def post_form(url, data, headers, timeout=10, *, opener=None):
    return request_json(
        url,
        {**_normalize_headers(headers), "Content-Type": "application/x-www-form-urlencoded"},
        data=urllib.parse.urlencode(data).encode("utf-8"),
        timeout=timeout,
        opener=opener,
    )


def post_empty(url, headers, timeout=10, *, opener=None):
    return request_json(url, headers, method="POST", timeout=timeout, opener=opener)


def require_data(response, operation):
    if not response or response.get("code") != 0:
        value = response or {}
        raise ApiError(
            value.get("code", -1),
            f"{operation}失败：{value.get('message', '无响应')}",
            kind=value.get("error_kind", "api"),
        )
    return response.get("data") or {}
