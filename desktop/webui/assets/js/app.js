/* BiliOshi JSX {"code_sha256":"94f80c5e7a980d9f97d441ca6b2c29f6caf892a1a76e570cad7f3a0d09f75f1a","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"app.jsx","source_sha256":"de4aa050fcadf6d314901441cebb2f57b8621b31a18f6f77c7b4e3249b13f973"} */
(function () {
"use strict";
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/* One state owner. Python snapshots remain authoritative after every action. */

const {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo
} = React;
const {
  Icon,
  Pulse,
  call,
  bridgeReady,
  toRoom,
  roomSortTier
} = window;
const DEFAULT_SETTINGS = {
  auto_watch: true,
  auto_revive: true,
  auto_danmaku_intimacy: true,
  auto_like: false,
  auto_wear: true,
  auto_daily_exp: true,
  do_coin: false,
  coin_target: 5,
  prefer_medals: true,
  coin_with_like: false,
  notify_on_live: true,
  run_mode: "stable",
  check_minutes: 5,
  autostart: false,
  auto_update: true
};
const THEME_KEYS = ["system", "white", "paper", "mist", "dark"];
const DAY_THEME_KEYS = ["white", "paper", "mist"];
const normalizeThemeKey = (value, allowed, fallback) => {
  const mapped = value === "apricot" ? "paper" : value;
  return allowed.includes(mapped) ? mapped : fallback;
};
const applyDocumentTheme = value => {
  const theme = normalizeThemeKey(value, THEME_KEYS, "system");
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = theme === "dark" ? "dark" : theme === "system" ? "light dark" : "light";
  }
  return theme;
};
const applyDocumentDayTheme = value => {
  const dayTheme = normalizeThemeKey(value, DAY_THEME_KEYS, "white");
  document.documentElement.dataset.dayTheme = dayTheme;
  return dayTheme;
};
const EMPTY_SNAPSHOT = {
  rows: [],
  daily: {},
  daily_running: false,
  profile: {},
  today: "",
  paused: false,
  checking: false,
  error: "",
  account: "",
  safety: {},
  settings: DEFAULT_SETTINGS,
  update: {
    status: "idle",
    auto_update: true,
    can_self_update: false
  },
  mobile_sync: {
    enabled: false,
    endpoint: "",
    interval_seconds: 180,
    anonymous: false,
    has_token: false,
    syncing: false,
    last_sync_at: 0,
    last_error: ""
  },
  accountInfo: {
    signed_in: false,
    name: "",
    confirmed: false,
    safety: {}
  }
};
const Sidebar = ({
  page,
  onPage,
  account,
  activeAccount,
  accountsCount = 0,
  runningCount = 0,
  avatar,
  onQuit,
  brandHidden,
  collapsed,
  inert
}) => {
  const baseState = activeAccount && window.accountStateLabel ? window.accountStateLabel(activeAccount) : account.safety?.blocked ? {
    label: "保护暂停",
    tone: "warn"
  } : !account.signed_in ? {
    label: "点击扫码登录",
    tone: "muted"
  } : {
    label: "挂机中",
    tone: "live"
  };
  const isCurrentRunning = Boolean(activeAccount?.running || activeAccount?.engine_active);
  const showGlobalSummary = accountsCount > 1 && (runningCount > 1 || runningCount === 1 && !isCurrentRunning);
  const globalSummaryText = runningCount > 1 ? `共 ${runningCount} 号挂机中` : `另有 ${runningCount} 号挂机中`;
  return /*#__PURE__*/React.createElement("aside", {
    className: "side",
    inert: inert ? "" : undefined
  }, !brandHidden && /*#__PURE__*/React.createElement("div", {
    className: "brand"
  }, /*#__PURE__*/React.createElement("div", {
    className: "logo"
  }, /*#__PURE__*/React.createElement(Pulse, {
    size: 26
  })), /*#__PURE__*/React.createElement("div", {
    className: "brand-text"
  }, /*#__PURE__*/React.createElement("span", {
    className: "brand-name"
  }, "\u30D3\u30EA\u63A8\u3057"))), /*#__PURE__*/React.createElement("nav", {
    className: "nav",
    "aria-label": "\u4E3B\u5BFC\u822A"
  }, [["monitor", "monitor", "直播总览"], ["daily", "sparkles", "每日签到"], ["growth", "trend", "成长记录"], ["activity", "clock", "运行记录"], ["automation", "sliders", "设置"]].map(([key, icon, text]) => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: key,
    className: "nav-item",
    "aria-current": page === key ? "page" : undefined,
    "aria-label": text,
    title: text,
    onClick: () => onPage(key)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: icon
  }), /*#__PURE__*/React.createElement("span", null, text)))), /*#__PURE__*/React.createElement("div", {
    className: "nav-spacer"
  }), /*#__PURE__*/React.createElement("nav", {
    className: "nav nav-bottom",
    "aria-label": "\u5E94\u7528\u64CD\u4F5C"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "nav-item",
    onClick: onQuit,
    "aria-label": "\u9000\u51FA\u5E94\u7528",
    title: "\u9000\u51FA\u5E94\u7528"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "power"
  }), /*#__PURE__*/React.createElement("span", null, "\u9000\u51FA\u5E94\u7528"))), /*#__PURE__*/React.createElement("div", {
    className: "sidebar-foot"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "sidebar-account",
    onClick: () => onPage("account"),
    title: "\u8D26\u53F7\u7BA1\u7406",
    "aria-label": "\u8D26\u53F7\u7BA1\u7406",
    "aria-current": page === "account" ? "page" : undefined
  }, /*#__PURE__*/React.createElement("span", {
    className: "sidebar-avatar"
  }, avatar ? /*#__PURE__*/React.createElement("img", {
    src: avatar,
    alt: ""
  }) : Array.from(account.name || "?")[0]), /*#__PURE__*/React.createElement("span", {
    className: "sidebar-account-text"
  }, /*#__PURE__*/React.createElement("strong", null, account.name || (account.signed_in ? "等待验证" : "尚未登录")), /*#__PURE__*/React.createElement("small", {
    className: `sidebar-state ${baseState.tone}`
  }, /*#__PURE__*/React.createElement("i", {
    className: `sidebar-dot ${baseState.tone}`,
    "aria-hidden": "true"
  }), /*#__PURE__*/React.createElement("span", null, baseState.label)), showGlobalSummary && /*#__PURE__*/React.createElement("small", {
    className: "sidebar-global-state"
  }, globalSummaryText)))));
};
const pageTitles = {
  monitor: "直播总览",
  daily: "每日签到",
  growth: "成长记录",
  activity: "运行记录",
  automation: "设置",
  account: "账号"
};
const ClosePromptModal = ({
  runningCount = 0,
  trayAvailable = true,
  onChoose,
  onClose
}) => {
  const [remember, setRemember] = useState(false);
  const desc = !trayAvailable ? "当前系统托盘不可用，建议完全退出应用或取消关闭。" : runningCount > 0 ? `当前有 ${runningCount} 个账号正在挂机。隐藏到托盘可继续在后台运行，完全退出会停止所有任务。` : "隐藏到托盘可保留后台驻留，完全退出会关闭应用。";
  return /*#__PURE__*/React.createElement(window.Modal, {
    title: "\u5173\u95ED\u7A97\u53E3\u65F6\u5E0C\u671B\u600E\u4E48\u505A\uFF1F",
    desc: desc,
    onClose: onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      autoFocus: !trayAvailable,
      onClick: () => onChoose("exit", remember)
    }, "\u5B8C\u5168\u9000\u51FA\u5E94\u7528\uFF08\u505C\u6B62\u6302\u673A\uFF09"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      autoFocus: trayAvailable,
      disabled: !trayAvailable,
      title: !trayAvailable ? "当前系统托盘不可用" : undefined,
      onClick: () => onChoose("tray", remember)
    }, "\u9690\u85CF\u5230\u7CFB\u7EDF\u6258\u76D8\uFF08\u7EE7\u7EED\u6302\u673A\uFF09"))
  }, /*#__PURE__*/React.createElement("label", {
    className: "diag-check",
    htmlFor: "close-prompt-remember"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    id: "close-prompt-remember",
    checked: remember,
    onChange: event => setRemember(event.target.checked)
  }), /*#__PURE__*/React.createElement("span", null, "\u8BB0\u4F4F\u6211\u7684\u9009\u62E9")));
};
const WindowButtons = ({
  closeBehavior = "ask"
}) => {
  const [maximized, setMaximized] = useState(false);
  // The real state lives in the native window: resizing it by double click,
  // snap or keyboard also has to flip the icon, so read it back after any
  // change and listen for the WM_SIZE event pushed by the host.
  const sync = async () => {
    try {
      const state = await call("window", "state");
      setMaximized(Boolean(state?.maximized));
    } catch {}
  };
  useEffect(() => {
    sync();
    const onState = event => {
      if (event?.type === "window_state") setMaximized(Boolean(event.payload?.maximized));
    };
    window.__onWindowState = onState;
    return () => {
      if (window.__onWindowState === onState) delete window.__onWindowState;
    };
  }, []);
  const act = async action => {
    try {
      await call("window", action);
    } catch {} finally {
      if (action !== "close") sync();
    }
  };
  useEffect(() => {
    document.documentElement.dataset.maximized = maximized ? "true" : "false";
  }, [maximized]);
  return /*#__PURE__*/React.createElement("div", {
    className: "win-buttons",
    "aria-label": "\u7A97\u53E3\u63A7\u5236"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "win-btn",
    "aria-label": "\u6700\u5C0F\u5316",
    title: "\u6700\u5C0F\u5316",
    onClick: () => act("minimize")
  }, /*#__PURE__*/React.createElement("svg", {
    width: "12",
    height: "12",
    viewBox: "0 0 12 12",
    "aria-hidden": "true"
  }, /*#__PURE__*/React.createElement("path", {
    d: "M2.5 6h7",
    stroke: "currentColor",
    strokeWidth: "1.2",
    strokeLinecap: "round"
  }))), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "win-btn",
    "aria-label": maximized ? "还原" : "最大化",
    title: maximized ? "还原" : "最大化",
    onClick: () => act("maximize")
  }, /*#__PURE__*/React.createElement("svg", {
    width: "12",
    height: "12",
    viewBox: "0 0 12 12",
    "aria-hidden": "true"
  }, maximized ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("rect", {
    x: "2.4",
    y: "4",
    width: "5.4",
    height: "5.4",
    rx: "1.1",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.2"
  }), /*#__PURE__*/React.createElement("path", {
    d: "M4.4 4V3a.6.6 0 0 1 .6-.6h4a.6.6 0 0 1 .6.6v4a.6.6 0 0 1-.6.6h-1",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.2"
  })) : /*#__PURE__*/React.createElement("rect", {
    x: "2.6",
    y: "2.6",
    width: "6.8",
    height: "6.8",
    rx: "1.2",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.2"
  }))), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "win-btn close",
    "aria-label": "\u5173\u95ED",
    title: closeBehavior === "tray" ? "关闭到托盘" : closeBehavior === "exit" ? "退出应用" : "关闭窗口",
    onClick: () => act("close")
  }, /*#__PURE__*/React.createElement("svg", {
    width: "12",
    height: "12",
    viewBox: "0 0 12 12",
    "aria-hidden": "true"
  }, /*#__PURE__*/React.createElement("path", {
    d: "M3 3l6 6M9 3l-6 6",
    stroke: "currentColor",
    strokeWidth: "1.2",
    strokeLinecap: "round"
  }))));
};

