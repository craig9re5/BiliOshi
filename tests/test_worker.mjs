import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import worker from "../cloud/mobile-readonly/worker.js";

const WRITE_TOKEN = "w".repeat(24) + "_secret";
const READ_TOKEN = "r".repeat(24) + "_secret";

function createEnv(overrides = {}) {
  const store = new Map();
  return {
    BILIOSHI_KV: {
      async get(key, type) {
        const val = store.get(key) ?? null;
        return type === "text" || val === null ? val : JSON.parse(val);
      },
      async put(key, val) {
        store.set(key, val);
      },
    },
    WRITE_TOKEN,
    READ_TOKEN,
    ...overrides,
  };
}

test("HTML inline script syntax and CSP sha256 hash", async () => {
  const env = createEnv();
  const res = await worker.fetch(new Request("https://ro.example.test/"), env);
  assert.equal(res.status, 200);
  const html = await res.text();
  const csp = res.headers.get("Content-Security-Policy") || "";
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp), "script-src must not allow unsafe-inline");
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, "expected inline script block");
  const scriptBody = match[1];
  assert.doesNotThrow(() => new Function(scriptBody), "inline script must parse cleanly");
  const expectedHash = crypto.createHash("sha256").update(scriptBody, "utf8").digest("base64");
  assert.ok(csp.includes(`'sha256-${expectedHash}'`), "CSP hash must match inline script");
});

test("rejects weak tokens and missing bindings without leaking internal names", async () => {
  const weak = await worker.fetch(
    new Request("https://ro.example.test/health"),
    createEnv({ WRITE_TOKEN: "short" }),
  );
  assert.equal(weak.status, 500);
  const weakBody = await weak.text();
  assert.ok(!weakBody.includes("WRITE_TOKEN"), "500 response must not leak WRITE_TOKEN");
  assert.ok(!weakBody.includes("READ_TOKEN"), "500 response must not leak READ_TOKEN");

  const missingKv = await worker.fetch(
    new Request("https://ro.example.test/health"),
    createEnv({ BILIOSHI_KV: undefined }),
  );
  assert.equal(missingKv.status, 500);
  const missingBody = await missingKv.text();
  assert.ok(!missingBody.includes("BILIOSHI_KV"), "500 response must not leak BILIOSHI_KV");
});

