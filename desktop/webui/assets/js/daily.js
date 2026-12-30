/* BiliOshi JSX {"code_sha256":"2cf0957523f1dcc54afc52b409f1f0d1505e9c295de7a9f0e1ac75fe2ed5d21b","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"daily.jsx","source_sha256":"6f2812e52260109ee1395b3c67a2498e9253b5dde22ba5ba53ba28a61159b810"} */
(function () {
"use strict";
/* Main-site Daily EXP dashboard (login + watch + share + optional coin). */

const {
  useState,
  useEffect,
  useRef
} = React;
const {
  Icon,
  numberLabel,
  relativeTime
} = window;
const SETTLE_BACKOFF_MS = [8000, 18000, 32000];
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
  onOpenSettings
}) {
  const signedIn = Boolean(account?.signed_in);
  const hold = account?.safety || {};
  const blocked = Boolean(hold.blocked);
  const validDaily = daily && typeof daily === "object" ? daily : {};
  const isToday = Boolean(validDaily.day && (!today || validDaily.day === today));
  const user = validDaily.user || profile || {};
  const ledger = isToday ? validDaily.ledger || validDaily.ledger_after || {} : {};
  const level = Number.isFinite(user.level) ? user.level : null;
  const maxLevel = Boolean(user.is_max_level) || level !== null && level >= 6;
  const currentExp = Number.isFinite(user.current_exp) ? user.current_exp : null;
  const nextExp = Number.isFinite(user.next_exp) ? user.next_exp : null;
  const levelPercent = maxLevel ? 100 : currentExp !== null && nextExp > 0 ? Math.min(100, Math.max(0, currentExp / nextExp * 100)) : 0;
  const coinsBalance = Number.isFinite(user.coins) ? user.coins : null;
  const loginDone = Boolean(isToday && ledger.login);
  const watchDone = Boolean(isToday && ledger.watch);
  const shareDone = Boolean(isToday && ledger.share);
  const baseEarned = (loginDone ? 5 : 0) + (watchDone ? 5 : 0) + (shareDone ? 5 : 0);
  const coinsExp = isToday && Number.isFinite(ledger.coins_exp) ? ledger.coins_exp : 0;
  const coinsCount = isToday && Number.isFinite(ledger.coins_count) ? ledger.coins_count : Math.floor(coinsExp / 10);
  const earnedExp = isToday && Number.isFinite(ledger.earned_exp) ? ledger.earned_exp : baseEarned + coinsExp;
  const daysLeft = isToday && Number.isFinite(validDaily.days_to_next_level) ? validDaily.days_to_next_level : null;
  const pendingSettlement = Boolean(isToday && validDaily.pending_settlement);
  const working = Boolean(busy || dailyRunning);
  const canExecute = signedIn && !blocked && !working;
  const targetCoins = settings?.auto_daily_exp !== false && settings?.do_coin ? Math.max(0, Math.min(5, Number(settings?.coin_target ?? 5))) : 0;
  const allEnabledDone = Boolean(settings?.auto_daily_exp !== false && isToday && loginDone && watchDone && shareDone && coinsCount >= targetCoins);
  const taskResults = isToday && Array.isArray(validDaily.tasks) ? Object.fromEntries(validDaily.tasks.filter(t => t?.task).map(t => [t.task, t])) : {};
  const failedError = isToday && validDaily.ok === false ? validDaily.error || Object.values(taskResults).find(t => t && t.success === false && t.error)?.error || "" : "";
  const [settleAttempt, setSettleAttempt] = useState(0);
  const [settleTimedOut, setSettleTimedOut] = useState(false);
  const settleGroupRef = useRef("");
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const accountKey = String(user.uid || account?.name || "");
  const settleGroupKey = pendingSettlement && signedIn && !blocked ? `${accountKey}:${validDaily.day || ""}` : "";
  useEffect(() => {
    settleGroupRef.current = "";
    setSettleAttempt(0);
    setSettleTimedOut(false);
  }, [accountKey]);
  useEffect(() => {
    if (!pendingSettlement || !settleGroupKey) {
      settleGroupRef.current = "";
      setSettleAttempt(0);
      setSettleTimedOut(false);
      return undefined;
    }
    if (settleGroupRef.current !== settleGroupKey) {
      settleGroupRef.current = settleGroupKey;
      if (settleAttempt !== 0 || settleTimedOut) {
        setSettleAttempt(0);
        setSettleTimedOut(false);
        return undefined;
      }
    }
    if (working || settleTimedOut) return undefined;
    if (settleAttempt >= SETTLE_BACKOFF_MS.length) {
      setSettleTimedOut(true);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setSettleAttempt(n => n + 1);
      if (typeof onRefreshRef.current === "function") {
        onRefreshRef.current();
      }
    }, SETTLE_BACKOFF_MS[settleAttempt]);
    return () => window.clearTimeout(timer);
  }, [pendingSettlement, settleGroupKey, working, settleAttempt, settleTimedOut]);
  const handleManualRefresh = () => {
    setSettleAttempt(0);
    setSettleTimedOut(false);
    if (typeof onRefresh === "function") onRefresh();
  };
  const handleRun = taskKey => {
    setSettleAttempt(0);
    setSettleTimedOut(false);
    if (taskKey === "coin") onOpenCoin();else onPreviewDaily(taskKey);
  };
  const fallbackPlanTarget = settings?.auto_daily_exp === false ? 0 : 15 + targetCoins * 10;
  const planTarget = dailyPlan?.plan_target_exp ?? fallbackPlanTarget;
  const planDone = dailyPlan?.plan_done ?? (planTarget > 0 && allEnabledDone);
  const loginPending = Boolean(isToday && !loginDone && taskResults.login?.submitted);
  const watchPending = Boolean(isToday && !watchDone && taskResults.watch?.submitted);
  const sharePending = Boolean(isToday && !shareDone && taskResults.share?.submitted);
  const shareLimited = Boolean(isToday && !shareDone && taskResults.share?.limited);
  const shareInfo = shareLimited && !sharePending ? taskResults.share?.message || "" : "";
  const coinDone = coinsCount >= 5;
  const coinExpected = (Number(validDaily.ledger_before?.coins_count) || 0) + (Number(taskResults.coin?.count) || 0);
  const coinPending = Boolean(isToday && !coinDone && taskResults.coin?.submitted && pendingSettlement && coinsCount < Math.max(1, coinExpected));
  const coinWaitHint = pendingSettlement && !coinDone ? "等待上笔结算确认后再投币" : "";
  const tasks = [{
    key: "login",
    icon: "user",
    name: "每日登录",
    gain: "+5 经验",
    done: loginDone,
    pending: loginPending,
    statusText: !isToday ? "等待获取" : loginDone ? "已完成" : loginPending ? "已提交，待到账" : "登录即领",
    actionLabel: "",
    actionDisabled: false
  }, {
    key: "watch",
    icon: "video",
    name: "观看视频",
    gain: "+5 经验",
    done: watchDone,
    pending: watchPending,
    statusText: !isToday ? "等待获取" : watchDone ? "已完成" : watchPending ? "已提交，待到账" : "未完成",
    actionLabel: watchDone ? "" : "去完成",
    actionDisabled: watchPending
  }, {
    key: "share",
    icon: "share",
    name: "分享视频",
    gain: "+5 经验",
    done: shareDone,
    pending: sharePending,
    sub: shareInfo,
    statusText: !isToday ? "等待获取" : shareDone ? "已完成" : sharePending ? "已提交，待到账" : shareLimited ? "平台限制，今日跳过" : "未完成",
    actionLabel: shareDone ? "" : "去完成",
    actionDisabled: sharePending
  }, {
    key: "coin",
    icon: "coin",
    name: "视频投币",
    gain: `${coinsExp} / 50 经验`,
    sub: coinWaitHint || `${coinsCount} / 5 枚 · ${dailyCoinNote(settings)}`,
    done: coinDone,
    pending: coinPending,
    partial: coinsCount > 0 && coinsCount < 5,
    statusText: !isToday ? "等待获取" : coinDone ? "已达平台上限" : coinPending ? "已提交，待到账" : `${coinsCount} / 5 枚`,
    actionLabel: coinsCount >= 5 ? "" : coinsCount > 0 ? "继续投币…" : "选择投币对象…",
    actionDisabled: coinPending || pendingSettlement || coinsCount >= 5
  }];
  return /*#__PURE__*/React.createElement("div", {
    className: "daily-page",
    "data-screen-label": "\u6BCF\u65E5\u7B7E\u5230"
  }, /*#__PURE__*/React.createElement("div", {
    className: "daily-inner"
  }, !signedIn ? /*#__PURE__*/React.createElement("div", {
    className: "banner",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "user",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, "\u8BF7\u5148\u767B\u5F55 B \u7AD9\u8D26\u53F7\u540E\u518D\u67E5\u770B\u6216\u6267\u884C\u6BCF\u65E5\u7B7E\u5230\u3002"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onOpenLogin
  }, "\u626B\u7801\u767B\u5F55")) : blocked ? /*#__PURE__*/React.createElement("div", {
    className: "banner",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, hold.reason || "当前账号处于保护暂停状态，签到任务已暂缓。"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onOpenSafety
  }, "\u67E5\u770B\u8BE6\u60C5")) : failedError ? /*#__PURE__*/React.createElement("div", {
    className: "banner",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, failedError)) : pendingSettlement ? /*#__PURE__*/React.createElement("div", {
    className: "notice neutral daily-notice notice-action",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: settleTimedOut ? "alert" : "info",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, settleTimedOut ? "暂未确认到账，请手动刷新" : `今日任务已提交，等待 B 站结算确认，将自动刷新（${Math.min(settleAttempt + 1, SETTLE_BACKOFF_MS.length)} / ${SETTLE_BACKOFF_MS.length}）。`), settleTimedOut && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: !signedIn || working,
    onClick: handleManualRefresh
  }, "\u624B\u52A8\u5237\u65B0")) : null, /*#__PURE__*/React.createElement("section", {
    className: "card daily-hero"
  }, /*#__PURE__*/React.createElement("div", {
    className: "daily-hero-left"
  }, /*#__PURE__*/React.createElement("div", {
    className: "daily-identity"
  }, /*#__PURE__*/React.createElement("strong", null, user.name || account?.name || (signedIn ? "已登录账号" : "未登录")), level !== null && /*#__PURE__*/React.createElement("span", {
    className: "daily-badge accent"
  }, "Lv.", level), user.vip_label && /*#__PURE__*/React.createElement("span", {
    className: "daily-badge"
  }, user.vip_label), coinsBalance !== null && /*#__PURE__*/React.createElement("span", {
    className: "daily-badge tnum"
  }, "\u786C\u5E01 ", coinsBalance)), /*#__PURE__*/React.createElement("div", {
    className: "daily-level-wrap"
  }, /*#__PURE__*/React.createElement("div", {
    className: "bar level-bar",
    role: "progressbar",
    "aria-label": "B \u7AD9\u8D26\u53F7\u5347\u7EA7\u8FDB\u5EA6",
    "aria-valuenow": currentExp || 0,
    "aria-valuemin": 0,
    "aria-valuemax": maxLevel ? Math.max(1, currentExp || 1) : nextExp || 1
  }, /*#__PURE__*/React.createElement("i", {
    style: {
      width: `${levelPercent}%`
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "daily-level-meta"
  }, /*#__PURE__*/React.createElement("span", {
    className: "tnum"
  }, level === null ? "点击刷新获取等级与经验" : maxLevel ? `累计经验 ${numberLabel(currentExp)} · 已满级` : `经验 ${numberLabel(currentExp)} / ${numberLabel(nextExp)}`), !maxLevel && daysLeft !== null && /*#__PURE__*/React.createElement("span", {
    className: "daily-hint"
  }, daysLeft === 0 ? "今日完成任务即可升级" : `按当前设置约 ${daysLeft} 天升至 Lv.${level + 1}`)))), /*#__PURE__*/React.createElement("div", {
    className: "daily-hero-right"
  }, /*#__PURE__*/React.createElement("div", {
    className: "daily-kpi"
  }, /*#__PURE__*/React.createElement("div", {
    className: "daily-split-metrics"
  }, /*#__PURE__*/React.createElement("div", {
    className: "daily-split-item"
  }, /*#__PURE__*/React.createElement("span", {
    className: "daily-kpi-label"
  }, "\u57FA\u7840\u7B7E\u5230"), /*#__PURE__*/React.createElement("strong", {
    className: "daily-kpi-val tnum"
  }, isToday ? `${baseEarned} / 15` : "— / 15")), /*#__PURE__*/React.createElement("div", {
    className: "daily-split-item"
  }, /*#__PURE__*/React.createElement("span", {
    className: "daily-kpi-label"
  }, "\u53EF\u9009\u6295\u5E01"), /*#__PURE__*/React.createElement("strong", {
    className: "daily-kpi-val tnum"
  }, isToday ? `${coinsCount} / 5 枚` : "— / 5 枚"))), /*#__PURE__*/React.createElement("span", {
    className: "daily-plan-progress tnum",
    title: "\u5E73\u53F0\u6BCF\u65E5\u7ECF\u9A8C\u4E0A\u9650\u4E3A 65\uFF08\u57FA\u7840 15 + \u6295\u5E01 50\uFF09"
  }, "\u603B\u8BA1 ", isToday ? `${earnedExp} / 65` : "— / 65", isToday && planTarget > 0 && planDone ? " · 已达当前计划" : "", settings?.auto_daily_exp === false ? " · 自动签到已关" : ""), /*#__PURE__*/React.createElement("span", {
    className: "daily-kpi-time"
  }, !isToday ? "等待今日同步" : validDaily.updated ? `更新于 ${relativeTime(validDaily.updated)}` : "尚未获取今日进度")), /*#__PURE__*/React.createElement("div", {
    className: "daily-actions"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    disabled: !signedIn || working,
    onClick: handleManualRefresh
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13,
    className: working ? "spin" : ""
  }), "\u5237\u65B0\u8FDB\u5EA6"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    disabled: !canExecute,
    title: "\u6838\u5BF9\u672C\u6B21\u767B\u5F55\u3001\u89C2\u770B\u4E0E\u5206\u4EAB\u5185\u5BB9\uFF0C\u786E\u8BA4\u540E\u6267\u884C\uFF1B\u4E0D\u5305\u542B\u6295\u5E01",
    onClick: () => handleRun(null)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: working ? "refresh" : "sparkles",
    size: 13,
    className: working ? "spin" : ""
  }), working ? "处理中…" : "立即签到…")))), /*#__PURE__*/React.createElement("section", {
    className: "daily-grid",
    "aria-label": "\u6BCF\u65E5\u7ECF\u9A8C\u4EFB\u52A1"
  }, tasks.map(task => {
    const err = taskResults[task.key]?.success === false ? taskResults[task.key]?.error : "";
    return /*#__PURE__*/React.createElement("div", {
      className: `card daily-task ${task.done ? "done" : ""}`,
      key: task.key
    }, /*#__PURE__*/React.createElement("div", {
      className: "daily-task-top"
    }, /*#__PURE__*/React.createElement("span", {
      className: `daily-task-icon ${task.done ? "done" : ""}`,
      "aria-hidden": "true"
    }, /*#__PURE__*/React.createElement(Icon, {
      name: task.icon,
      size: 16
    })), /*#__PURE__*/React.createElement("div", {
      className: "daily-task-info"
    }, /*#__PURE__*/React.createElement("div", {
      className: "daily-task-name"
    }, task.name), /*#__PURE__*/React.createElement("div", {
      className: "daily-task-gain tnum"
    }, task.gain)), /*#__PURE__*/React.createElement("span", {
      className: `pill ${task.done ? "live" : task.partial || task.pending ? "" : "muted"}`
    }, task.statusText)), (task.sub || err || task.actionLabel || task.key === "coin" && pendingSettlement) && /*#__PURE__*/React.createElement("div", {
      className: "daily-task-foot"
    }, /*#__PURE__*/React.createElement("span", {
      className: `daily-task-sub ${err ? "warn" : ""}`,
      title: err || task.sub || ""
    }, err || task.sub || ""), task.key === "coin" && !task.actionLabel && pendingSettlement && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn sm",
      disabled: working,
      onClick: handleManualRefresh
    }, "\u6838\u5BF9\u5230\u8D26"), task.actionLabel && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn sm",
      disabled: !canExecute || task.actionDisabled,
      title: task.key === "coin" && pendingSettlement ? coinWaitHint : undefined,
      onClick: () => handleRun(task.key)
    }, task.actionLabel)));
  })), signedIn && /*#__PURE__*/React.createElement("div", {
    className: "statusbar daily-status-bar",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 13
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, settings?.auto_daily_exp === false ? "自动签到已关闭（仅手动执行）" : "自动签到已开启（每日后台执行）", settings?.auto_daily_exp !== false && settings?.do_coin ? " · 自动投币已单独授权" : ""), onOpenSettings && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: onOpenSettings
  }, "\u7B7E\u5230\u8BBE\u7F6E"))));
}
Object.assign(window, {
  DailyPage
});
})();