/* Collapse the sidebar to icons, and reopen it, mirroring the desktop app's
   left-hand panel control. */
const SidebarToggle = ({
  collapsed,
  onToggle
}) => /*#__PURE__*/React.createElement("div", {
  className: "side-toggle"
}, /*#__PURE__*/React.createElement("button", {
  type: "button",
  className: "side-btn",
  "aria-label": collapsed ? "展开侧栏" : "收起侧栏",
  title: collapsed ? "展开侧栏" : "收起侧栏",
  "aria-pressed": collapsed,
  onClick: onToggle
}, /*#__PURE__*/React.createElement("svg", {
  width: "16",
  height: "16",
  viewBox: "0 0 16 16",
  "aria-hidden": "true"
}, /*#__PURE__*/React.createElement("rect", {
  x: "1.8",
  y: "2.8",
  width: "12.4",
  height: "10.4",
  rx: "2",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "1.3"
}), /*#__PURE__*/React.createElement("path", {
  d: "M6.2 3.2v9.6",
  stroke: "currentColor",
  strokeWidth: "1.3"
}), collapsed && /*#__PURE__*/React.createElement("path", {
  d: "M9 6.4l1.8 1.6L9 9.6",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "1.3",
  strokeLinecap: "round",
  strokeLinejoin: "round"
}))));
function App() {
  const [page, setPage] = useState("monitor");
  const [settingsTab, setSettingsTab] = useState("account");
  const [theme, setTheme] = useState(() => normalizeThemeKey(document.documentElement.dataset.theme, THEME_KEYS, "system"));
  const [dayTheme, setDayTheme] = useState(() => normalizeThemeKey(document.documentElement.dataset.dayTheme, DAY_THEME_KEYS, "white"));
  const chooseTheme = useCallback(value => {
    if (!THEME_KEYS.includes(value)) return;
    const next = applyDocumentTheme(value);
    setTheme(next);
    window.__syncThemeHint?.(next, dayTheme);
    try {
      if (value === "system") window.localStorage.removeItem("bilioshi.theme");else window.localStorage.setItem("bilioshi.theme", value);
    } catch {}
  }, [dayTheme]);
  const chooseDayTheme = useCallback(value => {
    if (!DAY_THEME_KEYS.includes(value)) return;
    const nextDay = applyDocumentDayTheme(value);
    setDayTheme(nextDay);
    window.__syncThemeHint?.(theme, nextDay);
    try {
      if (value === "white") window.localStorage.removeItem("bilioshi.dayTheme");else window.localStorage.setItem("bilioshi.dayTheme", value);
    } catch {}
  }, [theme]);
  useEffect(() => {
    const onStorage = event => {
      if (event.key === "bilioshi.theme") {
        setTheme(applyDocumentTheme(event.newValue || "system"));
      } else if (event.key === "bilioshi.dayTheme") {
        setDayTheme(applyDocumentDayTheme(event.newValue || "white"));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("bilioshi.sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const toggleSidebar = useCallback(() => {
    setCollapsed(value => {
      const next = !value;
      try {
        window.localStorage.setItem("bilioshi.sidebar", next ? "collapsed" : "open");
      } catch {}
      return next;
    });
  }, []);
  const [snap, setSnap] = useState(EMPTY_SNAPSHOT);
  const [roomSelection, setRoomSelection] = useState(null);
  const [connected, setConnected] = useState(false);
  const [controlBusy, setControlBusy] = useState(false);
  const [dailyBusy, setDailyBusy] = useState(false);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [mobileSyncBusy, setMobileSyncBusy] = useState(false);
  const [busyRoom, setBusyRoom] = useState(null);
  const [pendingSettings, setPendingSettings] = useState(new Set());
  const [dialog, setDialog] = useState(null);
  const [closePrompt, setClosePrompt] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [safetyProbe, setSafetyProbe] = useState({
    loading: false,
    result: null
  });
  const [query, setQuery] = useState("");
  const [searchResult, setSearchResult] = useState(null);
  const [searching, setSearching] = useState(false);
  const [medals, setMedals] = useState({
    data: [],
    loading: false,
    error: ""
  });
  const [medalSelection, setMedalSelection] = useState(new Set());
  const [diagPreview, setDiagPreview] = useState(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagAnonymize, setDiagAnonymize] = useState(true);
  const [diagIncludeState, setDiagIncludeState] = useState(true);
  const [diagExporting, setDiagExporting] = useState(false);
  const [diagExported, setDiagExported] = useState(null);
  const [diagStatus, setDiagStatus] = useState("");
  const [qr, setQr] = useState(null);
  const [menu, setMenu] = useState(null);
  const [images, setImages] = useState({});
  const [accountAvatar, setAccountAvatar] = useState("");
  const [accountAvatars, setAccountAvatars] = useState({});
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [batchResetSignal, setBatchResetSignal] = useState(0);
  const [scopeBusy, setScopeBusy] = useState(false);
  const [activityFilters, setActivityFilters] = useState({});
  const [growthSelection, setGrowthSelection] = useState({
    day: null,
    room: null
  });
  const [memberTargetId, setMemberTargetId] = useState("");
  const safetyReturnRef = useRef(null);
  const onboardingCheckedRef = useRef(new Set());
  const latest = useRef(EMPTY_SNAPSHOT);
  const titleRef = useRef(null);
  // Moving focus to the page title lets keyboard and screen-reader users hear
  // where a nav click landed instead of staying on the old nav button.
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    titleRef.current?.focus({
      preventScroll: true
    });
  }, [page]);
  const alive = useRef(true);
  const handlers = useRef({});
  const roomPending = useRef(new Set());
  const settingsQueue = useRef(Promise.resolve());
  const settingOverrides = useRef({});
  const settingOverrideSeq = useRef({});
  const settingSeqCounter = useRef(0);
  const settingsBatch = useRef({});
  const settingsTimer = useRef(0);
  const settingsTargetAccount = useRef("");
  const searchGeneration = useRef(0);
  const dialogGeneration = useRef(0);
  const qrRequest = useRef(0);
  const qrOpen = useRef(false);
  const imagesRef = useRef({});
  const avatarPending = useRef(new Set());
  const avatarRetry = useRef({});
  const accountAvatarsRef = useRef({});
  const avatarAccountPending = useRef(new Set());
  const avatarAccountRetry = useRef({});
  const toastTimers = useRef(new Set());
  imagesRef.current = images;
  accountAvatarsRef.current = accountAvatars;
  const toast = useCallback((text, tone = "info", action = null, duration = 4800) => {
    if (!text || !alive.current) return;
    const id = Date.now() + Math.random();
    setToasts(items => [...items.filter(item => item.action), ...items.filter(item => !item.action).slice(-2), {
      id,
      text,
      tone,
      action
    }]);
    const timer = window.setTimeout(() => {
      toastTimers.current.delete(timer);
      if (alive.current) setToasts(items => items.filter(item => item.id !== id));
    }, duration);
    toastTimers.current.add(timer);
  }, []);
  const receiveSnapshot = useCallback(data => {
    if (!data || !alive.current) return;
    const rawView = data.view;
    const targetAccount = settingsTargetAccount.current;
    const overrides = !targetAccount || data.active_account_id === targetAccount ? settingOverrides.current || {} : {};
    const viewOverrides = !targetAccount || rawView?.account_id === targetAccount ? settingOverrides.current || {} : {};
    const nextView = rawView ? {
      ...rawView,
      settings: {
        ...DEFAULT_SETTINGS,
        ...rawView.settings,
        ...viewOverrides
      },
      accountInfo: {
        ...EMPTY_SNAPSHOT.accountInfo,
        ...rawView.accountInfo,
        safety: rawView.safety || rawView.accountInfo?.safety || {}
      }
    } : undefined;
    latest.current = {
      ...EMPTY_SNAPSHOT,
      ...data,
      settings: {
        ...DEFAULT_SETTINGS,
        ...data.settings
      },
      accountInfo: {
        ...EMPTY_SNAPSHOT.accountInfo,
        ...data.accountInfo,
        safety: data.safety || data.accountInfo?.safety || {}
      },
      ...(nextView ? {
        view: nextView
      } : {})
    };
    setSnap({
      ...latest.current,
      settings: {
        ...latest.current.settings,
        ...overrides
      },
      ...(nextView ? {
        view: nextView
      } : {})
    });
    setConnected(true);
  }, []);
  const refresh = async () => {
    try {
      receiveSnapshot(await call("snapshot"));
    } catch {
      toast("无法更新状态，请稍后重试或查看运行记录", "error");
    }
  };
  useEffect(() => {
    alive.current = true;
    window.LS = {
      onSnapshot: receiveSnapshot,
      onEvent: event => {
        if (!event || !alive.current) return;
        const payload = event.payload || {};
        if (event.type === "window_state") {
          if (typeof window.__onWindowState === "function") window.__onWindowState(event);
          return;
        }
        if (event.type === "qr_state") {
          if (!qrOpen.current) return;
          if (payload.state === "confirmed") {
            setAccountAvatar("");
            setAccountAvatars({});
            avatarAccountRetry.current = {};
            setAvatarVersion(value => value + 1);
          }
          setQr(current => {
            if (!current || current.generation !== payload.generation) return current;
            return {
              ...current,
              ...payload
            };
          });
        } else if (event.type === "open_login") handlers.current.openQr?.();else if (event.type === "close_prompt") {
          setClosePrompt({
            runningCount: Number(payload.running_count) || 0,
            trayAvailable: payload.tray_available !== false
          });
        } else if (event.type === "show_page" || event.type === "navigate") {
          if (["monitor", "daily", "growth", "activity", "automation", "account"].includes(payload.page)) setPage(payload.page);
        } else if (event.type === "add_member") handlers.current.openAdd?.();else if (event.type === "sync_medals") handlers.current.openMedals?.();else if (event.type === "open_diagnostic") handlers.current.openDiagnostics?.();else if (event.type === "toast") toast(payload.message, payload.tone);else if (event.type === "action_result") {
          const text = payload.error || payload.message;
          if (text) toast(text, payload.ok === false ? "warn" : "info");
        } else if (event.type === "settings_changed") handlers.current.refresh?.();
      }
    };
    window.__reportClientError = msg => call("report_client_error", [msg]).catch(() => {});
    bridgeReady().then(async ready => {
      if (!alive.current) return;
      if (!ready) {
        toast("无法连接后台，重启应用后重试", "error");
        return;
      }
      if (Array.isArray(window.__errs) && window.__errs.length) {
        const queued = window.__errs.splice(0, window.__errs.length);
        call("report_client_error", queued).catch(() => {});
      }
      try {
        await call("ready");
        receiveSnapshot(await call("snapshot"));
      } catch {
        toast("无法读取运行状态，重启应用后重试", "error");
      }
    });
    return () => {
      alive.current = false;
      if (window.LS?.onSnapshot === receiveSnapshot) delete window.LS;
      delete window.__reportClientError;
      window.clearTimeout(settingsTimer.current);
      toastTimers.current.forEach(timer => window.clearTimeout(timer));
    };
  }, [receiveSnapshot, toast]);
  const accounts = snap.accounts || [];
  const activeId = snap.active_account_id || "";
  const rawViewId = snap.view_account_id || "";
  const viewId = rawViewId && rawViewId !== "all" && accounts.some(item => item.id === rawViewId) ? rawViewId : activeId || accounts[0]?.id || "";
  const viewed = snap.view && snap.view.account_id === viewId ? snap.view : snap;
  const viewedAccountObj = accounts.find(item => item.id === viewId) || null;
  const viewedRunning = Boolean(viewedAccountObj ? viewedAccountObj.engine_active || viewedAccountObj.running : !viewed.inactive && viewed.active);
  const viewedSettings = {
    ...DEFAULT_SETTINGS,
    ...(viewed.settings || snap.settings || {})
  };

  // A nonblocking read can miss while another reader owns the engine lock.
  // A release of the lock doesn't change the engine revision or trigger a push.
  const awaitingSnapshot = Boolean(viewed.engine_busy && viewedRunning);
  useEffect(() => {
    if (!awaitingSnapshot) return;
    let cancelled = false;
    let delay = 350;
    const retry = async () => {
      try {
        const data = await call("snapshot");
        if (cancelled) return;
        const next = data?.view || data;
        if (next && !next.engine_busy) {
          if ((next.account_id || data.active_account_id || "") === viewId) receiveSnapshot(data);
          return;
        }
      } catch {/* Keep waiting for the next background push. */}
      delay = Math.min(4000, delay * 2);
      if (!cancelled) timer = window.setTimeout(retry, delay);
    };
    let timer = window.setTimeout(retry, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [viewId, awaitingSnapshot, receiveSnapshot]);
  const prevRoomsRef = useRef(new Map());
  const rooms = useMemo(() => {
    const prevMap = prevRoomsRef.current;
    const nextMap = new Map();
    const rawRooms = (viewed.rows || []).map(row => {
      const next = toRoom(row, viewed);
      const sig = JSON.stringify(next);
      const cached = prevMap.get(next.room);
      if (cached && cached.sig === sig) {
        nextMap.set(next.room, cached);
        return cached.room;
      }
      nextMap.set(next.room, {
        sig,
        room: next
      });
      return next;
    });
    prevRoomsRef.current = nextMap;
    return typeof roomSortTier === "function" ? rawRooms.map((room, idx) => [room, idx]).sort((a, b) => roomSortTier(a[0]) - roomSortTier(b[0]) || a[1] - b[1]).map(([room]) => room) : rawRooms;
  }, [viewed]);

  // Keep the selected room with the account whose snapshot supplied it. A
  // slow tab switch must not initialize the next account from the old list.
  const ownsSelection = roomSelection?.accountId === viewId;
  const selectedId = ownsSelection ? roomSelection.room : rooms[0]?.room ?? null;
  useEffect(() => {
    if (!ownsSelection && selectedId !== null) {
      setRoomSelection({
        accountId: viewId,
        room: selectedId
      });
    } else if (ownsSelection && !rooms.length) {
      setRoomSelection(null);
    } else if (ownsSelection && selectedId !== null && !rooms.some(row => row.room === selectedId)) {
      setRoomSelection({
        accountId: viewId,
        room: null
      });
    }
  }, [rooms, selectedId, ownsSelection, viewId]);
  const fetchAvatar = useCallback(uid => {
    const scopeKey = `${viewId}:${uid}`;
    if (!uid || imagesRef.current[uid] || avatarPending.current.has(scopeKey)) return;
    if (Date.now() < (avatarRetry.current[scopeKey] || 0)) return;
    avatarPending.current.add(scopeKey);
    call("avatar", uid, "", viewId).then(result => {
      avatarPending.current.delete(scopeKey);
      if (result?.ok && result.data_uri && alive.current) {
        delete avatarRetry.current[scopeKey];
        setImages(items => items[uid] === result.data_uri ? items : {
          ...items,
          [uid]: result.data_uri
        });
      } else {
        avatarRetry.current[scopeKey] = Date.now() + 60000;
      }
    }).catch(() => {
      avatarPending.current.delete(scopeKey);
      avatarRetry.current[scopeKey] = Date.now() + 60000;
    });
  }, [viewId]);
  useEffect(() => {
    if (!connected || !viewed.accountInfo?.signed_in) return;
    for (const row of viewed.rows || []) {
      fetchAvatar(row.uid);
    }
  }, [viewed.rows, connected, fetchAvatar]);
  const selected = rooms.find(room => room.room === selectedId);
  const account = viewed.accountInfo || EMPTY_SNAPSHOT.accountInfo;
  const closing = Boolean(snap.closing);
  useEffect(() => {
    setMenu(null);
  }, [page, viewId]);
  useEffect(() => {
    const onDocContextMenu = event => {
      if (event.defaultPrevented) return;
      const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
      const editable = target?.closest?.('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"]');
      if (editable) return;
      event.preventDefault();
      setMenu(null);
    };
    document.addEventListener("contextmenu", onDocContextMenu);
    return () => document.removeEventListener("contextmenu", onDocContextMenu);
  }, []);

  // The account avatar is resolved by Python from the signed-in profile; a
  // failure keeps the letter placeholder and retries once a minute for network
  // hiccups. A confirmed QR login bumps avatarVersion so a new account reloads.
  useEffect(() => {
    if (!connected || !account.signed_in) {
      setAccountAvatar("");
      return;
    }
    setAccountAvatar(accountAvatarsRef.current[viewId] || "");
    let live = true;
    let retry = 0;
    const load = () => {
      call("account_avatar", viewId).then(result => {
        if (!live) return;
        if (result?.ok && result.data_uri) {
          setAccountAvatar(result.data_uri);
          if (viewId) {
            setAccountAvatars(items => items[viewId] === result.data_uri ? items : {
              ...items,
              [viewId]: result.data_uri
            });
          }
        } else if (result?.error) retry = window.setTimeout(load, 60000);
      }).catch(() => {
        if (live) retry = window.setTimeout(load, 60000);
      });
    };
    load();
    return () => {
      live = false;
      window.clearTimeout(retry);
    };
  }, [connected, account.signed_in, account.name, avatarVersion, viewId]);
  const accountKeys = accounts.map(item => `${item.id}:${item.signed_in ? 1 : 0}`).join(",");
  useEffect(() => {
    if (!connected || !accounts.length) return;
    let live = true;
    for (const item of accounts) {
      if (!item.signed_in || !item.id || accountAvatarsRef.current[item.id] || avatarAccountPending.current.has(item.id)) continue;
      if (Date.now() < (avatarAccountRetry.current[item.id] || 0)) continue;
      avatarAccountPending.current.add(item.id);
      call("account_avatar", item.id).then(result => {
        avatarAccountPending.current.delete(item.id);
        if (!live || !alive.current) return;
        if (result?.ok && result.data_uri) {
          delete avatarAccountRetry.current[item.id];
          setAccountAvatars(items => items[item.id] === result.data_uri ? items : {
            ...items,
            [item.id]: result.data_uri
          });
        } else {
          avatarAccountRetry.current[item.id] = Date.now() + 60000;
        }
      }).catch(() => {
        avatarAccountPending.current.delete(item.id);
        avatarAccountRetry.current[item.id] = Date.now() + 60000;
      });
    }
    return () => {
      live = false;
    };
  }, [connected, accountKeys, avatarVersion]);
  const invoke = async (method, args = [], success = "") => {
    try {
      const result = await call(method, ...args);
      if (result?.ok === false) {
        toast(result.error || result.message || "操作未完成，请稍后重试或查看运行记录", "warn");
        return result;
      }
      if (result?.warning) toast(result.warning, "warn");else if (result?.message || success) toast(result.message || success);
      return result || {
        ok: true
      };
    } catch {
      toast("无法连接后台完成操作，请稍后重试或重启应用", "error");
      return {
        ok: false
      };
    }
  };
  const control = async (method, args = [], success = "") => {
    if (controlBusy || closing) return;
    setControlBusy(true);
    try {
      await invoke(method, args, success);
      await refresh();
    } finally {
      if (alive.current) setControlBusy(false);
    }
  };
  const checkUpdate = async () => {
    if (updateBusy || closing) return;
    setUpdateBusy(true);
    try {
      await invoke("check_update");
      await refresh();
    } finally {
      if (alive.current) setUpdateBusy(false);
    }
  };
  const applyUpdate = async () => {
    if (updateBusy || closing) return;
    setUpdateBusy(true);
    try {
      await invoke("apply_update");
      await refresh();
    } finally {
      if (alive.current) setUpdateBusy(false);
    }
  };
  const saveMobileSync = async payload => {
    if (mobileSyncBusy || closing) return {
      ok: false
    };
    setMobileSyncBusy(true);
    try {
      const result = await invoke("save_mobile_sync", [payload]);
      await refresh();
      return result;
    } finally {
      if (alive.current) setMobileSyncBusy(false);
    }
  };
  const syncMobileNow = async () => {
    if (mobileSyncBusy || closing) return {
      ok: false
    };
    setMobileSyncBusy(true);
    try {
      const result = await invoke("sync_mobile_now");
      await refresh();
      return result;
    } finally {
      if (alive.current) setMobileSyncBusy(false);
    }
  };
  const roomAction = async (kind, roomId, taskType = "all") => {
    setMenu(null);
    if (kind === "redo") {
      setDialog({
        type: "roomPreview",
        roomId: Number(roomId),
        taskType: taskType || "all",
        accountId: viewId
      });
      return;
    }
    if (roomPending.current.has(roomId) || closing) return;
    if (viewId !== activeId) {
      toast("需切为主控账号后操作", "warn");
      return;
    }
    roomPending.current.add(roomId);
    setBusyRoom(roomId);
    try {
      await invoke({
        reconnect: "reconnect",
        wear: "wear_medal"
      }[kind], [roomId]);
      await refresh();
    } finally {
      roomPending.current.delete(roomId);
      if (alive.current) setBusyRoom(roomPending.current.values().next().value ?? null);
    }
  };
  const setRoomScope = async (roomId, mode) => {
    if (scopeBusy) return;
    setScopeBusy(true);
    try {
      const result = await invoke("set_member_watch_mode", [roomId, mode, viewId]);
      if (result?.ok !== false) await refresh();
    } finally {
      if (alive.current) setScopeBusy(false);
    }
  };
  const checkOnlyRoom = roomId => {
    const room = rooms.find(item => item.room === roomId);
    if (room) setDialog({
      type: "watchCheck",
      roomId,
      uid: room.uid,
      accountId: viewId
    });
  };
  const flushSettingsBatch = useCallback(() => {
    window.clearTimeout(settingsTimer.current);
    settingsTimer.current = 0;
    const payload = {
      ...settingsBatch.current
    };
    const flushedKeys = Object.keys(payload);
    const flushedSeqs = {};
    for (const k of flushedKeys) flushedSeqs[k] = settingOverrideSeq.current[k];
    settingsBatch.current = {};
    if (!flushedKeys.length) return settingsQueue.current;
    const targetAccount = settingsTargetAccount.current || viewId;
    settingsQueue.current = settingsQueue.current.catch(() => {}).then(async () => {
      try {
        await invoke("save_settings", [payload, targetAccount]);
        for (const k of flushedKeys) {
          if (settingOverrideSeq.current[k] === flushedSeqs[k]) {
            delete settingOverrides.current[k];
            delete settingOverrideSeq.current[k];
          }
        }
        await refresh();
      } finally {
        if (alive.current) {
          setPendingSettings(current => {
            const next = new Set(current);
            for (const k of flushedKeys) {
              if (!settingOverrideSeq.current[k]) next.delete(k);
            }
            return next;
          });
        }
      }
    });
    return settingsQueue.current;
  }, [viewId]);
  const setSettingsBatch = updates => {
    if (!updates || typeof updates !== "object") return;
    const keys = Object.keys(updates);
    if (!keys.length) return;
    for (const key of keys) {
      settingSeqCounter.current += 1;
      settingOverrides.current[key] = updates[key];
      settingOverrideSeq.current[key] = settingSeqCounter.current;
      settingsBatch.current[key] = updates[key];
    }
    settingsTargetAccount.current = viewId;
    setPendingSettings(current => {
      const next = new Set(current);
      for (const k of keys) next.add(k);
      return next;
    });
    setSnap(current => ({
      ...current,
      settings: {
        ...current.settings,
        ...updates
      },
      ...(current.view ? {
        view: {
          ...current.view,
          settings: {
            ...current.view.settings,
            ...updates
          }
        }
      } : {})
    }));
    window.clearTimeout(settingsTimer.current);
    settingsTimer.current = window.setTimeout(() => {
      flushSettingsBatch();
    }, 150);
  };
  const setSetting = (key, value) => setSettingsBatch({
    [key]: value
  });
  const refreshDaily = async () => {
    if (dailyBusy || closing) return;
    setDailyBusy(true);
    try {
      await invoke("refresh_daily", viewId ? [viewId] : []);
      await refresh();
    } finally {
      if (alive.current) setDailyBusy(false);
    }
  };
  const openDailyPreview = (onlyTask = null) => {
    if (onlyTask === "coin") {
      setDialog({
        type: "coin",
        accountId: viewId
      });
      return;
    }
    setDialog({
      type: "dailyPreview",
      onlyTask: onlyTask || null,
      accountId: viewId
    });
  };
  const openActivity = (filters = {}) => {
    setActivityFilters({
      accountId: filters.accountId || viewId,
      room: filters.room || "",
      day: filters.day || ""
    });
    setPage("activity");
  };
  const jumpToRoom = async (roomId, accountId) => {
    if (accountId && accountId !== viewId && !(await selectAccountTab(accountId))) return;
    setRoomSelection({
      accountId: accountId || viewId,
      room: Number(roomId)
    });
    setPage("monitor");
  };
  const openOnboarding = async (accountId, preset = null) => {
    const generation = ++dialogGeneration.current;
    const state = await invoke("onboarding_state", [accountId]);
    if (generation !== dialogGeneration.current || !state?.ok || state.account_id !== accountId) return;
    setDialog({
      type: "onboarding",
      accountId,
      state,
      initial: preset
    });
  };
  // A successful QR login can publish a new view before the QR dialog closes.
  // Defer the check until the view is ready, and discard late replies after a switch.
  useEffect(() => {
    if (!connected || !viewId || !account.signed_in || qr || dialog || onboardingCheckedRef.current.has(viewId)) return;
    let cancelled = false;
    call("onboarding_state", viewId).then(state => {
      if (cancelled || !state?.ok || state.account_id !== viewId) return;
      onboardingCheckedRef.current.add(viewId);
      if (state.needed) setDialog({
        type: "onboarding",
        accountId: viewId,
        state
      });
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [connected, viewId, account.signed_in, qr, dialog]);
  useEffect(() => {
    safetyReturnRef.current = null;
    dialogGeneration.current += 1;
    searchGeneration.current += 1;
    setMemberTargetId("");
    setActivityFilters({});
    setMenu(null);
    setDialog(cur => cur === "diagnostic" || cur?.type === "quit" ? cur : null);
  }, [viewId]);
  const closeQr = () => {
    qrOpen.current = false;
    qrRequest.current += 1;
    setQr(null);
    call("qr_cancel").catch(() => {});
  };
  const openQr = async (accountId = "") => {
    setDialog(null);
    qrOpen.current = true;
    const request = ++qrRequest.current;
    setMenu(null);
    setPage("account");
    setQr({
      state: "starting",
      account_id: accountId
    });
    try {
      const result = await call("qr_start", accountId || "");
      if (!alive.current || !qrOpen.current || request !== qrRequest.current) return;
      setQr(result?.ok ? {
        ...result,
        state: "waiting"
      } : {
        state: "error",
        account_id: accountId,
        message: result?.error || "无法生成二维码，稍后重试"
      });
    } catch {
      if (qrOpen.current && request === qrRequest.current) {
        setQr({
          state: "error",
          account_id: accountId,
          message: "无法连接登录服务，稍后重试"
        });
      }
    }
  };
  const closeDialog = () => {
    if (dialogBusy) return;
    dialogGeneration.current += 1;
    searchGeneration.current += 1;
    if (dialog?.type === "safety" && safetyReturnRef.current) {
      const ret = safetyReturnRef.current;
      safetyReturnRef.current = null;
      setDialog({
        type: "roomPreview",
        ...ret
      });
      return;
    }
    setDialog(null);
  };
  const openAdd = () => {
    dialogGeneration.current += 1;
    searchGeneration.current += 1;
    setMemberTargetId(viewId);
    setMenu(null);
    setDialog("add");
    setQuery("");
    setSearchResult(null);
    setSearching(false);
  };
  const onQuery = value => {
    searchGeneration.current += 1;
    setQuery(value);
    setSearchResult(null);
    setSearching(false);
  };
  const search = async () => {
    const generation = ++searchGeneration.current;
    const term = query.trim();
    if (!term) return;
    setSearching(true);
    try {
      const result = await call("resolve_member", term, memberTargetId || viewId);
      if (alive.current && generation === searchGeneration.current) setSearchResult(result);
    } catch {
      if (generation === searchGeneration.current) setSearchResult({
        ok: false,
        error: "无法查找主播，检查网络后重试"
      });
    } finally {
      if (generation === searchGeneration.current) setSearching(false);
    }
  };
  const add = async (picked = null) => {
    if (!searchResult?.ok && !picked || dialogBusy) return;
    setDialogBusy(true);
    try {
      const payload = picked && (picked.room || picked.room_id) ? {
        uid: picked.uid,
        room: picked.room || picked.room_id,
        name: picked.name
      } : query.trim();
      const result = await invoke("add_member", [payload, memberTargetId || viewId]);
      if (result?.ok) {
        setDialog(null);
        toast(`已添加 ${result.member?.name || picked?.name || searchResult?.member?.name || ""}`);
        await refresh();
      } else {
        setSearchResult(result);
      }
    } finally {
      if (alive.current) setDialogBusy(false);
    }
  };
  const openMedals = async () => {
    const generation = ++dialogGeneration.current;
    const targetAcc = viewId;
    setMemberTargetId(targetAcc);
    setMenu(null);
    setDialog("medals");
    setMedals({
      data: [],
      loading: true,
      error: ""
    });
    setMedalSelection(new Set());
    try {
      const result = await call("medals", targetAcc);
      if (!alive.current || generation !== dialogGeneration.current) return;
      const data = result?.medals || [];
      setMedals({
        data,
        loading: false,
        error: result?.ok ? "" : result?.error || "无法读取粉丝牌"
      });
      setMedalSelection(new Set(data.filter(item => !item.watched).map(item => item.uid)));
    } catch {
      if (generation === dialogGeneration.current) setMedals({
        data: [],
        loading: false,
        error: "无法读取粉丝牌，检查网络后重试"
      });
    }
  };
  const loadDiagnosticPreview = async anonymizeValue => {
    const generation = dialogGeneration.current;
    setDiagLoading(true);
    try {
      const result = await call("diagnostic_preview", "", Boolean(anonymizeValue));
      if (!alive.current || generation !== dialogGeneration.current) return;
      if (result?.ok) setDiagPreview(result);else setDiagStatus(result?.error || "无法预览诊断信息，仍可直接尝试导出。");
    } catch {
      if (alive.current && generation === dialogGeneration.current) {
        setDiagStatus("无法读取诊断预览，仍可直接尝试导出。");
      }
    } finally {
      if (alive.current && generation === dialogGeneration.current) setDiagLoading(false);
    }
  };
  const openDiagnostics = () => {
    dialogGeneration.current += 1;
    setMenu(null);
    setDiagExported(null);
    setDiagStatus("");
    setDialog("diagnostic");
    loadDiagnosticPreview(diagAnonymize);
  };
  const changeDiagAnonymize = checked => {
    setDiagAnonymize(checked);
    setDiagExported(null);
    setDiagStatus("");
    loadDiagnosticPreview(checked);
  };
  const exportDiagnostic = async () => {
    if (diagExporting) return;
    setDiagExporting(true);
    setDiagStatus("");
    try {
      const result = await invoke("export_diagnostic", [{
        anonymize: diagAnonymize,
        include_state: diagIncludeState
      }]);
      if (!alive.current) return;
      if (result?.ok) {
        setDiagExported(result);
        setDiagStatus("诊断包已生成，可打开文件夹或复制摘要反馈。");
      } else {
        setDiagStatus(result?.error || "导出诊断包失败，请查看日志目录。");
      }
    } finally {
      if (alive.current) setDiagExporting(false);
    }
  };
  const copyDiagnosticSummary = async () => {
    const text = diagExported?.summary_markdown || diagPreview?.summary_markdown;
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("no clipboard");
      }
      setDiagStatus("已复制问题摘要，可直接粘贴反馈。");
      toast("问题摘要已复制到剪贴板");
    } catch {
      try {
        const box = document.createElement("textarea");
        box.value = text;
        box.style.position = "fixed";
        box.style.opacity = "0";
        document.body.appendChild(box);
        box.select();
        document.execCommand("copy");
        document.body.removeChild(box);
        setDiagStatus("已复制问题摘要，可直接粘贴反馈。");
        toast("问题摘要已复制到剪贴板");
      } catch {
        setDiagStatus("剪贴板复制受限，请打开诊断包内的摘要文件。");
      }
    }
  };
  const importMedals = async () => {
    if (dialogBusy) return;
    setDialogBusy(true);
    try {
      const result = await invoke("import_medals", [[...medalSelection], memberTargetId || viewId]);
      if (result?.ok) {
        setDialog(null);
        toast(`已导入 ${result.count} 位主播`);
        await refresh();
      }
    } finally {
      if (alive.current) setDialogBusy(false);
    }
  };
  const openSafety = (targetAccount = null) => {
    setSafetyProbe({
      loading: false,
      result: null
    });
    setDialog({
      type: "safety",
      account: targetAccount || viewedAccountObj || accounts.find(item => item.id === viewId) || null
    });
  };
  const checkSafety = async (autoResume = true, accountId = null) => {
    setSafetyProbe(prev => ({
      ...prev,
      loading: true
    }));
    const targetId = accountId || null;
    try {
      const args = targetId ? [Boolean(autoResume), targetId] : [Boolean(autoResume)];
      const result = await invoke("check_safety", args);
      if (!alive.current) return;
      const probeResult = {
        passed: Boolean(result?.passed),
        summary: result?.summary || (result?.passed ? "账号状态检测通过" : "账号状态检测未通过"),
        checks: Array.isArray(result?.checks) ? result.checks : [],
        at: Date.now() / 1000
      };
      setSafetyProbe({
        loading: false,
        result: probeResult
      });
      if (result?.resumed || result?.ok && !result?.hold?.blocked) {
        if (safetyReturnRef.current) {
          const ret = safetyReturnRef.current;
          safetyReturnRef.current = null;
          setDialog({
            type: "roomPreview",
            ...ret
          });
        } else setDialog(null);
        toast(result?.summary || "账号状态检测通过，保护暂停已解除", "info");
        await refresh();
      } else if (result?.hold?.kind === "auth") {
        toast(result?.summary || "登录凭证已失效，请重新扫码登录", "error");
        await refresh();
      } else if (result && result.passed === false) {
        toast(result.summary || "账号状态检测未通过", "error");
        await refresh();
      }
    } catch {
      if (alive.current) {
        setSafetyProbe(prev => ({
          ...prev,
          loading: false
        }));
      }
    }
  };
  const openSafetyLink = (kind, room) => invoke("open_safety_link", [kind || "live", room || null]);
  const clearRoomBlock = async (room, capability = null) => {
    const result = await invoke("clear_room_block", [room, capability || null], "已解除该直播间互动限制");
    if (result?.ok) await refresh();
  };
  const dismissRoomNotice = async (method, room) => {
    const result = await invoke(method, [room]);
    if (result?.ok) await refresh();
  };
  const maxConcurrent = snap.max_concurrent_accounts || 3;
  const runningAccountsCount = accounts.filter(item => item.running || item.engine_active).length;
  const liveWatchAccountsCount = accounts.filter(item => (item.running || item.engine_active) && item.auto_watch !== false).length;
  const setAccountRunning = async (accountId, enabled) => {
    if (!accountId) return;
    const target = accounts.find(item => item.id === accountId);
    if (!target) return;
    if (enabled && (!target.signed_in || target.status === "needs_login")) {
      openQr(accountId);
      return;
    }
    if (enabled && target.status === "blocked") {
      openSafety(target);
      return;
    }
    const result = await invoke("set_account_running", [accountId, Boolean(enabled)]);
    if (result?.ok) {
      if (enabled) {
        toast(runningAccountsCount > 0 && !target.engine_active ? `已开启「${target.name}」同时挂机` : `已开启「${target.name}」挂机`);
      } else {
        toast(`已停止「${target.name}」挂机`);
      }
      await refresh();
    }
  };
  const selectAccountTab = async accountId => {
    if (!accountId || accountId === viewId) return;
    const target = accounts.find(item => item.id === accountId);
    if (!target) return;
    if (Object.keys(settingsBatch.current).length > 0) {
      await flushSettingsBatch();
    } else {
      window.clearTimeout(settingsTimer.current);
      settingsTimer.current = 0;
    }
    settingOverrides.current = {};
    settingOverrideSeq.current = {};
    settingsTargetAccount.current = accountId;
    const result = await invoke("set_view_account", [accountId]);
    if (result?.ok) {
      setGrowthSelection({
        day: null,
        room: null
      });
      setDialog(null);
      await refresh();
      return true;
    }
    return false;
  };
  const requestExclusive = accountId => {
    if (!accountId) return;
    const target = accounts.find(item => item.id === accountId);
    if (!target) return;
    if (!target.signed_in || target.status === "needs_login") {
      openQr(accountId);
      return;
    }
    if (target.status === "blocked") {
      openSafety(target);
      return;
    }
    const others = accounts.filter(item => item.id !== accountId && (item.running || item.engine_active));
    setDialog({
      type: "switchExclusive",
      account: target,
      others
    });
  };
  const confirmAction = async () => {
    if (dialogBusy) return;
    const kind = dialog?.type;
    setDialogBusy(true);
    try {
      let result;
      if (kind === "remove") result = await invoke("remove_members", [[dialog.room.room], dialog.accountId || viewId]);else if (kind === "logout") {
        closeQr();
        result = await invoke("logout", [dialog.account?.id || ""], "已退出登录");
      } else if (kind === "safety") {
        const args = dialog.account?.id ? [dialog.account.id] : [];
        result = await invoke("resume_safety", args, "保护暂停已解除");
      } else if (kind === "quit") result = await invoke("quit");else if (kind === "removeAccount") {
        result = await invoke("remove_account", [dialog.account.id]);
      } else if (kind === "switchExclusive") {
        result = await invoke("switch_account", [dialog.account.id, true]);
        if (result?.ok) {
          toast(`已停止其他账号，仅挂机「${dialog.account.name}」`);
        }
      } else if (kind === "batchRemove") {
        const ids = (dialog.rooms || []).map(r => r.room || r);
        const accountId = dialog.accountId || viewId;
        result = await invoke("remove_members", [ids, accountId]);
        if (result?.ok) {
          const undoToken = result.undo_token;
          setDialog(null);
          setBatchResetSignal(n => n + 1);
          await refresh();
          toast(`已从「${dialog.accountName || "当前账号"}」移除 ${result.count ?? ids.length} 位主播`, "info", undoToken ? {
            label: "撤销",
            run: async () => {
              const u = await invoke("undo_remove_members", [undoToken, accountId]);
              if (u?.ok !== false) await refresh();
            }
          } : null, undoToken ? 120000 : 4800);
          return;
        }
      }
      if (result?.ok && kind === "safety" && safetyReturnRef.current) {
        const ret = safetyReturnRef.current;
        safetyReturnRef.current = null;
        setDialog({
          type: "roomPreview",
          ...ret
        });
        await refresh();
      } else if (result?.ok) {
        if (kind === "remove" && result?.undo_token) {
          const undoToken = result.undo_token;
          const accountId = dialog.accountId || viewId;
          toast(`已移除 ${dialog.room?.name || "主播"}`, "info", {
            label: "撤销",
            run: async () => {
              await invoke("undo_remove_members", [undoToken, accountId]);
              await refresh();
            }
          }, 120000);
        }
        setDialog(null);
        if (kind !== "quit") await refresh();
      }
    } finally {
      if (alive.current) setDialogBusy(false);
    }
  };
  const recover = () => {
    const route = viewed.recovery || {};
    if (route.action === "login") openQr(viewId);else if (route.action === "resume_global") control("set_global_paused", [false], "已恢复全部挂机");else if (route.action === "resume") control("set_account_paused", [viewId, false]);else if (route.action === "switch_prompt") setPage("account");else if (route.action === "switch") setPage("monitor");else if (route.action === "safety") {
      if (["auth", "credentials"].includes(viewed.safety?.kind)) openQr(viewId);else openSafety(viewedAccountObj);
    } else if (route.action === "room") {
      setPage("monitor");
      select(route.room);
    } else if (route.action === "logs") invoke("open_logs", [viewId]);else if (viewId !== activeId) refresh();else control(route.action === "refresh" ? "refresh" : "check_now");
  };
  handlers.current = {
    openQr,
    openAdd,
    openMedals,
    openDiagnostics,
    refresh
  };
  const toggleViewedPause = async () => {
    if (snap.global_paused || viewed.global_paused) {
      control("set_global_paused", [false], "已恢复全部挂机");
      return;
    }
    const result = await invoke("set_account_paused", [viewId, !viewed.paused]);
    if (result?.ok !== false) {
      await refresh();
      toast(viewed.paused ? "已恢复本账号自动任务" : "已暂停本账号自动任务");
    }
  };
  const requestAutoCoin = async changes => {
    const generation = ++dialogGeneration.current;
    await flushSettingsBatch();
    const result = await invoke("preview_auto_coin", [changes, viewId]);
    if (result?.ok && generation === dialogGeneration.current) setDialog({
      type: "autoCoin",
      preview: result,
      changes,
      accountId: viewId
    });
  };
  const confirmAutoCoin = async () => {
    if (dialogBusy || dialog?.type !== "autoCoin") return;
    setDialogBusy(true);
    try {
      const {
        preview,
        changes,
        accountId
      } = dialog;
      const result = await call("save_settings", changes, accountId, preview.token);
      if (result?.ok) {
        setDialog(null);
        toast("自动投币授权已保存");
        await refresh();
      } else if (result?.needs_authorization) {
        setDialog(null);
        toast(result.error || "授权已失效，请重新选择额度并确认预览", "warn");
        await refresh();
      } else toast(result?.error || "授权未保存", "warn");
    } catch {
      toast("授权请求失败，请检查后台状态后重试", "error");
    } finally {
      if (alive.current) setDialogBusy(false);
    }
  };
  const handleGrowthSelection = useCallback(sel => {
    setGrowthSelection(cur => cur?.day === (sel?.day ?? null) && cur?.room === (sel?.room ?? null) ? cur : {
      day: sel?.day ?? null,
      room: sel?.room ?? null
    });
  }, []);
  const openSafetyFromPreview = (accId, roomId, taskType = "all") => {
    const target = accounts.find(item => item.id === accId) || viewedAccountObj;
    safetyReturnRef.current = {
      roomId,
      taskType,
      accountId: accId
    };
    setSafetyProbe({
      loading: false,
      result: null
    });
    setDialog({
      type: "safety",
      account: target,
      returnFromPreview: true
    });
  };
  const planAccountForDialog = dialog?.accountId ? accounts.find(a => a.id === dialog.accountId) : viewedAccountObj;
  const accountNameForId = id => accounts.find(a => a.id === id)?.name || viewedAccountObj?.name || "";
  const select = useCallback(id => setRoomSelection({
    accountId: viewId,
    room: id
  }), [viewId]);
  const remove = room => {
    setMenu(null);
    setDialog({
      type: "remove",
      room,
      accountId: viewId,
      accountName: viewedAccountObj?.name || account.name
    });
  };
  const batchRemove = roomList => {
    setMenu(null);
    setDialog({
      type: "batchRemove",
      rooms: roomList,
      accountId: viewId,
      accountName: viewedAccountObj?.name || account.name
    });
  };
  const onContextMenu = useCallback((event, id, mode = "context") => {
    event.preventDefault?.();
    const fromKeyboard = mode === "overflow" ? event.detail === 0 : event.clientX === 0 && event.clientY === 0;
    if (mode === "overflow") {
      setMenu(current => current?.mode === "overflow" && current?.room === id ? null : (() => {
        const rect = event.currentTarget?.getBoundingClientRect?.();
        const anchorRect = rect ? {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom
        } : null;
        return {
          room: id,
          x: rect ? rect.right : event.clientX ?? 8,
          y: rect ? rect.bottom + 6 : event.clientY ?? 8,
          anchorRect,
          mode,
          fromKeyboard
        };
      })());
      return;
    }
    select(id);
    setMenu({
      room: id,
      x: event.clientX,
      y: event.clientY,
      anchorRect: null,
      mode: "context",
      fromKeyboard
    });
  }, [select]);
  const switchMasterAndCheck = async () => {
    if (!viewId || controlBusy || closing) return;
    setControlBusy(true);
    try {
      const switched = await invoke("switch_account", [viewId, false]);
      if (switched?.ok) {
        await invoke("check_now");
      }
      await refresh();
    } finally {
      if (alive.current) setControlBusy(false);
    }
  };
  const resolveCloseChoice = async (action, remember) => {
    setClosePrompt(null);
    try {
      const result = await call("resolve_close_choice", action, Boolean(remember));
      if (result?.ok === false) toast(result.error || "操作未完成，请稍后重试", "warn");
    } catch {
      toast("无法保存关闭选项，请重试", "error");
    }
  };
  const dialogCopy = {
    remove: {
      title: "移除主播？",
      desc: `将从监控列表中移除「${dialog?.room?.name || ""}」，后续可随时重新添加。`,
      confirmLabel: "移除主播",
      danger: true
    },
    batchRemove: {
      title: `批量移除 ${dialog?.rooms?.length || 0} 位主播？`,
      desc: `将从账号「${dialog?.accountName || ""}」的监控列表中移除以下主播，移除后 2 分钟内可撤销。`,
      confirmLabel: "确认批量移除",
      danger: true
    },
    switchExclusive: {
      title: `仅挂机「${dialog?.account?.name || ""}」？`,
      desc: "此操作会改变后台运行账号，与单纯切换查看不同。",
      confirmLabel: "停止其他号并仅挂此号"
    },
    logout: {
      title: "退出当前账号？",
      desc: "退出后将停止挂机并清除登录凭证，监控列表与记录仍会保留。",
      confirmLabel: "退出登录",
      danger: true
    },
    quit: {
      title: "退出 ビリ推し？",
      desc: "将停止所有任务并退出程序。如需后台挂机，直接关闭窗口即可。",
      confirmLabel: "退出应用",
      danger: true
    },
    removeAccount: {
      title: "移除这个账号？",
      desc: "将从列表中移除此账号并清除凭证，监控列表与记录仍会保留。",
      confirmLabel: "移除账号",
      danger: true
    }
  };
  const nativeModal = dialog === "diagnostic" || dialog?.type === "safety";
  const modalOpen = Boolean(qr || closePrompt || dialog && !nativeModal);
  const closeBehavior = snap.close_behavior || snap.settings?.close_behavior || "ask";
  const activeAccountObj = viewedAccountObj || accounts.find(item => item.id === activeId) || null;
  const modalAvatar = dialog?.account?.id ? dialog.account.id === viewId ? accountAvatar || accountAvatars[dialog.account.id] : accountAvatars[dialog.account.id] : "";
  const safetyAccount = dialog?.type === "safety" ? dialog.account?.id && accounts.find(item => item.id === dialog.account.id) || dialog.account || activeAccountObj || null : null;
  const isSafetyActive = Boolean(!safetyAccount || activeId && safetyAccount.id === activeId);
  const safetyHold = isSafetyActive ? snap.safety : safetyAccount?.safety?.blocked ? safetyAccount.safety : {
    blocked: true,
    kind: "review",
    reason: "该账号处于保护暂停状态"
  };
  const viewedBlocked = Boolean(viewedAccountObj?.status === "blocked" || account.safety?.blocked);
  return /*#__PURE__*/React.createElement("div", {
    className: `app ${collapsed ? "side-collapsed" : ""}`
  }, /*#__PURE__*/React.createElement(Sidebar, {
    page: page,
    onPage: setPage,
    account: account,
    activeAccount: viewedAccountObj,
    accountsCount: accounts.length,
    runningCount: liveWatchAccountsCount,
    avatar: accountAvatar || accountAvatars[viewId],
    onQuit: () => setDialog({
      type: "quit"
    }),
    brandHidden: true,
    collapsed: collapsed,
    inert: modalOpen
  }), /*#__PURE__*/React.createElement("main", {
    className: "main",
    "aria-busy": !connected,
    inert: modalOpen ? "" : undefined
  }, /*#__PURE__*/React.createElement("header", {
    className: "chrome pywebview-drag-region"
  }, /*#__PURE__*/React.createElement(SidebarToggle, {
    collapsed: collapsed,
    onToggle: toggleSidebar
  }), /*#__PURE__*/React.createElement("div", {
    className: "chrome-brand"
  }, /*#__PURE__*/React.createElement("span", {
    className: "logo"
  }, /*#__PURE__*/React.createElement(Pulse, {
    size: 22
  })), /*#__PURE__*/React.createElement("span", {
    className: "chrome-name"
  }, "\u30D3\u30EA\u63A8\u3057")), /*#__PURE__*/React.createElement("span", {
    className: "chrome-divider",
    "aria-hidden": "true"
  }), /*#__PURE__*/React.createElement("h1", {
    className: "chrome-title",
    tabIndex: -1,
    ref: titleRef
  }, pageTitles[page]), /*#__PURE__*/React.createElement("span", {
    className: "spacer"
  }), /*#__PURE__*/React.createElement("div", {
    className: "chrome-actions"
  }, snap.update?.status === "ready" && snap.update?.can_self_update && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary update-ready-btn",
    disabled: updateBusy || closing,
    title: snap.update.waiting_reason || `重启以更新至 v${snap.update.ready_version}`,
    onClick: applyUpdate
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "download",
    size: 12
  }), "\u91CD\u542F\u66F4\u65B0 v", snap.update.ready_version), page === "monitor" && /*#__PURE__*/React.createElement(window.OverviewActions, {
    paused: viewed.paused,
    globalPaused: Boolean(snap.global_paused),
    hideGlobalResume: viewed.recovery?.action === "resume_global",
    signedIn: account.signed_in,
    multiAccount: accounts.length > 0,
    viewedRunning: viewedRunning,
    onTogglePause: toggleViewedPause,
    canDirectControl: viewId === activeId,
    onStopWatch: () => setAccountRunning(viewId, false),
    onSwitchAndCheck: switchMasterAndCheck,
    onCheck: () => control("check_now"),
    checking: viewed.checking,
    controlBusy: controlBusy,
    closing: closing
  })), /*#__PURE__*/React.createElement(WindowButtons, {
    closeBehavior: closeBehavior
  })), (page === "monitor" && accounts.length > 0 || (page === "daily" || page === "growth") && accounts.length > 1 || page === "automation" && settingsTab === "account" && accounts.length > 1) && /*#__PURE__*/React.createElement("div", {
    className: "account-tabs-shell"
  }, /*#__PURE__*/React.createElement("div", {
    className: "account-tabs-main"
  }, /*#__PURE__*/React.createElement(window.AccountTabs, {
    accounts: accounts,
    viewId: viewId,
    activeId: activeId,
    avatars: accountAvatars,
    onSelect: selectAccountTab,
    onAdd: () => openQr("")
  })), viewId && /*#__PURE__*/React.createElement("div", {
    className: "account-tabs-side"
  }, /*#__PURE__*/React.createElement("span", {
    className: "account-tabs-plan-hint"
  }, viewedAccountObj?.plan?.mode_label || "", viewedAccountObj?.paused ? " · 已暂停" : ""), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn ghost sm plan-entry-btn",
    onClick: () => setDialog({
      type: "plan",
      accountId: viewId
    }),
    title: `管理「${viewedAccountObj?.name || "当前账号"}」的后台运行计划`
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "sliders",
    size: 12
  }), "\u8D26\u53F7\u8BA1\u5212"))), /*#__PURE__*/React.createElement("div", {
    className: "page",
    id: "monitor-body"
  }, page === "monitor" && /*#__PURE__*/React.createElement(window.Overview, {
    key: viewId,
    rooms: rooms,
    selectedId: selectedId,
    onSelect: select,
    paused: viewed.paused,
    globalPaused: Boolean(snap.global_paused),
    viewedRunning: viewedRunning,
    multiAccount: accounts.length > 0,
    autoWatch: viewedSettings.auto_watch !== false,
    onEnableAutoWatch: () => setDialog({
      type: "plan",
      accountId: viewId
    }),
    accountName: viewedAccountObj?.name || account.name || "",
    blocked: viewedBlocked,
    onStartWatch: () => setAccountRunning(viewId, true),
    onOpenLogin: () => openQr(viewId),
    onOpenSafety: () => openSafety(viewedAccountObj),
    onAction: roomAction,
    onOpen: id => invoke("open_room", [id]),
    onAddMember: openAdd,
    onSyncMedals: openMedals,
    onRemove: remove,
    onContextMenu: onContextMenu,
    menuRoom: menu?.room,
    menuMode: menu?.mode,
    busyRoom: busyRoom,
    controlBusy: controlBusy,
    error: viewed.error || snap.ui_error,
    recovery: viewed.recovery,
    onRecovery: recover,
    interval: viewedSettings.check_minutes || 5,
    lastCheck: viewed.last_check,
    checking: viewed.checking || awaitingSnapshot,
    images: images,
    signedIn: account.signed_in,
    closing: closing,
    bridgeConnected: connected,
    onBatchRemove: batchRemove,
    onClearRoomBlock: clearRoomBlock,
    plan: viewed.plan || viewedAccountObj?.plan || null,
    canDirectControl: viewId === activeId,
    safetyHold: viewed.safety || viewed.accountInfo?.safety || {},
    batchResetSignal: batchResetSignal,
    onSetRoomScope: setRoomScope,
    onOpenPlan: () => setDialog({
      type: "plan",
      accountId: viewId
    }),
    onOpenActivity: f => openActivity(f),
    onCheckOnly: checkOnlyRoom,
    scopeBusy: scopeBusy,
    onDismissTaskError: room => dismissRoomNotice("dismiss_task_error", room),
    onDismissWatchWarning: room => dismissRoomNotice("dismiss_watch_warning", room)
  }), page === "daily" && /*#__PURE__*/React.createElement(window.DailyPage, {
    daily: viewed.daily,
    dailyRunning: Boolean(viewed.daily_running),
    today: viewed.today,
    settings: viewedSettings,
    account: account,
    profile: viewed.profile,
    busy: dailyBusy || closing,
    onPreviewDaily: openDailyPreview,
    onOpenCoin: () => setDialog({
      type: "coin",
      accountId: viewId
    }),
    dailyPlan: viewed.daily_plan || null,
    onRefresh: refreshDaily,
    onOpenLogin: () => openQr(viewId),
    onOpenSafety: () => openSafety(viewedAccountObj),
    onOpenSettings: () => {
      setSettingsTab("account");
      setPage("automation");
    }
  }), page === "growth" && /*#__PURE__*/React.createElement(window.GrowthPage, {
    viewId: viewId,
    images: images,
    onNeedAvatar: fetchAvatar,
    onOpenAccount: () => setPage("account"),
    onOpenMonitor: () => setPage("monitor"),
    onSummary: roomId => setDialog({
      type: "support",
      accountId: viewId,
      roomId
    }),
    onOpenActivity: f => openActivity(f),
    selection: growthSelection,
    onSelectionChange: handleGrowthSelection
  }), page === "activity" && /*#__PURE__*/React.createElement(window.ActivityPanel, {
    accounts: accounts,
    viewId: viewId,
    initialFilters: activityFilters,
    onOpenRoom: (roomId, accId) => jumpToRoom(roomId, accId)
  }), page === "automation" && /*#__PURE__*/React.createElement(window.SettingsPage, {
    settings: viewedSettings,
    onSetting: setSetting,
    onSettingsBatch: setSettingsBatch,
    pendingSettings: pendingSettings,
    theme: theme,
    onTheme: chooseTheme,
    dayTheme: dayTheme,
    onDayTheme: chooseDayTheme,
    tab: settingsTab,
    onTab: setSettingsTab,
    scope: viewedAccountObj,
    scopeAvatar: accountAvatar || accountAvatars[viewId],
    onSetRunning: setAccountRunning,
    onOpenLogin: openQr,
    onOpenSafety: openSafety,
    onLogs: () => invoke("open_logs", [viewId]),
    onHostLogs: () => invoke("open_logs", [""]),
    onDiagnostics: openDiagnostics,
    version: snap.version,
    update: snap.update,
    onCheckUpdate: checkUpdate,
    onApplyUpdate: applyUpdate,
    updateBusy: updateBusy || closing,
    mobileSync: snap.mobile_sync,
    onSaveMobileSync: saveMobileSync,
    onSyncMobileNow: syncMobileNow,
    mobileSyncBusy: mobileSyncBusy || closing,
    accounts: accounts,
    onOpenPlan: id => setDialog({
      type: "plan",
      accountId: id || viewId
    }),
    onOpenOnboarding: id => openOnboarding(id || viewId),
    onOpenActivityFilters: f => openActivity(f),
    onOpenRoomFromActivity: (roomId, accId) => jumpToRoom(roomId, accId),
    onRequestAutoCoin: requestAutoCoin,
    activityFilters: activityFilters,
    busy: closing || controlBusy
  }), page === "account" && /*#__PURE__*/React.createElement(window.AccountPage, {
    accounts: accounts,
    activeId: activeId,
    viewId: viewId,
    maxConcurrent: maxConcurrent,
    account: account,
    avatar: accountAvatar,
    avatars: accountAvatars,
    onScan: openQr,
    onView: async id => {
      if (id === viewId || (await selectAccountTab(id))) setPage("monitor");
    },
    onOpenPlan: id => setDialog({
      type: "plan",
      accountId: id
    }),
    onSetRunning: setAccountRunning,
    onSwitchExclusive: requestExclusive,
    onLogout: id => setDialog({
      type: "logout",
      account: accounts.find(item => item.id === id)
    }),
    onRemove: id => setDialog({
      type: "removeAccount",
      account: accounts.find(item => item.id === id)
    }),
    onProtection: id => openSafety(accounts.find(item => item.id === id)),
    onResumeSafety: () => openSafety(viewedAccountObj),
    onCheckSafety: autoResume => checkSafety(autoResume, viewId),
    safetyProbe: safetyProbe,
    onCheck: viewId === activeId ? () => control("check_now") : null,
    busy: closing,
    version: snap.version
  }))), /*#__PURE__*/React.createElement("div", {
    className: "toasts",
    "aria-live": "polite"
  }, toasts.map(item => /*#__PURE__*/React.createElement("div", {
    key: item.id,
    className: `toast ${item.tone}`
  }, /*#__PURE__*/React.createElement(Icon, {
    name: item.tone === "info" ? "check" : "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, item.text), item.action && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "toast-action-btn",
    onClick: () => {
      setToasts(items => items.filter(entry => entry.id !== item.id));
      item.action.run();
    }
  }, item.action.label)))), qr && /*#__PURE__*/React.createElement(window.QrModal, {
    qr: qr,
    targetAccountName: accountNameForId(qr.account_id || ""),
    onOpenSafety: id => {
      closeQr();
      openSafety(accounts.find(item => item.id === id) || viewedAccountObj);
    },
    onClose: closeQr,
    onRetry: () => openQr(qr.account_id || "")
  }), closePrompt && /*#__PURE__*/React.createElement(ClosePromptModal, {
    runningCount: closePrompt.runningCount || runningAccountsCount,
    trayAvailable: closePrompt.trayAvailable !== false,
    onChoose: resolveCloseChoice,
    onClose: () => setClosePrompt(null)
  }), dialog === "add" && /*#__PURE__*/React.createElement(window.AddMemberModal, {
    query: query,
    onQuery: onQuery,
    result: searchResult,
    loading: searching,
    adding: dialogBusy,
    onSearch: search,
    onAdd: add,
    onClose: closeDialog,
    onSyncMedals: openMedals,
    targetAccountName: accountNameForId(memberTargetId || viewId)
  }), dialog?.type === "plan" && planAccountForDialog && /*#__PURE__*/React.createElement(window.AccountPlanModal, {
    account: planAccountForDialog,
    onClose: closeDialog,
    onRefresh: refresh,
    toast: toast,
    onOpenOnboarding: (id, preset) => openOnboarding(id || dialog.accountId, preset)
  }), dialog?.type === "support" && dialog.accountId === viewId && /*#__PURE__*/React.createElement(window.SupportSummaryModal, {
    accountId: dialog.accountId,
    roomId: dialog.roomId,
    today: viewed.today,
    onClose: closeDialog,
    onRoom: room => {
      closeDialog();
      jumpToRoom(room, dialog.accountId);
    },
    onActivity: day => {
      closeDialog();
      openActivity({
        day,
        room: dialog.roomId,
        accountId: dialog.accountId
      });
    }
  }), dialog?.type === "watchCheck" && dialog.accountId === viewId && /*#__PURE__*/React.createElement(window.WatchCheckModal, {
    room: rooms.find(item => item.room === dialog.roomId && item.uid === dialog.uid),
    accountName: accountNameForId(dialog.accountId) || account.name,
    onClose: closeDialog,
    onActivity: () => {
      closeDialog();
      openActivity({
        room: dialog.roomId,
        accountId: dialog.accountId
      });
    }
  }), dialog?.type === "roomPreview" && /*#__PURE__*/React.createElement(window.RoomTaskPreviewModal, {
    roomId: dialog.roomId,
    taskType: dialog.taskType,
    accountId: dialog.accountId,
    accountName: accountNameForId(dialog.accountId),
    onClose: closeDialog,
    onRefresh: refresh,
    toast: toast,
    onOpenSafety: (accId, roomId) => openSafetyFromPreview(accId, roomId, dialog.taskType)
  }), dialog?.type === "dailyPreview" && /*#__PURE__*/React.createElement(window.DailyPreviewModal, {
    onlyTask: dialog.onlyTask,
    accountId: dialog.accountId,
    accountName: accountNameForId(dialog.accountId),
    onClose: closeDialog,
    onRefresh: refresh,
    toast: toast,
    onOpenCoin: () => setDialog({
      type: "coin",
      accountId: dialog.accountId
    })
  }), dialog?.type === "coin" && /*#__PURE__*/React.createElement(window.CoinPreviewModal, {
    accountId: dialog.accountId,
    accountName: accountNameForId(dialog.accountId),
    onClose: closeDialog,
    onRefresh: refresh,
    toast: toast
  }), dialog?.type === "autoCoin" && /*#__PURE__*/React.createElement(window.AutoCoinAuthModal, {
    preview: dialog.preview,
    onClose: closeDialog,
    onConfirm: confirmAutoCoin,
    busy: dialogBusy
  }), dialog?.type === "onboarding" && /*#__PURE__*/React.createElement(window.OnboardingModal, {
    key: dialog.accountId,
    accountId: dialog.accountId,
    accountName: accountNameForId(dialog.accountId),
    initialMode: dialog.initial?.mode || dialog.state?.mode || "notify",
    initialDaily: dialog.initial?.auto_daily_exp ?? dialog.state?.auto_daily_exp ?? false,
    initialMembers: dialog.state?.members || [],
    onClose: closeDialog,
    onRefresh: refresh,
    toast: toast
  }), dialog === "medals" && /*#__PURE__*/React.createElement(window.MedalsModal, {
    accountName: accountNameForId(memberTargetId),
    data: medals.data,
    loading: medals.loading,
    error: medals.error,
    selected: medalSelection,
    onSetSelection: setMedalSelection,
    onToggle: uid => setMedalSelection(current => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid);else next.add(uid);
      return next;
    }),
    onImport: importMedals,
    importing: dialogBusy,
    onClose: closeDialog,
    onRetry: openMedals
  }), dialog === "diagnostic" && /*#__PURE__*/React.createElement(window.DiagnosticModal, {
    preview: diagPreview,
    loading: diagLoading,
    anonymize: diagAnonymize,
    includeState: diagIncludeState,
    onChangeAnonymize: changeDiagAnonymize,
    onChangeIncludeState: checked => {
      setDiagIncludeState(checked);
      setDiagExported(null);
    },
    exporting: diagExporting,
    exported: diagExported,
    statusText: diagStatus,
    onExport: exportDiagnostic,
    onCopySummary: copyDiagnosticSummary,
    onOpenExports: () => invoke("open_exports"),
    onClose: () => {
      if (!diagExporting) {
        dialogGeneration.current += 1;
        setDialog(null);
      }
    }
  }), dialog?.type === "safety" && /*#__PURE__*/React.createElement(window.SafetyModal, {
    hold: safetyHold,
    account: safetyAccount,
    isActive: isSafetyActive,
    probeState: safetyProbe,
    busy: dialogBusy,
    onCheck: autoResume => checkSafety(autoResume, safetyAccount?.id),
    onResume: confirmAction,
    onOpenLink: openSafetyLink,
    onScan: openQr,
    onClose: closeDialog
  }), dialog?.type && dialogCopy[dialog.type] && /*#__PURE__*/React.createElement(window.ConfirmModal, _extends({}, dialogCopy[dialog.type], {
    body: dialog.type === "batchRemove" || dialog.type === "remove" ? /*#__PURE__*/React.createElement("div", {
      className: "workflow-remove-list"
    }, /*#__PURE__*/React.createElement("div", {
      className: "workflow-remove-account"
    }, "\u76EE\u6807\u8D26\u53F7\uFF1A", /*#__PURE__*/React.createElement("b", null, dialog.accountName), " \xB7 \u5171 ", dialog.type === "remove" ? 1 : dialog.rooms.length, " \u4F4D"), (dialog.type === "remove" ? [dialog.room] : dialog.rooms || []).map(r => /*#__PURE__*/React.createElement("div", {
      className: "workflow-remove-item",
      key: r.room
    }, /*#__PURE__*/React.createElement("span", null, r.name), /*#__PURE__*/React.createElement("small", null, "\u623F\u95F4 ", r.room)))) : dialog.type === "switchExclusive" ? /*#__PURE__*/React.createElement("div", {
      className: "workflow-exclusive-body"
    }, /*#__PURE__*/React.createElement("div", {
      className: "workflow-remove-account"
    }, "\u4FDD\u7559\u8FD0\u884C\uFF1A", /*#__PURE__*/React.createElement("b", null, dialog.account?.name)), dialog.others?.length ? /*#__PURE__*/React.createElement("div", {
      className: "workflow-remove-list"
    }, /*#__PURE__*/React.createElement("div", {
      className: "workflow-exclusive-stop-head"
    }, "\u4EE5\u4E0B\u6B63\u5728\u8FD0\u884C\u7684\u8D26\u53F7\u5C06\u505C\u6B62\u6302\u673A\uFF1A"), dialog.others.map(item => /*#__PURE__*/React.createElement("div", {
      className: "workflow-remove-item",
      key: item.id
    }, /*#__PURE__*/React.createElement("span", null, item.name), /*#__PURE__*/React.createElement("small", null, "\u5C06\u505C\u6B62")))) : /*#__PURE__*/React.createElement("p", null, "\u5F53\u524D\u6CA1\u6709\u5176\u4ED6\u6B63\u5728\u8FD0\u884C\u7684\u8D26\u53F7\uFF0C\u5C06\u5207\u4E3A\u4E3B\u63A7\u8D26\u53F7\u5E76\u542F\u52A8\u300C", dialog.account?.name, "\u300D\u3002")) : dialog.type === "logout" || dialog.type === "removeAccount" ? /*#__PURE__*/React.createElement("div", {
      className: "account-preview"
    }, /*#__PURE__*/React.createElement(window.AccountAvatar, {
      account: dialog.account,
      size: "lg",
      image: modalAvatar
    }), /*#__PURE__*/React.createElement("div", {
      className: "account-preview-main"
    }, /*#__PURE__*/React.createElement("strong", null, dialog.account?.name), /*#__PURE__*/React.createElement("span", null, "UID ", dialog.account?.uid, " \xB7 \u76D1\u63A7 ", dialog.account?.room_count, " \u4F4D\u4E3B\u64AD"))) : null,
    onConfirm: confirmAction,
    onClose: closeDialog,
    busy: dialogBusy
  })), menu && /*#__PURE__*/React.createElement(window.RoomMenu, {
    canDirectControl: viewId === activeId,
    key: `${menu.room}-${menu.mode}-${menu.x}-${menu.y}`,
    menu: menu,
    room: rooms.find(room => room.room === menu.room),
    onClose: () => setMenu(null),
    onOpen: id => invoke("open_room", [id]),
    onAction: roomAction,
    onRemove: remove
  }));
}
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      error: null,
      retryKey: 0
    };
  }
  static getDerivedStateFromError(error) {
    return {
      error
    };
  }
  componentDidCatch(error) {
    try {
      const msg = String(error && error.message || error || "render-error").slice(0, 400);
      call("report_client_error", [`ErrorBoundary: ${msg}`]).catch(() => {});
    } catch {}
  }
  render() {
    if (this.state.error) {
      return /*#__PURE__*/React.createElement("div", {
        style: {
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "var(--paper)",
          color: "var(--ink)"
        }
      }, /*#__PURE__*/React.createElement("div", {
        style: {
          maxWidth: 420,
          textAlign: "center"
        }
      }, /*#__PURE__*/React.createElement("h2", {
        style: {
          margin: "0 0 8px",
          fontSize: 16,
          fontWeight: 600
        }
      }, "\u754C\u9762\u9047\u5230\u5F02\u5E38"), /*#__PURE__*/React.createElement("p", {
        style: {
          margin: "0 0 18px",
          fontSize: 13,
          color: "var(--ink-2)"
        }
      }, "\u540E\u53F0\u4EFB\u52A1\u4ECD\u5728\u8FD0\u884C\u3002\u53EF\u4EE5\u5C1D\u8BD5\u91CD\u65B0\u52A0\u8F7D\u754C\u9762\uFF0C\u6216\u6253\u5F00\u65E5\u5FD7\u76EE\u5F55\u67E5\u770B\u8BE6\u60C5\u3002"), /*#__PURE__*/React.createElement("div", {
        style: {
          display: "flex",
          gap: 8,
          justifyContent: "center"
        }
      }, /*#__PURE__*/React.createElement("button", {
        type: "button",
        className: "btn primary",
        onClick: () => this.setState(s => ({
          error: null,
          retryKey: s.retryKey + 1
        }))
      }, "\u91CD\u8BD5\u754C\u9762"), /*#__PURE__*/React.createElement("button", {
        type: "button",
        className: "btn",
        onClick: () => call("open_logs", [""]).catch(() => {})
      }, "\u6253\u5F00\u65E5\u5FD7\u76EE\u5F55"))));
    }
    return /*#__PURE__*/React.createElement(React.Fragment, {
      key: this.state.retryKey
    }, this.props.children);
  }
}
ReactDOM.createRoot(document.getElementById("root")).render(/*#__PURE__*/React.createElement(ErrorBoundary, null, /*#__PURE__*/React.createElement(App, null)));
})();
