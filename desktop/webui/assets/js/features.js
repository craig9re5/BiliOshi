/* BiliOshi JSX {"code_sha256":"f15e262cd6036278d738a4677fe3132eb2420f06c6da5e0d8448647e6a9f42ed","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"features.jsx","source_sha256":"21c164dc30ab7e26bf1ad426a3508afbd8d657cf6fbb2594b5beb68c1a85662c"} */
(function () {
"use strict";
/* Account plans, action previews, setup and activity history. */

const {
  useState,
  useEffect,
  useRef,
  useCallback
} = React;
const {
  Icon,
  Modal,
  Switch,
  call
} = window;
const PLAN_MODES = [{
  key: "notify",
  label: "仅开播提醒",
  desc: "检测开播并推送提醒，不进入直播间、不发弹幕。",
  icon: "bell"
}, {
  key: "watch",
  label: "自动观看",
  desc: "开播后看播积累亲密度，不发弹幕、不佩戴牌子或点赞。",
  icon: "monitor"
}, {
  key: "interact",
  label: "观看与互动",
  desc: "看播并按需发送日常弹幕点亮粉丝牌；直播点赞仍需手动确认。",
  icon: "chat"
}];
const planModeLabel = mode => (PLAN_MODES.find(m => m.key === mode) || PLAN_MODES[0]).label;
const ROOM_SCOPE_OPTIONS = [{
  key: "account",
  label: "按账号计划"
}, {
  key: "notify",
  label: "只提醒"
}, {
  key: "watch",
  label: "只看播"
}];
const roomScopeLabel = mode => (ROOM_SCOPE_OPTIONS.find(item => item.key === mode) || ROOM_SCOPE_OPTIONS[0]).label;
function ScopeSegment({
  value,
  onChange,
  disabled = false,
  ariaLabel = "房间运行范围"
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "scope-segment",
    role: "group",
    "aria-label": ariaLabel
  }, ROOM_SCOPE_OPTIONS.map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.key,
    "aria-pressed": value === item.key,
    className: value === item.key ? "active" : "",
    disabled: disabled,
    onClick: () => onChange(item.key)
  }, item.label)));
}
function Receipt({
  pairs
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt"
  }, pairs.map(([label, value], index) => /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt-row",
    key: index
  }, /*#__PURE__*/React.createElement("span", null, label), /*#__PURE__*/React.createElement("b", null, value))));
}
function ModeOptions({
  value,
  onChange,
  disabled = false
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "plan-option-list",
    role: "radiogroup",
    "aria-label": "\u76F4\u64AD\u8FD0\u884C\u8303\u56F4"
  }, PLAN_MODES.map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.key,
    role: "radio",
    "aria-checked": value === item.key,
    className: `plan-option ${value === item.key ? "chosen" : ""}`,
    disabled: disabled,
    onClick: () => onChange(item.key)
  }, /*#__PURE__*/React.createElement("span", {
    className: "plan-option-icon"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: item.icon,
    size: 16
  })), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.label), /*#__PURE__*/React.createElement("small", null, item.desc)), value === item.key && /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 15
  }))));
}
function AccountPlanModal({
  account,
  onClose,
  onRefresh,
  onOpenOnboarding,
  toast
}) {
  const initialMode = PLAN_MODES.some(m => m.key === account?.plan?.mode) ? account.plan.mode : "notify";
  const [mode, setMode] = useState(initialMode);
  const [daily, setDaily] = useState(account?.plan?.auto_daily_exp ?? account?.auto_daily_exp ?? true);
  const [runChoice, setRunChoice] = useState("keep");
  const [confirmed, setConfirmed] = useState(false);
  const [paused, setPaused] = useState(Boolean(account?.paused));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = Boolean(account?.running || account?.engine_active);
  const busyRef = useRef(false);
  const applyPlan = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await call("apply_account_plan", {
        mode,
        auto_daily_exp: daily,
        start_now: runChoice === "keep" ? null : runChoice === "start",
        confirm_interactions: confirmed
      }, account.id);
      if (!result?.ok) {
        setError(result?.error || "计划未保存，请重试。");
        if (result?.saved) await onRefresh();
        return;
      }
      toast?.(result.message || "已保存运行计划");
      await onRefresh();
      onClose();
    } catch {
      setError("无法保存运行计划，请稍后重试。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const togglePause = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await call("set_account_paused", account.id, !paused);
      if (result?.ok === false) {
        setError(result?.error || "暂停状态修改失败");
        return;
      }
      setPaused(!paused);
      await onRefresh();
    } catch {
      setError("无法确认暂停状态，请刷新账号计划。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return /*#__PURE__*/React.createElement(Modal, {
    title: `账号计划 · ${account?.name || ""}`,
    desc: "\u76F4\u64AD\u76D1\u63A7\u3001\u6BCF\u65E5\u7B7E\u5230\u4E0E\u81EA\u52A8\u6295\u5E01\u5206\u522B\u63A7\u5236\u3002\u5207\u6362\u67E5\u770B\u8D26\u53F7\u4E0D\u4F1A\u6539\u53D8\u8FD9\u91CC\u6216\u540E\u53F0\u7684\u8FD0\u884C\u72B6\u6001\u3002",
    wide: true,
    className: "workflow-modal",
    busy: busy,
    onClose: onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || mode === "interact" && !confirmed,
      onClick: applyPlan
    }, busy ? "正在应用…" : "保存并应用"))
  }, /*#__PURE__*/React.createElement(ModeOptions, {
    value: mode,
    onChange: setMode,
    disabled: busy
  }), mode === "interact" && /*#__PURE__*/React.createElement("label", {
    className: "workflow-confirm-check"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: confirmed,
    onChange: e => setConfirmed(e.target.checked),
    disabled: busy
  }), /*#__PURE__*/React.createElement("span", null, "\u6211\u786E\u8BA4\u5141\u8BB8\u5411\u6B64\u8D26\u53F7\u5173\u6CE8\u7684\u76F4\u64AD\u95F4\u53D1\u9001\u65E5\u5E38\u77ED\u53E5\u5F39\u5E55\u5E76\u4F69\u6234\u7C89\u4E1D\u724C\u3002", /*#__PURE__*/React.createElement("small", null, "\u6587\u6848\u793A\u4F8B\uFF1A\u300C\u665A\u4E0A\u597D\u300D\u300C\u52A0\u6CB9\u300D\u300C\u6253\u5361\u300D\u3002\u76F4\u64AD\u70B9\u8D5E\u4E0D\u4F1A\u56E0\u6B64\u81EA\u52A8\u5F00\u542F\u3002"))), /*#__PURE__*/React.createElement("div", {
    className: "workflow-setting-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-switch-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, "\u6BCF\u65E5\u7B7E\u5230"), /*#__PURE__*/React.createElement("small", null, "\u81EA\u52A8\u5B8C\u6210\u767B\u5F55\u3001\u89C2\u770B\u4E0E\u5206\u4EAB\u7ECF\u9A8C\uFF1B\u81EA\u52A8\u6295\u5E01\u6CBF\u7528\u4E0B\u65B9\u73B0\u6709\u6388\u6743\u3002")), /*#__PURE__*/React.createElement(Switch, {
    label: "\u6BCF\u65E5\u7B7E\u5230",
    checked: daily,
    disabled: busy,
    onChange: setDaily
  })), /*#__PURE__*/React.createElement("div", {
    className: "workflow-switch-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, "\u4FDD\u5B58\u540E\u7684\u8FD0\u884C\u72B6\u6001"), /*#__PURE__*/React.createElement("small", null, "\u9ED8\u8BA4\u4FDD\u6301\u73B0\u72B6\uFF0C\u4EC5\u4FEE\u6539\u4EFB\u52A1\u8303\u56F4\u4E0D\u4F1A\u8BEF\u505C\u6B63\u5728\u8FD0\u884C\u7684\u8D26\u53F7\u3002")), /*#__PURE__*/React.createElement("div", {
    className: "scope-segment compact",
    role: "group",
    "aria-label": "\u4FDD\u5B58\u540E\u7684\u8FD0\u884C\u72B6\u6001"
  }, [["keep", "保持现状"], ["start", "立即启动"], ["stop", "停止运行"]].map(([key, label]) => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: key,
    "aria-pressed": runChoice === key,
    className: runChoice === key ? "active" : "",
    disabled: busy,
    onClick: () => setRunChoice(key)
  }, label))))), /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u5F53\u524D\u81EA\u52A8\u6295\u5E01\uFF1A", account?.do_coin && daily ? `已授权每日最多 ${account.coin_target} 枚` : "已关闭", "\uFF08\u53EF\u5728\u300C\u8BBE\u7F6E \u2192 \u8D26\u53F7\u8BBE\u7F6E\u300D\u5355\u72EC\u6388\u6743\u6216\u8C03\u4F4E\uFF09\u3002"), /*#__PURE__*/React.createElement("div", {
    className: "workflow-pause-bar"
  }, /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, paused ? "本账号自动任务已暂停。" : running ? "此账号直播监控正在运行。" : "此账号直播监控当前未运行。", "\u6682\u505C\u65F6\u672C\u53F7\u7B7E\u5230\u4E5F\u4E00\u5E76\u6682\u505C\u3002"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: togglePause,
    disabled: busy
  }, paused ? "恢复本号自动任务" : "暂停本号自动任务")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-link-row"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    disabled: busy,
    onClick: () => onOpenOnboarding?.(account.id, {
      mode,
      auto_daily_exp: daily
    })
  }, "\u6253\u5F00\u9996\u6B21\u914D\u7F6E\u5411\u5BFC \u203A"), /*#__PURE__*/React.createElement("span", {
    className: "workflow-hint"
  }, "\u56DB\u6B65\u6838\u5BF9\u8FB9\u754C\u3001\u8303\u56F4\u3001\u4E3B\u64AD\u4E0E\u542F\u52A8")), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error));
}
function WatchCheckModal({
  room,
  accountName,
  onClose,
  onActivity
}) {
  const check = room?.updating ? null : room?.watch_diagnosis;
  const formatTime = at => new Date(at * 1000).toTimeString().slice(0, 8);
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u770B\u64AD\u8FDB\u5EA6\u6838\u5BF9",
    className: "workflow-modal watch-check",
    onClose: onClose,
    desc: room ? `${accountName || "当前账号"} · ${room.name} · 房间 ${room.room}` : "当前账号已无该直播间的记录。",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, room && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onActivity
    }, "\u67E5\u770B\u8FD0\u884C\u8BB0\u5F55"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onClose
    }, "\u5173\u95ED"))
  }, check ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "watch-check-result",
    role: "status"
  }, /*#__PURE__*/React.createElement("strong", {
    className: check.tone === "attention" ? "warn" : ""
  }, check.title), /*#__PURE__*/React.createElement("p", null, check.advice)), /*#__PURE__*/React.createElement("dl", {
    className: "workflow-receipt"
  }, check.facts.map(({
    label,
    value,
    at
  }) => /*#__PURE__*/React.createElement("div", {
    key: label,
    className: "workflow-receipt-row tnum"
  }, /*#__PURE__*/React.createElement("dt", null, label), /*#__PURE__*/React.createElement("dd", null, value), /*#__PURE__*/React.createElement("dd", null, at > 0 && /*#__PURE__*/React.createElement("time", {
    title: window.absoluteTime(at)
  }, formatTime(at)))))), /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u53EA\u8BFB\u67E5\u770B\uFF0C\u968F\u76D1\u63A7\u66F4\u65B0\u3002\u5404\u9879\u65F6\u95F4\u53EF\u80FD\u4E0D\u540C\uFF0C\u5FC3\u8DF3\u6210\u529F\u4E0D\u4EE3\u8868\u4EB2\u5BC6\u5EA6\u5DF2\u5230\u8D26\u3002")) : room && /*#__PURE__*/React.createElement("p", {
    role: "status"
  }, "\u7B49\u5F85\u76D1\u63A7\u63D0\u4F9B\u6838\u5BF9\u6570\u636E\u3002"));
}
function RoomTaskPreviewModal({
  roomId,
  taskType = "all",
  accountId,
  accountName,
  onClose,
  onOpenSafety,
  onRefresh,
  toast
}) {
  const [preview, setPreview] = useState(null);
  const [chosen, setChosen] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const [scopeBusy, setScopeBusy] = useState(false);
  const genRef = useRef(0);
  const busyRef = useRef(false);
  const loadPreview = useCallback(async () => {
    const gen = ++genRef.current;
    setLoading(true);
    setError("");
    setInvalidated(false);
    try {
      const result = await call("preview_room_tasks", roomId, taskType, accountId);
      if (gen !== genRef.current) return;
      if (!result?.ok) {
        setPreview(null);
        setError(result?.error || "暂时无法生成补做预览");
        return;
      }
      setPreview(result);
      setChosen(Object.fromEntries((result.actions || []).map(item => [item.key, Boolean(item.allowed && item.checked)])));
    } catch {
      if (gen === genRef.current) {
        setPreview(null);
        setError("无法连接后台预览服务，未执行任何操作。");
      }
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [roomId, taskType, accountId]);
  useEffect(() => {
    loadPreview();
    return () => {
      genRef.current += 1;
    };
  }, [loadPreview]);
  const runBusy = async fn => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch {
      setError("操作未完成，请核对状态后重新预览，勿重复提交。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const confirm = () => runBusy(async () => {
    if (!preview?.token || invalidated || scopeBusy || loading) return;
    const options = {
      revive: Boolean(chosen.revive),
      danmaku: Boolean(chosen.danmaku),
      like: Boolean(chosen.like)
    };
    if (!options.revive && !options.danmaku && !options.like) return;
    setInvalidated(true);
    const result = await call("confirm_room_tasks", preview.token, options, accountId);
    if (result?.needs_preview) {
      setPreview(current => current ? {
        ...current,
        token: null
      } : current);
      setChosen({
        revive: false,
        danmaku: false,
        like: false
      });
      setError(result.error || "预览已失效，请重新预览后再确认。");
      return;
    }
    if (!result?.ok) {
      setError(result?.error || "补做未完成，请核对后重试。");
      return;
    }
    toast?.(result.message || "所选互动已确认执行");
    await onRefresh();
    onClose();
  });
  const changeScope = mode => {
    if (scopeBusy || mode === preview?.room_watch_mode) return;
    setScopeBusy(true);
    setError("");
    call("set_member_watch_mode", roomId, mode, accountId).then(async result => {
      if (result?.ok === false) {
        setError(result?.error || "范围修改失败");
        return;
      }
      toast?.(result.message || "已更新房间范围");
      await onRefresh();
      await loadPreview();
    }).catch(() => setError("范围修改失败，请重试")).finally(() => setScopeBusy(false));
  };
  const kind = preview?.blocked_kind || "";
  const watchOnly = preview && (preview.room_watch_mode === "watch" || preview.room_watch_mode === "notify");
  const selectedCount = (chosen.revive ? 1 : 0) + (chosen.danmaku ? 1 : 0) + (chosen.like ? 1 : 0);
  const locked = Boolean(kind) || invalidated || scopeBusy || loading;
  let mainAction = null;
  if (scopeBusy || loading) {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: true
    }, "\u6B63\u5728\u751F\u6210\u9884\u89C8\u2026");
  } else if (!preview) {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy,
      onClick: loadPreview
    }, "\u91CD\u8BD5\u9884\u89C8");
  } else if (invalidated) {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading,
      onClick: loadPreview
    }, "\u91CD\u65B0\u9884\u89C8");
  } else if (kind === "safety") {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy,
      onClick: () => onOpenSafety(accountId, roomId)
    }, "\u67E5\u770B\u539F\u56E0\u4E0E\u6062\u590D");
  } else if (kind === "inactive") {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading,
      onClick: () => runBusy(async () => {
        const res = await call("set_account_running", accountId, true);
        if (res?.ok === false) {
          setError(res?.error || "开启监控失败");
          return;
        }
        await onRefresh();
        await loadPreview();
      })
    }, busy ? "正在处理…" : "开启此账号直播监控");
  } else if (kind === "paused") {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading,
      onClick: () => runBusy(async () => {
        const res = await call("set_account_paused", accountId, false);
        if (res?.ok === false) {
          setError(res?.error || "恢复失败");
          return;
        }
        await onRefresh();
        await loadPreview();
      })
    }, "\u6062\u590D\u672C\u8D26\u53F7\u81EA\u52A8\u4EFB\u52A1");
  } else if (kind === "offline" || kind === "other") {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading,
      onClick: loadPreview
    }, kind === "offline" ? "刷新直播状态" : "重新检查进度");
  } else if (watchOnly) {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy,
      onClick: () => {
        toast?.("已按房间范围限制公开互动");
        onClose();
      }
    }, preview.room_watch_mode === "notify" ? "保持只提醒" : "继续看播");
  } else {
    mainAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading || !preview.token || selectedCount === 0,
      onClick: confirm
    }, busy ? "正在提交…" : "确认执行所选互动");
  }
  return /*#__PURE__*/React.createElement(Modal, {
    title: `预览补做 · ${preview?.name || "直播间"}`,
    desc: "\u5148\u53EA\u8BFB\u6838\u5BF9\u672C\u6B21\u5C06\u6267\u884C\u7684\u52A8\u4F5C\u4E0E\u6587\u6848\uFF0C\u786E\u8BA4\u540E\u624D\u4F1A\u5199\u5165\u3002\u53D6\u6D88\u4E0D\u4F1A\u53D1\u9001\u5F39\u5E55\u3001\u70B9\u8D5E\u6216\u6263\u8D39\u3002",
    wide: true,
    className: "workflow-modal",
    busy: busy || scopeBusy,
    onClose: onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy || scopeBusy
    }, locked ? "关闭" : "取消"), mainAction)
  }, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["执行账号", preview?.account_name || accountName || "当前账号"], ["直播间", `${preview?.name || ""} · 房间 ${preview?.room || roomId}`], ["当前状态", loading && !preview ? "读取中…" : kind === "inactive" ? "未监控" : preview?.live ? "直播中" : preview?.live_status == null ? "待更新" : "未开播"], ["观看进度", preview?.watch_text || "等待更新"]]
  }), /*#__PURE__*/React.createElement("div", {
    className: "workflow-scope-block"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-scope-head"
  }, /*#__PURE__*/React.createElement("span", null, "\u623F\u95F4\u8303\u56F4"), /*#__PURE__*/React.createElement("small", null, "\u53EA\u6536\u7A84\u6743\u9650\uFF0C\u4E0D\u4F1A\u653E\u5927\u8D26\u53F7\u8BA1\u5212")), /*#__PURE__*/React.createElement(ScopeSegment, {
    value: preview?.room_watch_mode || "account",
    onChange: changeScope,
    disabled: busy || scopeBusy || loading || !preview
  })), preview?.blocked_reason && /*#__PURE__*/React.createElement("div", {
    className: "notice",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, preview.blocked_reason)), watchOnly && !preview?.blocked_reason && /*#__PURE__*/React.createElement("div", {
    className: "notice neutral",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, "\u6B64\u4E3B\u64AD\u8BBE\u4E3A\u300C", roomScopeLabel(preview.room_watch_mode), "\u300D\uFF0C\u516C\u5F00\u4E92\u52A8\u5DF2\u9501\u5B9A\u3002\u53EF\u5728\u4E0A\u65B9\u5207\u56DE\u300C\u6309\u8D26\u53F7\u8BA1\u5212\u300D\u540E\u91CD\u65B0\u9884\u89C8\u3002")), preview && /*#__PURE__*/React.createElement("div", {
    className: "workflow-check-list"
  }, (preview.actions || []).map(item => /*#__PURE__*/React.createElement("label", {
    key: item.key,
    className: `workflow-check-row ${chosen[item.key] ? "checked" : ""} ${!item.allowed || locked ? "disabled" : ""}`
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: Boolean(chosen[item.key]),
    disabled: !item.allowed || locked || busy,
    onChange: e => setChosen(cur => ({
      ...cur,
      [item.key]: e.target.checked
    }))
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.label), /*#__PURE__*/React.createElement("small", null, item.allowed && !locked ? item.detail : item.reason || item.detail))))), preview?.auto_wear && !locked && /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u53D1\u5F39\u5E55\u524D\u5C06\u6309\u8D26\u53F7\u8BBE\u7F6E\u4F69\u6234\u8BE5\u4E3B\u64AD\u7684\u7C89\u4E1D\u724C\u3002"), Array.isArray(preview?.message_preview) && preview.message_preview.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u5F39\u5E55\u6587\u6848\u793A\u4F8B\uFF1A", preview.message_preview.slice(0, 4).map(m => `「${m}」`).join("、"), "\uFF08\u968F\u673A\u77ED\u53E5\uFF09"), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error), preview && /*#__PURE__*/React.createElement("div", {
    className: "workflow-link-row"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    disabled: busy || loading || scopeBusy,
    onClick: loadPreview
  }, "\u4EC5\u6838\u5BF9\u8FDB\u5EA6\uFF08\u91CD\u65B0\u9884\u89C8\uFF09"), /*#__PURE__*/React.createElement("span", {
    className: "workflow-hint"
  }, "\u5DF2\u9009 ", selectedCount, " \u9879 \xB7 \u786E\u8BA4\u4EC5\u672C\u6B21\u6709\u6548")));
}
function DailyPreviewModal({
  onlyTask = null,
  accountId,
  accountName,
  onClose,
  onOpenCoin,
  onRefresh,
  toast
}) {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const genRef = useRef(0);
  const busyRef = useRef(false);
  const onOpenCoinRef = useRef(onOpenCoin);
  onOpenCoinRef.current = onOpenCoin;
  const load = useCallback(async () => {
    const gen = ++genRef.current;
    setLoading(true);
    setError("");
    setInvalidated(false);
    try {
      const result = await call("preview_daily", onlyTask, accountId);
      if (gen !== genRef.current) return;
      if (result?.use_coin_preview) {
        onOpenCoinRef.current?.();
        return;
      }
      if (!result?.ok) {
        setPreview(null);
        setError(result?.error || "暂时无法生成签到预览");
        return;
      }
      setPreview(result);
    } catch {
      if (gen === genRef.current) {
        setPreview(null);
        setError("无法读取签到预览，未执行任何操作。");
      }
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [onlyTask, accountId]);
  useEffect(() => {
    load();
    return () => {
      genRef.current += 1;
    };
  }, [load]);
  const confirm = async () => {
    if (busyRef.current || !preview?.token || invalidated) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      setInvalidated(true);
      const result = await call("confirm_daily_preview", preview.token, accountId);
      if (result?.needs_preview) {
        setPreview(p => p ? {
          ...p,
          token: null
        } : p);
        setError(result.error || "预览已失效，请重新预览。");
        return;
      }
      if (!result?.ok) {
        setError(result?.error || "签到未完成，请稍后核对进度。");
        return;
      }
      toast?.(result.message || "签到已完成");
      await onRefresh();
      onClose();
    } catch {
      setError("网络请求异常，请刷新进度核对后再决定是否重试，切勿盲目重试。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const runRefresh = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await call("refresh_daily", accountId);
      if (!result?.ok) {
        setError(result?.error || "核对进度失败，请稍后重试。");
        return;
      }
      await onRefresh();
      await load();
    } catch {
      setError("暂时无法核对签到进度。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const summary = preview?.summary || {};
  const done = Boolean(preview?.nothing_to_do);
  const blocked = Boolean(preview?.blocked_reason);
  const scopeLabel = onlyTask === "watch" ? "仅补做观看视频（+5 经验）" : onlyTask === "share" ? "仅补做分享视频（+5 经验）" : "每日登录、观看与分享（最多 +15 经验）";
  let actionsNode;
  if (done) {
    actionsNode = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u5173\u95ED");
  } else if (blocked && !invalidated) {
    actionsNode = /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u5173\u95ED"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading,
      onClick: runRefresh
    }, "\u5237\u65B0\u5E76\u6838\u5BF9\u8FDB\u5EA6"));
  } else {
    actionsNode = /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u53D6\u6D88"), invalidated || !loading && !preview ? /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading,
      onClick: load
    }, "\u91CD\u65B0\u9884\u89C8") : /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading || !preview?.token,
      onClick: confirm
    }, busy ? "正在执行…" : "确认执行本次签到"));
  }
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u9884\u89C8\u6BCF\u65E5\u7B7E\u5230",
    desc: "\u672C\u6B21\u53EA\u6267\u884C\u4E0B\u65B9\u6838\u5BF9\u8FC7\u7684\u57FA\u7840\u7ECF\u9A8C\u4EFB\u52A1\uFF0C\u7EDD\u4E0D\u5305\u542B\u6295\u5E01\uFF0C\u4E5F\u4E0D\u4FEE\u6539\u81EA\u52A8\u8BA1\u5212\u3002",
    wide: true,
    className: "workflow-modal",
    busy: busy,
    onClose: onClose,
    actions: actionsNode
  }, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["执行账号", preview?.account_name || accountName || "当前账号"], ["本次内容", done ? "基础任务已完成" : blocked ? "等待进度核对" : scopeLabel], ["签到计划", `${summary.plan_progress ?? "—"} / ${summary.plan_target_exp ?? "—"} 计划经验`], ["平台实际", `${summary.earned_exp ?? "—"} / ${summary.platform_limit || 65} 经验`], ["本次投币", "0 枚（投币需在投币预览中单独授权）"]]
  }), loading && !preview && /*#__PURE__*/React.createElement("div", {
    className: "workflow-loading"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 14,
    className: "spin"
  }), "\u6B63\u5728\u53EA\u8BFB\u6838\u5BF9\u4ECA\u65E5\u4EFB\u52A1\u4E0E\u5230\u8D26\u72B6\u6001\u2026"), preview?.will_watch || preview?.will_share ? /*#__PURE__*/React.createElement("div", {
    className: "workflow-candidate-box"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-candidate-head"
  }, /*#__PURE__*/React.createElement("b", null, "\u672C\u6B21\u5019\u9009\u89C6\u9891"), /*#__PURE__*/React.createElement("span", null, "\u6267\u884C\u65F6\u4EC5\u4F7F\u7528\u4E0B\u65B9\u5019\u9009")), (preview.candidates || []).map(video => /*#__PURE__*/React.createElement("div", {
    className: "workflow-candidate-static",
    key: video.aid
  }, /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, video.title), /*#__PURE__*/React.createElement("small", null, video.author || "UP 主", " \xB7 ", video.source === "oshi" ? "关注主播" : "热门")))) : null, done && /*#__PURE__*/React.createElement("div", {
    className: "notice neutral",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, "\u6240\u9009\u4EFB\u52A1\u4ECA\u65E5\u5DF2\u5B8C\u6210\uFF0C\u672C\u6B21\u4E0D\u4F1A\u63D0\u4EA4\u4EFB\u4F55\u5199\u64CD\u4F5C\u3002")), blocked && /*#__PURE__*/React.createElement("div", {
    className: "notice",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, preview.blocked_reason)), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error));
}
function CoinPreviewModal({
  accountId,
  accountName,
  onClose,
  onRefresh,
  toast
}) {
  const [quantity, setQuantity] = useState(1);
  const [withLike, setWithLike] = useState(false);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitted, setSubmitted] = useState(null);
  const genRef = useRef(0);
  const busyRef = useRef(false);
  const load = useCallback(async (q, like) => {
    const gen = ++genRef.current;
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const result = await call("preview_coin", q, like, accountId);
      if (gen !== genRef.current) return;
      if (!result?.ok) {
        setPreview(null);
        setSelected([]);
        setError(result?.error || "暂时无法生成投币预览");
        return;
      }
      setPreview(result);
      setSelected((result.candidates || []).slice(0, result.quantity).map(item => item.aid));
    } catch {
      if (gen === genRef.current) {
        setPreview(null);
        setError("无法连接投币预览服务，未执行任何操作。");
      }
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [accountId]);
  useEffect(() => {
    if (!submitted) load(quantity, withLike);
  }, [quantity, withLike, load, submitted]);
  const toggleCandidate = aid => {
    if (submitted || !preview) return;
    if (selected.includes(aid)) {
      setNotice("");
      setSelected(selected.filter(id => id !== aid));
      return;
    }
    if (selected.length >= preview.quantity) {
      setNotice(`本次有效上限为 ${preview.quantity} 枚，请先取消一条已选视频再更换。`);
      return;
    }
    setNotice("");
    setSelected([...selected, aid]);
  };
  const confirm = async () => {
    if (busyRef.current || submitted || !preview?.token || loading) return;
    if (preview.requested_quantity !== quantity || preview.with_like !== withLike) {
      setError("投币条件尚未完成预览，请稍候或重新预览。");
      return;
    }
    if (selected.length !== preview.quantity) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await call("confirm_coin_preview", preview.token, selected, preview.quantity, accountId);
      if (!result?.ok) {
        setPreview(null);
        setSelected([]);
        setError(result?.error || "投币结果未确认，请先核对平台记录。");
        return;
      }
      setSubmitted(result);
      toast?.("投币已提交，待平台核对到账");
    } catch {
      setSubmitted({
        message: "未收到提交结果"
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const lockedControls = busy || Boolean(submitted);
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u9884\u89C8\u89C6\u9891\u6295\u5E01",
    desc: "\u786C\u5E01\u662F\u771F\u5B9E\u8D44\u4EA7\u3002\u6295\u5E01\u72EC\u7ACB\u4E8E\u6BCF\u65E5\u7B7E\u5230\uFF0C\u6BCF\u6B21\u6570\u91CF\u3001\u5019\u9009\u4E0E\u70B9\u8D5E\u9009\u9879\u90FD\u9700\u91CD\u65B0\u6838\u5BF9\u3002",
    wide: true,
    className: "workflow-modal",
    busy: busy,
    onClose: onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, submitted ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u7A0D\u540E\u6838\u5BF9"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy,
      onClick: async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        try {
          const result = await call("refresh_daily", accountId);
          if (!result?.ok) {
            setError(result?.error || "平台进度暂时不可用。");
            return;
          }
          await onRefresh();
          onClose();
        } catch {
          setError("核对失败，请稍后重试。");
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
      }
    }, "\u5237\u65B0\u5E76\u6838\u5BF9\u5230\u8D26")) : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, error ? "关闭" : "取消（不扣币）"), !preview && !loading ? /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy,
      onClick: () => load(quantity, withLike)
    }, "\u91CD\u65B0\u9884\u89C8") : /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || loading || !preview?.token || selected.length !== preview.quantity,
      onClick: confirm
    }, busy ? "正在提交…" : loading ? "正在预览…" : `确认投 ${preview?.quantity ?? quantity} 枚`)))
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-coin-controls"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-coin-control-group",
    role: "group",
    "aria-label": "\u672C\u6B21\u6295\u5E01\u6570\u91CF"
  }, /*#__PURE__*/React.createElement("span", null, "\u672C\u6B21\u6570\u91CF"), /*#__PURE__*/React.createElement("div", {
    className: "scope-segment compact"
  }, [1, 2, 3, 4, 5].map(n => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: n,
    disabled: lockedControls,
    "aria-pressed": quantity === n,
    className: quantity === n ? "active" : "",
    onClick: () => setQuantity(n)
  }, n, " \u679A")))), /*#__PURE__*/React.createElement("label", {
    className: "workflow-inline-check"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: withLike,
    disabled: lockedControls,
    onChange: e => setWithLike(e.target.checked)
  }), "\u540C\u65F6\u70B9\u8D5E")), preview && /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["执行账号", `${preview.account_name || accountName}（仅此账号）`], ["硬币余额", `${preview.balance} 枚`], ["今日已投", `${preview.coins_count} / 5 枚（剩余平台额度 ${preview.remaining_platform ?? Math.max(0, 5 - preview.coins_count)} 枚）`], ["本次有效上限", preview.quantity !== preview.requested_quantity ? `请求 ${preview.requested_quantity} 枚 → 实际可投 ${preview.quantity} 枚` : `${preview.quantity} 枚（预计 +${preview.quantity * 10} 经验）`]]
  }), loading && /*#__PURE__*/React.createElement("div", {
    className: "workflow-loading"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 14,
    className: "spin"
  }), "\u6B63\u5728\u6309\u5F53\u524D\u6570\u91CF\u4E0E\u70B9\u8D5E\u9009\u9879\u91CD\u65B0\u6838\u5BF9\u5019\u9009\u2026"), preview && !submitted && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "workflow-candidate-head"
  }, /*#__PURE__*/React.createElement("b", null, "\u9009\u62E9\u6295\u5E01\u89C6\u9891"), /*#__PURE__*/React.createElement("span", null, "\u5DF2\u9009 ", selected.length, " / ", preview.quantity, " \xB7 \u4E0D\u81EA\u52A8\u66FF\u6362\u5019\u9009")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-candidate-list"
  }, (preview.candidates || []).map(video => {
    const checked = selected.includes(video.aid);
    return /*#__PURE__*/React.createElement("label", {
      key: video.aid,
      className: `workflow-candidate ${checked ? "checked" : ""}`
    }, /*#__PURE__*/React.createElement("input", {
      type: "checkbox",
      checked: checked,
      disabled: lockedControls,
      onChange: () => toggleCandidate(video.aid)
    }), /*#__PURE__*/React.createElement("span", {
      className: "grow"
    }, /*#__PURE__*/React.createElement("b", null, video.title), /*#__PURE__*/React.createElement("small", null, video.author || "未知 UP 主", " \xB7 ", video.source === "oshi" ? "关注/粉丝牌主播" : "热门候选")));
  }))), notice && /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-warn"
  }, notice), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error), submitted && /*#__PURE__*/React.createElement("div", {
    className: "notice neutral",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, /*#__PURE__*/React.createElement("b", null, submitted.ok ? "已提交，尚未确认扣币与到账" : "提交结果未知，请先核对"), /*#__PURE__*/React.createElement("small", null, submitted.message, "\u3002\u8BF7\u7A0D\u540E\u6838\u5BF9\u5E73\u53F0\u7ECF\u9A8C\uFF0C\u4E0D\u8981\u91CD\u590D\u63D0\u4EA4\u3002"))));
}
function AutoCoinAuthModal({
  preview,
  onClose,
  onConfirm,
  busy
}) {
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u786E\u8BA4\u81EA\u52A8\u6295\u5E01\u6388\u6743",
    desc: "\u81EA\u52A8\u6295\u5E01\u4F1A\u5728\u540E\u53F0\u6D88\u8017\u771F\u5B9E\u786C\u5E01\u3002\u6388\u6743\u53EA\u7ED1\u5B9A\u5F53\u524D\u8D26\u53F7\u4E0E\u672C\u6B21\u6838\u5BF9\u7684\u989D\u5EA6\u3002",
    wide: true,
    className: "workflow-modal",
    busy: busy,
    onClose: onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || !preview?.token,
      onClick: onConfirm
    }, busy ? "正在保存…" : `授权每日最多 ${preview?.new_max ?? 0} 枚`))
  }, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["授权账号", `${preview?.account_name || "当前账号"}`], ["每日自动投币上限", `${preview?.old_max ?? 0} 枚 → ${preview?.new_max ?? 0} 枚`], ["选币偏好", preview?.prefer_medals ? "优先关注主播与粉丝牌主播" : "按平台候选选择"], ["同时点赞", preview?.coin_with_like ? "开启（投币时同时点赞）" : "关闭（只投币）"]]
  }), /*#__PURE__*/React.createElement("div", {
    className: "notice"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, "\u4ECA\u65E5\u5DF2\u6295\u6570\u91CF\u8BA1\u5165\u4E0A\u9650\u3002\u82E5\u4F59\u989D\u4E0D\u8DB3\u6216\u5019\u9009\u4E0D\u53EF\u7528\uFF0C\u5F53\u6B21\u4F1A\u8DF3\u8FC7\u6216\u90E8\u5206\u6267\u884C\uFF0C\u4E0D\u4F1A\u7A81\u7834\u6B64\u6388\u6743\u989D\u5EA6\u3002\u8C03\u4F4E\u6216\u5173\u95ED\u989D\u5EA6\u65E0\u9700\u6B64\u6388\u6743\u3002")));
}
function OnboardingModal({
  accountId,
  accountName,
  initialMode = "notify",
  initialDaily = false,
  initialMembers = [],
  onClose,
  onRefresh,
  toast
}) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState(PLAN_MODES.some(m => m.key === initialMode) ? initialMode : "notify");
  const [daily, setDaily] = useState(Boolean(initialDaily));
  const [confirmed, setConfirmed] = useState(false);
  const [startNow, setStartNow] = useState(true);
  const existing = new Set(initialMembers.map(item => Number(item.room)));
  const [draft, setDraft] = useState(() => {
    const map = new Map();
    for (const item of initialMembers || []) {
      const room = Number(item?.room);
      const uid = Number(item?.uid);
      if (room > 0 && uid > 0 && item?.name) map.set(room, {
        name: item.name,
        room,
        uid
      });
    }
    return Array.from(map.values());
  });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState([]);
  const [medals, setMedals] = useState({
    open: false,
    loading: false,
    items: [],
    error: ""
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const steps = ["边界", "范围与签到", "关注主播", "核对启动"];
  const addDraft = member => {
    const room = Number(member?.room || member?.room_id);
    const uid = Number(member?.uid);
    const name = String(member?.name || "").trim();
    if (!room || !uid || !name) {
      setError("该主播资料不完整，无法加入草稿。");
      return;
    }
    if (draft.some(item => item.room === room || item.name === name)) {
      setError(`「${name}」已在草稿中。`);
      return;
    }
    setError("");
    setDraft(current => [...current, {
      name,
      uid,
      room
    }]);
    setMatches([]);
    setQuery("");
  };
  const searchAnchor = async () => {
    const term = query.trim();
    if (!term || searching) return;
    setSearching(true);
    setError("");
    setMatches([]);
    try {
      const result = await call("resolve_member", term, accountId);
      if (!result?.ok) {
        setError(result?.error || "没有找到对应主播");
        return;
      }
      if (result.member) addDraft(result.member);else if (result.candidates?.length) setMatches(result.candidates);else setError("没有找到对应主播。");
    } catch {
      setError("查找失败，请检查网络后重试");
    } finally {
      setSearching(false);
    }
  };
  const toggleMedals = async () => {
    const nextOpen = !medals.open;
    setMedals(m => ({
      ...m,
      open: nextOpen
    }));
    if (!nextOpen || medals.items.length || medals.loading) return;
    setMedals(m => ({
      ...m,
      loading: true
    }));
    try {
      const result = await call("medals", accountId);
      setMedals({
        open: true,
        loading: false,
        items: result?.medals || [],
        error: result?.ok === false ? result?.error : ""
      });
    } catch {
      setMedals({
        open: true,
        loading: false,
        items: [],
        error: "读取粉丝牌失败"
      });
    }
  };
  const cancel = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await call("skip_onboarding", accountId);
    } catch {} finally {
      busyRef.current = false;
      setBusy(false);
      onClose();
    }
  };
  const next = async () => {
    setError("");
    if (step === 1 && mode === "interact" && !confirmed) {
      setError("请勾选确认公开弹幕授权后再继续。");
      return;
    }
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await call("complete_onboarding", {
        mode,
        auto_daily_exp: daily,
        start_now: startNow,
        confirm_interactions: confirmed,
        members: draft
      }, accountId);
      if (!result?.ok) {
        setError(result?.error || "保存失败，请核对后重试");
        return;
      }
      toast?.(result.message || "首次配置已完成");
      await onRefresh();
      onClose();
    } catch {
      setError("保存请求失败，请稍后重试");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const nextDisabled = busy || searching || step === 1 && mode === "interact" && !confirmed;
  return /*#__PURE__*/React.createElement(Modal, {
    title: `首次配置 · ${accountName || "新账号"}`,
    desc: `第 ${step + 1} 步 / 共 4 步 · ${steps[step]}。本次修改在确认后生效，现有任务仍按原计划运行。`,
    wide: true,
    className: "workflow-modal",
    busy: busy,
    onClose: cancel,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn ghost",
      onClick: cancel,
      disabled: busy
    }, "\u7A0D\u540E\u8BBE\u7F6E"), step > 0 && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: () => {
        setError("");
        setStep(step - 1);
      },
      disabled: busy
    }, "\u4E0A\u4E00\u6B65"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: nextDisabled,
      onClick: next
    }, busy ? "正在保存…" : step === 3 ? startNow ? "确认并启动" : "确认保存" : "下一步"))
  }, /*#__PURE__*/React.createElement("div", {
    className: "onboarding-steps",
    "aria-label": "\u9996\u6B21\u914D\u7F6E\u8FDB\u5EA6"
  }, steps.map((label, index) => /*#__PURE__*/React.createElement("div", {
    key: label,
    className: `onboarding-step ${index === step ? "active" : index < step ? "done" : ""}`
  }, /*#__PURE__*/React.createElement("span", {
    className: "num"
  }, index < step ? "✓" : index + 1), /*#__PURE__*/React.createElement("span", null, label)))), step === 0 && /*#__PURE__*/React.createElement("div", {
    className: "workflow-onboard-intro"
  }, /*#__PURE__*/React.createElement("p", {
    className: "workflow-p"
  }, "\u6B22\u8FCE\u52A0\u5165\u3002\u65B0\u767B\u5F55\u7684\u8D26\u53F7\u9ED8\u8BA4\u53EA\u4FDD\u7559\u6700\u514B\u5236\u7684\u8FB9\u754C\uFF0C\u540E\u7EED\u6BCF\u4E00\u6B65\u90FD\u7531\u4F60\u660E\u786E\u786E\u8BA4\u540E\u624D\u4F1A\u6267\u884C\u3002"), /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["自动进入直播间", "默认关闭，需你在下一步选择"], ["弹幕 / 点亮牌子", "选择「观看与互动」并勾选授权后才会开启"], ["自动点赞 / 自动投币", "均保持关闭，需后续单独手动授权"], ["已有关注", "保留原关注与房间范围，可在此添加主播"]]
  })), step === 1 && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(ModeOptions, {
    value: mode,
    onChange: setMode,
    disabled: busy
  }), /*#__PURE__*/React.createElement("div", {
    className: "workflow-setting-card single"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-switch-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, "\u6BCF\u65E5\u7B7E\u5230"), /*#__PURE__*/React.createElement("small", null, "\u767B\u5F55\u3001\u89C2\u770B\u4E0E\u5206\u4EAB\u7ECF\u9A8C\uFF0C\u6700\u591A +15 \u7ECF\u9A8C\uFF0C\u4E0D\u5305\u542B\u6295\u5E01\u3002")), /*#__PURE__*/React.createElement(Switch, {
    label: "\u5F00\u542F\u6BCF\u65E5\u7B7E\u5230",
    onChange: setDaily,
    checked: daily,
    disabled: busy
  }))), mode === "interact" && /*#__PURE__*/React.createElement("label", {
    className: "workflow-confirm-check"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: confirmed,
    onChange: e => setConfirmed(e.target.checked),
    disabled: busy
  }), /*#__PURE__*/React.createElement("span", null, "\u6211\u786E\u8BA4\u5141\u8BB8\u53D1\u9001\u65E5\u5E38\u77ED\u53E5\u5F39\u5E55\u5E76\u4F69\u6234\u7C89\u4E1D\u724C\u3002", /*#__PURE__*/React.createElement("small", null, "\u672A\u52FE\u9009\u65F6\u65E0\u6CD5\u8FDB\u5165\u4E0B\u4E00\u6B65\u3002")))), step === 2 && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("form", {
    className: "field-row workflow-tight-top",
    onSubmit: e => {
      e.preventDefault();
      searchAnchor();
    }
  }, /*#__PURE__*/React.createElement("input", {
    className: "input",
    value: query,
    onChange: e => {
      setQuery(e.target.value);
      setMatches([]);
    },
    placeholder: "\u8F93\u5165\u4E3B\u64AD\u6635\u79F0\u3001\u623F\u95F4\u53F7\u6216\u94FE\u63A5",
    "aria-label": "\u67E5\u627E\u4E3B\u64AD\u52A0\u5165\u8349\u7A3F",
    disabled: busy || searching
  }), /*#__PURE__*/React.createElement("button", {
    type: "submit",
    className: "btn",
    disabled: busy || searching || !query.trim()
  }, searching ? "查找中…" : "查找加入"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    onClick: toggleMedals,
    disabled: busy
  }, medals.open ? "收起粉丝牌" : "从粉丝牌选")), matches.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "workflow-medal-box"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u8BF7\u9009\u62E9\u8981\u52A0\u5165\u7684\u4E3B\u64AD"), matches.map(item => /*#__PURE__*/React.createElement("button", {
    key: item.uid,
    type: "button",
    className: "workflow-medal-item",
    disabled: !(item.room || item.room_id),
    onClick: () => addDraft(item)
  }, /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.name), /*#__PURE__*/React.createElement("small", null, "UID ", item.uid, " \xB7 ", item.room || item.room_id || "未开通直播间")), /*#__PURE__*/React.createElement("span", {
    className: "link-btn"
  }, "+ \u52A0\u5165")))), medals.open && /*#__PURE__*/React.createElement("div", {
    className: "workflow-medal-box"
  }, medals.loading ? /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u6B63\u5728\u8BFB\u53D6\u7C89\u4E1D\u724C\u2026") : medals.error ? /*#__PURE__*/React.createElement("div", {
    className: "field-error"
  }, medals.error) : medals.items.map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.uid,
    className: "workflow-medal-item",
    onClick: () => addDraft(item)
  }, /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.name), /*#__PURE__*/React.createElement("small", null, item.medal_name, " Lv.", item.level)), /*#__PURE__*/React.createElement("span", {
    className: "link-btn"
  }, draft.some(d => Number(d.uid) === Number(item.uid)) ? "已加入" : "+ 加入")))), /*#__PURE__*/React.createElement("div", {
    className: "workflow-candidate-head"
  }, /*#__PURE__*/React.createElement("b", null, "\u5173\u6CE8\u8349\u7A3F\uFF08", draft.length, "\uFF09"), /*#__PURE__*/React.createElement("span", null, "\u5B8C\u6210\u65F6\u5199\u5165\u6B64\u8D26\u53F7\u5173\u6CE8\u5217\u8868\uFF0C\u4E0D\u5F71\u54CD\u5176\u4ED6\u8D26\u53F7")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-draft-list"
  }, draft.length ? draft.map(item => /*#__PURE__*/React.createElement("div", {
    key: item.room,
    className: "workflow-draft-item"
  }, /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.name), /*#__PURE__*/React.createElement("small", null, "\u623F\u95F4 ", item.room, " \xB7 UID ", item.uid)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn ghost sm",
    disabled: busy || existing.has(item.room),
    onClick: () => setDraft(draft.filter(entry => entry.room !== item.room))
  }, existing.has(item.room) ? "已关注" : "移除"))) : /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u5C1A\u672A\u9009\u62E9\u4E3B\u64AD\uFF0C\u4E5F\u53EF\u4EE5\u5148\u4FDD\u5B58\u8D26\u53F7\u8BA1\u5212\uFF0C\u7A0D\u540E\u5728\u76F4\u64AD\u603B\u89C8\u6DFB\u52A0\u3002"))), step === 3 && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["当前账号", accountName || accountId], ["关注主播", draft.length ? `${draft.map(d => d.name).join("、")}（共 ${draft.length} 位）` : "暂不添加"], ["直播计划", planModeLabel(mode)], ["公开发言", mode === "interact" ? "允许日常短句弹幕与点亮粉丝牌" : "不发送弹幕或点亮"], ["每日签到", daily ? "开启登录、观看、分享（不投币）" : "关闭"], ["自动点赞 / 投币", "均关闭"]]
  }), /*#__PURE__*/React.createElement("div", {
    className: "workflow-setting-card single"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-switch-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, "\u4FDD\u5B58\u540E\u7ACB\u5373\u542F\u52A8"), /*#__PURE__*/React.createElement("small", null, startNow ? "按上方范围开始后台计划。" : "仅保存配置，保持当前运行状态不变。")), /*#__PURE__*/React.createElement(Switch, {
    label: "\u4FDD\u5B58\u540E\u7ACB\u5373\u542F\u52A8",
    checked: startNow,
    onChange: setStartNow,
    disabled: busy
  })))), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error));
}
function ActivityPanel({
  accounts = [],
  viewId,
  initialFilters = {},
  onOpenRoom
}) {
  const [accountFilter, setAccountFilter] = useState(initialFilters.accountId || "all");
  const [roomFilter, setRoomFilter] = useState(initialFilters.room ? String(initialFilters.room) : "");
  const [dayFilter, setDayFilter] = useState(initialFilters.day || "");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [partialWarn, setPartialWarn] = useState("");
  // Snapshot pushes replace the accounts array even when no account changed.
  const accountList = JSON.stringify(accounts.map(({
    id,
    name
  }) => ({
    id,
    name
  })));
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setAccountFilter(initialFilters.accountId || "all");
    setRoomFilter(initialFilters.room ? String(initialFilters.room) : "");
    setDayFilter(initialFilters.day || "");
  }, [initialFilters]);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const sources = JSON.parse(accountList);
      setLoading(true);
      setError("");
      setPartialWarn("");
      const targets = accountFilter && accountFilter !== "all" ? [accountFilter] : sources.map(item => item.id);
      if (!targets.length) {
        setEvents([]);
        setLoading(false);
        return;
      }
      try {
        const filters = {
          room: roomFilter.trim(),
          day: dayFilter,
          source: sourceFilter,
          status: statusFilter === "all" ? "all" : statusFilter
        };
        const results = await Promise.all(targets.map(id => call("activity_log", filters, id).catch(() => ({
          ok: false,
          error: "读取失败"
        }))));
        if (cancelled) return;
        const failedNames = [];
        const merged = [];
        results.forEach((res, index) => {
          if (!res || res.ok === false) {
            failedNames.push(sources.find(a => a.id === targets[index])?.name || targets[index]);
            return;
          }
          for (const item of res.events || []) merged.push({
            ...item,
            account_id: item.account_id || targets[index]
          });
        });
        merged.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
        setEvents(merged.slice(0, 200));
        if (failedNames.length === targets.length) setError("运行记录读取失败，请稍后重试。");else if (failedNames.length) setPartialWarn(`部分账号记录暂不可读：${failedNames.join("、")}（已显示其余账号记录）`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accountFilter, roomFilter, dayFilter, sourceFilter, statusFilter, accountList, reload]);
  const clearFilters = () => {
    setAccountFilter("all");
    setRoomFilter("");
    setDayFilter("");
    setSourceFilter("all");
    setStatusFilter("all");
  };
  const hasFilter = accountFilter !== "all" || roomFilter || dayFilter || sourceFilter !== "all" || statusFilter !== "all";
  const accountName = id => accounts.find(a => a.id === id)?.name || (accounts.length === 1 ? accounts[0].name : "当前账号");
  const formatTs = ts => {
    if (!ts) return "—";
    const china = ms => new Date(ms + 8 * 3600000).toISOString();
    const stamp = china(ts * 1000);
    const day = stamp.slice(0, 10) === china(Date.now()).slice(0, 10) ? "今天" : stamp.slice(5, 10);
    return day + " " + stamp.slice(11, 16);
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "activity-panel"
  }, /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head group-head-action"
  }, /*#__PURE__*/React.createElement("span", {
    className: "group-head-title"
  }, "\u7B5B\u9009\u8FD0\u884C\u8BB0\u5F55"), hasFilter && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: clearFilters
  }, "\u6E05\u9664\u7B5B\u9009")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-activity-filters"
  }, /*#__PURE__*/React.createElement("label", null, /*#__PURE__*/React.createElement("span", null, "\u8D26\u53F7"), /*#__PURE__*/React.createElement("select", {
    className: "input",
    value: accountFilter,
    onChange: e => setAccountFilter(e.target.value)
  }, /*#__PURE__*/React.createElement("option", {
    value: "all"
  }, "\u5168\u90E8\u8D26\u53F7"), accounts.map(item => /*#__PURE__*/React.createElement("option", {
    key: item.id,
    value: item.id
  }, item.name)))), /*#__PURE__*/React.createElement("label", null, /*#__PURE__*/React.createElement("span", null, "\u623F\u95F4\u53F7"), /*#__PURE__*/React.createElement("input", {
    className: "input",
    value: roomFilter,
    onChange: e => setRoomFilter(e.target.value),
    placeholder: "\u5168\u90E8\u623F\u95F4",
    inputMode: "numeric"
  })), /*#__PURE__*/React.createElement("label", null, /*#__PURE__*/React.createElement("span", null, "\u65E5\u671F\uFF08\u5317\u4EAC\u65F6\u95F4\uFF09"), /*#__PURE__*/React.createElement("input", {
    type: "date",
    className: "input",
    value: dayFilter,
    onChange: e => setDayFilter(e.target.value)
  })), /*#__PURE__*/React.createElement("label", null, /*#__PURE__*/React.createElement("span", null, "\u6765\u6E90"), /*#__PURE__*/React.createElement("select", {
    className: "input",
    value: sourceFilter,
    onChange: e => setSourceFilter(e.target.value)
  }, /*#__PURE__*/React.createElement("option", {
    value: "all"
  }, "\u5168\u90E8"), /*#__PURE__*/React.createElement("option", {
    value: "auto"
  }, "\u81EA\u52A8"), /*#__PURE__*/React.createElement("option", {
    value: "manual"
  }, "\u624B\u52A8"))), /*#__PURE__*/React.createElement("label", null, /*#__PURE__*/React.createElement("span", null, "\u7ED3\u679C"), /*#__PURE__*/React.createElement("select", {
    className: "input",
    value: statusFilter,
    onChange: e => setStatusFilter(e.target.value)
  }, /*#__PURE__*/React.createElement("option", {
    value: "all"
  }, "\u5168\u90E8"), /*#__PURE__*/React.createElement("option", {
    value: "attention"
  }, "\u9700\u5173\u6CE8"), /*#__PURE__*/React.createElement("option", {
    value: "waiting"
  }, "\u5F85\u786E\u8BA4"), /*#__PURE__*/React.createElement("option", {
    value: "confirmed"
  }, "\u5DF2\u786E\u8BA4"))))), /*#__PURE__*/React.createElement("div", {
    className: "workflow-activity-summary"
  }, /*#__PURE__*/React.createElement("span", null, "\u300C\u5DF2\u786E\u8BA4\u300D\u8868\u793A\u8BE5\u64CD\u4F5C\u6216\u72B6\u6001\u5DF2\u6838\u5B9E\u3002\u8FDE\u63A5\u6062\u590D\u540E\uFF0C\u7ECF\u9A8C\u548C\u4EB2\u5BC6\u5EA6\u4ECD\u9700\u5355\u72EC\u6838\u5BF9\u3002"), /*#__PURE__*/React.createElement("span", {
    className: "spacer"
  }), /*#__PURE__*/React.createElement("span", {
    className: "tnum"
  }, loading ? "读取中…" : `显示 ${events.length} 条`), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    disabled: loading,
    onClick: () => setReload(n => n + 1)
  }, "\u5237\u65B0")), error && /*#__PURE__*/React.createElement("div", {
    className: "banner",
    role: "alert"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, error)), partialWarn && /*#__PURE__*/React.createElement("div", {
    className: "banner",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, partialWarn)), loading && !events.length ? /*#__PURE__*/React.createElement("div", {
    className: "empty card"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 20,
    className: "spin"
  }), /*#__PURE__*/React.createElement("span", null, "\u6B63\u5728\u6574\u7406\u672C\u5730\u8FD0\u884C\u8BB0\u5F55\u2026")) : events.length ? /*#__PURE__*/React.createElement("section", {
    className: `card workflow-activity-card ${loading ? "refreshing" : ""}`,
    "aria-label": "\u8FD0\u884C\u8BB0\u5F55\u5217\u8868"
  }, events.map(item => {
    const meta = item.attention ? {
      label: "需关注",
      cls: "warn"
    } : item.status === "confirmed" ? {
      label: "已确认",
      cls: "live"
    } : item.status === "waiting" ? {
      label: "待确认",
      cls: ""
    } : item.status === "failed" ? {
      label: "未完成",
      cls: "warn"
    } : {
      label: "记录",
      cls: "muted"
    };
    return /*#__PURE__*/React.createElement("article", {
      key: `${item.account_id}-${item.id}`,
      className: `workflow-activity-row ${item.attention ? "attention" : ""}`
    }, /*#__PURE__*/React.createElement("div", {
      className: "workflow-activity-time"
    }, /*#__PURE__*/React.createElement("b", {
      className: "tnum"
    }, formatTs(item.ts)), /*#__PURE__*/React.createElement("span", null, item.source === "manual" ? "手动" : "自动", " \xB7 ", accountName(item.account_id))), /*#__PURE__*/React.createElement("div", {
      className: "workflow-activity-main"
    }, /*#__PURE__*/React.createElement("div", {
      className: "workflow-activity-title"
    }, /*#__PURE__*/React.createElement("strong", null, item.title), item.count > 1 && /*#__PURE__*/React.createElement("span", {
      className: "mini-tag"
    }, "\u5408\u5E76 ", item.count, " \u6B21"), /*#__PURE__*/React.createElement("span", {
      className: `pill ${meta.cls}`
    }, meta.label)), item.detail && /*#__PURE__*/React.createElement("div", {
      className: "workflow-activity-detail"
    }, item.detail), /*#__PURE__*/React.createElement("div", {
      className: "workflow-activity-meta"
    }, /*#__PURE__*/React.createElement("span", null, item.room ? `${item.name ? `${item.name} · ` : ""}房间 ${item.room}` : "账号级事件"), item.room && onOpenRoom && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "link-btn",
      onClick: () => onOpenRoom(item.room, item.account_id)
    }, "\u67E5\u770B\u623F\u95F4 \u2192"))));
  })) : /*#__PURE__*/React.createElement("div", {
    className: "empty card workflow-activity-empty"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "clock",
    size: 24
  }), /*#__PURE__*/React.createElement("strong", null, "\u6CA1\u6709\u7B26\u5408\u6761\u4EF6\u7684\u8FD0\u884C\u8BB0\u5F55"), /*#__PURE__*/React.createElement("span", null, "\u8C03\u6574\u7B5B\u9009\u6761\u4EF6\uFF0C\u6216\u7B49\u5F85\u540E\u53F0\u4EA7\u751F\u8FD0\u884C\u8BB0\u5F55\u3002"), hasFilter && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: clearFilters
  }, "\u6E05\u9664\u5168\u90E8\u7B5B\u9009")));
}
Object.assign(window, {
  PLAN_MODES,
  planModeLabel,
  ROOM_SCOPE_OPTIONS,
  roomScopeLabel,
  ScopeSegment,
  AccountPlanModal,
  WatchCheckModal,
  RoomTaskPreviewModal,
  DailyPreviewModal,
  CoinPreviewModal,
  AutoCoinAuthModal,
  OnboardingModal,
  ActivityPanel
});
})();