test("mobile ergonomics, accessibility, staleness, and copy regressions", async () => {
  const env = createEnv();
  const res = await worker.fetch(new Request("https://ro.example.test/"), env);
  assert.equal(res.status, 200);
  const html = await res.text();

  // Safe-area insets
  for (const inset of [
    "env(safe-area-inset-top)",
    "env(safe-area-inset-right)",
    "env(safe-area-inset-bottom)",
    "env(safe-area-inset-left)",
  ]) {
    assert.ok(html.includes(inset), `missing ${inset} in .wrap padding`);
  }

  // Token input font-size 16px & no READ_TOKEN jargon in login HTML
  assert.match(html, /input\[type="password"\][\s\S]*?font-size:\s*16px/);
  assert.ok(!html.includes("READ_TOKEN"), "HTML must not leak READ_TOKEN env var name");
  assert.ok(html.includes("请输入访问口令"), "expected friendly token prompt");
  assert.ok(html.includes("设置 → 高级"), "expected desktop settings hint");
  assert.ok(html.includes('for: "ro-token-input"'), "expected explicit label association for token input");

  // Touch target >= 44px on button and .tab
  assert.match(html, /button\s*\{[\s\S]*?min-height:\s*44px/);
  assert.match(html, /\.tab\s*\{[\s\S]*?min-height:\s*44px/);

  // WCAG AA light-mode --ink-3
  assert.match(html, /--ink-3:\s*#596662/);

  // ARIA attributes & alert roles
  assert.ok(html.includes('role: "tablist"'), "expected role=tablist on account tabs");
  assert.ok(html.includes('role: "tab"'), "expected role=tab on account tab buttons");
  assert.ok(html.includes('"aria-selected"'), "expected aria-selected on account tab buttons");
  assert.ok(html.includes('role: "alert"'), "expected role=alert on error/warning banners");

  // Unified branding, staleness downgrade, chart copy, no hard .slice(0, 4)
  assert.ok(html.includes("<title>BiliOshi · 只读看板</title>"));
  assert.ok(!html.includes("ビリ推し"), "legacy brand string should be unified to BiliOshi");
  assert.ok(html.includes("上次同步时挂机中"), "stale snapshot must downgrade live green badge");
  assert.ok(html.includes("0 表示当天无新增，— 表示未记录"), "expected updated 7-day chart legend");
  assert.ok(html.includes(".g-fill.zero"), "expected crisp 2px zero baseline style");
  assert.ok(!html.includes(".slice(0, 4)"), "task titles must not be hard-truncated to 4 chars");

  // Cookie loop guard, 429 Retry-After, inline logout confirm, silent polling & tab scroll preservation
  assert.ok(html.includes("浏览器未能保存登录 Cookie"), "expected cookie-loop warning message");
  assert.ok(html.includes("Retry-After"), "expected Retry-After header handling for 429");
  assert.ok(html.includes("确认退出"), "expected inline logout confirmation step");
  assert.ok(html.includes("scrollLeft"), "expected tabs.scrollLeft preservation across re-renders");
  assert.ok(html.includes("fetchSnapshot({ silent: true })"), "background polling must be silent");
});

test("auth, ETag 304, chunked body limit, and rate limits", async () => {
  const env = createEnv();

  // /health
  const health = await worker.fetch(new Request("https://ro.example.test/health"), env);
  assert.equal(health.status, 200);

  // Unauthenticated read blocked
  const unauth = await worker.fetch(new Request("https://ro.example.test/api/snapshot"), env);
  assert.equal(unauth.status, 401);

  // Bad write token rejected & rate-limited
  for (let i = 0; i < 10; i += 1) {
    const bad = await worker.fetch(
      new Request("https://ro.example.test/api/snapshot", {
        method: "PUT",
        headers: {
          Authorization: "Bearer wrong",
          "CF-Connecting-IP": "198.51.100.1",
        },
        body: JSON.stringify({ schema: 1, accounts: [] }),
      }),
      env,
    );
    assert.equal(bad.status, 401);
  }
  const limitedWrite = await worker.fetch(
    new Request("https://ro.example.test/api/snapshot", {
      method: "PUT",
      headers: {
        Authorization: "Bearer wrong",
        "CF-Connecting-IP": "198.51.100.1",
      },
      body: JSON.stringify({ schema: 1, accounts: [] }),
    }),
    env,
  );
  assert.equal(limitedWrite.status, 429);

  // Oversized chunked stream without Content-Length is rejected with 413
  const bigStream = new ReadableStream({
    start(controller) {
      const chunk = new Uint8Array(64 * 1024);
      for (let i = 0; i < 5; i += 1) controller.enqueue(chunk);
      controller.close();
    },
  });
  const tooBig = await worker.fetch(
    new Request("https://ro.example.test/api/snapshot", {
      method: "PUT",
      duplex: "half",
      headers: {
        Authorization: `Bearer ${WRITE_TOKEN}`,
        "Content-Type": "application/json",
        "CF-Connecting-IP": "198.51.100.2",
      },
      body: bigStream,
    }),
    env,
  );
  assert.equal(tooBig.status, 413);

  // Valid write
  const payload = { schema: 1, generated_at: 1, accounts: [{ id: "acct-1" }] };
  const putOk = await worker.fetch(
    new Request("https://ro.example.test/api/snapshot", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${WRITE_TOKEN}`,
        "Content-Type": "application/json",
        "CF-Connecting-IP": "198.51.100.2",
      },
      body: JSON.stringify(payload),
    }),
    env,
  );
  assert.equal(putOk.status, 200);

  // Login failure rate limit + valid login
  const badLogin = await worker.fetch(
    new Request("https://ro.example.test/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.3" },
      body: JSON.stringify({ token: "nope" }),
    }),
    env,
  );
  assert.equal(badLogin.status, 401);

  const loginOk = await worker.fetch(
    new Request("https://ro.example.test/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.3" },
      body: JSON.stringify({ token: READ_TOKEN }),
    }),
    env,
  );
  assert.equal(loginOk.status, 200);
  const cookieHeader = loginOk.headers.get("Set-Cookie") || "";
  assert.ok(cookieHeader.includes("HttpOnly"));
  assert.ok(cookieHeader.includes("Secure"));
  const cookiePair = cookieHeader.split(";", 1)[0];

  // Read with cookie + ETag 304
  const getOk = await worker.fetch(
    new Request("https://ro.example.test/api/snapshot", {
      headers: { Cookie: cookiePair },
    }),
    env,
  );
  assert.equal(getOk.status, 200);
  const etag = getOk.headers.get("ETag");
  assert.ok(etag);
  assert.deepEqual(await getOk.json(), payload);

  const notModified = await worker.fetch(
    new Request("https://ro.example.test/api/snapshot", {
      headers: { Cookie: cookiePair, "If-None-Match": etag },
    }),
    env,
  );
  assert.equal(notModified.status, 304);

  // Logout clears cookie
  const logout = await worker.fetch(
    new Request("https://ro.example.test/api/logout", { method: "POST" }),
    env,
  );
  assert.equal(logout.status, 200);
  assert.ok((logout.headers.get("Set-Cookie") || "").includes("Max-Age=0"));
});
