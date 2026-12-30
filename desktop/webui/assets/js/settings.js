/* BiliOshi JSX {"code_sha256":"bca0fa1d6639d80b9331feded6358257b8624116f1ce61f8576f82af41e0b3c9","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"settings.jsx","source_sha256":"5b339010cec2bbe82f69b0039d8114131ac108367cb2dacf4a1c535b41658f5a"} */
(function () {
"use strict";
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/* Settings use the same vocabulary as the overview; changes apply through Python. */

const {
  useState,
  useEffect,
  useLayoutEffect,
  useRef
} = React;
const {
  Icon,
  relativeTime,
  absoluteTime,
  numberLabel
} = window;
const SettingDescriptionContext = React.createContext("");
const Switch = ({
  checked,
  onChange,
  label,
  disabled,
  describedBy
}) => {
  const ctxDesc = React.useContext(SettingDescriptionContext);
  const descId = describedBy || ctxDesc || undefined;
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "switch",
    role: "switch",
    "aria-checked": Boolean(checked),
    "aria-label": label,
    "aria-describedby": descId,
    disabled: disabled,
    onClick: () => onChange(!checked)
  });
};
const SettingRow = ({
  name,
  desc,
  className = "",
  children
}) => {
  const descId = React.useId();
  return /*#__PURE__*/React.createElement(SettingDescriptionContext.Provider, {
    value: desc ? descId : ""
  }, /*#__PURE__*/React.createElement("div", {
    className: `setting${className ? ` ${className}` : ""}`
  }, /*#__PURE__*/React.createElement("div", {
    className: "setting-text"
  }, /*#__PURE__*/React.createElement("div", {
    className: "setting-name"
  }, name), desc && /*#__PURE__*/React.createElement("div", {
    id: descId,
    className: "setting-desc"
  }, desc)), children));
};

/* A compact trigger plus a themed menu. The native select rendered its own
   system popup, which did not follow the card surfaces or spacing. */
const Choice = ({
  value,
  options,
  onChange,
  label,
  disabled
}) => {
  const [open, setOpen] = useState(false);
  const [flipUp, setFlipUp] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const root = useRef(null);
  const trigger = useRef(null);
  const menu = useRef(null);
  const selected = Math.max(0, options.findIndex(option => option.value === value));
  useLayoutEffect(() => {
    if (!open || !trigger.current) return undefined;
    const updatePosition = () => {
      if (!trigger.current) return;
      const triggerRect = trigger.current.getBoundingClientRect();
      if (triggerRect.bottom < 0 || triggerRect.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const estimatedHeight = menu.current?.offsetHeight || options.length * 29 + 10;
      const spaceBelow = window.innerHeight - triggerRect.bottom;
      const shouldFlip = spaceBelow < estimatedHeight + 14 && triggerRect.top > estimatedHeight + 14;
      setFlipUp(shouldFlip);
      const width = Math.max(triggerRect.width, 112);
      const left = Math.max(8, Math.min(triggerRect.left, window.innerWidth - width - 8));
      setMenuStyle(shouldFlip ? {
        position: "fixed",
        left,
        width,
        bottom: Math.max(8, window.innerHeight - triggerRect.top + 5),
        top: "auto"
      } : {
        position: "fixed",
        left,
        width,
        top: Math.min(window.innerHeight - 16, triggerRect.bottom + 5),
        bottom: "auto"
      });
    };
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, options.length]);
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = event => {
      if (!root.current?.contains(event.target) && !menu.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const escape = event => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    const focus = window.setTimeout(() => {
      menu.current?.querySelector('[aria-selected="true"]')?.focus();
    }, 0);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
      window.clearTimeout(focus);
    };
  }, [open]);
  const moveFocus = (event, index) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const nodes = Array.from(menu.current?.querySelectorAll(".choice-option") || []);
    if (!nodes.length) return;
    const next = event.key === "Home" ? 0 : event.key === "End" ? nodes.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + nodes.length) % nodes.length;
    nodes[next]?.focus();
  };
  const menuNode = open && /*#__PURE__*/React.createElement("div", {
    className: `choice-menu${flipUp ? " flip-up" : ""}`,
    role: "listbox",
    "aria-label": label,
    ref: menu,
    style: menuStyle || {
      position: "fixed",
      visibility: "hidden"
    }
  }, options.map((option, index) => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: option.value,
    className: "choice-option",
    role: "option",
    "data-value": option.value,
    "aria-selected": option.value === value,
    onKeyDown: event => moveFocus(event, index),
    onClick: () => {
      setOpen(false);
      if (option.value !== value) onChange(option.value);
      trigger.current?.focus();
    }
  }, /*#__PURE__*/React.createElement("span", null, option.label), option.value === value && /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 12
  }))));
  return /*#__PURE__*/React.createElement("div", {
    className: `choice ${open ? "open" : ""}`,
    ref: root
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "choice-button",
    ref: trigger,
    "aria-haspopup": "listbox",
    "aria-expanded": open,
    "aria-label": label,
    disabled: disabled,
    onClick: () => setOpen(current => !current),
    onKeyDown: event => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setOpen(true);
      }
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "choice-label"
  }, options[selected]?.label), /*#__PURE__*/React.createElement(Icon, {
    name: "chevron",
    size: 12
  })), menuNode && (typeof ReactDOM !== "undefined" && ReactDOM.createPortal ? ReactDOM.createPortal(menuNode, document.body) : menuNode));
};

