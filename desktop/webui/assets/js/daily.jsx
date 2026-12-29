/* Main-site Daily EXP dashboard (login + watch + share + optional coin). */

const { useEffect, useRef } = React;
const { Icon, numberLabel, relativeTime } = window;

function DailyPage({
  daily, dailyPlan, dailyRunning, today, settings, account, profile, busy, paused = false,
  onRefresh, onPreviewDaily, onCoinPreview, onOpenLogin, onOpenSafety, onOpenSettings, onOpenPlan,
}) {
  const signedIn = Boolean(account?.signed_in);
  const hold = account?.safety || {};
  const blocked = Boolean(hold.blocked);
  const validDaily = daily && typeof daily === "object" ? daily : {};
  const isToday = dailyPlan ? Boolean(dailyPlan.is_today) : Boolean(validDaily.day && (!today || validDaily.day === today));
  const user = validDaily.user || profile || {};
  const ledger = isToday ? (validDaily.ledger || validDaily.ledger_after || {}) : {};
  const plan = dailyPlan || {
    plan_progress: (ledger.login ? 5 : 0) + (ledger.watch ? 5 : 0) + (ledger.share ? 5 : 0),
    plan_target_exp: settings?.auto_daily_exp !== false ? 15 : 0,
    earned_exp: isToday ? (Number(ledger.earned_exp) || 0) : null,
    platform_limit: 65,
    coins_count: isToday ? Number(ledger.coins_count || 0) : null,
    target_coin_count: settings?.do_coin ? Number(settings.coin_target || 0) : 0,
    pending_settlement: Boolean(validDaily.pending_settlement),
    plan_done: false,
  };

  const level = Number.isFinite(user.level) ? user.level : null;
  const coinsBalance = Number.isFinite(user.coins) ? user.coins : null;
  const loginDone = Boolean(isToday && (plan.login_done ?? ledger.login));
  const watchDone = Boolean(isToday && (plan.watch_done ?? ledger.watch));
  const shareDone = Boolean(isToday && (plan.share_done ?? ledger.share));
  const coinsCount = isToday ? (plan.coins_count ?? Number(ledger.coins_count || 0)) : null;
  const targetCoins = plan.target_coin_count ?? 0;
  const pendingSettlement = Boolean(isToday && (plan.pending_settlement || validDaily.pending_settlement));
  const working = Boolean(busy || dailyRunning);
  const canExecute = signedIn && !blocked && !working;

  const taskResults = isToday && Array.isArray(validDaily.tasks)
    ? Object.fromEntries(validDaily.tasks.filter((t) => t?.task).map((t) => [t.task, t]))
    : {};
  const failedError = isToday && validDaily.ok === false
    ? (validDaily.error || Object.values(taskResults).find((t) => t && t.success === false && t.error)?.error || "")
    : "";
  const loginPending = Boolean(isToday && !loginDone && taskResults.login?.submitted);
  const watchPending = Boolean(isToday && !watchDone && taskResults.watch?.submitted);
  const sharePending = Boolean(isToday && !shareDone && taskResults.share?.submitted);
  const coinPending = Boolean(pendingSettlement && taskResults.coin?.submitted && (coinsCount ?? 0) < 5);

  const statusTitle = !isToday ? "等待今日同步"
    : plan.plan_done ? "今日计划已完成"
      : pendingSettlement ? "等待平台确认"
        : "今日计划进行中";
  const planProgress = isToday ? plan.plan_progress : null;
  const planTarget = plan.plan_target_exp || 15;
  const progressPct = planProgress !== null && planTarget > 0 ? Math.min(100, Math.round(planProgress / planTarget * 100)) : 0;

  const autoRefreshedRef = useRef("");
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const accountKey = String(user.uid || account?.name || "");
  const settleStamp = pendingSettlement && signedIn && !blocked
    ? `${accountKey}:${validDaily.day || ""}:${validDaily.updated || ""}` : "";
  useEffect(() => { autoRefreshedRef.current = ""; }, [accountKey]);
  useEffect(() => {
    if (!pendingSettlement) { autoRefreshedRef.current = ""; return undefined; }
    if (!settleStamp || working || autoRefreshedRef.current) return undefined;
    const timer = window.setTimeout(() => { autoRefreshedRef.current = settleStamp; onRefreshRef.current?.(); }, 12000);
    return () => window.clearTimeout(timer);
  }, [pendingSettlement, settleStamp, working]);

  const basicTasks = [
    { key: "login", icon: "user", name: "每日登录", done: loginDone, pending: loginPending, sub: "完成后 +5 经验", status: !isToday ? "等待同步" : loginDone ? "已完成" : loginPending ? "待确认" : "待签到", action: null },
    { key: "watch", icon: "video", name: "观看视频", done: watchDone, pending: watchPending, sub: "完成后 +5 经验", status: !isToday ? "等待同步" : watchDone ? "已完成" : watchPending ? "待确认" : "待签到", action: watchDone || watchPending ? null : () => onPreviewDaily("watch") },
    { key: "share", icon: "share", name: "分享视频", done: shareDone, pending: sharePending, sub: taskResults.share?.message || "完成后 +5 经验", status: !isToday ? "等待同步" : shareDone ? "已完成" : sharePending ? "待确认" : "待签到", action: shareDone || sharePending ? null : () => onPreviewDaily("share") },
  ];
  const coinFull = (coinsCount ?? 0) >= 5;
  const coinLabel = coinPending ? "核对到账"
    : coinFull ? "今日已达平台上限"
      : (targetCoins > 0 && (coinsCount ?? 0) >= targetCoins) ? "额外投币…" : "选择投币对象…";

  return (
    <div className="daily-page studio-daily" data-screen-label="每日签到">
      <div className="daily-inner studio-subpage-inner">
        {!signedIn ? (
          <div className="banner" role="status"><Icon name="user" size={14} /><span>请先登录 B 站账号后再查看或执行每日签到。</span><button type="button" className="btn sm" onClick={onOpenLogin}>扫码登录</button></div>
        ) : blocked ? (
          <div className="banner" role="status"><Icon name="alert" size={14} /><span>{hold.reason || "当前账号处于保护暂停状态，签到任务已暂缓。"}</span><button type="button" className="btn sm" onClick={onOpenSafety}>查看原因与恢复</button></div>
        ) : failedError ? (
          <div className="banner" role="status"><Icon name="alert" size={14} /><span>{failedError}</span></div>
        ) : null}

        <section className="card studio-daily-hero">
          <div className="between daily-account-row">
            <div className="row">
              <window.AccountAvatar account={{ id: accountKey, name: user.name || account?.name }} size="lg" />
              <div><h2>{user.name || account?.name || "当前账号"}</h2><small>UID {user.uid || "—"} {level !== null ? ` · Lv.${level}` : ""} {user.vip_label ? ` · ${user.vip_label}` : ""}</small></div>
            </div>
            <span className={`pill ${settings?.auto_daily_exp !== false && !paused ? "live" : "muted"}`}>
              {paused ? "账号已暂停" : settings?.auto_daily_exp !== false ? "自动签到已开启" : "仅手动签到"}
            </span>
          </div>
          <div className="studio-daily-progress-row">
            <div className="grow">
              <p className={`studio-daily-state ${plan.plan_done ? "done" : pendingSettlement ? "warn" : ""}`}><b>{statusTitle}</b></p>
              <div className="studio-daily-numbers"><strong className="tnum">{planProgress ?? "—"}</strong><span> / {planTarget} 计划经验</span></div>
            </div>
            <div className="daily-actions">
              {plan.plan_done ? (
                <button type="button" className="btn primary" disabled={!signedIn || paused} onClick={() => onOpenPlan?.()}><Icon name="sliders" size={14} />调整计划</button>
              ) : (
                <button type="button" className="btn primary" disabled={!canExecute || paused} onClick={() => onPreviewDaily(null)}>
                  <Icon name={working ? "refresh" : "sparkles"} size={14} className={working ? "spin" : ""} />
                  {working ? "处理中…" : "预览签到…"}
                </button>
              )}
            </div>
          </div>
          <div className="bar studio-level-bar" role="progressbar" aria-label="今日计划进度" aria-valuenow={planProgress ?? 0} aria-valuemin={0} aria-valuemax={planTarget}>
            <i style={{ width: `${progressPct}%` }} />
          </div>
          <div className="between studio-daily-footnote">
            <span>实际记录 {plan.earned_exp ?? "—"} 经验 · 平台上限 {plan.platform_limit || 65}</span>
            <span>硬币余额 {coinsBalance ?? "—"} 枚{validDaily.updated ? ` · 更新于 ${relativeTime(validDaily.updated)}` : ""}</span>
          </div>
        </section>

        {pendingSettlement && (
          <div className="studio-note warn" role="status">
            <Icon name="clock" size={16} />
            <div className="grow"><strong>有任务已提交，仍在等待平台确认</strong><p>尚未计入实际到账。请先核对进度，避免重复提交导致浪费。</p></div>
            <button type="button" className="btn sm" disabled={working} onClick={onRefresh}>立即核对</button>
          </div>
        )}

        <section className="daily-grid studio-daily-grid" aria-label="每日经验任务">
          {basicTasks.map((task) => {
            const err = taskResults[task.key]?.success === false ? taskResults[task.key]?.error : "";
            return (
              <div className={`card studio-daily-card ${task.done ? "done" : ""}`} key={task.key}>
                <div className="between">
                  <div className="row">
                    <span className={`daily-task-icon ${task.done ? "done" : ""}`} aria-hidden="true"><Icon name={task.icon} size={18} /></span>
                    <div><h3>{task.name}</h3><small>{task.sub}</small></div>
                  </div>
                  <span className={`pill ${task.done ? "live" : task.pending ? "" : "muted"}`}>{task.status}</span>
                </div>
                <div className="studio-daily-card-foot">
                  {err ? <span className="field-error">{err}</span> : <span className="studio-muted-note">{task.done ? "已由平台奖励记录确认" : task.pending ? "已提交，等待奖励记录" : "可在预览确认后执行"}</span>}
                  {task.action && <button type="button" className="btn sm" disabled={!canExecute || paused} onClick={task.action}>预览并完成</button>}
                </div>
              </div>
            );
          })}
          <div className={`card studio-daily-card ${coinFull ? "done" : ""}`}>
            <div className="between">
              <div className="row">
                <span className={`daily-task-icon ${coinFull ? "done" : ""}`} aria-hidden="true"><Icon name="coin" size={18} /></span>
                <div>
                  <h3>视频投币</h3>
                  <small>已投 {coinsCount ?? "—"} / 计划 {targetCoins} 枚 · 平台已计入 {coinsCount ?? "—"} / 5</small>
                </div>
              </div>
              <span className={`pill ${coinPending ? "warn" : coinFull ? "live" : "muted"}`}>
                {coinPending ? "待确认" : coinFull ? "已达上限" : targetCoins ? (coinsCount ?? 0) >= targetCoins ? "计划达成" : "部分完成" : "自动投币关闭"}
              </span>
            </div>
            <div className="studio-daily-card-foot">
              {onOpenSettings && <button type="button" className="link-btn" onClick={onOpenSettings}>投币设置</button>}
              <button type="button" className={`btn sm ${coinPending ? "primary" : ""}`}
                disabled={!signedIn || blocked || working || (coinFull && !coinPending)}
                onClick={() => (coinPending || (coinFull && pendingSettlement)) ? onRefresh() : onCoinPreview()}>
                {coinLabel}
              </button>
            </div>
          </div>
        </section>

        {signedIn && (
          <div className="studio-inline-note">
            {paused
              ? "本账号的自动任务已暂停。手动签到仍需在预览中确认，投币需单独授权候选视频。"
              : settings?.auto_daily_exp !== false
                ? "已开启自动签到：即使停止直播监控，每日签到仍按此设置执行。手动投币不会开启自动投币。"
                : "自动签到已关闭，仅支持手动预览确认后执行。手动投币不会修改自动计划。"}
          </div>
        )}
      </div>
    </div>
  );
}

Object.assign(window, { DailyPage });
