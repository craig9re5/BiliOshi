/* BiliOshi JSX {"code_sha256":"84b0e26af5c486b65e3be542d8a7aa094818562fbec82fb3f442bae165d6e095","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"daily.jsx","source_sha256":"1aee0af8ce4a7c1b3d8e36e3e2bdb59ac6fedf421ee69c02c292e87ff83ed606"} */
(function () {
"use strict";
/* Main-site Daily EXP dashboard (login + watch + share + optional coin). */

const {
  useEffect,
  useRef
} = React;
const {
  Icon,
  numberLabel,
  relativeTime
} = window;
function DailyPage({
  daily,
  dailyPlan,
  dailyRunning,
  today,
  settings,
  account,
  profile,
  busy,
  paused = false,
  onRefresh,
  onPreviewDaily,
  onCoinPreview,
  onOpenLogin,
  onOpenSafety,
  onOpenSettings,
  onOpenPlan
}) {
  const signedIn = Boolean(account?.signed_in);
  const hold = account?.safety || {};
  const blocked = Boolean(hold.blocked);
  const validDaily = daily && typeof daily === "object" ? daily : {};
  const isToday = dailyPlan ? Boolean(dailyPlan.is_today) : Boolean(validDaily.day && (!today || validDaily.day === today));
  const user = validDaily.user || profile || {};
  const ledger = isToday ? validDaily.ledger || validDaily.ledger_after || {} : {};
  const plan = dailyPlan || {
    plan_progress: (ledger.login ? 5 : 0) + (ledger.watch ? 5 : 0) + (ledger.share ? 5 : 0),
    plan_target_exp: settings?.auto_daily_exp !== false ? 15 : 0,
    earned_exp: isToday ? Number(ledger.earned_exp) || 0 : null,
    platform_limit: 65,
    coins_count: isToday ? Number(ledger.coins_count || 0) : null,
    target_coin_count: settings?.do_coin ? Number(settings.coin_target || 0) : 0,
    pending_settlement: Boolean(validDaily.pending_settlement),
    plan_done: false
  };
  const level = Number.isFinite(user.level) ? user.level : null;
  const coinsBalance = Number.isFinite(user.coins) ? user.coins : null;
  const loginDone = Boolean(isToday && (plan.login_done ?? ledger.login));
  const watchDone = Boolean(isToday && (plan.watch_done ?? ledger.watch));
  const shareDone = Boolean(isToday && (plan.share_done ?? ledger.share));
  const coinsCount = isToday ? plan.coins_count ?? Number(ledger.coins_count || 0) : null;
  const targetCoins = plan.target_coin_count ?? 0;
  const pendingSettlement = Boolean(isToday && (plan.pending_settlement || validDaily.pending_settlement));
  const working = Boolean(busy || dailyRunning);
  const canExecute = signedIn && !blocked && !working;
  const taskResults = isToday && Array.isArray(validDaily.tasks) ? Object.fromEntries(validDaily.tasks.filter(t => t?.task).map(t => [t.task, t])) : {};
  const failedError = isToday && validDaily.ok === false ? validDaily.error || Object.values(taskResults).find(t => t && t.success === false && t.error)?.error || "" : "";
  const loginPending = Boolean(isToday && !loginDone && taskResults.login?.submitted);
  const watchPending = Boolean(isToday && !watchDone && taskResults.watch?.submitted);
  const sharePending = Boolean(isToday && !shareDone && taskResults.share?.submitted);
  const coinPending = Boolean(pendingSettlement && taskResults.coin?.submitted && (coinsCount ?? 0) < 5);
  const statusTitle = !isToday ? "等待今日同步" : plan.plan_done ? "今日计划已完成" : pendingSettlement ? "等待平台确认" : "今日计划进行中";
  const planProgress = isToday ? plan.plan_progress : null;
  const planTarget = plan.plan_target_exp || 15;
  const progressPct = planProgress !== null && planTarget > 0 ? Math.min(100, Math.round(planProgress / planTarget * 100)) : 0;
  const autoRefreshedRef = useRef("");
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const accountKey = String(user.uid || account?.name || "");
  const settleStamp = pendingSettlement && signedIn && !blocked ? `${accountKey}:${validDaily.day || ""}:${validDaily.updated || ""}` : "";
  useEffect(() => {
    autoRefreshedRef.current = "";
  }, [accountKey]);
  useEffect(() => {
    if (!pendingSettlement) {
      autoRefreshedRef.current = "";
      return undefined;
    }
    if (!settleStamp || working || autoRefreshedRef.current) return undefined;
    const timer = window.setTimeout(() => {
      autoRefreshedRef.current = settleStamp;
      onRefreshRef.current?.();
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [pendingSettlement, settleStamp, working]);
  const basicTasks = [{
    key: "login",
    icon: "user",
    name: "每日登录",
    done: loginDone,
    pending: loginPending,
    sub: "完成后 +5 经验",
    status: !isToday ? "等待同步" : loginDone ? "已完成" : loginPending ? "待确认" : "待签到",
    action: null
  }, {
    key: "watch",
    icon: "video",
    name: "观看视频",
    done: watchDone,
    pending: watchPending,
    sub: "完成后 +5 经验",
    status: !isToday ? "等待同步" : watchDone ? "已完成" : watchPending ? "待确认" : "待签到",
    action: watchDone || watchPending ? null : () => onPreviewDaily("watch")
  }, {
    key: "share",
    icon: "share",
    name: "分享视频",
    done: shareDone,
    pending: sharePending,
    sub: taskResults.share?.message || "完成后 +5 经验",
    status: !isToday ? "等待同步" : shareDone ? "已完成" : sharePending ? "待确认" : "待签到",
    action: shareDone || sharePending ? null : () => onPreviewDaily("share")
  }];
  const coinFull = (coinsCount ?? 0) >= 5;
  const coinLabel = coinPending ? "核对到账" : coinFull ? "今日已达平台上限" : targetCoins > 0 && (coinsCount ?? 0) >= targetCoins ? "额外投币…" : "选择投币对象…";
  return /*#__PURE__*/React.createElement("div", {
    className: "daily-page studio-daily",
    "data-screen-label": "\u6BCF\u65E5\u7B7E\u5230"
  }, /*#__PURE__*/React.createElement("div", {
    className: "daily-inner studio-subpage-inner"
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
  }, "\u67E5\u770B\u539F\u56E0\u4E0E\u6062\u590D")) : failedError ? /*#__PURE__*/React.createElement("div", {
    className: "banner",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, failedError)) : null, /*#__PURE__*/React.createElement("section", {
    className: "card studio-daily-hero"
  }, /*#__PURE__*/React.createElement("div", {
    className: "between daily-account-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "row"
  }, /*#__PURE__*/React.createElement(window.AccountAvatar, {
    account: {
      id: accountKey,
      name: user.name || account?.name
    },
    size: "lg"
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h2", null, user.name || account?.name || "当前账号"), /*#__PURE__*/React.createElement("small", null, "UID ", user.uid || "—", " ", level !== null ? ` · Lv.${level}` : "", " ", user.vip_label ? ` · ${user.vip_label}` : ""))), /*#__PURE__*/React.createElement("span", {
    className: `pill ${settings?.auto_daily_exp !== false && !paused ? "live" : "muted"}`
  }, paused ? "账号已暂停" : settings?.auto_daily_exp !== false ? "自动签到已开启" : "仅手动签到")), /*#__PURE__*/React.createElement("div", {
    className: "studio-daily-progress-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("p", {
    className: `studio-daily-state ${plan.plan_done ? "done" : pendingSettlement ? "warn" : ""}`
  }, /*#__PURE__*/React.createElement("b", null, statusTitle)), /*#__PURE__*/React.createElement("div", {
    className: "studio-daily-numbers"
  }, /*#__PURE__*/React.createElement("strong", {
    className: "tnum"
  }, planProgress ?? "—"), /*#__PURE__*/React.createElement("span", null, " / ", planTarget, " \u8BA1\u5212\u7ECF\u9A8C"))), /*#__PURE__*/React.createElement("div", {
    className: "daily-actions"
  }, plan.plan_done ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    disabled: !signedIn || paused,
    onClick: () => onOpenPlan?.()
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "sliders",
    size: 14
  }), "\u8C03\u6574\u8BA1\u5212") : /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    disabled: !canExecute || paused,
    onClick: () => onPreviewDaily(null)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: working ? "refresh" : "sparkles",
    size: 14,
    className: working ? "spin" : ""
  }), working ? "处理中…" : "预览签到…"))), /*#__PURE__*/React.createElement("div", {
    className: "bar studio-level-bar",
    role: "progressbar",
    "aria-label": "\u4ECA\u65E5\u8BA1\u5212\u8FDB\u5EA6",
    "aria-valuenow": planProgress ?? 0,
    "aria-valuemin": 0,
    "aria-valuemax": planTarget
  }, /*#__PURE__*/React.createElement("i", {
    style: {
      width: `${progressPct}%`
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "between studio-daily-footnote"
  }, /*#__PURE__*/React.createElement("span", null, "\u5B9E\u9645\u8BB0\u5F55 ", plan.earned_exp ?? "—", " \u7ECF\u9A8C \xB7 \u5E73\u53F0\u4E0A\u9650 ", plan.platform_limit || 65), /*#__PURE__*/React.createElement("span", null, "\u786C\u5E01\u4F59\u989D ", coinsBalance ?? "—", " \u679A", validDaily.updated ? ` · 更新于 ${relativeTime(validDaily.updated)}` : ""))), pendingSettlement && /*#__PURE__*/React.createElement("div", {
    className: "studio-note warn",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "clock",
    size: 16
  }), /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("strong", null, "\u6709\u4EFB\u52A1\u5DF2\u63D0\u4EA4\uFF0C\u4ECD\u5728\u7B49\u5F85\u5E73\u53F0\u786E\u8BA4"), /*#__PURE__*/React.createElement("p", null, "\u5C1A\u672A\u8BA1\u5165\u5B9E\u9645\u5230\u8D26\u3002\u8BF7\u5148\u6838\u5BF9\u8FDB\u5EA6\uFF0C\u907F\u514D\u91CD\u590D\u63D0\u4EA4\u5BFC\u81F4\u6D6A\u8D39\u3002")), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: working,
    onClick: onRefresh
  }, "\u7ACB\u5373\u6838\u5BF9")), /*#__PURE__*/React.createElement("section", {
    className: "daily-grid studio-daily-grid",
    "aria-label": "\u6BCF\u65E5\u7ECF\u9A8C\u4EFB\u52A1"
  }, basicTasks.map(task => {
    const err = taskResults[task.key]?.success === false ? taskResults[task.key]?.error : "";
    return /*#__PURE__*/React.createElement("div", {
      className: `card studio-daily-card ${task.done ? "done" : ""}`,
      key: task.key
    }, /*#__PURE__*/React.createElement("div", {
      className: "between"
    }, /*#__PURE__*/React.createElement("div", {
      className: "row"
    }, /*#__PURE__*/React.createElement("span", {
      className: `daily-task-icon ${task.done ? "done" : ""}`,
      "aria-hidden": "true"
    }, /*#__PURE__*/React.createElement(Icon, {
      name: task.icon,
      size: 18
    })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", null, task.name), /*#__PURE__*/React.createElement("small", null, task.sub))), /*#__PURE__*/React.createElement("span", {
      className: `pill ${task.done ? "live" : task.pending ? "" : "muted"}`
    }, task.status)), /*#__PURE__*/React.createElement("div", {
      className: "studio-daily-card-foot"
    }, err ? /*#__PURE__*/React.createElement("span", {
      className: "field-error"
    }, err) : /*#__PURE__*/React.createElement("span", {
      className: "studio-muted-note"
    }, task.done ? "已由平台奖励记录确认" : task.pending ? "已提交，等待奖励记录" : "可在预览确认后执行"), task.action && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn sm",
      disabled: !canExecute || paused,
      onClick: task.action
    }, "\u9884\u89C8\u5E76\u5B8C\u6210")));
  }), /*#__PURE__*/React.createElement("div", {
    className: `card studio-daily-card ${coinFull ? "done" : ""}`
  }, /*#__PURE__*/React.createElement("div", {
    className: "between"
  }, /*#__PURE__*/React.createElement("div", {
    className: "row"
  }, /*#__PURE__*/React.createElement("span", {
    className: `daily-task-icon ${coinFull ? "done" : ""}`,
    "aria-hidden": "true"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "coin",
    size: 18
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", null, "\u89C6\u9891\u6295\u5E01"), /*#__PURE__*/React.createElement("small", null, "\u5DF2\u6295 ", coinsCount ?? "—", " / \u8BA1\u5212 ", targetCoins, " \u679A \xB7 \u5E73\u53F0\u5DF2\u8BA1\u5165 ", coinsCount ?? "—", " / 5"))), /*#__PURE__*/React.createElement("span", {
    className: `pill ${coinPending ? "warn" : coinFull ? "live" : "muted"}`
  }, coinPending ? "待确认" : coinFull ? "已达上限" : targetCoins ? (coinsCount ?? 0) >= targetCoins ? "计划达成" : "部分完成" : "自动投币关闭")), /*#__PURE__*/React.createElement("div", {
    className: "studio-daily-card-foot"
  }, onOpenSettings && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: onOpenSettings
  }, "\u6295\u5E01\u8BBE\u7F6E"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: `btn sm ${coinPending ? "primary" : ""}`,
    disabled: !signedIn || blocked || working || coinFull && !coinPending,
    onClick: () => coinPending || coinFull && pendingSettlement ? onRefresh() : onCoinPreview()
  }, coinLabel)))), signedIn && /*#__PURE__*/React.createElement("div", {
    className: "studio-inline-note"
  }, paused ? "本账号的自动任务已暂停。手动签到仍需在预览中确认，投币需单独授权候选视频。" : settings?.auto_daily_exp !== false ? "已开启自动签到：即使停止直播监控，每日签到仍按此设置执行。手动投币不会开启自动投币。" : "自动签到已关闭，仅支持手动预览确认后执行。手动投币不会修改自动计划。")));
}
Object.assign(window, {
  DailyPage
});
})();
