/* Main-site Daily EXP dashboard (login + watch + share + optional coin). */

const { useEffect, useRef } = React;
const { Icon, numberLabel, relativeTime } = window;

function dailyCoinNote(settings) {
  if (!settings?.do_coin) return "自动投币已关闭";
  const target = Math.max(0, Math.min(5, Number(settings?.coin_target ?? 5)));
  if (target <= 0) return "自动投币已关闭";
  return settings.prefer_medals ? `每日自动投 ${target} 枚 · 优先关注主播` : `每日自动投 ${target} 枚`;
}

function DailyPage({
  daily,
  dailyRunning,
  today,
  settings,
  account,
  profile,
  busy,
  onPreviewDaily,
  onOpenCoin,
  dailyPlan,
  onRefresh,
  onOpenLogin,
  onOpenSafety,
  onOpenSettings,
}) {
  const signedIn = Boolean(account?.signed_in);
  const hold = account?.safety || {};
  const blocked = Boolean(hold.blocked);
  const validDaily = daily && typeof daily === "object" ? daily : {};
  const isToday = Boolean(validDaily.day && (!today || validDaily.day === today));
  const user = validDaily.user || profile || {};
  const ledger = isToday ? (validDaily.ledger || validDaily.ledger_after || {}) : {};

  const level = Number.isFinite(user.level) ? user.level : null;
  const maxLevel = Boolean(user.is_max_level) || (level !== null && level >= 6);
  const currentExp = Number.isFinite(user.current_exp) ? user.current_exp : null;
  const nextExp = Number.isFinite(user.next_exp) ? user.next_exp : null;
  const levelPercent = maxLevel
    ? 100
    : currentExp !== null && nextExp > 0
      ? Math.min(100, Math.max(0, (currentExp / nextExp) * 100))
      : 0;
  const coinsBalance = Number.isFinite(user.coins) ? user.coins : null;

  const loginDone = Boolean(isToday && ledger.login);
  const watchDone = Boolean(isToday && ledger.watch);
  const shareDone = Boolean(isToday && ledger.share);
  const coinsExp = isToday && Number.isFinite(ledger.coins_exp) ? ledger.coins_exp : 0;
  const coinsCount = isToday && Number.isFinite(ledger.coins_count) ? ledger.coins_count : Math.floor(coinsExp / 10);
  const earnedExp = isToday && Number.isFinite(ledger.earned_exp)
    ? ledger.earned_exp
    : (loginDone ? 5 : 0) + (watchDone ? 5 : 0) + (shareDone ? 5 : 0) + coinsExp;
  const daysLeft = isToday && Number.isFinite(validDaily.days_to_next_level) ? validDaily.days_to_next_level : null;
  const pendingSettlement = Boolean(isToday && validDaily.pending_settlement);
  const working = Boolean(busy || dailyRunning);
  const canExecute = signedIn && !blocked && !working;
  const targetCoins = settings?.do_coin ? Math.max(0, Math.min(5, Number(settings?.coin_target ?? 5))) : 0;
  const allEnabledDone = Boolean(
    isToday && loginDone && watchDone && shareDone && (!settings?.do_coin || coinsCount >= targetCoins)
  );

  const taskResults = isToday && Array.isArray(validDaily.tasks)
    ? Object.fromEntries(validDaily.tasks.filter((t) => t?.task).map((t) => [t.task, t]))
    : {};
  const failedError = isToday && validDaily.ok === false
    ? (validDaily.error || Object.values(taskResults).find((t) => t && t.success === false && t.error)?.error || "")
    : "";

  const autoRefreshedRef = useRef("");
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const accountKey = String(user.uid || account?.name || "");
  const settleStamp = pendingSettlement && signedIn && !blocked
    ? `${accountKey}:${validDaily.day || ""}:${validDaily.updated || ""}`
    : "";

  useEffect(() => {
    autoRefreshedRef.current = "";
  }, [accountKey]);

  useEffect(() => {
    if (!pendingSettlement) {
      autoRefreshedRef.current = "";
      return undefined;
    }
    if (!settleStamp || working) return undefined;
    if (autoRefreshedRef.current) return undefined;
    const timer = window.setTimeout(() => {
      autoRefreshedRef.current = settleStamp;
      if (typeof onRefreshRef.current === "function") {
        onRefreshRef.current();
      }
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [pendingSettlement, settleStamp, working]);

  const handleRun = (taskKey) => {
    autoRefreshedRef.current = "";
    if (taskKey === "coin") onOpenCoin();
    else onPreviewDaily(taskKey);
  };
  const planTarget = dailyPlan?.plan_target_exp ?? (15 + (settings?.auto_daily_exp !== false && settings?.do_coin ? Math.min(5, settings?.coin_target || 0) * 10 : 0));
  const planProgress = dailyPlan?.plan_progress ?? Math.min(earnedExp, planTarget);
  const planDone = dailyPlan?.plan_done ?? allEnabledDone;

  const loginPending = Boolean(isToday && !loginDone && taskResults.login?.submitted);
  const watchPending = Boolean(isToday && !watchDone && taskResults.watch?.submitted);
  const sharePending = Boolean(isToday && !shareDone && taskResults.share?.submitted);
  const shareLimited = Boolean(isToday && !shareDone && taskResults.share?.limited);
  const shareInfo = shareLimited && !sharePending ? (taskResults.share?.message || "") : "";
  const coinDone = coinsCount >= 5;
  const coinExpected = (Number(validDaily.ledger_before?.coins_count) || 0) + (Number(taskResults.coin?.count) || 0);
  const coinPending = Boolean(
    isToday && !coinDone && taskResults.coin?.submitted && pendingSettlement && coinsCount < Math.max(1, coinExpected)
  );

  const tasks = [
    {
      key: "login",
      icon: "user",
      name: "每日登录",
      gain: "+5 经验",
      done: loginDone,
      pending: loginPending,
      statusText: !isToday ? "等待获取" : loginDone ? "已完成" : loginPending ? "已提交，待到账" : "登录即领",
      actionLabel: "",
      actionDisabled: false,
    },
    {
      key: "watch",
      icon: "video",
      name: "观看视频",
      gain: "+5 经验",
      done: watchDone,
      pending: watchPending,
      statusText: !isToday ? "等待获取" : watchDone ? "已完成" : watchPending ? "已提交，待到账" : "未完成",
      actionLabel: watchDone ? "" : "去完成",
      actionDisabled: watchPending,
    },
    {
      key: "share",
      icon: "share",
      name: "分享视频",
      gain: "+5 经验",
      done: shareDone,
      pending: sharePending,
      sub: shareInfo,
      statusText: !isToday
        ? "等待获取"
        : shareDone
          ? "已完成"
          : sharePending
            ? "已提交，待到账"
            : shareLimited
              ? "接口受限已跳过"
              : "未完成",
      actionLabel: shareDone ? "" : "去完成",
      actionDisabled: sharePending,
    },
    {
      key: "coin",
      icon: "coin",
      name: "视频投币",
      gain: `${coinsExp} / 50 经验`,
      sub: pendingSettlement && coinsCount < 5 ? `已提交待核对到账 · ${dailyCoinNote(settings)}` : `${coinsCount} / 5 枚 · ${dailyCoinNote(settings)}`,
      done: coinDone,
      pending: coinPending,
      partial: coinsCount > 0 && coinsCount < 5,
      statusText: !isToday
        ? "等待获取"
        : coinDone
          ? "已达平台上限"
          : coinPending
            ? "已提交，待到账"
            : `${coinsCount} / 5 枚`,
      actionLabel: coinPending ? "" : (coinsCount >= 5 ? (pendingSettlement ? "" : "今日已达平台上限") : (coinsCount > 0 ? "额外投币…" : "选择投币对象…")),
      actionDisabled: coinPending || coinsCount >= 5,
    },
  ];

  return (
    <div className="daily-page" data-screen-label="每日签到">
      <div className="daily-inner">
        {!signedIn ? (
          <div className="banner" role="status">
            <Icon name="user" size={14} />
            <span>请先登录 B 站账号后再查看或执行每日签到。</span>
            <button type="button" className="btn sm" onClick={onOpenLogin}>扫码登录</button>
          </div>
        ) : blocked ? (
          <div className="banner" role="status">
            <Icon name="alert" size={14} />
            <span>{hold.reason || "当前账号处于保护暂停状态，签到任务已暂缓。"}</span>
            <button type="button" className="btn sm" onClick={onOpenSafety}>查看详情</button>
          </div>
        ) : failedError ? (
          <div className="banner" role="status">
            <Icon name="alert" size={14} />
            <span>{failedError}</span>
          </div>
        ) : pendingSettlement ? (
          <div className="notice neutral daily-notice" role="status">
            <Icon name="info" size={14} />
            <span>今日任务已提交，B 站经验到账存在几秒延迟，将稍后自动刷新确认。</span>
          </div>
        ) : null}

        <section className="card daily-hero">
          <div className="daily-hero-left">
            <div className="daily-identity">
              <strong>{user.name || account?.name || (signedIn ? "已登录账号" : "未登录")}</strong>
              {level !== null && <span className="daily-badge accent">Lv.{level}</span>}
              {user.vip_label && <span className="daily-badge">{user.vip_label}</span>}
              {coinsBalance !== null && (
                <span className="daily-badge tnum">硬币 {coinsBalance}</span>
              )}
            </div>
            <div className="daily-level-wrap">
              <div className="bar level-bar" role="progressbar" aria-label="B 站账号升级进度"
                aria-valuenow={currentExp || 0} aria-valuemin={0} aria-valuemax={maxLevel ? Math.max(1, currentExp || 1) : (nextExp || 1)}>
                <i style={{ width: `${levelPercent}%` }} />
              </div>
              <div className="daily-level-meta">
                <span className="tnum">
                  {level === null
                    ? "点击刷新获取等级与经验"
                    : maxLevel
                      ? `累计经验 ${numberLabel(currentExp)} · 已满级`
                      : `经验 ${numberLabel(currentExp)} / ${numberLabel(nextExp)}`}
                </span>
                {!maxLevel && daysLeft !== null && (
                  <span className="daily-hint">
                    {daysLeft === 0 ? "今日完成任务即可升级" : `按当前设置约 ${daysLeft} 天升至 Lv.${level + 1}`}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="daily-hero-right">
            <div className="daily-kpi">
              <span className="daily-kpi-label">今日经验</span>
              <strong className="daily-kpi-val tnum">{earnedExp}<small> / 65</small></strong>
              <span className="daily-plan-progress tnum" title="计划经验只计入已开启的签到项目，平台上限固定为 65">
                签到计划 <b>{planProgress} / {planTarget}</b>{planDone ? " · 计划已完成" : ""}
              </span>
              <span className="daily-kpi-time">
                {!isToday
                  ? "等待今日同步"
                  : validDaily.updated
                    ? `更新于 ${relativeTime(validDaily.updated)}`
                    : "尚未获取今日进度"}
              </span>
            </div>
            <div className="daily-actions">
              <button type="button" className="btn" disabled={!signedIn || working} onClick={onRefresh}>
                <Icon name="refresh" size={13} className={working ? "spin" : ""} />刷新进度
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={!canExecute}
                title="先只读预览本次登录、观看与分享内容，确认后执行；不包含投币"
                onClick={() => handleRun(null)}
              >
                <Icon name={working ? "refresh" : "sparkles"} size={13} className={working ? "spin" : ""} />
                {working ? "处理中…" : "预览签到…"}
              </button>
            </div>
          </div>
        </section>

        <section className="daily-grid" aria-label="每日经验任务">
          {tasks.map((task) => {
            const err = taskResults[task.key]?.success === false ? taskResults[task.key]?.error : "";
            return (
              <div className={`card daily-task ${task.done ? "done" : ""}`} key={task.key}>
                <div className="daily-task-top">
                  <span className={`daily-task-icon ${task.done ? "done" : ""}`} aria-hidden="true">
                    <Icon name={task.icon} size={16} />
                  </span>
                  <div className="daily-task-info">
                    <div className="daily-task-name">{task.name}</div>
                    <div className="daily-task-gain tnum">{task.gain}</div>
                  </div>
                  <span className={`pill ${task.done ? "live" : (task.partial || task.pending) ? "" : "muted"}`}>
                    {task.statusText}
                  </span>
                </div>
                {(task.sub || err || task.actionLabel) && (
                  <div className="daily-task-foot">
                    <span className={`daily-task-sub ${err ? "warn" : ""}`} title={err || task.sub || ""}>
                      {err || task.sub || ""}
                    </span>
                    {task.key === "coin" && !task.actionLabel && pendingSettlement && (
                      <button type="button" className="btn sm" disabled={working} onClick={onRefresh}>核对到账</button>
                    )}
                    {task.actionLabel && (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={!canExecute || task.actionDisabled}
                        onClick={() => handleRun(task.key)}
                      >
                        {task.key === "watch" || task.key === "share" ? `预览${task.name}…` : task.actionLabel}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {signedIn && (
          <div className="notice neutral daily-notice notice-action" role="status">
            <Icon name="info" size={14} />
            <span className="notice-body">
              {settings?.auto_daily_exp === false
                ? "已关闭自动签到，仅支持手动执行"
                : "已开启自动签到：每日会在后台自动完成，即使未开启直播挂机也会照常执行。"}
              {" "}{settings?.do_coin ? "自动投币已单独授权，与上方手动签到预览互不混用。" : ""}
            </span>
            {onOpenSettings && (
              <button type="button" className="btn sm" onClick={onOpenSettings}>签到设置</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

Object.assign(window, { DailyPage });
