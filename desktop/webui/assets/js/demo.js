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
    "uid-demo": accState("uid-demo", 10001, "小满", baseSettings({ auto_revive: false, auto_danmaku_intimacy: false, auto_wear: false }), [
      makeRow("星野明里", 2104801, 101, "观星台", 12, 420, 1280, 3000, { live: true, title: "深夜歌回 · 安静听歌写代码", dm: 5, like: 8, watch: 30 }),
      makeRow("白石琴音", 2104802, 102, "音符", 9, 315, 640, 2000, { live: true, title: "周末电台与读者来信", dm: 5, like: 3, watch: 12,
        roomBlocks: [{ kind: "danmaku", kind_label: "弹幕互动受限", reason: "此房间上一条弹幕结果未确认，已暂停本房间弹幕；看播继续。" }] }),
      makeRow("夏目凛", 2104803, 104, "风铃", 8, 286, 980, 2400, { live: true, title: "晚间速写练习", dm: 4, like: 10, watch: 24, watchMode: "watch" }),
      makeRow("深海鲸", 2104804, 103, "海潮", 6, 0, 210, 1400, { live: false }),
      makeRow("森川遥", 2104805, 105, "青叶", 10, 0, 550, 2400, { live: false, watchMode: "notify" }),
      makeRow("樱庭澪", 2104806, 106, "花见", 7, 0, 610, 1600, { live: false }),
    ], { running: true, login: true, watch: true, share: false, coins: 2, balance: 22 }),
    "uid-second": accState("uid-second", 20002, "星野小号", baseSettings({ auto_watch: false, auto_revive: false, auto_danmaku_intimacy: false, auto_wear: false }), [
      makeRow("深海鲸", 2104804, 103, "海潮", 4, 0, 120, 1200, { live: true, title: "夜间钢琴练习", dm: 2, like: 4, watch: 9 }),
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
    const modeLabel = mode === "interact" ? "观看与互动" : mode === "watch" ? "自动观看" : mode === "notify" ? "仅开播提醒" : "未开启直播监控";
    const dailyOn = cfg.auto_daily_exp && !paused;
    const coinLabel = dailyOn && cfg.do_coin ? `每日最多投 ${cfg.coin_target} 枚` : "自动投币已关闭";
    return { mode, raw_mode: mode, mode_label: modeLabel, paused, running, auto_daily_exp: Boolean(cfg.auto_daily_exp),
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
  const dayShift = (offsetDays) => new Date((now - offsetDays * 86400 + 8 * 3600) * 1000).toISOString().slice(0, 10);
  for (const off of [2, 4, 6, 11, 14, 18, 22, 29, 37, 44, 52, 61, 73, 79, 86]) {
    const ts = now - off * 86400 - 5400;
    const roomId = off % 2 === 0 ? 2104801 : 2104803;
    events.push({ id: `ev-span-${off}`, ts, day: dayShift(off), room: roomId, name: accountsData["uid-demo"].rows.find((r) => r.room === roomId)?.name || "", member: "", source: off % 3 === 0 ? "manual" : "auto", group: "watch", status: "confirmed", attention: false, count: 2, account_id: "uid-demo", account_name: "小满", title: off % 3 === 0 ? "手动核对直播任务完成" : "日常看播与亲密度记录已确认", detail: "与平台亲密度结果核对一致。" });
  }
  for (const [off, room, title, status] of [
    [1, 2104801, "星野明里 看播与弹幕任务已确认", "confirmed"],
    [1, 2104802, "白石琴音 弹幕发送待核对", "failed"],
    [3, 2104803, "夏目凛 自动观看完成（只看播范围）", "confirmed"],
    [8, 2104801, "星野明里 每日互动已确认", "confirmed"],
  ]) {
    const ts = now - off * 86400 - 3600;
    events.push({ id: `ev-hist-${off}-${room}`, ts, day: dayShift(off), room, name: accountsData["uid-demo"].rows.find((r) => r.room === room)?.name || "", member: "", source: "auto", group: "task", status, attention: status === "failed", count: 1, account_id: "uid-demo", account_name: "小满", title, detail: status === "failed" ? "结果未确认，可在直播间详情预览补做。" : "本地记录已与平台结果核对。" });
  }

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
    const copiedRows = JSON.parse(JSON.stringify(a.rows)).map((r) => {
      const inactive = !a.running;
      const safetyReason = a.safety?.blocked
        ? (a.safety.scope === "interaction" ? "互动保护暂停（看播继续），请先查看原因与恢复。" : "保护暂停中，请先查看原因与恢复。")
        : "";
      const redo = inactive ? "此账号当前未监控" : safetyReason || (a.paused ? "挂机已暂停" : r.live_status !== 1 ? "主播未开播" : "");
      const reconnect = (inactive || a.paused || r.live_status !== 1 || a.settings.auto_watch === false) ? "当前不可重连" : "";
      const check = {
        title: inactive ? "此账号未运行" : a.paused ? "看播已暂停" : r.active ? "看播任务进度已更新" : "主播暂未开播",
        tone: "quiet", advice: "查看最近一次采集的任务与粉丝牌数据。",
        facts: [
          { label: "看播连接", value: inactive || a.paused ? "未运行" : r.active ? "已收到心跳" : "未开播",
            at: r.active && !inactive && !a.paused ? r.last_heartbeat : 0 },
          { label: "看播任务", value: inactive ? "待更新" : r.tasks[2]?.sub_title || "待更新", at: !inactive && r.tasks[2] ? now - 123 : 0 },
          { label: "今日亲密度", value: inactive ? "待更新" : `+${r.intimacy_gain}`, at: inactive ? 0 : now - 90 },
        ],
      };
      return { ...r, watch_diagnosis: check, watch_mode: r.watch_mode || "account", actions: { open: "", redo, reconnect, wear: "" } };
    });
    return {
      schema: 2, account_id: a.id, account: a.name, account_confirmed: true, account_checked_at: now - 120,
      rows: copiedRows, paused: a.paused, safety: a.safety,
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
        const wholeDayMissing = index !== days.length - 1 && (days.length - 1 - index) % 9 === 4;
        const missing = wholeDayMissing || (index + ri * 2) % 5 === 2;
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
    check_now() {
      if (viewId !== activeId) return { ok: false, error: "立即检查仅作用于当前主挂机账号。" };
      getAcc().last_checked_at = Date.now() / 1000; publish(); return { ok: true, message: "已刷新直播状态" };
    },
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
      const merged = { ...a.settings, ...changes };
      const oldMax = a.settings.do_coin ? Number(a.settings.coin_target) : 0;
      const newMax = merged.do_coin ? Number(merged.coin_target) : 0;
      if (newMax > oldMax) {
        const t = tickets.get(authorizationToken);
        const watched = watchedConfig(merged);
        const match = t && t.kind === "auto_coin" && t.accountId === a.id
          && Object.keys(watched).every((key) => watched[key] === t.settings[key]);
        tickets.delete(authorizationToken);
        if (!match) return { ok: false, needs_authorization: true, error: "自动投币相关设置已变化，授权失效，请重新预览确认。" };
      }
      Object.assign(a.settings, changes);
      a.settings.coin_target = Number(a.settings.coin_target || 0);
      a.auto_watch = a.settings.auto_watch; a.auto_daily_exp = a.settings.auto_daily_exp;
      addEvent(a.id, { source: "manual", group: "settings", title: `更新设置：${Object.keys(changes).join("、")}` });
      publish(); return { ok: true, message: "设置已保存" };
    },
    preview_auto_coin(changes, accountId) {
      const a = getAcc(accountId);
      const merged = { ...a.settings, ...changes };
      const oldMax = a.settings.do_coin ? Number(a.settings.coin_target) : 0;
      const newMax = merged.do_coin ? Number(merged.coin_target) : 0;
      const tk = token();
      tickets.set(tk, { kind: "auto_coin", accountId: a.id, settings: watchedConfig(merged) });
      return { ok: true, token: tk, account_id: a.id, account_name: a.name, old_max: oldMax, new_max: newMax,
        prefer_medals: merged.prefer_medals, coin_with_like: merged.coin_with_like };
    },
    apply_account_plan(payload, accountId) {
      const a = getAcc(accountId);
      if (!["notify", "watch", "interact"].includes(payload?.mode)) return { ok: false, error: "未知的直播运行范围" };
      if (payload.mode === "interact" && payload.confirm_interactions !== true)
        return { ok: false, needs_confirmation: true, error: "选择「观看与互动」前，请勾选确认公开弹幕授权。" };
      const preset = payload.mode === "notify"
        ? { auto_watch: false, notify_on_live: true, auto_revive: false, auto_danmaku_intimacy: false, auto_wear: false, auto_like: false }
        : payload.mode === "watch"
          ? { auto_watch: true, notify_on_live: true, auto_revive: false, auto_danmaku_intimacy: false, auto_wear: false, auto_like: false }
          : { auto_watch: true, notify_on_live: true, auto_revive: true, auto_danmaku_intimacy: true, auto_wear: true, auto_like: false };
      Object.assign(a.settings, preset, { auto_daily_exp: payload.auto_daily_exp !== false });
      a.auto_watch = a.settings.auto_watch; a.auto_daily_exp = a.settings.auto_daily_exp;
      if (payload.start_now === true) { a.running = true; a.engine_active = true; a.paused = false; }
      if (payload.start_now === false) { a.running = false; a.engine_active = false; }
      const label = payload.mode === "interact" ? "观看与互动" : payload.mode === "watch" ? "自动观看" : "仅开播提醒";
      addEvent(a.id, { source: "manual", group: "plan", title: `运行计划调整为 ${label}；每日签到${a.settings.auto_daily_exp ? "开启" : "关闭"}` });
      publish(); return { ok: true, message: `已保存「${a.name}」的运行计划：${label}` };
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
      if (onlyTask === "coin") return { ok: false, use_coin_preview: true, error: "投币请使用单独的投币预览" };
      if (onlyTask === "login") return { ok: false, error: "每日登录无需单独执行，请直接预览完整签到。" };
      if (a.safety?.blocked) return { ok: true, blocked_reason: "账号处于保护状态，请先完成安全核对后再签到。", summary: dailyPlanSummary(a), candidates: [] };
      const summary = dailyPlanSummary(a);
      if (summary.pending_settlement) return { ok: true, blocked_reason: "上次提交仍在等待平台确认，请先核对到账。", summary, candidates: [] };
      const needWatch = onlyTask !== "share" && !summary.watch_done;
      const needShare = onlyTask !== "watch" && !summary.share_done;
      const needLogin = onlyTask !== "watch" && onlyTask !== "share" && !summary.login_done;
      if (!needWatch && !needShare && !needLogin) return { ok: true, nothing_to_do: true, summary, candidates: [] };
      const tk = token();
      tickets.set(tk, { kind: "daily", accountId: a.id, onlyTask, willLogin: needLogin, willWatch: needWatch, willShare: needShare });
      return { ok: true, token: tk, account_id: a.id, account_name: a.name, only_task: onlyTask || null, summary,
        candidates: catalog.slice(0, 3), will_login: needLogin, will_watch: needWatch, will_share: needShare, do_coin: false };
    },
    confirm_daily_preview(tk, accountId) {
      const t = tickets.get(tk);
      if (!t || t.kind !== "daily" || t.accountId !== accountId) return { ok: false, needs_preview: true, error: "预览已使用或账号已切换，请重新预览。" };
      tickets.delete(tk);
      const a = getAcc(accountId);
      if (t.willWatch) a.daily.ledger.watch = true;
      if (t.willShare) a.daily.ledger.share = true;
      if (t.willLogin) a.daily.ledger.login = true;
      const l = a.daily.ledger;
      l.earned_exp = (l.login ? 5 : 0) + (l.watch ? 5 : 0) + (l.share ? 5 : 0) + l.coins_exp;
      addEvent(a.id, { source: "manual", group: "daily", title: "手动签到已确认完成" });
      publish(); return { ok: true, message: "签到任务已完成，今日进度已更新" };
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
      const validAids = new Set(catalog.map((item) => item.aid));
      if (quantity !== t.quantity || list.length !== t.quantity || new Set(list).size !== t.quantity || !list.every((aid) => validAids.has(aid))) {
        return { ok: false, needs_preview: true, error: "投币数量或候选与预览不一致，未执行任何投币，请重新预览。" };
      }
      if (a.daily.ledger.coins_count !== t.coins_count || a.user.coins !== t.balance)
        return { ok: false, needs_preview: true, error: "余额或今日已投数量发生变化，请重新预览。" };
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
      if (!r) return { ok: false, error: "该直播间不在此账号的关注列表中" };
      const t = Object.fromEntries((r.tasks || []).map((x) => [x.title, x]));
      const dmDone = t["发送弹幕"]?.is_done, likeDone = t["直播点赞"]?.is_done;
      const scope = taskType === "like" ? "like" : taskType === "danmaku" ? "danmaku" : "all";
      const roomMode = r.watch_mode || "account";
      const override = roomMode !== "account";
      let blockedReason = "", blockedKind = "";
      if (a.safety?.blocked) {
        blockedKind = "safety";
        blockedReason = a.safety.scope === "interaction"
          ? "互动操作保护暂停（看播正常继续），请先查看原因与恢复。"
          : (a.safety.reason || "账号处于保护暂停，请先查看原因与恢复。");
      } else if (!a.running) {
        blockedKind = "inactive";
        blockedReason = "此账号当前未开启直播监控。开启此账号的监控后可执行互动，不影响其他账号。";
      } else if (a.paused || a.global_paused) {
        blockedKind = "paused";
        blockedReason = "本账号自动任务已暂停，恢复后可继续执行互动。";
      } else if (r.live_status !== 1) {
        blockedKind = "offline";
        blockedReason = r.live_status == null ? "直播状态待确认，请刷新直播状态。" : "主播当前未开播，开播后可补做互动任务。";
      } else if (r.room_blocks && r.room_blocks.length) {
        blockedKind = "other";
        blockedReason = "此直播间存在未解除的互动限制，可在详情页解除或核对后再试。";
      }
      const commonOk = r.live_status === 1 && !blockedReason && !override;
      const scopeReason = override ? "此主播当前设为只提醒或只看播，公开互动已锁定。" : "当前状态或进度不允许执行。";
      const doneText = { revive: "粉丝牌今日已点亮", danmaku: "弹幕任务已完成，无需补做", like: "点赞任务已完成，无需补做" };
      const isDone = { revive: r.is_lighted === 1, danmaku: dmDone === true, like: likeDone === true };
      const mk = (key, label, detail, ok) => ({
        key, label, detail, allowed: Boolean(ok), checked: Boolean(ok),
        public: true, reason: ok ? "" : (blockedReason || (isDone[key] ? doneText[key] : scopeReason)),
      });
      const actions = [
        mk("revive", "点亮粉丝牌", "未点亮时发送点亮弹幕（最多 10 条）", commonOk && r.is_lighted !== 1 && scope !== "like"),
        mk("danmaku", "发送弹幕", "补齐每日弹幕任务差额（文案为日常短句）", commonOk && !dmDone && scope !== "like"),
        mk("like", "直播点赞", "补齐直播点赞任务（平台计数）", commonOk && !likeDone && scope !== "danmaku"),
      ];
      const tk = token();
      tickets.set(tk, { kind: "room", accountId: a.id, room: r.room, allowed: actions.filter((x) => x.allowed).map((x) => x.key) });
      return {
        ok: true, token: tk, account_id: a.id, account_name: a.name, room: r.room, name: r.name,
        live: r.live_status === 1, live_status: r.live_status,
        watch_text: roomMode === "notify" ? "只提醒 · 不进入直播间" : (t["观看直播"]?.sub_title || "等待更新"),
        watch_done: Boolean(t["观看直播"]?.is_done), room_watch_mode: roomMode,
        auto_wear: a.settings.auto_wear !== false && roomMode !== "notify",
        tasks_stale: Boolean(r.tasks_stale), actions,
        message_preview: ["晚上好", "加油", "打卡", "辛苦啦"],
        blocked_reason: blockedReason, blocked_kind: blockedKind,
      };
    },
    confirm_room_tasks(tk, options = {}, accountId) {
      const t = tickets.get(tk);
      if (!t || t.kind !== "room" || (accountId && t.accountId !== accountId))
        return { ok: false, needs_preview: true, error: "预览已过期、已使用或账号不匹配，请重新预览。" };
      tickets.delete(tk);
      const keys = Object.keys(options || {});
      if (keys.some((k) => !["revive", "danmaku", "like"].includes(k)) || keys.some((k) => typeof options[k] !== "boolean"))
        return { ok: false, needs_preview: true, error: "互动选项格式无效，请重新预览。" };
      const chosen = { revive: Boolean(options.revive), danmaku: Boolean(options.danmaku), like: Boolean(options.like) };
      if (Object.values(chosen).some((v, i) => v && !t.allowed.includes(["revive", "danmaku", "like"][i])))
        return { ok: false, needs_preview: true, error: "所选互动超出预览授权范围，未执行，请重新预览。" };
      if (!chosen.revive && !chosen.danmaku && !chosen.like)
        return { ok: false, error: "请至少勾选一项要执行的互动。" };
      const a = getAcc(t.accountId), r = a.rows.find((x) => x.room === t.room);
      if (r) {
        r.tasks = (r.tasks || []).map((x) =>
          x.title.includes("弹幕") && chosen.danmaku ? task("发送弹幕", 5, 5)
            : x.title.includes("点赞") && chosen.like ? task("直播点赞", 10, 10) : x);
        if (chosen.revive) r.is_lighted = 1;
        r.daily_complete = r.tasks.every((x) => x.is_done) && r.is_lighted === 1;
      }
      addEvent(a.id, { source: "manual", room: t.room, name: r?.name || "", group: "task", title: `手动补做：${[chosen.revive && "点亮粉丝牌", chosen.danmaku && "弹幕", chosen.like && "点赞"].filter(Boolean).join("、")}` });
      publish(); return { ok: true, message: `已确认完成【${r?.name || ""}】所选互动` };
    },
    reconnect(room) {
      if (viewId !== activeId) return { ok: false, error: "重新连接仅作用于当前主挂机账号。" };
      publish(); return { ok: true, message: "已请求重新连接看播" };
    },
    wear_medal() { return { ok: true, message: "已佩戴粉丝牌" }; },
    clear_room_block(room) {
      if (viewId !== activeId) return { ok: false, error: "解除互动限制仅作用于当前主挂机账号。" };
      const a = getAcc();
      const r = a.rows.find((x) => x.room === Number(room));
      if (r) r.room_blocks = [];
      publish(); return { ok: true, message: "已解除该房间互动限制（预览）" };
    },
    dismiss_task_error(room) {
      if (viewId !== activeId) return { ok: false, error: "仅作用于当前主挂机账号。" };
      publish(); return { ok: true };
    },
    dismiss_watch_warning(room) { publish(); return { ok: true }; },
    remove_member(room, accountId) { return api.remove_members([room], accountId || viewId); },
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
    resolve_member(query, _accountId) {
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
    medals(accountId) {
      const a = getAcc(accountId);
      const list = [
        { name: "夜航星", medal_name: "航灯", room: 2201001, uid: 7101, level: 15 },
        { name: "雾都散人", medal_name: "雾行者", room: 2201002, uid: 7102, level: 11 },
        { name: "星野明里", medal_name: "观星台", room: 2104801, uid: 101, level: 12 },
      ].map((m) => ({ ...m, watched: a.rows.some((r) => Number(r.uid) === m.uid || Number(r.room) === m.room) }));
      return { ok: true, medals: list };
    },
    import_medals(uids, accountId) {
      const a = getAcc(accountId);
      const all = [
        { name: "夜航星", medal_name: "航灯", room: 2201001, uid: 7101, level: 15 },
        { name: "雾都散人", medal_name: "雾行者", room: 2201002, uid: 7102, level: 11 },
        { name: "星野明里", medal_name: "观星台", room: 2104801, uid: 101, level: 12 },
      ];
      let count = 0;
      for (const m of all) {
        if (Array.isArray(uids) && uids.length && !uids.map(Number).includes(Number(m.uid))) continue;
        if (!a.rows.some((r) => Number(r.uid) === m.uid)) {
          a.rows.push(makeRow(m.name, m.room, m.uid, m.medal_name, m.level, 0, 100, 1000, { live: false }));
          count += 1;
        }
      }
      publish(); return { ok: true, count, message: `已导入 ${count} 位主播到「${a.name}」` };
    },
    qr_start() { return { ok: false, error: "当前为界面预览。桌面版会显示可扫描的登录二维码。" }; },
    qr_cancel() { return { ok: true }; },
    logout(accountId) { const a = getAcc(accountId); a.signed_in = false; publish(); return { ok: true }; },
    remove_account(id) { delete accountsData[id]; if (viewId === id) viewId = Object.keys(accountsData)[0] || ""; publish(); return { ok: true }; },
    resume_safety(accountId) {
      const a = getAcc(accountId || activeId);
      a.safety = { blocked: false };
      addEvent(a.id, { source: "manual", group: "safety", title: "人工确认恢复保护暂停" });
      publish(); return { ok: true, message: "已解除保护暂停" };
    },
    check_safety(autoResume = true, accountId = null) {
      const a = getAcc(accountId || activeId);
      if (autoResume !== false) a.safety = { blocked: false };
      addEvent(a.id, { source: "manual", group: "safety", title: autoResume !== false ? "安全核对通过并恢复" : "安全状态核对通过" });
      publish(); return { ok: true, passed: true, resumed: autoResume !== false, summary: "账号状态检测通过", checks: [{ label: "登录凭证", ok: true }, { label: "直播间访问", ok: true }], hold: a.safety };
    },
    support_summary(accountId) {
      const a = getAcc(accountId);
      const recorded = buildGrowth(7, accountId).rooms.map((r) => r.cells.at(-1)).filter((cell) => cell.recorded);
      return { ok: true, account_id: a.id, account_name: a.name, day: todayStr, waiting: 0,
        note: a.running ? "" : "该账号未运行，仅显示本机已记录的今日数据。",
        growth: { gain: recorded.length ? recorded.reduce((s, c) => s + c.value, 0) : null, recorded: recorded.length,
          tracked: a.rows.length, removed: 0, last_at: now - 600 },
        watch_known: a.running ? 3 : 0, watch_done: a.running ? 1 : 0, earned_exp: a.daily.ledger.earned_exp,
        levels: Object.fromEntries(a.rows.map((r) => [r.room, { room: r.room, name: r.name,
          remaining: a.running ? r.next_intimacy - r.intimacy : null, level: a.running ? r.medal_level : null,
          sample_days: 4, average: 200, updated: a.running ? now - 90 : null,
          days: a.running ? Math.ceil((r.next_intimacy - r.intimacy) / 200) : null,
          reason: a.running ? "" : "缺少最新等级进度。" }])),
        pending_exp: false, attention: a.running ? a.rows.filter((r) => r.room_blocks.length)
          .map((r) => ({ name: r.name, room: r.room, reason: "房间互动受限" })) : [] };
    },
    growth(daysCount = 7, accountId) { return JSON.parse(JSON.stringify(buildGrowth(Number(daysCount) || 7, accountId))); },
    activity_log(filters = {}, accountId) {
      const ids = accountId && accountId !== "all" ? [accountId] : Object.keys(accountsData);
      let list = events.filter((e) => ids.includes(e.account_id));
      if (filters.room) list = list.filter((e) => e.room === Number(filters.room));
      if (filters.day) list = list.filter((e) => e.day === filters.day);
      if (filters.source && filters.source !== "all") list = list.filter((e) => e.source === filters.source);
      if (filters.status === "attention") list = list.filter((e) => e.attention || e.status === "failed");
      else if (filters.status === "confirmed") list = list.filter((e) => e.status === "confirmed" && !e.attention);
      else if (filters.status && filters.status !== "all") list = list.filter((e) => e.status === filters.status);
      return { ok: true, events: JSON.parse(JSON.stringify(list)), account_id: accountId };
    },
    onboarding_state(accountId) {
      const a = getAcc(accountId);
      const needed = (location.hash === "#onboarding") && !onboardingCheckedSession.has(a.id);
      return { ok: true, needed, account_id: a.id, account_name: a.name, mode: a.settings.auto_watch ? ((a.settings.auto_revive || a.settings.auto_danmaku_intimacy) ? "interact" : "watch") : "notify", auto_daily_exp: a.settings.auto_daily_exp, members: a.rows.map((r) => ({ name: r.name, uid: r.uid, room: r.room })) };
    },
    complete_onboarding(payload, accountId) {
      const a = getAcc(accountId);
      onboardingCheckedSession.add(a.id);
      api.apply_account_plan({ ...payload, start_now: payload.start_now }, accountId);
      if (Array.isArray(payload.members)) for (const m of payload.members) if (!a.rows.some((r) => r.room === m.room)) a.rows.push(makeRow(m.name, m.room, m.uid, "新牌", 1, 0, 0, 1000, { live: false }));
      a.settings.do_coin = false; a.settings.coin_target = 0;
      publish(); return { ok: true, message: payload.start_now === false ? "首次配置已保存" : "首次配置已完成，计划已开始运行", started: payload.start_now !== false };
    },
    skip_onboarding(accountId) { onboardingCheckedSession.add(accountId || viewId); return { ok: true }; },
    set_caption_exclude() { return { ok: true }; },
    dismiss_unclean_exit() { return { ok: true }; },
  };
  const onboardingCheckedSession = new Set();
  const watchedConfig = (cfg) => ({
    auto_daily_exp: Boolean(cfg.auto_daily_exp),
    do_coin: Boolean(cfg.do_coin),
    prefer_medals: Boolean(cfg.prefer_medals),
    coin_with_like: Boolean(cfg.coin_with_like),
    coin_target: Number(cfg.coin_target ?? 5),
  });
  window.__demoCalls = [];
  for (const key of Object.keys(api)) {
    const original = api[key];
    api[key] = (...args) => {
      window.__demoCalls.push({ method: key, args: JSON.parse(JSON.stringify(args ?? [])), at: Date.now() });
      return original(...args);
    };
  }

  window.__demo = {
    reset() { location.hash = ""; location.reload(); },
    clearCalls() { window.__demoCalls.length = 0; },
    triggerSafety(scope = "interaction") {
      const a = accountsData[viewId];
      a.safety = {
        blocked: true, scope, kind: "review", kind_label: scope === "interaction" ? "互动保护冷却" : "账号保护暂停",
        scope_label: scope === "interaction" ? "公开互动（看播不受影响）" : "全部自动任务",
        reason: scope === "interaction"
          ? "弹幕发送结果连续未确认，已暂停公开互动；直播观看与亲密度结算正常继续。"
          : "平台返回安全验证提示，已暂停此账号全部自动化任务以保护账号。",
        steps: ["打开直播间确认当前账号可以正常访问。", "完成平台安全验证或等待冷却结束。", "点击「检测并自动恢复」，通过后重新预览互动。"],
        room_label: scope === "interaction" ? "星野明里 · 2104801" : "", operation_label: "发送弹幕", since: Date.now() / 1000 - 180,
      };
      addEvent(a.id, { source: "auto", group: "safety", status: "failed", attention: true, title: a.safety.kind_label, detail: a.safety.reason });
      publish();
    },
    setAccountRunning(accountId, running) {
      const a = accountsData[accountId]; if (a) { a.running = running; a.engine_active = running; }
      publish();
    },
    setRoomOffline(room) {
      for (const a of Object.values(accountsData)) {
        const r = a.rows.find((x) => x.room === Number(room));
        if (r) { r.live_status = 0; r.active = false; r.heartbeat_healthy = false; }
      }
      publish();
    },
  };
  window.pywebview = Object.assign(window.pywebview || {}, { api });
})();