/* 暖杏灰（apricot）暂时灰度下线，置 enabled: true 即可重新开放选项。 */
const ALL_THEME_CHOICES = [{
  key: "system",
  name: "跟随系统",
  hint: "随系统深浅外观切换"
}, {
  key: "white",
  name: "纸白",
  hint: "中性纸面",
  day: true
}, {
  key: "paper",
  name: "暖纸白",
  hint: "温和纸感",
  day: true
}, {
  key: "mist",
  name: "雾青灰",
  hint: "清爽青灰",
  day: true
}, {
  key: "apricot",
  name: "暖杏灰",
  hint: "温暖柔和",
  day: true,
  enabled: false
}, {
  key: "dark",
  name: "墨青暗",
  hint: "夜间深色"
}];
const THEME_CHOICES = ALL_THEME_CHOICES.filter(item => item.enabled !== false);
const DAY_THEME_CHOICES = THEME_CHOICES.filter(item => item.day);
/* 运行模式切换（稳健 / 激进）暂时灰度下线，置 ENABLE_RUN_MODE_SWITCH = true 即可重新开放选项。 */
const ENABLE_RUN_MODE_SWITCH = false;
const useSystemDark = () => {
  const [dark, setDark] = useState(() => typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = event => setDark(Boolean(event.matches));
    setDark(Boolean(media.matches));
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, []);
  return dark;
};
const ThemeOptions = ({
  choices = THEME_CHOICES,
  value,
  onChange,
  systemDark,
  dayThemeName,
  ariaLabel = "界面主题",
  isDayPicker = false
}) => /*#__PURE__*/React.createElement("div", {
  className: "theme-options",
  role: "group",
  "aria-label": ariaLabel
}, choices.map(item => {
  const active = item.key === value;
  const hint = item.key === "system" ? `当前${systemDark ? "深色 · 墨青暗" : `浅色 · ${dayThemeName}`}` : item.hint;
  const dataProps = isDayPicker ? {
    "data-day-theme": item.key
  } : {
    "data-theme": item.key
  };
  return /*#__PURE__*/React.createElement("button", _extends({
    type: "button",
    key: item.key,
    className: "theme-option"
  }, dataProps, {
    "aria-pressed": active,
    title: `${item.name} · ${hint}`,
    onClick: () => onChange(item.key)
  }), /*#__PURE__*/React.createElement("span", {
    className: `theme-chip ${item.key}`,
    "aria-hidden": "true"
  }, item.key === "system" && /*#__PURE__*/React.createElement(Icon, {
    name: "contrast",
    size: 12,
    stroke: 1.7
  })), /*#__PURE__*/React.createElement("span", {
    className: "theme-name"
  }, item.name), active && /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 11
  }));
}));
const MobileSyncCard = ({
  mobileSync,
  onSave,
  onSyncNow,
  busy
}) => {
  const data = mobileSync || {};
  const [enabled, setEnabled] = useState(Boolean(data.enabled));
  const [endpoint, setEndpoint] = useState(data.endpoint || "");
  const [intervalSeconds, setIntervalSeconds] = useState(Number(data.interval_seconds || 180));
  const [anonymous, setAnonymous] = useState(Boolean(data.anonymous));
  const [writeToken, setWriteToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [confirmClearToken, setConfirmClearToken] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (dirty) return;
    setEnabled(Boolean(data.enabled));
    setEndpoint(data.endpoint || "");
    setIntervalSeconds(Number(data.interval_seconds || 180));
    setAnonymous(Boolean(data.anonymous));
  }, [data.enabled, data.endpoint, data.interval_seconds, data.anonymous, dirty]);
  const hasToken = Boolean(data.has_token);
  const canSyncNow = Boolean(hasToken && data.endpoint && !dirty && !busy && !data.syncing);
  const statusText = data.syncing ? "正在同步只读快照…" : dirty ? "有未保存的修改，请点击「保存配置」" : data.last_error ? data.last_error : data.last_sync_at ? `上次同步 ${relativeTime(data.last_sync_at)}（${absoluteTime(data.last_sync_at)}）` : hasToken && data.endpoint ? "配置已就绪，等待首次同步" : "仅上传脱敏后的只读状态，不包含任何登录凭证";
  const handleSave = async () => {
    if (!onSave || busy || !dirty) return;
    const result = await onSave({
      enabled,
      endpoint,
      interval_seconds: intervalSeconds,
      anonymous,
      write_token: writeToken
    });
    if (result?.ok) {
      setWriteToken("");
      setDirty(false);
    }
  };
  const handleClearToken = async () => {
    if (!onSave || busy) return;
    const result = await onSave({
      enabled: false,
      endpoint,
      interval_seconds: intervalSeconds,
      anonymous,
      clear_token: true
    });
    if (result?.ok) {
      setEnabled(false);
      setWriteToken("");
      setConfirmClearToken(false);
      setDirty(false);
    }
  };
  return /*#__PURE__*/React.createElement("details", {
    className: "group card settings-advanced"
  }, /*#__PURE__*/React.createElement("summary", {
    className: "group-head group-head-meta dev-summary"
  }, /*#__PURE__*/React.createElement("span", null, "\u9AD8\u7EA7 \xB7 \u624B\u673A\u53EA\u8BFB\u540C\u6B65\uFF08\u9700\u81EA\u5EFA\u670D\u52A1\uFF09"), /*#__PURE__*/React.createElement("span", {
    className: "dev-summary-right"
  }, /*#__PURE__*/React.createElement("span", {
    className: "dev-summary-hint"
  }, data.enabled ? "已启用" : "未启用"), /*#__PURE__*/React.createElement(Icon, {
    name: "chevron",
    size: 14
  }))), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u542F\u7528\u624B\u673A\u53EA\u8BFB\u540C\u6B65",
    desc: "\u5B9A\u65F6\u5C06\u8131\u654F\u72B6\u6001\u63A8\u9001\u5230\u4F60\u81EA\u5EFA\u7684\u53EA\u8BFB\u770B\u677F\uFF0C\u65B9\u4FBF\u624B\u673A\u67E5\u770B"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u542F\u7528\u624B\u673A\u53EA\u8BFB\u540C\u6B65",
    checked: enabled,
    disabled: busy,
    onChange: value => {
      setEnabled(value);
      setDirty(true);
    }
  })), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u670D\u52A1\u5730\u5740",
    desc: "\u4F60\u81EA\u5EFA\u53EA\u8BFB\u670D\u52A1\u7684 HTTPS \u8BBF\u95EE\u5730\u5740"
  }, /*#__PURE__*/React.createElement("input", {
    type: "url",
    className: "input mobile-sync-input",
    "aria-label": "\u670D\u52A1\u5730\u5740",
    placeholder: "https://your-service.example.com",
    value: endpoint,
    disabled: busy,
    onChange: event => {
      setEndpoint(event.target.value);
      setDirty(true);
    }
  })), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u540C\u6B65\u53E3\u4EE4",
    desc: "\u4E0E\u670D\u52A1\u7AEF\u914D\u7F6E\u7684\u53E3\u4EE4\u4FDD\u6301\u4E00\u81F4\uFF0C\u672C\u673A\u901A\u8FC7\u7CFB\u7EDF\u51ED\u636E\u5E93\u52A0\u5BC6\u4FDD\u5B58"
  }, /*#__PURE__*/React.createElement("div", {
    className: "mobile-sync-token-row"
  }, /*#__PURE__*/React.createElement("input", {
    type: showToken ? "text" : "password",
    className: "input mobile-sync-input",
    "aria-label": "\u540C\u6B65\u53E3\u4EE4",
    placeholder: hasToken ? "已安全保存（留空则保持不变）" : "输入 16 位以上同步口令",
    value: writeToken,
    disabled: busy,
    onChange: event => {
      setWriteToken(event.target.value);
      setDirty(true);
    }
  }), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: busy,
    "aria-pressed": showToken,
    onClick: () => setShowToken(cur => !cur)
  }, showToken ? "隐藏" : "显示"), hasToken && !confirmClearToken && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: busy,
    onClick: () => setConfirmClearToken(true)
  }, "\u6E05\u9664\u53E3\u4EE4"), hasToken && confirmClearToken && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm danger",
    disabled: busy,
    onClick: handleClearToken
  }, "\u786E\u8BA4\u6E05\u9664"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm ghost",
    disabled: busy,
    onClick: () => setConfirmClearToken(false)
  }, "\u53D6\u6D88")))), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u540C\u6B65\u95F4\u9694",
    desc: "\u72B6\u6001\u65E0\u53D8\u5316\u65F6\u81EA\u52A8\u8DF3\u8FC7\u5199\u5165"
  }, /*#__PURE__*/React.createElement(Choice, {
    label: "\u540C\u6B65\u95F4\u9694",
    value: intervalSeconds,
    disabled: busy,
    options: [{
      value: 60,
      label: "1 分钟"
    }, {
      value: 180,
      label: "3 分钟"
    }, {
      value: 300,
      label: "5 分钟"
    }, {
      value: 600,
      label: "10 分钟"
    }],
    onChange: value => {
      setIntervalSeconds(value);
      setDirty(true);
    }
  })), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u9690\u79C1\u533F\u540D\u6A21\u5F0F",
    desc: "\u9690\u85CF\u8D26\u53F7\u6635\u79F0\u3001UID \u4E0E\u4E3B\u64AD\u540D\u79F0\uFF0C\u4EC5\u4FDD\u7559\u7F16\u53F7\u4E0E\u8FDB\u5EA6"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u9690\u79C1\u533F\u540D\u6A21\u5F0F",
    checked: anonymous,
    disabled: busy,
    onChange: value => {
      setAnonymous(value);
      setDirty(true);
    }
  })), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u540C\u6B65\u72B6\u6001",
    desc: /*#__PURE__*/React.createElement("span", {
      className: `mobile-sync-status${data.last_error && !dirty ? " warn" : ""}`
    }, statusText)
  }, /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    disabled: busy || !dirty,
    onClick: handleSave
  }, "\u4FDD\u5B58\u914D\u7F6E"), onSyncNow && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: !canSyncNow,
    onClick: onSyncNow
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, data.syncing ? "同步中…" : "立即同步")))), /*#__PURE__*/React.createElement("div", {
    className: "mobile-sync-help"
  }, /*#__PURE__*/React.createElement("details", {
    className: "info-disclosure"
  }, /*#__PURE__*/React.createElement("summary", null, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 12
  }), /*#__PURE__*/React.createElement("span", null, "\u81EA\u5EFA\u90E8\u7F72\u8BF4\u660E")), /*#__PURE__*/React.createElement("div", {
    className: "info-disclosure-body"
  }, "\u53EF\u4F7F\u7528\u4ED3\u5E93\u5185\u7684 Cloudflare Worker \u811A\u672C\uFF08", /*#__PURE__*/React.createElement("code", null, "cloud/mobile-readonly/worker.js"), "\uFF09\u90E8\u7F72\u53EA\u8BFB\u670D\u52A1\uFF0C\u5E76\u5C06\u73AF\u5883\u53D8\u91CF ", /*#__PURE__*/React.createElement("code", null, "WRITE_TOKEN"), " \u586B\u5165\u4E0A\u65B9\u540C\u6B65\u53E3\u4EE4\u3002\u4EC5\u540C\u6B65\u8131\u654F\u72B6\u6001\uFF0C\u4E0D\u4F1A\u4E0A\u4F20 Cookie\u3002"))));
};
const SettingsPage = ({
  settings,
  onSetting,
  onSettingsBatch,
  pendingSettings,
  theme = "system",
  onTheme,
  dayTheme = "white",
  onDayTheme,
  tab = "account",
  onTab,
  scope,
  scopeAvatar,
  onSetRunning,
  onOpenLogin,
  onOpenSafety,
  onLogs,
  onHostLogs,
  onDiagnostics,
  version,
  update,
  onCheckUpdate,
  onApplyUpdate,
  updateBusy,
  mobileSync,
  onSaveMobileSync,
  onSyncMobileNow,
  mobileSyncBusy,
  busy,
  accounts = [],
  onOpenPlan,
  onOpenOnboarding,
  onRequestAutoCoin
}) => {
  const systemDark = useSystemDark();
  const [confirmInteract, setConfirmInteract] = useState(false);
  const [saveState, setSaveState] = useState("idle");
  const prevPendingSizeRef = useRef(pendingSettings.size);
  const saveTimerRef = useRef(0);
  useEffect(() => {
    setConfirmInteract(false);
  }, [scope?.id]);
  useEffect(() => {
    const size = pendingSettings.size;
    if (size > 0) {
      window.clearTimeout(saveTimerRef.current);
      setSaveState("saving");
    } else if (prevPendingSizeRef.current > 0) {
      setSaveState("saved");
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => setSaveState("idle"), 2200);
    }
    prevPendingSizeRef.current = size;
  }, [pendingSettings.size]);
  useEffect(() => () => window.clearTimeout(saveTimerRef.current), []);
  const disabled = key => pendingSettings.has(key);
  const runMode = settings.run_mode || "stable";
  const dailyExpEnabled = settings.auto_daily_exp !== false;
  const watchEnabled = settings.auto_watch !== false;
  const danmakuEnabled = Boolean(settings.auto_revive) || Boolean(settings.auto_danmaku_intimacy);
  const coinEnabled = Boolean(settings.do_coin);
  const coinTarget = coinEnabled ? Math.max(1, Math.min(5, Number(settings.coin_target ?? 5))) : 0;
  const dayThemeName = (DAY_THEME_CHOICES.find(item => item.key === dayTheme) || DAY_THEME_CHOICES[0]).name;
  const activeTab = tab === "app" ? "app" : "account";
  const scopeState = scope && window.accountStateLabel ? window.accountStateLabel(scope) : null;
  const scopeNeedsLogin = Boolean(scope && (!scope.signed_in || scope.status === "needs_login"));
  const scopeBlocked = Boolean(scope && (scope.status === "blocked" || scope.safety?.blocked));
  const scopeRunning = Boolean(scope && (scope.engine_active || scope.running));
  const currentPlanMode = !watchEnabled ? "notify" : settings.auto_revive || settings.auto_danmaku_intimacy || settings.auto_like ? "interact" : "watch";
  const closeBehavior = ["ask", "tray", "exit"].includes(settings.close_behavior) ? settings.close_behavior : "tray";
  const planModes = window.PLAN_MODES || [{
    key: "notify",
    label: "仅开播提醒"
  }, {
    key: "watch",
    label: "自动观看"
  }, {
    key: "interact",
    label: "观看与互动"
  }];
  const applyModePreset = mode => {
    setConfirmInteract(false);
    if (typeof onSettingsBatch !== "function") return;
    onSettingsBatch({
      auto_watch: mode === "watch" || mode === "interact",
      notify_on_live: true,
      auto_revive: mode === "interact",
      auto_danmaku_intimacy: mode === "interact",
      auto_wear: mode === "interact",
      auto_like: false
    });
  };
  const selectMode = mode => {
    if (mode === currentPlanMode) return;
    if (mode === "interact") {
      setConfirmInteract(true);
      return;
    }
    applyModePreset(mode);
  };
  const updateState = update?.status || "idle";
  const updateChecking = Boolean(updateBusy || ["checking", "downloading", "verifying", "applying"].includes(updateState));
  const updateDesc = updateState === "checking" ? "正在检查最新版本…" : updateState === "downloading" ? `正在下载新版本 v${update?.latest_version || ""}…` : updateState === "verifying" ? `正在校验新版本 v${update?.latest_version || ""}…` : updateState === "applying" ? "正在重启并安装更新…" : updateState === "ready" ? update?.waiting_reason ? `新版本 v${update.ready_version} 已就绪 · ${update.waiting_reason}` : `新版本 v${update?.ready_version || ""} 已下载就绪` : updateState === "update_available" ? `发现新版本 v${update?.latest_version || ""}` : updateState === "up_to_date" ? update?.last_checked_at ? `当前已是最新版本 · 上次检查 ${relativeTime(update.last_checked_at)}` : "当前已是最新版本" : updateState === "error" && update?.error ? update.error : "检查新版本或自动保持最新";
  const changeAutoCoin = nextCount => {
    const count = Number(nextCount) || 0;
    if (count <= coinTarget) {
      if (typeof onSettingsBatch === "function") {
        onSettingsBatch(count <= 0 ? {
          do_coin: false,
          coin_target: 0
        } : {
          do_coin: true,
          coin_target: count
        });
      }
      return;
    }
    onRequestAutoCoin?.({
      do_coin: true,
      coin_target: count,
      prefer_medals: settings.prefer_medals !== false,
      coin_with_like: Boolean(settings.coin_with_like)
    });
  };
  const selectTab = next => {
    if (typeof onTab === "function") onTab(next);
  };
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "settings",
    "data-screen-label": "\u8BBE\u7F6E"
  }, /*#__PURE__*/React.createElement("div", {
    className: "settings-inner"
  }, /*#__PURE__*/React.createElement("div", {
    className: "settings-tabs-bar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "settings-tabs",
    role: "tablist",
    "aria-label": "\u8BBE\u7F6E\u4F5C\u7528\u57DF"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    role: "tab",
    "aria-selected": activeTab === "account",
    className: `settings-tab ${activeTab === "account" ? "active" : ""}`,
    onClick: () => selectTab("account")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "user",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, "\u8D26\u53F7\u8BBE\u7F6E")), /*#__PURE__*/React.createElement("button", {
    type: "button",
    role: "tab",
    "aria-selected": activeTab === "app",
    className: `settings-tab ${activeTab === "app" ? "active" : ""}`,
    onClick: () => selectTab("app")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "sliders",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, "\u5E94\u7528\u8BBE\u7F6E"))), /*#__PURE__*/React.createElement("span", {
    className: "settings-scope-hint"
  }, saveState !== "idle" && /*#__PURE__*/React.createElement("span", {
    className: `save-hint ${saveState}`,
    role: "status",
    "aria-live": "polite"
  }, saveState === "saving" ? "保存中…" : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 11
  }), "\u5DF2\u4FDD\u5B58")), /*#__PURE__*/React.createElement("span", null, activeTab === "account" ? scope?.name ? `仅对「${scope.name}」生效` : "按账号独立保存" : "对整个应用全局生效"))), activeTab === "account" ? !scope ? /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "empty list-empty"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "user",
    size: 24
  }), /*#__PURE__*/React.createElement("strong", null, "\u5C1A\u672A\u6DFB\u52A0 B \u7AD9\u8D26\u53F7"), /*#__PURE__*/React.createElement("span", null, "\u767B\u5F55\u8D26\u53F7\u540E\u53EF\u5355\u72EC\u914D\u7F6E\u6BCF\u65E5\u7B7E\u5230\u4E0E\u76F4\u64AD\u5E94\u63F4\u504F\u597D"), onOpenLogin && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary sm",
    onClick: () => onOpenLogin(""),
    disabled: busy
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 12
  }), "\u626B\u7801\u6DFB\u52A0\u8D26\u53F7"))) : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("section", {
    className: "card settings-account-bar"
  }, /*#__PURE__*/React.createElement(window.AccountAvatar, {
    account: scope,
    size: "sm",
    image: scopeAvatar
  }), /*#__PURE__*/React.createElement("div", {
    className: "settings-account-info"
  }, /*#__PURE__*/React.createElement("strong", null, scope.name), scopeState && /*#__PURE__*/React.createElement("span", {
    className: `mini-tag ${scopeState.tone}`
  }, scopeState.label)), /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, scopeNeedsLogin && onOpenLogin ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => onOpenLogin(scope.id),
    disabled: busy
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 12
  }), "\u91CD\u65B0\u626B\u7801") : scopeBlocked && onOpenSafety ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onOpenSafety(scope),
    disabled: busy
  }, "\u67E5\u770B\u539F\u56E0") : onSetRunning ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: `btn sm ${scopeRunning ? "" : "primary"}`,
    onClick: () => onSetRunning(scope.id, !scopeRunning),
    disabled: busy
  }, /*#__PURE__*/React.createElement(Icon, {
    name: scopeRunning ? "pause" : "play",
    size: 12
  }), scopeRunning ? "停止挂机" : "开启挂机") : null)), /*#__PURE__*/React.createElement("section", {
    className: "group card plan-summary-card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head group-head-action"
  }, /*#__PURE__*/React.createElement("span", {
    className: "group-head-title"
  }, "\u8FD0\u884C\u65B9\u5F0F"), /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn ghost sm",
    onClick: () => onOpenOnboarding?.(scope.id),
    disabled: busy
  }, "\u914D\u7F6E\u5411\u5BFC"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn ghost sm",
    onClick: () => onOpenPlan?.(scope.id),
    disabled: busy
  }, "\u7BA1\u7406\u4EFB\u52A1"))), /*#__PURE__*/React.createElement("div", {
    className: "plan-summary-body"
  }, /*#__PURE__*/React.createElement("div", {
    className: "scope-segment",
    role: "group",
    "aria-label": "\u8D26\u53F7\u8FD0\u884C\u65B9\u5F0F"
  }, planModes.map(item => {
    const active = confirmInteract ? item.key === "interact" : currentPlanMode === item.key;
    return /*#__PURE__*/React.createElement("button", {
      type: "button",
      key: item.key,
      "aria-pressed": currentPlanMode === item.key,
      className: active ? "active" : "",
      disabled: busy,
      onClick: () => selectMode(item.key)
    }, item.label);
  })), confirmInteract ? /*#__PURE__*/React.createElement("div", {
    className: "notice daily-notice notice-action",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 14
  }), /*#__PURE__*/React.createElement("span", {
    className: "notice-body"
  }, "\u5207\u6362\u4E3A\u300C\u89C2\u770B\u4E0E\u4E92\u52A8\u300D\u5C06\u5141\u8BB8\u53D1\u9001\u65E5\u5E38\u77ED\u53E5\u5F39\u5E55\uFF08\u5F00\u64AD\u65F6\u6700\u591A 10 \u6761\u70B9\u4EAE\uFF09\u5E76\u4F69\u6234\u7C89\u4E1D\u724C\uFF0C\u4E0D\u542B\u70B9\u8D5E\u4E0E\u6295\u5E01\u3002"), /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => setConfirmInteract(false)
  }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => applyModePreset("interact")
  }, "\u786E\u8BA4\u5F00\u542F"))) : /*#__PURE__*/React.createElement("div", {
    className: "plan-summary-sub"
  }, scope.plan?.scope_text || `${scope.plan?.mode_label || "未开启直播监控"}${scopeRunning ? "" : "（当前未运行）"}`))), /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head"
  }, "\u6BCF\u65E5\u7B7E\u5230"), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u81EA\u52A8\u5B8C\u6210\u65E5\u5E38\u7ECF\u9A8C",
    desc: "\u6BCF\u65E5\u81EA\u52A8\u9886\u53D6\u767B\u5F55\u3001\u89C2\u770B\u4E0E\u5206\u4EAB\u7ECF\u9A8C"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u81EA\u52A8\u5B8C\u6210\u65E5\u5E38\u7ECF\u9A8C",
    checked: dailyExpEnabled,
    disabled: disabled("auto_daily_exp"),
    onChange: value => onSetting("auto_daily_exp", value)
  })), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u6BCF\u65E5\u81EA\u52A8\u6295\u5E01",
    desc: dailyExpEnabled ? "默认关闭以保护硬币，开启后按每日上限自动补齐" : "需先开启「自动完成日常经验」"
  }, /*#__PURE__*/React.createElement(Choice, {
    label: "\u6BCF\u65E5\u81EA\u52A8\u6295\u5E01",
    value: coinTarget,
    disabled: !dailyExpEnabled || disabled("do_coin") || disabled("coin_target"),
    options: [{
      value: 0,
      label: "关闭"
    }, {
      value: 1,
      label: "1 枚"
    }, {
      value: 2,
      label: "2 枚"
    }, {
      value: 3,
      label: "3 枚"
    }, {
      value: 4,
      label: "4 枚"
    }, {
      value: 5,
      label: "5 枚"
    }],
    onChange: changeAutoCoin
  })), dailyExpEnabled && coinTarget > 0 && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(SettingRow, {
    className: "setting-sub",
    name: "\u4F18\u5148\u6295\u7ED9\u76D1\u63A7\u4E3B\u64AD",
    desc: "\u4F18\u5148\u4ECE\u5F53\u524D\u76D1\u63A7\u5217\u8868\u548C\u7C89\u4E1D\u724C\u4E3B\u64AD\u7684\u6295\u7A3F\u4E2D\u6311\u9009\u89C6\u9891"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u4F18\u5148\u6295\u7ED9\u76D1\u63A7\u4E3B\u64AD",
    checked: settings.prefer_medals !== false,
    disabled: disabled("prefer_medals"),
    onChange: value => onSetting("prefer_medals", value)
  })), /*#__PURE__*/React.createElement(SettingRow, {
    className: "setting-sub",
    name: "\u6295\u5E01\u65F6\u540C\u65F6\u70B9\u8D5E",
    desc: "\u6BCF\u6B21\u6295\u5E01\u65F6\u987A\u4FBF\u4E3A\u8BE5\u89C6\u9891\u70B9\u8D5E"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u6295\u5E01\u65F6\u540C\u65F6\u70B9\u8D5E",
    checked: Boolean(settings.coin_with_like),
    disabled: disabled("coin_with_like"),
    onChange: value => onSetting("coin_with_like", value)
  })))), /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head"
  }, "\u76F4\u64AD\u5E94\u63F4"), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u76F4\u64AD\u81EA\u52A8\u6302\u673A",
    desc: "\u4E3B\u64AD\u5F00\u64AD\u540E\u81EA\u52A8\u8FDB\u5165\u76F4\u64AD\u95F4\u770B\u64AD\u6302\u673A\uFF1B\u5173\u95ED\u540E\u4E0D\u76D1\u63A7\u4E5F\u4E0D\u8FDE\u63A5\u76F4\u64AD\u95F4\uFF0C\u4EC5\u4FDD\u7559\u6BCF\u65E5\u7B7E\u5230"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u76F4\u64AD\u81EA\u52A8\u6302\u673A",
    checked: watchEnabled,
    disabled: disabled("auto_watch"),
    onChange: value => onSetting("auto_watch", value)
  })), watchEnabled && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(SettingRow, {
    className: "setting-sub",
    name: "\u70B9\u4EAE\u7C89\u4E1D\u724C",
    desc: "\u5F00\u64AD\u65F6\u6700\u591A\u53D1\u9001 10 \u6761\u5F39\u5E55\u70B9\u4EAE\u7184\u706D\u7684\u7C89\u4E1D\u724C"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u70B9\u4EAE\u7C89\u4E1D\u724C",
    checked: settings.auto_revive,
    disabled: disabled("auto_revive"),
    onChange: value => onSetting("auto_revive", value)
  })), /*#__PURE__*/React.createElement(SettingRow, {
    className: "setting-sub",
    name: "\u5B8C\u6210\u5F39\u5E55\u4EFB\u52A1",
    desc: "\u4EC5\u5728\u4E3B\u64AD\u5F00\u64AD\u65F6\u81EA\u52A8\u8865\u9F50\u6BCF\u65E5\u5F39\u5E55\u4EB2\u5BC6\u5EA6\u4EFB\u52A1"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u5B8C\u6210\u5F39\u5E55\u4EFB\u52A1",
    checked: settings.auto_danmaku_intimacy,
    disabled: disabled("auto_danmaku_intimacy"),
    onChange: value => onSetting("auto_danmaku_intimacy", value)
  })), /*#__PURE__*/React.createElement(SettingRow, {
    className: "setting-sub",
    name: "\u53D1\u5F39\u5E55\u524D\u4F69\u6234\u7C89\u4E1D\u724C",
    desc: danmakuEnabled ? "开播执行弹幕任务前自动佩戴对应主播的粉丝牌" : "需先开启「点亮粉丝牌」或「完成弹幕任务」"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u53D1\u5F39\u5E55\u524D\u4F69\u6234\u7C89\u4E1D\u724C",
    checked: settings.auto_wear !== false,
    disabled: !danmakuEnabled || disabled("auto_wear"),
    onChange: value => onSetting("auto_wear", value)
  })), /*#__PURE__*/React.createElement(SettingRow, {
    className: "setting-sub",
    name: "\u76F4\u64AD\u70B9\u8D5E",
    desc: "\u8FDB\u5165\u5F00\u64AD\u76F4\u64AD\u95F4\u540E\u81EA\u52A8\u5B8C\u6210\u70B9\u8D5E"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u76F4\u64AD\u70B9\u8D5E",
    checked: settings.auto_like,
    disabled: disabled("auto_like"),
    onChange: value => onSetting("auto_like", value)
  })))), /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head"
  }, "\u63D0\u9192"), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u5F00\u64AD\u901A\u77E5",
    desc: "\u8BE5\u8D26\u53F7\u76D1\u63A7\u7684\u4E3B\u64AD\u5F00\u64AD\u65F6\u5F39\u51FA\u684C\u9762\u63D0\u9192"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u5F00\u64AD\u901A\u77E5",
    checked: settings.notify_on_live,
    disabled: disabled("notify_on_live"),
    onChange: value => onSetting("notify_on_live", value)
  })), ENABLE_RUN_MODE_SWITCH && /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u8FD0\u884C\u6A21\u5F0F",
    desc: "\u7A33\u5065\u6A21\u5F0F\u63A8\u8350\u65E5\u5E38\u6302\u673A\uFF1B\u6FC0\u8FDB\u6A21\u5F0F\u68C0\u6D4B\u66F4\u9891\u7E41"
  }, /*#__PURE__*/React.createElement(Choice, {
    label: "\u8FD0\u884C\u6A21\u5F0F",
    value: runMode,
    disabled: disabled("run_mode"),
    options: [{
      value: "stable",
      label: "稳健"
    }, {
      value: "aggressive",
      label: "激进"
    }],
    onChange: value => onSetting("run_mode", value)
  })))) : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head"
  }, "\u5916\u89C2"), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u754C\u9762\u4E3B\u9898",
    desc: theme === "system" ? `跟随系统，当前为${systemDark ? "深色 · 墨青暗" : `浅色 · ${dayThemeName}`}` : "自定义应用配色风格"
  }, /*#__PURE__*/React.createElement(ThemeOptions, {
    value: theme,
    onChange: onTheme,
    systemDark: systemDark,
    dayThemeName: dayThemeName
  })), theme === "system" && /*#__PURE__*/React.createElement(SettingRow, {
    className: "setting-sub",
    name: "\u767D\u5929\u9ED8\u8BA4\u4E3B\u9898",
    desc: "\u7CFB\u7EDF\u5904\u4E8E\u6D45\u8272\u5916\u89C2\u65F6\u4F18\u5148\u4F7F\u7528\u7684\u914D\u8272"
  }, /*#__PURE__*/React.createElement(ThemeOptions, {
    choices: DAY_THEME_CHOICES,
    value: dayTheme,
    onChange: onDayTheme,
    ariaLabel: "\u767D\u5929\u9ED8\u8BA4\u4E3B\u9898",
    isDayPicker: true
  }))), /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head"
  }, "\u542F\u52A8\u4E0E\u66F4\u65B0"), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u5F00\u673A\u542F\u52A8",
    desc: "\u767B\u5F55\u540E\u5728\u7CFB\u7EDF\u6258\u76D8\u9759\u9ED8\u8FD0\u884C"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u5F00\u673A\u542F\u52A8",
    checked: settings.autostart,
    disabled: disabled("autostart"),
    onChange: value => onSetting("autostart", value)
  })), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u5173\u95ED\u7A97\u53E3\u65F6",
    desc: "\u70B9\u51FB\u4E3B\u7A97\u53E3\u53F3\u4E0A\u89D2\u5173\u95ED\u6309\u94AE\u540E\u7684\u9ED8\u8BA4\u884C\u4E3A"
  }, /*#__PURE__*/React.createElement(Choice, {
    label: "\u5173\u95ED\u7A97\u53E3\u65F6",
    value: closeBehavior,
    disabled: disabled("close_behavior"),
    options: [{
      value: "tray",
      label: "隐藏到系统托盘"
    }, {
      value: "exit",
      label: "完全退出"
    }, {
      value: "ask",
      label: "每次询问"
    }],
    onChange: value => onSetting("close_behavior", value)
  })), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u81EA\u52A8\u66F4\u65B0",
    desc: "\u540E\u53F0\u81EA\u52A8\u83B7\u53D6\u65B0\u7248\u5E76\u5728\u7A7A\u95F2\u65F6\u5B89\u88C5"
  }, /*#__PURE__*/React.createElement(Switch, {
    label: "\u81EA\u52A8\u66F4\u65B0",
    checked: settings.auto_update !== false,
    disabled: disabled("auto_update"),
    onChange: value => onSetting("auto_update", value)
  })), version && /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u5F53\u524D\u7248\u672C",
    desc: updateDesc
  }, /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, /*#__PURE__*/React.createElement("span", {
    className: "version-pill"
  }, "v", version), updateState === "ready" && update?.can_self_update && onApplyUpdate ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    disabled: Boolean(updateBusy || updateState === "applying"),
    onClick: onApplyUpdate
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "download",
    size: 13
  }), "\u7ACB\u5373\u91CD\u542F\u66F4\u65B0") : onCheckUpdate && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: updateChecking,
    onClick: onCheckUpdate
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13
  }), "\u68C0\u67E5\u66F4\u65B0")))), /*#__PURE__*/React.createElement(MobileSyncCard, {
    mobileSync: mobileSync,
    onSave: onSaveMobileSync,
    onSyncNow: onSyncMobileNow,
    busy: Boolean(mobileSyncBusy || busy)
  }), /*#__PURE__*/React.createElement("details", {
    className: "group card settings-dev"
  }, /*#__PURE__*/React.createElement("summary", {
    className: "group-head group-head-meta dev-summary"
  }, /*#__PURE__*/React.createElement("span", null, "\u5F00\u53D1\u8005\u4E0E\u8BCA\u65AD"), /*#__PURE__*/React.createElement("span", {
    className: "dev-summary-right"
  }, /*#__PURE__*/React.createElement("span", {
    className: "dev-summary-hint"
  }, "\u65E5\u5FD7\u76EE\u5F55 \xB7 \u8BCA\u65AD\u5305"), /*#__PURE__*/React.createElement(Icon, {
    name: "chevron",
    size: 14
  }))), scope && onLogs && /*#__PURE__*/React.createElement(SettingRow, {
    name: `此账号日志${scope.name ? `（${scope.name}）` : ""}`,
    desc: "\u67E5\u770B\u8BE5\u8D26\u53F7\u72EC\u7ACB\u7684\u8FD0\u884C\u4E0E\u4EFB\u52A1\u8BB0\u5F55\u76EE\u5F55"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onLogs
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "folder",
    size: 13
  }), "\u6253\u5F00\u76EE\u5F55")), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u4E3B\u7A0B\u5E8F\u65E5\u5FD7",
    desc: "\u6253\u5F00\u684C\u9762\u5BBF\u4E3B\u4E0E\u5B88\u62A4\u8FDB\u7A0B\u65E5\u5FD7\u76EE\u5F55\uFF0C\u4FBF\u4E8E\u6392\u969C"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onHostLogs || onLogs
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "folder",
    size: 13
  }), "\u6253\u5F00\u76EE\u5F55")), /*#__PURE__*/React.createElement(SettingRow, {
    name: "\u4E00\u952E\u5BFC\u51FA\u8BCA\u65AD\u5305",
    desc: "\u6253\u5305\u65E5\u5FD7\u3001\u8FD1\u671F\u62A5\u9519\u4E0E\u73AF\u5883\u6458\u8981\uFF0C\u81EA\u52A8\u79FB\u9664\u767B\u5F55\u51ED\u8BC1\u5E76\u9ED8\u8BA4\u533F\u540D\u5316"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onDiagnostics
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "download",
    size: 13
  }), "\u5BFC\u51FA\u8BCA\u65AD\u5305")))))));
};
const AccountOverflowMenu = ({
  account,
  items,
  disabled
}) => {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return undefined;
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 188;
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      const estH = items.length * 36 + 16;
      const flip = window.innerHeight - rect.bottom < estH + 12 && rect.top > estH + 12;
      setMenuStyle(flip ? {
        position: "fixed",
        left,
        bottom: Math.max(8, window.innerHeight - rect.top + 6),
        top: "auto",
        minWidth: width
      } : {
        position: "fixed",
        left,
        top: Math.min(window.innerHeight - 16, rect.bottom + 6),
        bottom: "auto",
        minWidth: width
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, items.length]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = event => {
      if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    const focusTimer = window.setTimeout(() => menuRef.current?.querySelector('[role="menuitem"]:not([disabled])')?.focus(), 0);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(focusTimer);
    };
  }, [open]);
  const menuNode = open && /*#__PURE__*/React.createElement("div", {
    ref: menuRef,
    className: "room-menu overflow ready",
    role: "menu",
    "aria-label": `更多操作 ${account.name}`,
    style: menuStyle || {
      position: "fixed",
      visibility: "hidden"
    }
  }, items.map(item => /*#__PURE__*/React.createElement(React.Fragment, {
    key: item.key
  }, item.divider && /*#__PURE__*/React.createElement("hr", {
    className: "menu-divider"
  }), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: `room-menu-item${item.danger ? " destructive-text" : ""}`,
    role: "menuitem",
    disabled: item.disabled,
    title: item.title || "",
    onClick: () => {
      setOpen(false);
      item.onClick();
    }
  }, item.icon && /*#__PURE__*/React.createElement(Icon, {
    name: item.icon,
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, item.label)))));
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
    type: "button",
    ref: triggerRef,
    className: "btn sm ghost icon-button",
    disabled: disabled,
    "aria-haspopup": "menu",
    "aria-expanded": open,
    "aria-label": `更多操作 ${account.name}`,
    title: "\u66F4\u591A\u64CD\u4F5C",
    onClick: () => setOpen(cur => !cur)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "more",
    size: 14
  })), menuNode && (typeof ReactDOM !== "undefined" && ReactDOM.createPortal ? ReactDOM.createPortal(menuNode, document.body) : menuNode));
};
const AccountRow = ({
  account,
  isActive,
  image,
  runningCount = 0,
  onView,
  onSetRunning,
  onSwitchExclusive,
  onScan,
  onLogout,
  onRemove,
  onProtection,
  busy,
  onOpenPlan
}) => {
  const state = window.accountStateLabel(account);
  const needsLogin = !account.signed_in || account.status === "needs_login";
  const protection = account.status === "blocked" || Boolean(account.safety?.blocked);
  const engineActive = Boolean(account.engine_active || account.running);
  const startLabel = runningCount > 0 ? "同时挂机" : "开启挂机";
  const issueText = protection ? account.safety?.reason || "账号操作已暂停，需在平台处理" : needsLogin ? "登录已失效，请重新扫码" : null;
  const overflowItems = [];
  if (!needsLogin && !protection && !isActive && onOpenPlan) {
    overflowItems.push({
      key: "plan",
      icon: "sliders",
      label: "管理任务",
      disabled: busy,
      onClick: () => onOpenPlan(account.id)
    });
  }
  if (!needsLogin && !protection && !engineActive && runningCount > 0 && onSwitchExclusive) {
    overflowItems.push({
      key: "exclusive",
      icon: "play",
      label: "仅挂此号",
      title: "停止其他账号，仅运行此账号",
      disabled: busy,
      onClick: () => onSwitchExclusive(account.id)
    });
  }
  if (!needsLogin) {
    overflowItems.push({
      key: "scan",
      icon: "qr",
      label: "重新扫码",
      disabled: busy,
      onClick: () => onScan(account.id)
    });
  }
  overflowItems.push({
    key: "logout",
    icon: "power",
    divider: overflowItems.length > 0,
    label: needsLogin ? "清除登录（保留监控列表）" : "退出登录（保留监控列表）",
    title: needsLogin ? "清除本机保存的失效登录凭证，监控列表仍会保留" : "退出此账号登录，保留监控列表",
    disabled: busy,
    onClick: () => onLogout(account.id)
  });
  overflowItems.push({
    key: "remove",
    icon: "trash",
    danger: true,
    label: "移除（从列表删除）",
    title: "从账号列表中移除此账号并清除凭证",
    disabled: busy,
    onClick: () => onRemove(account.id)
  });
  return /*#__PURE__*/React.createElement("div", {
    className: `account-item ${isActive ? "current" : ""}`
  }, /*#__PURE__*/React.createElement(window.AccountAvatar, {
    account: account,
    size: "lg",
    image: image
  }), /*#__PURE__*/React.createElement("div", {
    className: "account-item-main"
  }, /*#__PURE__*/React.createElement("div", {
    className: "account-item-title"
  }, /*#__PURE__*/React.createElement("strong", null, account.name), isActive && /*#__PURE__*/React.createElement("span", {
    className: "mini-tag"
  }, "\u5F53\u524D\u67E5\u770B"), !needsLogin && !protection && /*#__PURE__*/React.createElement("span", {
    className: `mini-tag ${state.tone}`
  }, state.label), needsLogin && /*#__PURE__*/React.createElement("span", {
    className: "mini-tag warn"
  }, "\u9700\u8981\u91CD\u65B0\u626B\u7801"), protection && /*#__PURE__*/React.createElement("span", {
    className: "mini-tag warn"
  }, "\u9700\u5728\u5E73\u53F0\u5904\u7406")), /*#__PURE__*/React.createElement("div", {
    className: "account-item-meta"
  }, "UID ", account.uid, account.room_count > 0 ? ` · 监控 ${account.room_count} 位` : "", account.auto_watch !== false && account.live_room_count > 0 ? ` · ${account.live_room_count} 房直播中` : ""), /*#__PURE__*/React.createElement("div", {
    className: "account-item-plan"
  }, account.plan?.scope_text || state.label), issueText && !isActive && /*#__PURE__*/React.createElement("div", {
    className: "account-item-sub warn"
  }, issueText)), /*#__PURE__*/React.createElement("div", {
    className: "account-item-actions"
  }, protection ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => onProtection(account.id),
    "aria-label": `查看原因 ${account.name}`
  }, "\u67E5\u770B\u539F\u56E0") : needsLogin ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => onScan(account.id),
    "aria-label": `重新扫码 ${account.name}`
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 12
  }), "\u91CD\u65B0\u626B\u7801") : engineActive && onSetRunning ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onSetRunning(account.id, false),
    disabled: busy,
    "aria-label": `停止挂机 ${account.name}`
  }, "\u505C\u6B62\u6302\u673A") : onSetRunning ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => onSetRunning(account.id, true),
    disabled: busy,
    "aria-label": `${startLabel} ${account.name}`
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "play",
    size: 12
  }), startLabel) : null, !isActive ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onView(account.id),
    disabled: busy,
    title: "\u53EA\u8BFB\u67E5\u770B\u6B64\u8D26\u53F7\u6570\u636E\uFF0C\u4E0D\u4F1A\u6539\u53D8\u5176\u6302\u673A\u72B6\u6001",
    "aria-label": `查看 ${account.name}`
  }, "\u67E5\u770B") : !needsLogin && !protection && onOpenPlan && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onOpenPlan(account.id),
    disabled: busy,
    "aria-label": `管理任务 ${account.name}`
  }, "\u7BA1\u7406\u4EFB\u52A1"), /*#__PURE__*/React.createElement(AccountOverflowMenu, {
    account: account,
    items: overflowItems,
    disabled: busy
  })));
};
const AccountPage = ({
  accounts,
  activeId,
  account,
  avatar,
  avatars = {},
  maxConcurrent = 3,
  onScan,
  onView,
  onSetRunning,
  onSwitchExclusive,
  onLogout,
  onRemove,
  onProtection,
  onResumeSafety,
  onCheckSafety,
  safetyProbe,
  onCheck,
  busy,
  version,
  onOpenPlan
}) => {
  const hold = account.safety || {};
  const cooldown = hold.blocked && hold.until > Date.now() / 1000;
  const needsLogin = hold.kind === "auth" || hold.kind === "credentials";
  const checkingSafety = Boolean(safetyProbe?.loading);
  const locationParts = [hold.room_label, hold.operation_label].filter(Boolean);
  const runningCount = (accounts || []).filter(item => item.running || item.engine_active).length;
  const liveWatchingCount = (accounts || []).filter(item => (item.running || item.engine_active) && item.auto_watch !== false).length;
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "settings",
    "data-screen-label": "\u8D26\u53F7"
  }, /*#__PURE__*/React.createElement("div", {
    className: "settings-inner"
  }, /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head group-head-action"
  }, /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, /*#__PURE__*/React.createElement("span", {
    className: "group-head-title"
  }, "B \u7AD9\u8D26\u53F7"), accounts.length > 1 && /*#__PURE__*/React.createElement("span", {
    className: "scope-tag"
  }, liveWatchingCount > 1 ? `${liveWatchingCount} 号同时看播中` : `最多支持 ${maxConcurrent} 号同时挂机`)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary sm",
    onClick: () => onScan(""),
    disabled: busy
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "plus",
    size: 13
  }), "\u6DFB\u52A0\u8D26\u53F7")), accounts.length ? accounts.map(item => /*#__PURE__*/React.createElement(AccountRow, {
    key: item.id,
    account: item,
    isActive: item.id === activeId,
    runningCount: runningCount,
    image: item.id === activeId ? avatar || avatars[item.id] : avatars[item.id],
    onView: onView,
    onSetRunning: onSetRunning,
    onSwitchExclusive: onSwitchExclusive,
    onScan: onScan,
    onLogout: onLogout,
    onRemove: onRemove,
    onProtection: onProtection,
    busy: busy,
    onOpenPlan: onOpenPlan
  })) : /*#__PURE__*/React.createElement("div", {
    className: "empty list-empty"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "user",
    size: 24
  }), /*#__PURE__*/React.createElement("strong", null, "\u5C1A\u672A\u6DFB\u52A0 B \u7AD9\u8D26\u53F7"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary sm",
    onClick: () => onScan("")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 12
  }), "\u626B\u7801\u6DFB\u52A0\u8D26\u53F7"))), /*#__PURE__*/React.createElement("section", {
    className: "group card"
  }, /*#__PURE__*/React.createElement("header", {
    className: "group-head"
  }, account.name ? `账号安全 · ${account.name}` : "账号安全"), /*#__PURE__*/React.createElement("div", {
    className: "safety-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "safety-info"
  }, /*#__PURE__*/React.createElement("div", {
    className: "safety-status"
  }, /*#__PURE__*/React.createElement("i", {
    className: `status-dot ${hold.blocked ? "warn" : "ok"}`
  }), /*#__PURE__*/React.createElement("strong", null, hold.blocked ? hold.kind_label || "保护暂停中" : "状态正常"), hold.blocked && hold.reason && /*#__PURE__*/React.createElement("span", {
    className: "safety-reason"
  }, hold.reason)), hold.blocked && locationParts.length > 0 && /*#__PURE__*/React.createElement("small", {
    className: "safety-time"
  }, "\u89E6\u53D1\u4F4D\u7F6E\uFF1A", locationParts.join(" · ")), cooldown && /*#__PURE__*/React.createElement("small", {
    className: "safety-time"
  }, "\u6700\u65E9\u81EA\u52A8\u6062\u590D\uFF1A", absoluteTime(hold.until)), !cooldown && hold.blocked && hold.next_probe_at && /*#__PURE__*/React.createElement("small", {
    className: "safety-time"
  }, "\u4E0B\u6B21\u81EA\u52A8\u68C0\u6D4B\uFF1A", absoluteTime(hold.next_probe_at)), hold.pace_multiplier > 1 && /*#__PURE__*/React.createElement("small", {
    className: "safety-time"
  }, "\u4ECA\u65E5\u4FDD\u62A4\u964D\u901F\u4E2D\uFF1A\u4E92\u52A8\u95F4\u9694\u5DF2\u653E\u6162\u81F3 ", hold.pace_multiplier, "\xD7")), /*#__PURE__*/React.createElement("div", {
    className: "safety-actions"
  }, (!account.signed_in || needsLogin) && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => onScan(),
    disabled: busy
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, "\u626B\u7801\u767B\u5F55")), account.signed_in && !needsLogin && hold.blocked && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onResumeSafety(),
    disabled: busy || checkingSafety
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "shield",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, "\u67E5\u770B\u539F\u56E0")), !cooldown && onCheckSafety && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => onCheckSafety(true),
    disabled: busy || checkingSafety
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, checkingSafety ? "检测中…" : "检测并恢复"))), account.signed_in && !needsLogin && !hold.blocked && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onCheck,
    disabled: busy || !onCheck,
    title: !onCheck ? "需切为主控账号后操作" : ""
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, "\u7ACB\u5373\u68C0\u67E5"))))), version && /*#__PURE__*/React.createElement("div", {
    className: "page-foot-version"
  }, "\u30D3\u30EA\u63A8\u3057 v", version))));
};
Object.assign(window, {
  SettingsPage,
  AccountPage,
  AccountRow,
  Switch,
  SettingRow,
  Choice
});
})();
