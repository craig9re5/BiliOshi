/**
 * BiliOshi 手机只读看板 · Cloudflare Worker + KV
 *
 * 环境变量（Secrets）:
 *   - WRITE_TOKEN : 仅配置在电脑端 BiliOshi，用于 PUT /api/snapshot
 *   - READ_TOKEN  : 仅用于手机浏览器访问登录与 GET /api/snapshot
 * KV 绑定:
 *   - BILIOSHI_KV : 存储键 "snapshot:latest"
 */

const KV_KEY = "snapshot:latest";
const COOKIE_NAME = "bilioshi_ro";
const MAX_BODY_BYTES = 256 * 1024;
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const LOGIN_FAIL_LIMIT = 10;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_TRACK_MAX = 500;
const MIN_TOKEN_LENGTH = 16;
const loginFailures = new Map();
const writeFailures = new Map();
let cachedHtmlCsp = "";

function checkRateLimit(bucket, ip, nowMs) {
  const entry = bucket.get(ip);
  if (!entry) return { limited: false, retryAfter: 0 };
  if (nowMs >= entry.resetAt) {
    bucket.delete(ip);
    return { limited: false, retryAfter: 0 };
  }
  if (entry.count >= LOGIN_FAIL_LIMIT) {
    return { limited: true, retryAfter: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)) };
  }
  return { limited: false, retryAfter: 0 };
}

function recordFailure(bucket, ip, nowMs) {
  let entry = bucket.get(ip);
  if (!entry || nowMs >= entry.resetAt) {
    if (bucket.size >= LOGIN_TRACK_MAX) {
      for (const [k, v] of bucket) {
        if (nowMs >= v.resetAt) bucket.delete(k);
        if (bucket.size < LOGIN_TRACK_MAX) break;
      }
      if (bucket.size >= LOGIN_TRACK_MAX) {
        const oldestKey = bucket.keys().next().value;
        if (oldestKey !== undefined) bucket.delete(oldestKey);
      }
    }
    entry = { count: 0, resetAt: nowMs + LOGIN_WINDOW_MS };
  }
  entry.count += 1;
  bucket.set(ip, entry);
}

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cache-Control": "no-store",
};

function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function getHtmlCsp() {
  if (cachedHtmlCsp) return cachedHtmlCsp;
  const match = PAGE_HTML.match(/<script>([\s\S]*?)<\/script>/);
  const scriptBody = match ? match[1] : "";
  const hash = await sha256Bytes(scriptBody);
  cachedHtmlCsp =
    `default-src 'none'; script-src 'sha256-${toBase64(hash)}'; style-src 'unsafe-inline'; ` +
    "connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'";
  return cachedHtmlCsp;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...BASE_HEADERS,
      ...extraHeaders,
    },
  });
}

async function sha256Bytes(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return new Uint8Array(buf);
}

async function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const [da, db] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < da.length; i += 1) {
    diff |= da[i] ^ db[i];
  }
  return diff === 0;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function signSessionCookie(readToken, expiresAtMs) {
  const payload = String(expiresAtMs);
  const key = await hmacKey(readToken);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `${payload}.${toHex(new Uint8Array(sig))}`;
}

