/* Development preview only. Never imported by production index.html or frozen builds. */
(function () {
  const now = Date.now() / 1000;
  const todayStr = new Date((now + 8 * 3600) * 1000).toISOString().slice(0, 10);
  const task = (title, current, total) => ({ title, sub_title: `${current} / ${total}`, is_done: current >= total });
  const makeRow = (name, room, uid, medal, level, gain, points, cap, opts = {}) => ({
    name, room, uid, medal_name: medal, medal_level: level, is_lighted: opts.lighted === undefined ? 1 : opts.lighted,
    live_status: opts.live ? 1 : 0, title: opts.title || "", area_name: "才艺", live_duration: opts.live ? "01:23:40" : "",
    active: Boolean(opts.live), heartbeat_healthy: Boolean(opts.live && !opts.offline), started: opts.live ? now - 2520 : 0,
    last_heartbeat: now - 12, beats: 41, intimacy_gain: opts.live ? gain : 0, day_limit: 1500,
    intimacy: points, next_intimacy: cap, tasks_stale: false, watch_mode: opts.watchMode || "account",
    room_blocks: opts.roomBlocks || [],
    tasks: opts.live ? [task("发送弹幕", opts.dm ?? 5, 5), task("直播点赞", opts.like ?? 8, 10), task("观看直播", opts.watch ?? 30, 30)] : [],
  });

  const mkDaily = (login, watch, share, coins) => {
    const ledger = { login, watch, share, coins_count: coins, coins_exp: coins * 10, earned_exp: (login ? 5 : 0) + (watch ? 5 : 0) + (share ? 5 : 0) + coins * 10 };
    return { ok: true, day: todayStr, updated: now - 60, user: { name: "", uid: 0, level: 5, current_exp: 12400, next_exp: 20000, coins: 22 },
      ledger, ledger_before: { coins_count: 0 }, days_to_next_level: 38, tasks: [] };
  };

  const accState = (id, uid, name, settings, rows, opts = {}) => ({
    id, uid, name, signed_in: true, status: "ok", state: opts.running ? "running" : "idle",
    running: Boolean(opts.running), engine_active: Boolean(opts.running), auto_watch: settings.auto_watch,
    auto_daily_exp: settings.auto_daily_exp, do_coin: settings.do_coin, coin_target: settings.coin_target,
    notify_on_live: settings.notify_on_live, paused: false, global_paused: false, safety: { blocked: false },
    settings, rows, daily: mkDaily(!!opts.login, !!opts.watch, !!opts.share, opts.coins || 0),
    user: { name, uid, level: 5, current_exp: 12400, next_exp: 20000, coins: opts.balance || 22 },
    last_checked_at: now - 120, room_count: rows.length,
  });

  const baseSettings = (over = {}) => ({
    auto_watch: true, auto_revive: true, auto_danmaku_intimacy: true, auto_like: false, auto_wear: true,
    auto_daily_exp: true, do_coin: false, coin_target: 2, prefer_medals: true, coin_with_like: false,
    notify_on_live: true, run_mode: "stable", check_minutes: 5, autostart: false, auto_update: true, ...over,
  });

  const accountsData = {
    "uid-demo": accState("uid-demo", 10001, "小满", baseSettings(), [
      makeRow("星野明里", 2104801, 101, "观星台", 12, 420, 1280, 3000, { live: true, title: "深夜歌回 · 安静听歌写代码", dm: 5, like: 8, watch: 30 }),
      makeRow("白石琴音", 2104802, 102, "音符", 9, 315, 640, 2000, { live: true, title: "周末电台与读者来信", dm: 5, like: 3, watch: 12,
        roomBlocks: [{ kind: "danmaku", kind_label: "弹幕互动受限", reason: "此房间上一条弹幕结果未确认，已暂停本房间弹幕；看播继续。" }] }),
      makeRow("夏目凛", 2104803, 104, "风铃", 8, 286, 980, 2400, { live: true, title: "晚间速写练习", dm: 4, like: 10, watch: 24, watchMode: "watch" }),
      makeRow("深海鲸", 2104804, 103, "海潮", 6, 0, 210, 1400, { live: false }),
      makeRow("森川遥", 2104805, 105, "青叶", 10, 0, 550, 2400, { live: false, watchMode: "notify" }),
      makeRow("樱庭澪", 2104806, 106, "花见", 7, 0, 610, 1600, { live: false }),
    ], { running: true, login: true, watch: true, share: false, coins: 2, balance: 22 }),
    "uid-second": accState("uid-second", 20002, "星野小号", baseSettings({ auto_watch: false, auto_revive: false, auto_danmaku_intimacy: false, auto_wear: false }), [
      makeRow("深海鲸", 2104804, 103, "海潮", 4, 0, 120, 1200, { live: false }),
      makeRow("樱庭澪", 2104806, 106, "花见", 3, 0, 80, 600, { live: false }),
    ], { running: false, login: true, watch: false, share: false, coins: 0, balance: 18 }),
  };
  accountsData["uid-demo"].daily.user = accountsData["uid-demo"].user;
  accountsData["uid-second"].daily.user = accountsData["uid-second"].user;

  let activeId = "uid-demo";
  let viewId = "uid-demo";
  const tickets = new Map();
  const undoStore = new Map();
  let seq = 1;
  const token = () => `demo-ticket-${seq++}`;
  const planSummary = (cfg, running, paused) => {
    const mode = !cfg.auto_watch ? (cfg.notify_on_live ? "notify" : "off") : (cfg.auto_revive || cfg.auto_danmaku_intimacy || cfg.auto_like) ? "interact" : "watch";
    const modeLabel = mode === "interact" ? "观看与互动" : mode === "watch" ? "自动观看" : "仅开播提醒";
    const dailyOn = cfg.auto_daily_exp && !paused;
    const coinLabel = dailyOn && cfg.do_coin ? `每日最多投 ${cfg.coin_target} 枚` : "自动投币已关闭";
    return { mode, raw_mode: mode, mode_label: modeLabel, paused, running,
      scope_text: paused ? "本账号全部自动任务已暂停" : `${modeLabel}${running ? "" : "（当前未运行）"} · ${dailyOn ? "每日签到已开启" : "自动签到已关闭"} · ${coinLabel}`,
      mode_description: mode === "interact" ? "观看并按需发送弹幕。" : mode === "watch" ? "看播，不发弹幕。" : "只提醒。" };
  };
  const dailyPlanSummary = (a) => {
    const d = a.daily, l = d.ledger, s = a.settings;
    const targetCoins = s.do_coin ? Math.min(5, s.coin_target) : 0;
    const progress = (l.login ? 5 : 0) + (l.watch ? 5 : 0) + (l.share ? 5 : 0) + Math.min(l.coins_count, targetCoins) * 10;
    const target = 15 + (s.auto_daily_exp ? targetCoins * 10 : 0);
    return { is_today: true, day: todayStr, ledger: l, login_done: l.login, watch_done: l.watch, share_done: l.share,
      coins_count: l.coins_count, coins_exp: l.coins_exp, earned_exp: l.earned_exp, platform_limit: 65,
      plan_target_exp: target, plan_progress: progress, target_coin_count: targetCoins, auto_daily_exp: s.auto_daily_exp,
      pending_settlement: Boolean(d.pending_settlement), plan_done: l.login && l.watch && l.share && (!targetCoins || l.coins_count >= targetCoins) };
  };

  const events = [];
  const addEvent = (accountId, record) => {
    const a = accountsData[accountId] || accountsData["uid-demo"];
    events.unshift({
      id: `ev-${seq++}`, ts: Date.now() / 1000, day: todayStr, room: null, member: "", source: "auto", group: "task",
      status: "confirmed", attention: false, count: 1, account_id: accountId, account_name: a.name, ...record,
    });
  };
  addEvent("uid-demo", { room: 2104802, name: "白石琴音", source: "auto", group: "danmaku", status: "failed", attention: true, title: "弹幕任务结果待核对，已暂停本房间弹幕", detail: "发送请求超时，未确认平台是否收到；看播连接正常。" });
  addEvent("uid-demo", { source: "auto", group: "daily", status: "waiting", title: "每日任务已提交 5 经验，等待到账确认", detail: "投币与分享经验存在平台延迟" });
  addEvent("uid-demo", { room: 2104801, name: "星野明里", source: "auto", group: "watch", status: "confirmed", title: "星野明里 开始看播", count: 3 });
  addEvent("uid-demo", { source: "manual", group: "plan", status: "confirmed", title: "运行计划调整为 观看与互动；每日签到开启" });
  addEvent("uid-second", { source: "auto", group: "watch", status: "confirmed", title: "仅开播提醒已就绪", detail: "不进入直播间、不发送互动" });

  function summaryOf(a) {
    const plan = planSummary(a.settings, a.running, a.paused);
    return {
      id: a.id, uid: a.uid, name: a.name, signed_in: true, status: "ok", running: a.running, engine_active: a.engine_active,
      auto_watch: a.settings.auto_watch, auto_daily_exp: a.settings.auto_daily_exp, do_coin: a.settings.do_coin,
      coin_target: a.settings.coin_target, notify_on_live: a.settings.notify_on_live, paused: a.paused, global_paused: false,
      safety: a.safety, room_count: a.rows.length, live_room_count: a.rows.filter((r) => r.live_status === 1).length,
      gain: a.rows.reduce((s, r) => s + (r.intimacy_gain || 0), 0), last_checked_at: a.last_checked_at, plan,
    };
  }

  function viewSnapshot(a) {
    const plan = planSummary(a.settings, a.running, a.paused);
    return {
      schema: 2, account_id: a.id, account: a.name, account_confirmed: true, account_checked_at: now - 120,
      rows: JSON.parse(JSON.stringify(a.rows)), paused: a.paused, safety: a.safety,
      daily: JSON.parse(JSON.stringify(a.daily)), daily_plan: dailyPlanSummary(a), daily_running: false,
      profile: a.user, today: todayStr, checking: false, last_check: now - 90, error: "", active: a.running, inactive: !a.running,
      settings: { ...a.settings }, plan, accountInfo: { signed_in: true, name: a.name, confirmed: true, checked_at: now - 60, safety: a.safety },
      operations: { controls: {}, rooms: {} }, recovery: {}, notifications: { available: false },
    };
  }

  function snapshot() {
    const a = accountsData[activeId] || accountsData["uid-demo"];
    const base = viewSnapshot(a);
    const snap = { ...base, version: "2026.12.29.1", active_account_id: activeId, view_account_id: viewId,
      accounts: Object.values(accountsData).map(summaryOf), max_concurrent_accounts: 3, global_paused: false,
      active: a.running, inactive: false, closing: false, ui_error: "",
      update: { status: "idle", auto_update: true, can_self_update: false },
      mobile_sync: { enabled: false, endpoint: "", interval_seconds: 180, anonymous: false, has_token: false, syncing: false } };
    if (viewId !== activeId && accountsData[viewId]) snap.view = viewSnapshot(accountsData[viewId]);
    return snap;
  }
  function publish() { window.LS?.onSnapshot(snapshot()); }
  function getAcc(id) { return accountsData[id || viewId] || accountsData["uid-demo"]; }

  const catalog = [
    { title: "雨声白噪音与夜间阅读", author: "夜航电台", aid: 900001, bvid: "BV1demo1", source: "popular", duration: 600 },
    { title: "夏日海边随拍 · 胶片感", author: "森川遥", aid: 900002, bvid: "BV2demo2", source: "oshi", duration: 420 },
    { title: "吉他弹唱练习 · 第 12 周", author: "星野明里", aid: 900003, bvid: "BV3demo3", source: "oshi", duration: 300 },
    { title: "城市漫步：黄昏电车道", author: "白石琴音", aid: 900004, bvid: "BV4demo4", source: "popular", duration: 720 },
    { title: "手冲咖啡与手帐排版", author: "樱庭澪", aid: 900005, bvid: "BV5demo5", source: "popular", duration: 540 },
    { title: "森林散步日记 Vol.4", author: "森川遥", aid: 900006, bvid: "BV6demo6", source: "oshi", duration: 480 },
  ];

  function buildGrowth(daysCount, accountId) {
    const a = getAcc(accountId);
    const days = [];
    for (let offset = daysCount - 1; offset >= 0; offset -= 1) days.push(new Date((now - offset * 86400 + 8 * 3600) * 1000).toISOString().slice(0, 10));
    const base = a.rows.map((row, ri) => {
      const cells = days.map((day, index) => {
        const missing = (index + ri * 2) % 7 === 2 || (index === days.length - 1 && ri === 3);
        const value = missing ? null : Math.max(0, Math.round((row.intimacy_gain || 80) * (0.7 + ((index + ri) % 5) * 0.14)));
        return { day, recorded: !missing, value, samples: missing ? 0 : 1, last_at: missing ? null : now - (days.length - 1 - index) * 86400 - 600 };
      });
      const recorded = cells.filter((c) => c.recorded);
      return { room: row.room, uid: row.uid, name: row.name, tracked: true, medal_name: row.medal_name, level: row.medal_level,
        recorded_days: recorded.length, recorded_total: recorded.reduce((s, c) => s + c.value, 0), cells };
    });
    const coverage = {};
    days.forEach((day, index) => {
      const cells = base.map((r) => r.cells[index]).filter((c) => c.recorded);
      coverage[day] = { samples: cells.length, rooms_recorded: cells.length, rooms_recordable: base.length, partial: cells.length < base.length };
    });
    return { schema: 1, available: true, today: days[days.length - 1], days, rooms: base, coverage, account_id: a.id, account_name: a.name, running: a.running, paused: a.paused, status: a.paused ? "paused" : "running", generated_at: now };
  }

  const api = {
    ready() { publish(); return { ok: true }; },
    snapshot() { return snapshot(); },
    avatar() { return { ok: false }; },
    account_avatar() { return { ok: false }; },
    window(action) { if (action === "state") return { ok: true, maximized: false }; return { ok: true }; },
    quit() { return { ok: false, error: "浏览器预览不会退出桌面进程" }; },
    report_client_error() { return { ok: true }; },
    refresh() { publish(); return { ok: true }; },
    check_now() { getAcc().last_checked_at = now; publish(); return { ok: true, message: "已刷新直播状态（预览）" }; },
    set_view_account(id) { if (accountsData[id]) { viewId = id; publish(); } return { ok: true }; },
    switch_account(id, exclusive) {
      if (!accountsData[id]) return { ok: false, error: "账号不存在" };
      if (exclusive) for (const a of Object.values(accountsData)) if (a.id !== id) { a.running = false; a.engine_active = false; }
      activeId = id; viewId = id; accountsData[id].running = true; accountsData[id].engine_active = true;
      publish(); return { ok: true };
    },
    set_account_running(id, enabled) { const a = accountsData[id]; if (a) { a.running = enabled; a.engine_active = enabled; } publish(); return { ok: true }; },
    set_account_paused(id, paused) { const a = getAcc(id); a.paused = paused; publish(); return { ok: true, paused }; },
    toggle_pause() { const a = getAcc(); a.paused = !a.paused; publish(); return { ok: true }; },
    set_global_paused(paused) { for (const a of Object.values(accountsData)) a.paused = paused; publish(); return { ok: true }; },
    save_settings(changes, accountId, authorizationToken) {
      const a = getAcc(accountId);
      const oldMax = a.settings.do_coin ? a.settings.coin_target : 0;
      const newMax = changes.do_coin === false ? 0 : (changes.coin_target ?? oldMax);
      if (newMax > oldMax) {
        const t = tickets.get(authorizationToken);
        if (!t || t.kind !== "auto_coin" || t.accountId !== a.id) return { ok: false, needs_authorization: true, error: "开启或提高自动投币额度前，请先确认授权预览。" };
        tickets.delete(authorizationToken);
      }
      Object.assign(a.settings, changes); a.auto_watch = a.settings.auto_watch;
      publish(); return { ok: true };
    },
    preview_auto_coin(changes, accountId) {
      const a = getAcc(accountId);
      const oldMax = a.settings.do_coin ? a.settings.coin_target : 0;
      const newMax = changes.do_coin === false ? 0 : (changes.coin_target ?? oldMax);
      const tk = token();
      tickets.set(tk, { kind: "auto_coin", accountId: a.id });
      return { ok: true, token: tk, account_id: a.id, account_name: a.name, old_max: oldMax, new_max: newMax,
        prefer_medals: changes.prefer_medals ?? a.settings.prefer_medals, coin_with_like: changes.coin_with_like ?? a.settings.coin_with_like };
    },
    apply_account_plan(payload, accountId) {
      const a = getAcc(accountId);
      const preset = payload.mode === "notify"
        ? { auto_watch: false, notify_on_live: true, auto_revive: false, auto_danmaku_intimacy: false, auto_wear: false, auto_like: false }
        : payload.mode === "watch"
          ? { auto_watch: true, notify_on_live: true, auto_revive: false, auto_danmaku_intimacy: false, auto_wear: false, auto_like: false }
          : { auto_watch: true, notify_on_live: true, auto_revive: true, auto_danmaku_intimacy: true, auto_wear: true, auto_like: false };
      Object.assign(a.settings, preset, { auto_daily_exp: payload.auto_daily_exp });
      a.auto_watch = a.settings.auto_watch; a.auto_daily_exp = a.settings.auto_daily_exp;
      if (payload.start_now === true) { a.running = true; a.engine_active = true; }
      if (payload.start_now === false) { a.running = false; a.engine_active = false; }
      a.paused = false;
      addEvent(a.id, { source: "manual", group: "plan", title: "运行计划已调整（预览模拟）" });
      publish(); return { ok: true, message: `已保存「${a.name}」的计划` };
    },
    set_member_watch_mode(room, mode, accountId) {
      const a = getAcc(accountId);
      const row = a.rows.find((r) => r.room === Number(room));
      if (row) row.watch_mode = mode;
      addEvent(a.id, { source: "manual", group: "plan", room: Number(room), title: `房间运行范围调整为 ${mode}` });
      publish(); return { ok: true, mode, message: "已更新房间运行范围（只收窄权限）" };
    },
    preview_daily(onlyTask, accountId) {
      const a = getAcc(accountId);
      if (onlyTask === "coin") return { ok: false, use_coin_preview: true, error: "投币请单独预览" };
      const summary = dailyPlanSummary(a);
      if (summary.pending_settlement) return { ok: true, blocked_reason: "上次提交仍在等待平台确认，请先核对到账。", summary, candidates: [] };
      const needWatch = onlyTask !== "share" && !summary.watch_done;
      const needShare = onlyTask !== "watch" && !summary.share_done;
      const needLogin = onlyTask !== "watch" && onlyTask !== "share" && !summary.login_done;
      if (!needWatch && !needShare && !needLogin) return { ok: true, nothing_to_do: true, summary, candidates: [] };
      const tk = token();
      tickets.set(tk, { kind: "daily", accountId: a.id, onlyTask });
      return { ok: true, token: tk, account_id: a.id, account_name: a.name, only_task: onlyTask || null, summary,
        candidates: catalog.slice(0, 3), will_login: needLogin, will_watch: needWatch, will_share: needShare, do_coin: false };
    },
    confirm_daily_preview(tk, accountId) {
      const t = tickets.get(tk);
      if (!t || t.kind !== "daily" || t.accountId !== accountId) return { ok: false, needs_preview: true, error: "预览已使用或账号已切换，请重新预览。" };
      tickets.delete(tk);
      const a = getAcc(accountId);
      if (!t.onlyTask || t.onlyTask === "watch") a.daily.ledger.watch = true;
      if (!t.onlyTask || t.onlyTask === "share") a.daily.ledger.share = true;
      a.daily.ledger.login = true;
      const l = a.daily.ledger;
      l.earned_exp = (l.login ? 5 : 0) + (l.watch ? 5 : 0) + (l.share ? 5 : 0) + l.coins_exp;
      addEvent(a.id, { source: "manual", group: "daily", title: "手动签到已确认完成（预览模拟）" });
      publish(); return { ok: true, message: "签到任务已完成，经验已计入预览账本（模拟）" };
    },
    preview_coin(quantity = 1, withLike = false, accountId) {
      const a = getAcc(accountId);
      const count = a.daily.ledger.coins_count;
      const max = Math.min(quantity, 5 - count, a.user.coins);
      if (max < 1) return { ok: false, error: count >= 5 ? "今日已达到平台 5 枚投币上限" : "硬币余额不足", balance: a.user.coins, coins_count: count };
      const tk = token();
      tickets.set(tk, { kind: "coin", accountId: a.id, balance: a.user.coins, coins_count: count, quantity: max });
      return { ok: true, token: tk, account_id: a.id, account_name: a.name, quantity: max, requested_quantity: quantity,
        with_like: withLike, balance: a.user.coins, coins_count: count, remaining_platform: 5 - count, candidates: catalog, summary: dailyPlanSummary(a) };
    },
    confirm_coin_preview(tk, aids, quantity, accountId) {
      const t = tickets.get(tk);
      if (!t || t.kind !== "coin" || t.accountId !== accountId) return { ok: false, needs_preview: true, error: "预览已使用或失效，请重新预览。" };
      const list = Array.isArray(aids) ? aids : [];
      if (list.length !== t.quantity || new Set(list).size !== t.quantity) return { ok: false, error: "候选数量与预览不一致，不会替换候选。" };
      tickets.delete(tk);
      const a = getAcc(accountId);
      a.pending_coin = { count: t.quantity, withLike: a.settings.coin_with_like };
      addEvent(a.id, { source: "manual", group: "daily", status: "waiting", title: `手动投币已提交 ${t.quantity} 枚，等待到账核对` });
      publish();
      return { ok: true, submitted_count: t.quantity, message: `已向确认的 ${t.quantity} 条视频提交投币，等待平台核对到账` };
    },
    refresh_daily(accountId) {
      const a = getAcc(accountId);
      if (a.pending_coin) {
        a.daily.ledger.coins_count += a.pending_coin.count;
        a.daily.ledger.coins_exp = a.daily.ledger.coins_count * 10;
        a.daily.ledger.earned_exp += a.pending_coin.count * 10;
        a.user.coins -= a.pending_coin.count;
        a.pending_coin = null;
      }
      publish(); return { ok: true, daily: a.daily, message: "今日进度已更新" };
    },
    preview_room_tasks(room, taskType = "all", accountId) {
      const a = getAcc(accountId);
      const r = a.rows.find((item) => item.room === Number(room));
      if (!r) return { ok: false, error: "直播间不在关注列表中" };
      const t = Object.fromEntries(r.tasks.map((x) => [x.title, x]));
      const dmDone = t["发送弹幕"]?.is_done, likeDone = t["直播点赞"]?.is_done;
      const scope = taskType === "like" ? "like" : taskType === "danmaku" ? "danmaku" : "all";
      const override = r.watch_mode !== "account";
      const blockedReason = a.safety.blocked ? "账号处于保护暂停，请先查看原因与恢复" : !r.live_status ? "主播未开播，公开互动暂不可执行" : "";
      const blockedKind = a.safety.blocked ? "safety" : a.paused ? "paused" : !r.live_status ? "offline" : blockedReason ? "other" : "";
      const mk = (key, label, detail, ok) => ({ key, label, detail, allowed: ok, checked: ok, public: true, reason: ok ? "" : (blockedReason || "当前范围不允许或已完成") });
      const actions = [
        mk("revive", "点亮粉丝牌", "未点亮时发送点亮弹幕", r.live_status === 1 && !override && r.is_lighted !== 1 && scope !== "like" && !blockedReason),
        mk("danmaku", "发送弹幕", "补齐弹幕任务差额（文案「晚上好」「加油」「打卡」）", r.live_status === 1 && !override && !dmDone && scope !== "like" && !blockedReason),
        mk("like", "直播点赞", "补齐直播点赞任务", r.live_status === 1 && !override && !likeDone && scope !== "danmaku" && !blockedReason),
      ];
      const tk = token();
      tickets.set(tk, { kind: "room", accountId: a.id, room: r.room, allowed: actions.filter((x) => x.allowed).map((x) => x.key) });
      return { ok: true, token: tk, account_id: a.id, room: r.room, name: r.name, live: r.live_status === 1, live_status: r.live_status,
        watch_text: r.watch_mode === "notify" ? "只提醒 · 不自动观看" : (t["观看直播"]?.sub_title || "等待更新"),
        watch_done: t["观看直播"]?.is_done || false, room_watch_mode: r.watch_mode, auto_wear: a.settings.auto_wear && !override,
        actions, message_preview: ["晚上好", "加油", "打卡", "辛苦啦", "晚安"], blocked_reason: blockedReason, blocked_kind: blockedKind };
    },
    confirm_room_tasks(tk, options = {}, accountId) {
      const t = tickets.get(tk);
      if (!t || t.kind !== "room" || t.accountId !== accountId) return { ok: false, needs_preview: true, error: "预览已过期或已使用" };
      if (options.revive && !t.allowed.includes("revive") || options.danmaku && !t.allowed.includes("danmaku") || options.like && !t.allowed.includes("like"))
        return { ok: false, needs_preview: true, error: "所选互动超出预览授权范围" };
      tickets.delete(tk);
      const a = getAcc(accountId), r = a.rows.find((x) => x.room === t.room);
      if (r) {
        r.tasks = r.tasks.map((x) => x.title.includes("弹幕") && options.danmaku ? task("发送弹幕", 5, 5) : x.title.includes("点赞") && options.like ? task("直播点赞", 10, 10) : x);
        if (options.revive) r.is_lighted = 1;
      }
      addEvent(a.id, { source: "manual", room: t.room, name: r?.name || "", group: "task", title: "手动补做已确认（预览模拟）" });
      publish(); return { ok: true, message: `【${r?.name || ""}】所选互动已确认完成` };
    },
    reconnect() { publish(); return { ok: true, message: "已请求重新连接看播" }; },
    wear_medal() { return { ok: true, message: "已佩戴粉丝牌" }; },
    clear_room_block(room) {
      const a = getAcc();
      const r = a.rows.find((x) => x.room === Number(room));
      if (r) r.room_blocks = [];
      publish(); return { ok: true, message: "已解除该房间互动限制（预览）" };
    },
    dismiss_task_error(room) { publish(); return { ok: true }; },
    dismiss_watch_warning(room) { publish(); return { ok: true }; },
    remove_member(room, accountId) { return api.remove_members([room], accountId); },
    remove_members(ids, accountId) {
      const a = getAcc(accountId);
      const clean = ids.map(Number);
      const removed = a.rows.filter((r) => clean.includes(r.room));
      a.rows = a.rows.filter((r) => !clean.includes(r.room));
      const ut = token();
      undoStore.set(ut, { accountId: a.id, items: removed });
      publish(); return { ok: true, count: removed.length, undo_token: ut, account_id: a.id };
    },
    undo_remove_members(ut, accountId) {
      const u = undoStore.get(ut);
      if (!u || u.accountId !== accountId) return { ok: false, error: "撤销已过期" };
      undoStore.delete(ut);
      const a = getAcc(accountId);
      for (const item of u.items) if (!a.rows.some((r) => r.room === item.room)) a.rows.push(item);
      publish(); return { ok: true, count: u.items.length, message: `已恢复 ${u.items.length} 位主播` };
    },
    open_room() { return { ok: true, message: "浏览器预览不打开外部直播间" }; },
    open_logs() { return { ok: true, message: "浏览器预览不打开本机目录" }; },
    resolve_member(query) {
      if (!String(query || "").trim()) return { ok: false, error: "请输入主播名称或房间号" };
      return { ok: true, member: { name: `新主播${String(query).slice(0, 4)}`, room: 3300100 + (seq++ % 50), uid: 880000 + seq++ } };
    },
    add_member(query, accountId) {
      const a = getAcc(accountId);
      const item = typeof query === "object" ? query : { name: "新关注主播", room: 3300999, uid: 889999 };
      const row = makeRow(item.name, Number(item.room), Number(item.uid || 889999), "新牌", 1, 0, 0, 1000, { live: false });
      a.rows.push(row); a.room_count = a.rows.length;
      publish(); return { ok: true, member: row };
    },
    medals() {
      return { ok: true, medals: [
        { name: "夜航星", medal_name: "航灯", room: 2201001, uid: 7101, level: 15, watched: false },
        { name: "雾都散人", medal_name: "雾行者", room: 2201002, uid: 7102, level: 11, watched: false },
        { name: "星野明里", medal_name: "观星台", room: 2104801, uid: 101, level: 12, watched: true },
      ] };
    },
    import_medals(uids, accountId) {
      const a = getAcc(accountId);
      a.rows.push(makeRow("夜航星", 2201001, 7101, "航灯", 15, 0, 100, 1000, { live: false }));
      publish(); return { ok: true, count: 1 };
    },
    qr_start() { return { ok: false, error: "当前为界面预览。桌面版会显示可扫描的登录二维码。" }; },
    qr_cancel() { return { ok: true }; },
    logout(accountId) { const a = getAcc(accountId); a.signed_in = false; publish(); return { ok: true }; },
    remove_account(id) { delete accountsData[id]; if (viewId === id) viewId = Object.keys(accountsData)[0] || ""; publish(); return { ok: true }; },
    resume_safety() { for (const a of Object.values(accountsData)) a.safety = { blocked: false }; publish(); return { ok: true, message: "已恢复" }; },
    check_safety() { for (const a of Object.values(accountsData)) a.safety = { blocked: false }; publish(); return { ok: true, passed: true, resumed: true, summary: "账号状态检测通过" }; },
    growth(daysCount = 7, accountId) { return JSON.parse(JSON.stringify(buildGrowth(Number(daysCount) || 7, accountId))); },
    activity_log(filters = {}, accountId) {
      const ids = accountId && accountId !== "all" ? [accountId] : Object.keys(accountsData);
      let list = events.filter((e) => ids.includes(e.account_id));
      if (filters.room) list = list.filter((e) => e.room === Number(filters.room));
      if (filters.day) list = list.filter((e) => e.day === filters.day);
      if (filters.source && filters.source !== "all") list = list.filter((e) => e.source === filters.source);
      if (filters.status === "attention") list = list.filter((e) => e.attention);
      else if (filters.status && filters.status !== "all") list = list.filter((e) => e.status === filters.status);
      return { ok: true, events: JSON.parse(JSON.stringify(list)), account_id: accountId };
    },
    onboarding_state(accountId) {
      const a = getAcc(accountId);
      const needed = location.hash === "#onboarding" && !onboardingCheckedSession.has(a.id);
      return { ok: true, needed, account_id: a.id, account_name: a.name, mode: a.settings.auto_watch ? ((a.settings.auto_revive || a.settings.auto_danmaku_intimacy) ? "interact" : "watch") : "notify", auto_daily_exp: a.settings.auto_daily_exp, members: a.rows.map((r) => ({ name: r.name, uid: r.uid, room: r.room })) };
    },
    complete_onboarding(payload, accountId) {
      const a = getAcc(accountId);
      onboardingCheckedSession.add(a.id);
      api.apply_account_plan({ ...payload, start_now: payload.start_now }, accountId);
      if (Array.isArray(payload.members)) for (const m of payload.members) if (!a.rows.some((r) => r.room === m.room)) a.rows.push(makeRow(m.name, m.room, m.uid, "新牌", 1, 0, 0, 1000, { live: false }));
      a.settings.do_coin = false; a.settings.coin_target = 0;
      publish(); return { ok: true, message: payload.start_now === false ? "首次配置已保存" : "首次配置已完成，计划已开始运行（预览模拟）", started: payload.start_now !== false };
    },
    skip_onboarding(accountId) { onboardingCheckedSession.add(accountId || viewId); return { ok: true }; },
  };
  const onboardingCheckedSession = new Set();

  window.__demo = {
    reset() { location.hash = ""; location.reload(); },
    triggerSafety() {
      accountsData[viewId].safety = { blocked: true, scope: "interaction", kind: "review", kind_label: "互动安全核对",
        reason: "弹幕发送返回异常，互动操作已暂停，直播观看继续。", until: 0 };
      accountsData[viewId].rows.forEach((r) => { if (r.live_status === 1) r.interactionPaused = true; });
      publish();
    },
  };
  window.pywebview = { api };
})();