async function verifySessionCookie(cookieValue, readToken) {
  if (!cookieValue || typeof cookieValue !== "string") return false;
  const dot = cookieValue.indexOf(".");
  if (dot <= 0) return false;
  const expiresStr = cookieValue.slice(0, dot);
  const sigHex = cookieValue.slice(dot + 1);
  if (!/^\d+$/.test(expiresStr) || !/^[0-9a-f]{64}$/i.test(sigHex)) return false;
  const expiresAtMs = Number(expiresStr);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) return false;
  const expected = await signSessionCookie(readToken, expiresAtMs);
  return timingSafeEqual(cookieValue, expected);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function bearerToken(request) {
  const auth = request.headers.get("Authorization") || "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function buildCookieHeader(value, maxAge, isHttps) {
  const parts = [
    `${COOKIE_NAME}=${value}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

async function isReadAuthorized(request, readToken) {
  const bearer = bearerToken(request);
  if (bearer && (await timingSafeEqual(bearer, readToken))) {
    return true;
  }
  const cookies = parseCookies(request.headers.get("Cookie") || "");
  return verifySessionCookie(cookies[COOKIE_NAME], readToken);
}

async function readLimitedText(request, maxBytes) {
  const lenHeader = request.headers.get("Content-Length");
  if (lenHeader && Number(lenHeader) > maxBytes) {
    return { error: "Payload too large", status: 413 };
  }
  const body = request.body;
  if (body && typeof body.getReader === "function") {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    let text = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {}
          return { error: "Payload too large", status: 413 };
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
      return { text };
    } finally {
      try {
        reader.releaseLock();
      } catch {}
    }
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { error: "Payload too large", status: 413 };
  }
  return { text: new TextDecoder().decode(buf) };
}

function validateSnapshot(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (data.schema !== 1) return false;
  if (!Array.isArray(data.accounts)) return false;
  return true;
}

const PAGE_HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
<meta name="color-scheme" content="light dark" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-title" content="BiliOshi" />
<title>BiliOshi · 只读看板</title>
<style>
  :root {
    --bg: #f6f7f6;
    --surface: #ffffff;
    --surface-sunk: #eef1ef;
    --ink: #171d1b;
    --ink-2: #4c5854;
    --ink-3: #596662;
    --line: rgba(23, 29, 27, 0.1);
    --accent: #2d6763;
    --accent-soft: rgba(45, 103, 99, 0.12);
    --live: #237a57;
    --live-soft: rgba(35, 122, 87, 0.12);
    --warn: #b45d18;
    --warn-soft: rgba(180, 93, 24, 0.12);
    --danger: #b43636;
    --danger-soft: rgba(180, 54, 54, 0.12);
    --radius: 14px;
    --shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #111514;
      --surface: #181d1b;
      --surface-sunk: #202624;
      --ink: #edf1ef;
      --ink-2: #b5c0bc;
      --ink-3: #7e8b86;
      --line: rgba(255, 255, 255, 0.1);
      --accent: #5ba8a1;
      --accent-soft: rgba(91, 168, 161, 0.16);
      --live: #58b88e;
      --live-soft: rgba(88, 184, 142, 0.16);
      --warn: #e59a4b;
      --warn-soft: rgba(229, 154, 75, 0.16);
      --danger: #e26f6f;
      --danger-soft: rgba(226, 111, 111, 0.16);
      --shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: var(--bg);
    color: var(--ink);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .wrap {
    max-width: 680px;
    margin: 0 auto;
    padding: max(14px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(40px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 4px 2px 12px;
  }
  .brand {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }
  .brand h1 {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .brand span {
    font-size: 12px;
    color: var(--ink-3);
    white-space: nowrap;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .action-sep {
    width: 1px;
    height: 20px;
    background: var(--line);
    margin: 0 2px;
  }
  button {
    font: inherit;
    font-size: 13px;
    min-height: 44px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    padding: 8px 14px;
    cursor: pointer;
  }
  button.primary {
    background: var(--accent);
    border-color: transparent;
    color: #ffffff;
    font-weight: 600;
  }
  button.ghost {
    background: transparent;
    border-color: var(--line);
    color: var(--ink-2);
  }
  button.danger-btn {
    background: var(--danger-soft);
    border-color: transparent;
    color: var(--danger);
    font-weight: 600;
  }
  button:disabled { opacity: 0.55; cursor: default; }
  .card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: 14px;
    box-shadow: var(--shadow);
    margin-bottom: 12px;
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    border-radius: 12px;
    font-size: 13px;
    margin-bottom: 12px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink-2);
  }
  .banner.warn {
    background: var(--warn-soft);
    border-color: transparent;
    color: var(--warn);
    font-weight: 500;
  }
  .banner.danger {
    background: var(--danger-soft);
    border-color: transparent;
    color: var(--danger);
    font-weight: 500;
  }
  .tabs {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding-bottom: 4px;
    margin-bottom: 10px;
    scrollbar-width: none;
  }
  .tabs::-webkit-scrollbar { display: none; }
  .tab {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 8px 14px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink-2);
    font-size: 13px;
  }
  .tab.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--ink);
    font-weight: 600;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ink-3);
  }
  .dot.live { background: var(--live); }
  .dot.warn { background: var(--warn); }
  .acct-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
  }
  .acct-name {
    font-size: 16px;
    font-weight: 700;
  }
  .acct-sub {
    font-size: 12px;
    color: var(--ink-3);
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    background: var(--surface-sunk);
    color: var(--ink-2);
    white-space: nowrap;
  }
  .pill.live { background: var(--live-soft); color: var(--live); }
  .pill.warn { background: var(--warn-soft); color: var(--warn); }
  .pill.danger { background: var(--danger-soft); color: var(--danger); }
  .pill.accent { background: var(--accent-soft); color: var(--accent); }
  .metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 12px;
  }
  .metric {
    background: var(--surface-sunk);
    border-radius: 10px;
    padding: 9px 10px;
  }
  .metric-k {
    font-size: 11px;
    color: var(--ink-3);
  }
  .metric-v {
    margin-top: 2px;
    font-size: 16px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .daily-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .sec-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    margin: 4px 2px 8px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .room {
    padding: 12px 14px;
    margin-bottom: 8px;
  }
  .room-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .room-title {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .room-name {
    font-size: 14px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .medal {
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--surface-sunk);
    color: var(--ink-2);
    white-space: nowrap;
  }
  .medal.lit {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .room-tasks {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .task-chip {
    font-size: 11px;
    padding: 3px 7px;
    border-radius: 6px;
    background: var(--surface-sunk);
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
    max-width: 100%;
    overflow-wrap: anywhere;
    line-height: 1.35;
  }
  .task-chip.done {
    background: var(--live-soft);
    color: var(--live);
  }
  .room-warn {
    margin-top: 7px;
    font-size: 12px;
    color: var(--warn);
  }
  .growth-bars {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 6px;
    align-items: end;
    padding-top: 8px;
  }
  .g-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  .g-val {
    font-size: 11px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }
  .g-track {
    width: 100%;
    height: 64px;
    border-radius: 8px;
    background: var(--surface-sunk);
    display: flex;
    align-items: flex-end;
    overflow: hidden;
  }
  .g-fill {
    width: 100%;
    background: var(--accent);
    border-radius: 8px 8px 0 0;
    min-height: 4px;
  }
  .g-fill.zero {
    height: 2px !important;
    min-height: 2px;
    background: var(--ink-3);
    opacity: 0.55;
    border-radius: 2px;
  }
  .g-fill.empty {
    height: 0 !important;
    min-height: 0;
  }
  .g-day {
    font-size: 11px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }
  .login-box {
    max-width: 380px;
    margin: 60px auto 0;
  }
  .login-box h2 {
    margin: 0 0 6px;
    font-size: 18px;
  }
  .login-box p {
    margin: 0 0 14px;
    font-size: 13px;
    color: var(--ink-2);
  }
  .field-label {
    display: block;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    margin-bottom: 6px;
  }
  .input-group {
    display: flex;
    align-items: stretch;
    gap: 8px;
    margin-bottom: 12px;
  }
  input[type="password"],
  input[type="text"] {
    flex: 1 1 auto;
    min-width: 0;
    height: 44px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--surface-sunk);
    color: var(--ink);
    font: inherit;
    font-size: 16px;
  }
  .toggle-btn {
    flex: 0 0 auto;
    white-space: nowrap;
  }
  .err {
    color: var(--danger);
    font-size: 13px;
    margin-top: 10px;
  }
  .empty {
    text-align: center;
    padding: 26px 12px;
    color: var(--ink-3);
    font-size: 13px;
  }
</style>
</head>
<body>
<div class="wrap" id="app"></div>
<script>
(function () {
  const app = document.getElementById("app");
  let state = {
    auth: "loading",
    snapshot: null,
    selectedId: null,
    error: "",
    busy: false,
    etag: "",
    confirmLogout: false,
    showToken: false,
    tokenDraft: "",
  };
  let inFlight = false;
  let justLoggedIn = false;

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    if (Array.isArray(children)) {
      for (const child of children) {
        if (child !== null && child !== undefined && child !== false) {
          node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
        }
      }
    }
    return node;
  }

  function relTime(ts) {
    if (!Number.isFinite(ts) || ts <= 0) return "尚未同步";
    const diff = Math.max(0, Math.floor(Date.now() / 1000 - ts));
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + " 分钟前";
    if (diff < 86400) return Math.floor(diff / 3600) + " 小时前";
    return new Date(ts * 1000).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
  }

  function absTime(ts) {
    if (!Number.isFinite(ts) || ts <= 0) return "";
    return new Date(ts * 1000).toLocaleString("zh-CN", { hour12: false });
  }

  function isAlertAccount(acct) {
    return Boolean((acct.safety && acct.safety.blocked) || !acct.signed_in || acct.state === "needs_login");
  }

  function accountAlertText(acct, otherNames) {
    let base = "";
    if (acct.safety && acct.safety.blocked) {
      const title = acct.safety.kind_label || "保护暂停";
      base = acct.safety.reason ? title + "：" + acct.safety.reason : title + "，请在电脑端处理";
    } else {
      base = "登录已失效，请在电脑端重新扫码";
    }
    if (otherNames.length) {
      return base + "（另有 " + otherNames.join("、") + " 需本机处理）";
    }
    return base;
  }

  function accountStatusBadge(acct, stale) {
    if (acct.safety && acct.safety.blocked) return { text: acct.safety.kind_label || "保护暂停", cls: "danger" };
    if (!acct.signed_in || acct.state === "needs_login") return { text: "需要重新扫码", cls: "danger" };
    if (acct.paused || acct.state === "paused" || acct.state === "global_paused") return { text: "已暂停", cls: "warn" };
    if (acct.running) return stale ? { text: "上次同步时挂机中", cls: "warn" } : { text: "挂机中", cls: "live" };
    return { text: "空闲", cls: "" };
  }

  function roomTone(room, stale) {
    if (room.warning) return { text: room.phase || "需处理", cls: "warn", tier: 0 };
    if (room.heartbeat_healthy) return stale ? { text: "上次同步时挂机中", cls: "warn", tier: 1 } : { text: "挂机中", cls: "live", tier: 1 };
    if (room.active) return { text: room.phase || "连接中", cls: stale ? "" : "accent", tier: 1 };
    if (room.live_status === 1 && room.daily_complete) return { text: "今日已完成", cls: "live", tier: 2 };
    if (room.live_status === 1) return { text: room.phase || "直播中", cls: "accent", tier: 2 };
    return { text: room.phase || "未开播", cls: "", tier: 3 };
  }

  function rateLimitMessage(res) {
    const raw = Number(res.headers.get("Retry-After"));
    if (Number.isFinite(raw) && raw > 0) {
      return "操作过于频繁，请约 " + Math.ceil(raw) + " 秒后再试";
    }
    return "操作过于频繁，请稍后再试";
  }

  async function fetchSnapshot(opts) {
    const silent = Boolean(opts && opts.silent);
    if (inFlight) return;
    inFlight = true;
    if (!silent) {
      state.busy = true;
      render();
    }
    let shouldRender = !silent;
    try {
      const headers = state.etag ? { "If-None-Match": state.etag } : {};
      const res = await fetch("/api/snapshot", { credentials: "same-origin", headers });
      if (res.status === 401) {
        const cookieBlocked = justLoggedIn;
        justLoggedIn = false;
        state = {
          auth: "login",
          snapshot: null,
          selectedId: null,
          error: cookieBlocked ? "浏览器未能保存登录 Cookie，请关闭无痕模式或允许本站 Cookie" : "",
          busy: false,
          etag: "",
          confirmLogout: false,
          showToken: false,
          tokenDraft: "",
        };
        shouldRender = true;
        return;
      }
      if (res.status === 429) {
        state.error = rateLimitMessage(res);
        shouldRender = true;
        return;
      }
      if (res.status === 304) {
        justLoggedIn = false;
        state.auth = "ok";
        if (state.error) {
          state.error = "";
          shouldRender = true;
        }
        return;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      justLoggedIn = false;
      state.etag = res.headers.get("ETag") || "";
      state.auth = "ok";
      state.snapshot = data;
      state.error = "";
      state.tokenDraft = "";
      const accounts = Array.isArray(data.accounts) ? data.accounts : [];
      if (accounts.length && !accounts.some((a) => a.id === state.selectedId)) {
        state.selectedId = accounts[0].id;
      }
      shouldRender = true;
    } catch (err) {
      const nextErr = "拉取快照失败，请检查网络连接";
      if (!silent || state.error !== nextErr) {
        state.error = nextErr;
        shouldRender = true;
      }
    } finally {
      inFlight = false;
      if (!silent) state.busy = false;
      if (shouldRender) render();
    }
  }

  async function doLogin(token) {
    state.busy = true;
    state.error = "";
    state.tokenDraft = token;
    render();
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        state.error = res.status === 401
          ? "访问口令不正确"
          : res.status === 429
            ? rateLimitMessage(res)
            : "登录请求失败";
        state.busy = false;
        render();
        return;
      }
      justLoggedIn = true;
      state.tokenDraft = "";
      state.showToken = false;
      state.busy = false;
      await fetchSnapshot();
    } catch {
      state.error = "网络异常，无法登录";
      state.busy = false;
      render();
    }
  }

  async function doLogout() {
    justLoggedIn = false;
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    state = {
      auth: "login",
      snapshot: null,
      selectedId: null,
      error: "",
      busy: false,
      etag: "",
      confirmLogout: false,
      showToken: false,
      tokenDraft: "",
    };
    render();
  }

  function renderLogin() {
    let inputNode;
    let toggleNode;
    const form = el("form", {
      class: "card login-box",
      novalidate: "true",
      onSubmit: (e) => {
        e.preventDefault();
        const val = inputNode ? inputNode.value.trim() : "";
        if (!val) {
          state.tokenDraft = "";
          state.error = "请输入访问口令";
          render();
          const focused = document.getElementById("ro-token-input");
          if (focused) focused.focus();
          return;
        }
        doLogin(val);
      },
    }, [
      el("h2", { text: "BiliOshi · 手机只读看板" }),
      el("p", { text: "请输入访问口令查看本机同步的账号状态。可在电脑端「设置 → 高级」查看或配置。" }),
      el("label", { class: "field-label", for: "ro-token-input", text: "访问口令" }),
      el("div", { class: "input-group" }, [
        (inputNode = el("input", {
          id: "ro-token-input",
          type: state.showToken ? "text" : "password",
          value: state.tokenDraft || "",
          placeholder: "请输入访问口令",
          autocomplete: "current-password",
          onInput: () => { state.tokenDraft = inputNode.value; },
        })),
        (toggleNode = el("button", {
          type: "button",
          class: "toggle-btn",
          "aria-pressed": state.showToken ? "true" : "false",
          "aria-label": state.showToken ? "隐藏访问口令" : "显示访问口令",
          text: state.showToken ? "隐藏" : "显示",
          onClick: () => {
            state.showToken = !state.showToken;
            inputNode.type = state.showToken ? "text" : "password";
            toggleNode.setAttribute("aria-pressed", state.showToken ? "true" : "false");
            toggleNode.setAttribute("aria-label", state.showToken ? "隐藏访问口令" : "显示访问口令");
            toggleNode.textContent = state.showToken ? "隐藏" : "显示";
          },
        })),
      ]),
      el("button", { type: "submit", class: "primary", style: "width:100%;", disabled: state.busy ? "true" : null, text: state.busy ? "验证中…" : "进入看板" }),
      state.error ? el("div", { class: "err", role: "alert", text: state.error }) : null,
    ]);
    app.replaceChildren(form);
  }

  function renderDashboard() {
    const prevTabs = app.querySelector(".tabs");
    const prevTabsScroll = prevTabs ? prevTabs.scrollLeft : 0;

    const snap = state.snapshot || {};
    const actionNodes = [
      el("button", {
        type: "button",
        disabled: state.busy ? "true" : null,
        text: state.busy ? "刷新中…" : "刷新",
        onClick: () => { state.confirmLogout = false; fetchSnapshot(); },
      }),
      el("span", { class: "action-sep", "aria-hidden": "true" }),
    ];
    if (state.confirmLogout) {
      actionNodes.push(
        el("button", {
          type: "button",
          class: "danger-btn",
          "aria-label": "确认退出只读看板",
          text: "确认退出",
          onClick: doLogout,
        }),
        el("button", {
          type: "button",
          class: "ghost",
          text: "取消",
          onClick: () => { state.confirmLogout = false; render(); },
        }),
      );
    } else {
      actionNodes.push(
        el("button", {
          type: "button",
          class: "ghost",
          text: "退出",
          onClick: () => { state.confirmLogout = true; render(); },
        }),
      );
    }

    const top = el("div", { class: "topbar" }, [
      el("div", { class: "brand" }, [
        el("h1", { text: "BiliOshi" }),
        el("span", { text: "只读看板" }),
      ]),
      el("div", { class: "actions" }, actionNodes),
    ]);

    const nodes = [top];
    if (state.error) {
      nodes.push(el("div", { class: "banner danger", role: "alert" }, [el("span", { text: state.error })]));
    }
    if (snap.empty) {
      nodes.push(el("div", { class: "card empty", text: "云端尚未收到任何同步快照，请先在电脑端 BiliOshi 点击「立即同步」。" }));
      app.replaceChildren(...nodes);
      return;
    }

    const genAt = Number(snap.generated_at || 0);
    const age = genAt > 0 ? Math.max(0, Date.now() / 1000 - genAt) : Infinity;
    const stale = age > 600;
    nodes.push(el("div", { class: stale ? "banner warn" : "banner", role: stale ? "alert" : null }, [
      el("span", { text: (stale ? "数据可能滞后（电脑离线或暂停同步）· " : "快照更新于 ") + relTime(genAt) }),
      el("span", { text: absTime(genAt) }),
    ]));

    const accounts = Array.isArray(snap.accounts) ? snap.accounts : [];
    if (!accounts.length) {
      nodes.push(el("div", { class: "card empty", text: "当前快照中没有已添加的账号。" }));
      app.replaceChildren(...nodes);
      return;
    }

    const acct = accounts.find((a) => a.id === state.selectedId) || accounts[0];
    const selectedAlert = isAlertAccount(acct);
    const otherAlertNames = accounts.filter((a) => a.id !== acct.id && isAlertAccount(a)).map((a) => a.name);
    if (!selectedAlert && otherAlertNames.length) {
      nodes.push(el("div", { class: "banner danger", role: "alert" }, [
        el("span", { text: "需要本机处理：" + otherAlertNames.join("、") + " 存在保护暂停或登录失效" }),
      ]));
    }

    if (accounts.length > 1) {
      nodes.push(el("div", { class: "tabs", role: "tablist", "aria-label": "账号切换" }, accounts.map((a) => {
        const b = accountStatusBadge(a, stale);
        const dotCls = b.cls === "live" ? "dot live" : (b.cls === "warn" || b.cls === "danger" ? "dot warn" : "dot");
        const active = a.id === state.selectedId;
        return el("button", {
          type: "button",
          role: "tab",
          "aria-selected": active ? "true" : "false",
          class: "tab" + (active ? " active" : ""),
          onClick: () => { state.selectedId = a.id; state.confirmLogout = false; render(); },
        }, [
          el("i", { class: dotCls, "aria-hidden": "true" }),
          el("span", { text: a.name }),
        ]);
      })));
    }

    const badge = accountStatusBadge(acct, stale);
    const prof = acct.profile || {};
    const daily = acct.daily || {};
    const levelText = prof.level != null ? "Lv." + prof.level : "—";
    const coinsText = prof.coins != null ? String(prof.coins) : "—";
    const gainText = typeof acct.today_gain === "number" ? "+" + acct.today_gain : "待核验";

    const acctCard = el("section", { class: "card" }, [
      el("div", { class: "acct-head" }, [
        el("div", {}, [
          el("div", { class: "acct-name", text: acct.name }),
          el("div", { class: "acct-sub", text: (acct.uid ? "UID " + acct.uid + " · " : "") + "关注 " + (acct.room_count || 0) + " 位主播" + (acct.live_room_count ? " · " + acct.live_room_count + " 房直播中" : "") }),
        ]),
        !selectedAlert ? el("span", { class: "pill " + badge.cls, text: badge.text }) : null,
      ]),
      selectedAlert
        ? el("div", { class: "banner danger", role: "alert", style: "margin-bottom:10px;" }, [
          el("span", { text: accountAlertText(acct, otherAlertNames) }),
        ])
        : null,
      el("div", { class: "metrics" }, [
        el("div", { class: "metric" }, [el("div", { class: "metric-k", text: "今日亲密度" }), el("div", { class: "metric-v", text: gainText })]),
        el("div", { class: "metric" }, [el("div", { class: "metric-k", text: "硬币余额" }), el("div", { class: "metric-v", text: coinsText })]),
        el("div", { class: "metric" }, [el("div", { class: "metric-k", text: "账号等级" }), el("div", { class: "metric-v", text: levelText })]),
      ]),
      el("div", { class: "daily-pills" }, [
        el("span", { class: "pill " + (daily.login ? "live" : ""), text: "登录 " + (daily.login ? "✓" : "·") }),
        el("span", { class: "pill " + (daily.watch ? "live" : ""), text: "看视频 " + (daily.watch ? "✓" : "·") }),
        el("span", { class: "pill " + (daily.share ? "live" : ""), text: "分享 " + (daily.share ? "✓" : "·") }),
        el("span", { class: "pill " + ((daily.coins_count || 0) >= 5 ? "live" : ""), text: "投币 " + (daily.coins_count || 0) + "/5" }),
        daily.is_today ? el("span", { class: "pill accent", text: "今日经验 +" + (daily.earned_exp || 0) }) : null,
      ]),
    ]);
    nodes.push(acctCard);

    const growth = acct.growth_7d || {};
    if (growth.available && Array.isArray(growth.totals) && growth.totals.length) {
      const maxVal = Math.max(1, ...growth.totals.map((d) => (typeof d.total === "number" ? d.total : 0)));
      nodes.push(el("div", { class: "sec-title" }, [
        el("span", { text: "近 7 日亲密度" }),
        el("span", { style: "font-weight:400;font-size:12px;", text: "0 表示当天无新增，— 表示未记录" }),
      ]));
      nodes.push(el("section", { class: "card" }, [
        el("div", { class: "growth-bars" }, growth.totals.map((d) => {
          const has = typeof d.total === "number";
          const isZero = has && d.total <= 0;
          const pct = has && d.total > 0 ? Math.max(4, Math.round((d.total / maxVal) * 100)) : 0;
          const fillCls = !has ? "g-fill empty" : (isZero ? "g-fill zero" : "g-fill");
          return el("div", { class: "g-col" }, [
            el("div", { class: "g-val", text: has ? (d.total > 0 ? "+" + d.total : "0") : "—" }),
            el("div", { class: "g-track" }, [
              el("div", { class: fillCls, style: has && d.total > 0 ? "height:" + pct + "%" : "" }),
            ]),
            el("div", { class: "g-day", text: String(d.day || "").slice(5) }),
          ]);
        })),
      ]));
    }

    const rooms = Array.isArray(acct.rooms) ? acct.rooms.slice() : [];
    rooms.sort((a, b) => roomTone(a, stale).tier - roomTone(b, stale).tier);
    nodes.push(el("div", { class: "sec-title" }, [
      el("span", { text: "直播间与粉丝牌" }),
      el("span", { style: "font-weight:400;font-size:12px;", text: rooms.length + " 个房间" }),
    ]));

    if (!rooms.length) {
      nodes.push(el("div", { class: "card empty", text: "该账号暂未添加关注主播。" }));
    } else {
      for (const room of rooms) {
        const tone = roomTone(room, stale);
        const taskChips = Array.isArray(room.tasks) ? room.tasks.map((t) => {
          const m = String(t.sub_title || "").match(/(\d+\s*\/\s*\d+)/);
          const label = String(t.title || "").trim() + (m ? " " + m[1].replace(/\s+/g, "") : (t.is_done ? " ✓" : ""));
          return el("span", { class: "task-chip" + (t.is_done ? " done" : ""), text: label });
        }) : [];
        if (typeof room.intimacy_gain === "number") {
          taskChips.unshift(el("span", { class: "task-chip done", text: "亲密度 +" + room.intimacy_gain }));
        }
        nodes.push(el("section", { class: "card room" }, [
          el("div", { class: "room-top" }, [
            el("div", { class: "room-title" }, [
              el("span", { class: "room-name", text: room.name || ("房间 " + room.room) }),
              room.medal_name
                ? el("span", { class: "medal" + (room.is_lighted === 1 ? " lit" : ""), text: room.medal_name + " Lv." + (room.medal_level || 0) })
                : null,
            ]),
            el("span", { class: "pill " + tone.cls, text: tone.text }),
          ]),
          taskChips.length ? el("div", { class: "room-tasks" }, taskChips) : null,
          room.warning ? el("div", { class: "room-warn", role: "alert", text: room.warning }) : null,
        ]));
      }
    }

    app.replaceChildren(...nodes);
    const nextTabs = app.querySelector(".tabs");
    if (nextTabs && prevTabsScroll > 0) nextTabs.scrollLeft = prevTabsScroll;
  }

  function render() {
    if (state.auth === "loading") {
      app.replaceChildren(el("div", { class: "card empty", text: "正在加载只读看板…" }));
      return;
    }
    if (state.auth === "login") {
      renderLogin();
      return;
    }
    renderDashboard();
  }

  fetchSnapshot();
  window.setInterval(() => {
    if (state.auth === "ok" && document.visibilityState === "visible" && !inFlight && !state.busy) {
      fetchSnapshot({ silent: true });
    }
  }, 60000);
})();
</script>
</body>
</html>`;

export default {
  async fetch(request, env) {
    if (!env.BILIOSHI_KV || !env.WRITE_TOKEN || !env.READ_TOKEN) {
      return jsonResponse({ ok: false, error: "服务尚未完成配置" }, 500);
    }
    if (String(env.WRITE_TOKEN).length < MIN_TOKEN_LENGTH || String(env.READ_TOKEN).length < MIN_TOKEN_LENGTH) {
      return jsonResponse({ ok: false, error: "服务安全配置无效" }, 500);
    }
    const url = new URL(request.url);
    const isHttps = url.protocol === "https:";
    const path = url.pathname;

    if (request.method === "GET" && path === "/health") {
      return jsonResponse({ ok: true });
    }

    if (request.method === "PUT" && path === "/api/snapshot") {
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const nowMs = Date.now();
      const writeLimit = checkRateLimit(writeFailures, clientIp, nowMs);
      if (writeLimit.limited) {
        return jsonResponse(
          { ok: false, error: "Too Many Requests" },
          429,
          { "Retry-After": String(writeLimit.retryAfter) },
        );
      }
      const token = bearerToken(request);
      if (!(await timingSafeEqual(token, env.WRITE_TOKEN))) {
        recordFailure(writeFailures, clientIp, nowMs);
        return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
      }
      writeFailures.delete(clientIp);
      const body = await readLimitedText(request, MAX_BODY_BYTES);
      if (body.error) {
        return jsonResponse({ ok: false, error: body.error }, body.status);
      }
      let parsed;
      try {
        parsed = JSON.parse(body.text);
      } catch {
        return jsonResponse({ ok: false, error: "Invalid JSON" }, 400);
      }
      if (!validateSnapshot(parsed)) {
        return jsonResponse({ ok: false, error: "Invalid snapshot schema" }, 400);
      }
      await env.BILIOSHI_KV.put(KV_KEY, JSON.stringify(parsed));
      return jsonResponse({ ok: true, received_at: Date.now() / 1000 });
    }

    if (request.method === "POST" && path === "/api/login") {
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const nowMs = Date.now();
      const limit = checkRateLimit(loginFailures, clientIp, nowMs);
      if (limit.limited) {
        return jsonResponse(
          { ok: false, error: "Too Many Requests" },
          429,
          { "Retry-After": String(limit.retryAfter) },
        );
      }
      const body = await readLimitedText(request, 4096);
      if (body.error) {
        return jsonResponse({ ok: false, error: body.error }, body.status);
      }
      let parsed = {};
      try {
        parsed = JSON.parse(body.text || "{}");
      } catch {
        return jsonResponse({ ok: false, error: "Invalid JSON" }, 400);
      }
      const ok = await timingSafeEqual(String(parsed.token || ""), env.READ_TOKEN);
      if (!ok) {
        recordFailure(loginFailures, clientIp, nowMs);
        return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
      }
      loginFailures.delete(clientIp);
      const expiresAtMs = nowMs + SESSION_TTL_SECONDS * 1000;
      const cookieVal = await signSessionCookie(env.READ_TOKEN, expiresAtMs);
      return jsonResponse(
        { ok: true },
        200,
        { "Set-Cookie": buildCookieHeader(cookieVal, SESSION_TTL_SECONDS, isHttps) },
      );
    }

    if (request.method === "POST" && path === "/api/logout") {
      return jsonResponse(
        { ok: true },
        200,
        { "Set-Cookie": buildCookieHeader("", 0, isHttps) },
      );
    }

    if (request.method === "GET" && path === "/api/snapshot") {
      if (!(await isReadAuthorized(request, env.READ_TOKEN))) {
        return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
      }
      const raw = await env.BILIOSHI_KV.get(KV_KEY, "text");
      if (!raw) {
        return jsonResponse({ ok: true, empty: true });
      }
      const etag = '"' + toHex(await sha256Bytes(raw)).slice(0, 32) + '"';
      if (request.headers.get("If-None-Match") === etag) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etag,
            ...BASE_HEADERS,
          },
        });
      }
      return new Response(raw, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          ETag: etag,
          ...BASE_HEADERS,
        },
      });
    }

    if (request.method === "GET" && (path === "/" || path === "/index.html")) {
      return new Response(PAGE_HTML, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": await getHtmlCsp(),
          ...BASE_HEADERS,
        },
      });
    }

    return jsonResponse({ ok: false, error: "Not Found" }, 404);
  },
};
