/* BiliOshi JSX {"code_sha256":"8434727ac9b0ae517a50a9e71e6d66a8f4f0255de844b72c06d551142e655186","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"app.jsx","source_sha256":"08dee7ff87e35af2c3ace3448a69e01ac3d454be1a7979693bf5e01768e18d27"} */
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
  if (meta) meta.content = theme === "dark" ? "dark" : theme === "system" ? "light dark" : "light";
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
const pageTitles = {
  monitor: "直播总览",
  daily: "每日签到",
  growth: "成长记录",
  automation: "设置",
  account: "账号管理"
};
const DIALOG_PREVIEW_TYPES = new Set(["plan", "coinPreview", "dailyPreview", "roomPreview", "autoCoin"]);
const WindowButtons = () => {
  const [maximized, setMaximized] = useState(false);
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
    title: "\u5173\u95ED\u5230\u6258\u76D8",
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
function App() {
  const [page, setPage] = useState("monitor");
  const [settingsTab, setSettingsTab] = useState("account");
  const [theme, setTheme] = useState(() => normalizeThemeKey(document.documentElement.dataset.theme, THEME_KEYS, "system"));
  const [dayTheme, setDayTheme] = useState(() => normalizeThemeKey(document.documentElement.dataset.dayTheme, DAY_THEME_KEYS, "white"));
  const chooseTheme = useCallback(value => {
    if (!THEME_KEYS.includes(value)) return;
    setTheme(applyDocumentTheme(value));
    try {
      if (value === "system") window.localStorage.removeItem("bilioshi.theme");else window.localStorage.setItem("bilioshi.theme", value);
    } catch {}
  }, []);
  const chooseDayTheme = useCallback(value => {
    if (!DAY_THEME_KEYS.includes(value)) return;
    setDayTheme(applyDocumentDayTheme(value));
    try {
      if (value === "white") window.localStorage.removeItem("bilioshi.dayTheme");else window.localStorage.setItem("bilioshi.dayTheme", value);
    } catch {}
  }, []);
  useEffect(() => {
    const onStorage = event => {
      if (event.key === "bilioshi.theme") setTheme(applyDocumentTheme(event.newValue || "system"));else if (event.key === "bilioshi.dayTheme") setDayTheme(applyDocumentDayTheme(event.newValue || "white"));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const [snap, setSnap] = useState(EMPTY_SNAPSHOT);
  const [selectedId, setSelectedId] = useState(null);
  const [connected, setConnected] = useState(false);
  const [controlBusy, setControlBusy] = useState(false);
  const [dailyBusy, setDailyBusy] = useState(false);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [mobileSyncBusy, setMobileSyncBusy] = useState(false);
  const [busyRoom, setBusyRoom] = useState(null);
  const [pendingSettings, setPendingSettings] = useState(new Set());
  const [dialog, setDialog] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [batchResetSignal, setBatchResetSignal] = useState(0);
  const [safetyProbe, setSafetyProbe] = useState({
    loading: false,
    result: null
  });
  const [query, setQuery] = useState("");
  const [addTargetId, setAddTargetId] = useState("");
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
  const [onboarding, setOnboarding] = useState(null);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [activityFilters, setActivityFilters] = useState({});
  const [activityReturn, setActivityReturn] = useState(null);
  const [growthSelection, setGrowthSelection] = useState({
    room: null,
    day: null
  });
  const latest = useRef(EMPTY_SNAPSHOT);
  const titleRef = useRef(null);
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
  const selectionInitialized = useRef(false);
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
  const userSelected = useRef(null);
  const onboardingChecked = useRef(new Set());
  imagesRef.current = images;
  accountAvatarsRef.current = accountAvatars;
  const toast = useCallback((text, tone = "info", action = null, duration = 0) => {
    if (!text || !alive.current) return;
    const id = Date.now() + Math.random();
    setToasts(items => [...items.slice(-2), {
      id,
      text,
      tone,
      action
    }]);
    const ms = duration || (action ? 120000 : 5200);
    const timer = window.setTimeout(() => {
      toastTimers.current.delete(timer);
      if (alive.current) setToasts(items => items.filter(item => item.id !== id));
    }, ms);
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
      toast("无法更新状态，稍后重试", "error");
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
          setQr(current => !current || current.generation !== payload.generation ? current : {
            ...current,
            ...payload
          });
        } else if (event.type === "open_login") handlers.current.openQr?.();else if (event.type === "show_page" || event.type === "navigate") {
          if (["monitor", "daily", "growth", "automation", "account"].includes(payload.page)) setPage(payload.page);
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
  useEffect(() => {
    if (!selectionInitialized.current && rooms.length) {
      selectionInitialized.current = true;
      setSelectedId(rooms[0].room);
    } else if (selectedId !== null && !rooms.some(row => row.room === selectedId)) setSelectedId(null);
  }, [rooms, selectedId]);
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
      } else avatarRetry.current[scopeKey] = Date.now() + 60000;
    }).catch(() => {
      avatarPending.current.delete(scopeKey);
      avatarRetry.current[scopeKey] = Date.now() + 60000;
    });
  }, [viewId]);
  useEffect(() => {
    if (!connected || !viewed.accountInfo?.signed_in) return;
    for (const row of viewed.rows || []) fetchAvatar(row.uid);
  }, [viewed.rows, connected, fetchAvatar]);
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
  useEffect(() => {
    if (!connected || !account.signed_in) {
      setAccountAvatar("");
      return undefined;
    }
    setAccountAvatar(accountAvatarsRef.current[viewId] || "");
    let live = true;
    let retry = 0;
    const load = () => {
      call("account_avatar", viewId).then(result => {
        if (!live) return;
        if (result?.ok && result.data_uri) {
          setAccountAvatar(result.data_uri);
          if (viewId) setAccountAvatars(items => items[viewId] === result.data_uri ? items : {
            ...items,
            [viewId]: result.data_uri
          });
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
    if (!connected || !accounts.length) return undefined;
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
        } else avatarAccountRetry.current[item.id] = Date.now() + 60000;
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
        toast(result.error || result.message || "操作未完成，稍后重试", "warn");
        return result;
      }
      if (result?.warning) toast(result.warning, "warn");else if (result?.message || success) toast(result.message || success);
      return result || {
        ok: true
      };
    } catch {
      toast("无法完成操作，稍后重试", "error");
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
        const result = await call("save_settings", payload, targetAccount);
        for (const k of flushedKeys) {
          if (settingOverrideSeq.current[k] === flushedSeqs[k]) {
            delete settingOverrides.current[k];
            delete settingOverrideSeq.current[k];
          }
        }
        if (result?.ok === false) toast(result.error || "设置保存失败", "warn");else if (result?.warning) toast(result.warning, "warn");
        await refresh();
      } catch {
        toast("设置保存失败，请重试", "error");
      } finally {
        if (alive.current) {
          setPendingSettings(current => {
            const next = new Set(current);
            for (const k of flushedKeys) if (!settingOverrideSeq.current[k]) next.delete(k);
            return next;
          });
        }
      }
    });
    return settingsQueue.current;
  }, [viewId, toast]);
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
    settingsTimer.current = window.setTimeout(() => flushSettingsBatch(), 150);
  };
  const setSetting = (key, value) => {
    if (key === "do_coin" || key === "coin_target") {
      requestAutoCoin(key === "do_coin" ? value ? viewedSettings.coin_target || 1 : 0 : value);
      return;
    }
    setSettingsBatch({
      [key]: value
    });
  };
  const selectAccountTab = async accountId => {
    if (!accountId || accountId === viewId) return;
    const target = accounts.find(item => item.id === accountId);
    if (!target) return;
    if (Object.keys(settingsBatch.current).length > 0) await flushSettingsBatch();else {
      window.clearTimeout(settingsTimer.current);
      settingsTimer.current = 0;
    }
    settingOverrides.current = {};
    settingOverrideSeq.current = {};
    settingsTargetAccount.current = accountId;
    const result = await invoke("set_view_account", [accountId]);
    if (result?.ok) {
      setDialog(current => current && DIALOG_PREVIEW_TYPES.has(current.type) ? null : current);
      selectionInitialized.current = false;
      setSelectedId(null);
      await refresh();
    }
  };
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
      selectionInitialized.current = false;
      await refresh();
    }
  };
  const setAccountPaused = async (accountId, paused) => {
    const result = await invoke("set_account_paused", [accountId, Boolean(paused)], paused ? "本账号全部自动任务已暂停" : "已恢复本账号自动任务");
    if (result?.ok) await refresh();
    return result;
  };
  const switchAccountExclusive = async accountId => {
    const result = await invoke("switch_account", [accountId, true]);
    if (result?.ok) {
      selectionInitialized.current = false;
      setSelectedId(null);
      toast(`已切换为仅监控「${accounts.find(item => item.id === accountId)?.name || accountId}」的直播`);
      await refresh();
    }
    return result;
  };

  // --- Phase 1: explicit previews with single-use tickets ---
  const openRoomTaskPreview = async (roomId, taskType = "all") => {
    const accountId = viewId;
    try {
      const preview = await call("preview_room_tasks", roomId, taskType, accountId);
      if (!preview?.ok) {
        toast(preview?.error || "无法生成任务预览", "warn");
        if (preview?.error_kind === "safety" || preview?.error_kind === "auth") openSafety(viewedAccountObj);
        return;
      }
      setDialog({
        type: "roomPreview",
        preview,
        accountId
      });
    } catch {
      toast("无法连接预览服务，未执行任何操作", "error");
    }
  };
  const openDailyPreview = async (onlyTask = null) => {
    if (dailyBusy || closing) return;
    setDailyBusy(true);
    try {
      const preview = await call("preview_daily", onlyTask || null, viewId);
      if (!preview?.ok) {
        if (preview?.use_coin_preview) {
          openCoinPreview();
          return;
        }
        toast(preview?.error || "无法生成签到预览", "warn");
        if (preview?.error_kind === "safety") openSafety(viewedAccountObj);
        if (preview?.error_kind === "auth") openQr(viewId);
        return;
      }
      setDialog({
        type: "dailyPreview",
        preview,
        accountId: viewId
      });
    } catch {
      toast("无法连接签到预览服务，未执行任何操作", "error");
    } finally {
      setDailyBusy(false);
    }
  };
  const openCoinPreview = () => {
    setDialog({
      type: "coinPreview",
      accountId: viewId,
      accountName: viewedAccountObj?.name || account.name || "当前账号"
    });
  };
  const confirmRoomPreview = async (token, options) => {
    if (dialogBusy) return;
    const accountId = dialog?.accountId || viewId;
    setDialogBusy(true);
    try {
      const result = await call("confirm_room_tasks", token, options, accountId);
      toast(result.message || result.error || (result.ok ? "操作已完成" : "操作未确认"), result.ok ? "info" : "warn");
      if (result.ok || result.needs_preview || result.needs_authorization) {
        setDialog(null);
        await refresh();
      }
    } catch {
      toast("执行请求异常，请先刷新核对结果，勿重复提交", "error");
    } finally {
      setDialogBusy(false);
    }
  };
  const confirmDailyPreview = async token => {
    if (dialogBusy) return;
    const accountId = dialog?.accountId || viewId;
    setDialogBusy(true);
    try {
      const result = await call("confirm_daily_preview", token, accountId);
      toast(result.message || result.error || (result.ok ? "签到已完成" : "签到未完成"), result.ok ? "info" : "warn");
      if (result.ok || result.needs_preview) {
        setDialog(null);
        await refresh();
      }
    } catch {
      toast("签到请求异常，请刷新核对进度，勿重复提交", "error");
    } finally {
      setDialogBusy(false);
    }
  };
  const checkRoomOnly = async roomId => {
    if (dialog?.type === "roomPreview") {
      try {
        const fresh = await call("preview_room_tasks", roomId, "all", viewId);
        if (fresh?.ok) setDialog(current => current?.type === "roomPreview" ? {
          ...current,
          preview: fresh
        } : current);
      } catch {}
    }
    if (viewedRunning) await control("check_now", [], "已请求只读核对，未发送任何互动");else {
      await refresh();
      toast("当前未运行直播监控，已重新读取本地记录，未执行互动");
    }
  };
  const requestAutoCoin = async (count, extraChanges = null) => {
    const target = Math.max(0, Math.min(5, Number(count) || 0));
    const currentMax = viewedSettings.do_coin ? Number(viewedSettings.coin_target || 0) : 0;
    const changes = extraChanges || (target <= 0 ? {
      do_coin: false
    } : {
      do_coin: true,
      coin_target: target
    });
    if (target <= currentMax) {
      setSettingsBatch(changes);
      return;
    }
    const accountId = viewId;
    try {
      const preview = await call("preview_auto_coin", changes, accountId);
      if (!preview?.ok) {
        toast(preview?.error || "无法生成自动投币预览", "warn");
        return;
      }
      setDialog({
        type: "autoCoin",
        preview,
        changes,
        accountId
      });
    } catch {
      toast("无法连接授权预览服务", "error");
    }
  };
  const confirmAutoCoin = async () => {
    if (dialogBusy || dialog?.type !== "autoCoin") return;
    const {
      preview,
      changes,
      accountId
    } = dialog;
    setDialogBusy(true);
    try {
      const result = await call("save_settings", changes, accountId, preview.token);
      if (!result?.ok) {
        toast(result.error || "授权未生效", "warn");
        if (result.needs_authorization) setDialog(null);
      } else {
        toast("自动投币授权已保存");
        setDialog(null);
        await refresh();
      }
    } catch {
      toast("自动投币设置保存失败", "error");
    } finally {
      setDialogBusy(false);
    }
  };
  const setRoomWatchMode = async (room, mode) => {
    const result = await invoke("set_member_watch_mode", [room, mode, viewId]);
    if (result?.ok) await refresh();
  };

  // --- Onboarding (Phase 2) ---
  const openOnboarding = async (targetId = viewId, auto = false, knownMembers = null) => {
    if (!targetId) return;
    let members = knownMembers;
    if (!members) {
      try {
        const state = await call("onboarding_state", targetId);
        members = state?.members || null;
      } catch {}
    }
    if (!members && targetId === viewId) members = (viewed.rows || []).map(row => ({
      name: row.name,
      uid: row.uid,
      room: row.room
    }));
    const targetAccount = accounts.find(item => item.id === targetId);
    let initialMode = (targetId === viewId ? viewed.plan?.mode : targetAccount?.plan?.mode) || "notify";
    let initialDaily = targetId === viewId ? viewedSettings.auto_daily_exp !== false : Boolean(targetAccount?.plan?.auto_daily_exp ?? targetAccount?.auto_daily_exp);
    try {
      const state = await call("onboarding_state", targetId);
      if (state?.ok) {
        if (state.mode) initialMode = state.mode;
        if (typeof state.auto_daily_exp === "boolean") initialDaily = state.auto_daily_exp;
      }
    } catch {}
    setOnboarding({
      accountId: targetId,
      accountName: targetAccount?.name || targetAccount?.account || "当前账号",
      initialMembers: members || [],
      initialMode,
      initialDaily,
      auto
    });
  };
  useEffect(() => {
    if (!connected || qr || dialog || onboarding || !viewId || !viewedAccountObj?.signed_in) return;
    if (onboardingChecked.current.has(viewId)) return;
    onboardingChecked.current.add(viewId);
    let live = true;
    call("onboarding_state", viewId).then(state => {
      if (!live || !alive.current || !state?.needed) return;
      openOnboarding(viewId, true, state.members || []);
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [connected, qr, dialog, onboarding, viewId, viewedAccountObj?.signed_in]);
  const cancelOnboarding = async () => {
    if (onboardingBusy || !onboarding) return;
    const id = onboarding.accountId;
    setOnboarding(null);
    try {
      await call("skip_onboarding", id);
    } catch {}
  };
  const completeOnboarding = async payload => {
    if (onboardingBusy || !onboarding) return;
    const {
      accountId
    } = onboarding;
    setOnboardingBusy(true);
    try {
      const result = await call("complete_onboarding", payload, accountId);
      if (!result?.ok) {
        toast(result.error || "首次配置未保存", "warn");
        return;
      }
      toast(result.message || "首次配置已完成");
      setOnboarding(null);
      if (accountId !== viewId) await call("set_view_account", accountId);
      selectionInitialized.current = false;
      setSelectedId(null);
      setPage("monitor");
      await refresh();
    } catch {
      toast("首次配置保存异常，请检查运行状态", "error");
    } finally {
      setOnboardingBusy(false);
    }
  };

  // --- Navigation and activity ---
  const openActivity = (filters = {}) => {
    const nextGrowth = {
      ...growthSelection
    };
    if (filters.room) nextGrowth.room = filters.room;
    if (filters.day) nextGrowth.day = filters.day;
    setGrowthSelection(nextGrowth);
    setActivityFilters({
      accountId: filters.accountId || (filters.room ? viewId : page === "growth" ? viewId : "all"),
      room: filters.room || "",
      day: filters.day || ""
    });
    setActivityReturn({
      page,
      settingsTab
    });
    setSettingsTab("activity");
    setPage("automation");
  };
  const selectGrowth = selection => setGrowthSelection(selection || {
    room: null,
    day: null
  });
  const openActivityRoom = async (room, accountId) => {
    setActivityReturn(null);
    if (accountId && accountId !== viewId) await selectAccountTab(accountId);
    setSelectedId(room);
    userSelected.current = room;
    setPage("monitor");
  };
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
    if (kind === "redo") {
      await openRoomTaskPreview(roomId, taskType);
      return;
    }
    if (roomPending.current.has(roomId) || closing) return;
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
  const closeQr = () => {
    qrOpen.current = false;
    qrRequest.current += 1;
    setQr(null);
    call("qr_cancel").catch(() => {});
  };
  const openQr = async (accountId = "") => {
    qrOpen.current = true;
    const request = ++qrRequest.current;
    setOnboarding(null);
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
      if (qrOpen.current && request === qrRequest.current) setQr({
        state: "error",
        account_id: accountId,
        message: "无法连接登录服务，稍后重试"
      });
    }
  };
  const closeDialog = () => {
    if (dialogBusy) return;
    dialogGeneration.current += 1;
    searchGeneration.current += 1;
    setDialog(null);
  };
  const openAdd = () => {
    dialogGeneration.current += 1;
    searchGeneration.current += 1;
    setAddTargetId(viewId);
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
      const result = await call("resolve_member", term, addTargetId || viewId);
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
      const result = await invoke("add_member", [payload, addTargetId || viewId]);
      if (result?.ok) {
        setDialog(null);
        toast(`已添加 ${result.member?.name || picked?.name || searchResult?.member?.name || ""}`);
        await refresh();
      } else setSearchResult(result);
    } finally {
      if (alive.current) setDialogBusy(false);
    }
  };
  const openMedals = async () => {
    const generation = ++dialogGeneration.current;
    const targetId = viewId;
    setAddTargetId(targetId);
    setMenu(null);
    setDialog("medals");
    setMedals({
      data: [],
      loading: true,
      error: ""
    });
    setMedalSelection(new Set());
    try {
      const result = await call("medals", targetId);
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
  const importMedals = async () => {
    if (dialogBusy) return;
    setDialogBusy(true);
    try {
      const result = await invoke("import_medals", [[...medalSelection], addTargetId || viewId]);
      if (result?.ok) {
        setDialog(null);
        toast(`已导入 ${result.count} 位主播`);
        await refresh();
      }
    } finally {
      if (alive.current) setDialogBusy(false);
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
      if (alive.current && generation === dialogGeneration.current) setDiagStatus("无法读取诊断预览，仍可直接尝试导出。");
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
        setDiagStatus("脱敏诊断包已生成，可打开文件夹或复制摘要反馈给开发者。");
      } else setDiagStatus(result?.error || "导出诊断包失败，请查看日志目录。");
    } finally {
      if (alive.current) setDiagExporting(false);
    }
  };
  const copyDiagnosticSummary = async () => {
    const text = diagExported?.summary_markdown || diagPreview?.summary_markdown;
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);else {
        const box = Object.assign(document.createElement("textarea"), {
          value: text,
          style: "position:fixed;opacity:0"
        });
        document.body.appendChild(box);
        box.select();
        document.execCommand("copy");
        document.body.removeChild(box);
      }
      setDiagStatus("已复制 Markdown 问题摘要，可直接粘贴到反馈中。");
      toast("问题摘要已复制到剪贴板");
    } catch {
      setDiagStatus("剪贴板复制受限，请直接打开诊断包内的 summary.md。");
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
        setDialog(null);
        toast(result?.summary || "账号状态检测通过，保护暂停已解除");
        await refresh();
      } else if (result?.hold?.kind === "auth") {
        toast(result?.summary || "登录凭证已失效，请重新扫码登录", "error");
        await refresh();
      } else if (result && result.passed === false) {
        toast(result.summary || "账号状态检测未通过", "error");
        await refresh();
      }
    } catch {
      if (alive.current) setSafetyProbe(prev => ({
        ...prev,
        loading: false
      }));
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
  const recover = async () => {
    const route = snap.recovery || {};
    if (route.action === "login") openQr(activeId);else if (route.action === "resume_global") control("set_global_paused", [false], "已恢复全部任务");else if (route.action === "resume") control("toggle_pause");else if (route.action === "switch_prompt") setPage("account");else if (route.action === "switch") setPage("monitor");else if (route.action === "safety") openSafety(viewedAccountObj);else if (route.action === "room") {
      setPage("monitor");
      setSelectedId(route.room);
    } else if (route.action === "logs") invoke("open_logs", [viewId]);else if (route.action === "refresh") control("refresh");else control("check_now");
  };
  handlers.current = {
    openQr,
    openAdd,
    openMedals,
    openDiagnostics,
    refresh
  };
  const select = useCallback(id => {
    userSelected.current = id;
    setSelectedId(id);
  }, []);
  const remove = room => {
    setMenu(null);
    setDialog({
      type: "remove",
      room,
      accountId: viewId
    });
  };
  const batchRemove = roomList => {
    setMenu(null);
    setDialog({
      type: "batchRemove",
      rooms: roomList,
      accountId: viewId,
      accountName: viewedAccountObj?.name || account.name || "当前账号"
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
  const confirmAction = async () => {
    if (dialogBusy) return;
    const kind = dialog?.type;
    setDialogBusy(true);
    try {
      let result;
      if (kind === "remove") result = await invoke("remove_member", [dialog.room.room, dialog.accountId || viewId]);else if (kind === "logout") {
        closeQr();
        result = await invoke("logout", [dialog.account?.id || ""], "已退出登录");
      } else if (kind === "safety") {
        const args = dialog.account?.id ? [dialog.account.id] : [];
        result = await invoke("resume_safety", args, "保护暂停已解除");
      } else if (kind === "quit") result = await invoke("quit");else if (kind === "exclusive") result = await switchAccountExclusive(dialog.account.id);else if (kind === "removeAccount") {
        result = await invoke("remove_account", [dialog.account.id]);
        if (result?.ok) {
          selectionInitialized.current = false;
          setSelectedId(null);
        }
      } else if (kind === "batchRemove") {
        const ids = (dialog.rooms || []).map(r => r.room || r);
        const accountId = dialog.accountId || viewId;
        try {
          result = await call("remove_members", ids, accountId);
        } catch {
          result = {
            ok: false,
            error: "移除请求异常，请刷新核对列表"
          };
        }
        if (result?.ok) {
          const undoToken = result.undo_token;
          const removedLabel = dialog.accountName || "当前账号";
          const countLabel = result.count || ids.length;
          setBatchResetSignal(value => value + 1);
          setDialog(null);
          await refresh();
          if (undoToken) {
            toast(`已从「${removedLabel}」移除 ${countLabel} 位主播`, "info", {
              label: "撤销",
              run: async () => {
                try {
                  const undo = await call("undo_remove_members", undoToken, accountId);
                  toast(undo.message || undo.error || (undo.ok ? "已恢复主播" : "撤销失败"), undo.ok ? "info" : "warn");
                  await refresh();
                } catch {
                  toast("撤销失败，请重新添加主播", "error");
                }
              }
            }, 120000);
          } else toast(`已移除 ${countLabel} 位主播`);
          return;
        } else {
          toast(result?.error || "移除未完成，所选列表已保留", "warn");
          return;
        }
      }
      if (result?.ok) {
        setDialog(null);
        if (kind !== "quit") await refresh();
      }
    } finally {
      if (alive.current) setDialogBusy(false);
    }
  };
  const dialogCopy = {
    remove: {
      title: "移除主播？",
      desc: `将从当前账号关注列表中移除「${dialog?.room?.name || ""}」。其他账号不受影响，后续可重新添加。`,
      confirmLabel: "移除主播",
      danger: true
    },
    batchRemove: {
      title: `移除 ${dialog?.rooms?.length || 0} 位主播？`,
      desc: `仅移除「${dialog?.accountName || "当前账号"}」中下方列出的主播，其他账号不受影响。取消弹窗会保留当前勾选。`,
      confirmLabel: `确认移除 ${dialog?.rooms?.length || 0} 位`,
      danger: true
    },
    logout: {
      title: "退出当前账号？",
      desc: "退出后将停止此账号的后台任务并清除登录凭证，关注列表与历史记录仍会保留。",
      confirmLabel: "退出登录",
      danger: true
    },
    quit: {
      title: "退出 ビリ推し？",
      desc: "将停止所有任务并退出程序。如需后台继续运行，直接关闭窗口即可。",
      confirmLabel: "退出应用",
      danger: true
    },
    removeAccount: {
      title: "移除这个账号？",
      desc: "将从列表中移除此账号并清除凭证，本机历史记录仍会保留。",
      confirmLabel: "移除账号",
      danger: true
    }
  };
  const exclusiveOthers = dialog?.type === "exclusive" ? accounts.filter(item => item.id !== dialog.account?.id && (item.running || item.engine_active) && item.auto_watch !== false) : [];
  const modalOpen = Boolean(qr || onboarding || dialog && dialog !== "diagnostic" && dialog?.type !== "safety");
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
  const planTarget = dialog?.type === "plan" ? accounts.find(item => item.id === dialog.targetId) || viewedAccountObj : null;
  const planData = planTarget ? planTarget.id === viewId ? viewed.plan || planTarget.plan : planTarget.plan : null;
  const stateLabel = viewedAccountObj && window.accountStateLabel ? window.accountStateLabel(viewedAccountObj).label : "";
  const pendingDaily = Boolean(viewed.daily?.pending_settlement || viewed.daily_plan?.pending_settlement);
  const planLabel = viewed.plan?.paused || viewed.paused ? "全部已暂停" : stateLabel;
  const planActionLabel = planLabel === "全部已暂停" ? "恢复任务" : viewed.plan?.mode_label === "未开启直播监控" ? "启动管理" : "计划管理";
  const openActivityBack = () => {
    if (activityReturn?.page === "automation") {
      setSettingsTab(activityReturn.settingsTab || "account");
    } else if (activityReturn?.page) {
      setPage(activityReturn.page);
    } else setSettingsTab("account");
    setActivityReturn(null);
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "app studio-app"
  }, /*#__PURE__*/React.createElement("main", {
    className: "main studio-main",
    "aria-busy": !connected,
    inert: modalOpen ? "" : undefined
  }, /*#__PURE__*/React.createElement("h1", {
    ref: titleRef,
    tabIndex: -1,
    className: "sr-only"
  }, pageTitles[page] || "ビリ推し"), /*#__PURE__*/React.createElement(window.StudioHeader, {
    page: page,
    onPage: next => {
      setPage(next);
      if (next !== "automation") setActivityReturn(null);
    },
    accounts: accounts,
    viewId: viewId,
    accountAvatar: accountAvatar,
    accountAvatars: accountAvatars,
    pendingDaily: pendingDaily,
    planLabel: planLabel,
    planActionLabel: planActionLabel,
    onOpenPlan: () => setDialog({
      type: "plan",
      targetId: viewId
    }),
    onViewAccount: selectAccountTab,
    onRefreshStatus: () => control("refresh", [], "已刷新界面状态"),
    refreshing: Boolean(viewed.checking),
    onOpenSettings: () => {
      setSettingsTab("account");
      setPage("automation");
    },
    onAddAccount: () => openQr(""),
    onOpenOnboarding: id => openOnboarding(id),
    onQuit: () => setDialog({
      type: "quit"
    }),
    windowControls: /*#__PURE__*/React.createElement(WindowButtons, null)
  }), page === "monitor" ? /*#__PURE__*/React.createElement("div", {
    className: "page studio-page",
    id: "monitor-body"
  }, !accounts.length ? /*#__PURE__*/React.createElement("div", {
    className: "studio-welcome-wrap"
  }, /*#__PURE__*/React.createElement("section", {
    className: "card studio-welcome-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "onboarding-mark"
  }, /*#__PURE__*/React.createElement(Pulse, {
    size: 48
  })), /*#__PURE__*/React.createElement("h2", null, "\u8FDE\u63A5\u4F60\u7684\u7B2C\u4E00\u4E2A B \u7AD9\u8D26\u53F7"), /*#__PURE__*/React.createElement("p", null, "\u626B\u7801\u767B\u5F55\u540E\u9ED8\u8BA4\u53EA\u5F00\u542F\u5F00\u64AD\u63D0\u9192\uFF0C\u4E0D\u4F1A\u81EA\u52A8\u770B\u64AD\u3001\u53D1\u5F39\u5E55\u6216\u6295\u5E01\u3002\u6240\u6709\u81EA\u52A8\u5316\u8303\u56F4\u90FD\u7531\u4F60\u9010\u9879\u786E\u8BA4\u3002"), /*#__PURE__*/React.createElement("div", {
    className: "studio-welcome-actions"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    onClick: () => openQr("")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 15
  }), "\u626B\u7801\u767B\u5F55"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    onClick: () => setDialog({
      type: "about"
    })
  }, "\u5148\u4E86\u89E3\u8FD0\u884C\u65B9\u5F0F")))) : /*#__PURE__*/React.createElement(window.Overview, {
    key: viewId,
    rooms: rooms,
    selectedId: selectedId,
    onSelect: select,
    paused: viewed.paused,
    globalPaused: Boolean(snap.global_paused),
    viewedRunning: viewedRunning,
    multiAccount: accounts.length > 0,
    autoWatch: viewedSettings.auto_watch !== false,
    accountName: viewedAccountObj?.name || account.name || "",
    accountScopeText: viewed.plan?.scope_text || "",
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
    checking: viewed.checking,
    images: images,
    signedIn: account.signed_in,
    closing: closing,
    bridgeConnected: connected,
    onBatchRemove: batchRemove,
    onClearRoomBlock: clearRoomBlock,
    onDismissTaskError: room => dismissRoomNotice("dismiss_task_error", room),
    onDismissWatchWarning: room => dismissRoomNotice("dismiss_watch_warning", room),
    onCheckOnly: checkRoomOnly,
    onSetRoomScope: setRoomWatchMode,
    onOpenActivity: filters => openActivity(filters),
    batchResetSignal: batchResetSignal
  })) : /*#__PURE__*/React.createElement("div", {
    className: "studio-subpage",
    id: "monitor-body"
  }, /*#__PURE__*/React.createElement("header", {
    className: "studio-page-head"
  }, /*#__PURE__*/React.createElement("div", {
    className: "row"
  }, /*#__PURE__*/React.createElement("h1", null, page === "automation" && settingsTab === "activity" ? "运行记录" : pageTitles[page]), (page === "daily" || page === "growth") && viewedAccountObj && /*#__PURE__*/React.createElement("span", {
    className: "studio-scope-tag"
  }, viewedAccountObj.name, stateLabel ? ` · ${stateLabel}` : ""), page === "automation" && settingsTab === "activity" && /*#__PURE__*/React.createElement("span", {
    className: "studio-scope-tag"
  }, "\u672C\u673A\u8BC1\u636E\u65E5\u5FD7")), /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, snap.update?.status === "ready" && snap.update?.can_self_update && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    disabled: updateBusy || closing,
    onClick: applyUpdate
  }, "\u91CD\u542F\u66F4\u65B0 v", snap.update.ready_version), page === "daily" && accounts.length > 0 && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: dailyBusy,
    onClick: refreshDaily
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13
  }), "\u5237\u65B0\u8FDB\u5EA6"), page === "growth" && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => openActivity({})
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "list",
    size: 13
  }), "\u8FD0\u884C\u8BB0\u5F55"), page === "account" && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: () => openQr("")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "plus",
    size: 13
  }), "\u6DFB\u52A0\u8D26\u53F7"))), !accounts.length ? /*#__PURE__*/React.createElement("div", {
    className: "studio-welcome-wrap compact"
  }, /*#__PURE__*/React.createElement("section", {
    className: "card studio-welcome-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "onboarding-mark"
  }, /*#__PURE__*/React.createElement(Pulse, {
    size: 44
  })), /*#__PURE__*/React.createElement("h2", null, "\u5C1A\u672A\u767B\u5F55 B \u7AD9\u8D26\u53F7"), /*#__PURE__*/React.createElement("p", null, "\u767B\u5F55\u540E\u624D\u4F1A\u8BFB\u53D6\u7B7E\u5230\u3001\u6210\u957F\u4E0E\u8FD0\u884C\u8BA1\u5212\u3002\u65B0\u8D26\u53F7\u9ED8\u8BA4\u53EA\u63A5\u6536\u5F00\u64AD\u63D0\u9192\u3002"), /*#__PURE__*/React.createElement("div", {
    className: "studio-welcome-actions"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    onClick: () => openQr("")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 15
  }), "\u626B\u7801\u767B\u5F55"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    onClick: () => setDialog({
      type: "about"
    })
  }, "\u8FD0\u884C\u65B9\u5F0F\u8BF4\u660E")))) : /*#__PURE__*/React.createElement(React.Fragment, null, page === "daily" && /*#__PURE__*/React.createElement(window.DailyPage, {
    daily: viewed.daily,
    dailyPlan: viewed.daily_plan || snap.daily_plan,
    dailyRunning: Boolean(viewed.daily_running),
    today: viewed.today,
    settings: viewedSettings,
    account: account,
    profile: viewed.profile,
    busy: dailyBusy || closing,
    paused: Boolean(viewed.paused),
    onRefresh: refreshDaily,
    onPreviewDaily: openDailyPreview,
    onCoinPreview: openCoinPreview,
    onOpenLogin: () => openQr(viewId),
    onOpenSafety: () => openSafety(viewedAccountObj),
    onOpenSettings: () => {
      setSettingsTab("account");
      setPage("automation");
    },
    onOpenPlan: () => setDialog({
      type: "plan",
      targetId: viewId
    })
  }), page === "growth" && /*#__PURE__*/React.createElement(window.GrowthPage, {
    viewId: viewId,
    images: images,
    onNeedAvatar: fetchAvatar,
    selection: growthSelection,
    onSelectionChange: selectGrowth,
    onOpenActivity: openActivity,
    onOpenAccount: () => setPage("account"),
    onOpenMonitor: () => setPage("monitor")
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
    onTab: tab => {
      setSettingsTab(tab);
      if (tab !== "activity") setActivityReturn(null);
    },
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
    busy: closing || controlBusy,
    accounts: accounts,
    onOpenPlan: id => setDialog({
      type: "plan",
      targetId: id
    }),
    onRequestAutoCoin: count => requestAutoCoin(count, {
      do_coin: true,
      coin_target: count
    }),
    onOpenOnboarding: id => openOnboarding(id),
    activityFilters: activityFilters,
    onActivityBack: activityReturn ? openActivityBack : null,
    onOpenActivityRoom: openActivityRoom,
    activityScopeId: viewId
  }), page === "account" && /*#__PURE__*/React.createElement(window.AccountPage, {
    accounts: accounts,
    activeId: activeId,
    viewId: viewId,
    maxConcurrent: snap.max_concurrent_accounts || 3,
    account: account,
    avatar: accountAvatar,
    avatars: accountAvatars,
    onScan: openQr,
    onView: async id => {
      await selectAccountTab(id);
      toast(`正在查看「${accounts.find(item => item.id === id)?.name || ""}」，后台任务未改变`);
    },
    onOpenPlan: id => setDialog({
      type: "plan",
      targetId: id
    }),
    onSwitchExclusive: id => setDialog({
      type: "exclusive",
      account: accounts.find(item => item.id === id)
    }),
    onSetPaused: setAccountPaused,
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
    onCheckSafety: checkSafety,
    safetyProbe: safetyProbe,
    onCheck: () => control("check_now"),
    busy: closing,
    version: snap.version
  })))), /*#__PURE__*/React.createElement("div", {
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
      setToasts(current => current.filter(entry => entry.id !== item.id));
      item.action.run();
    }
  }, item.action.label)))), onboarding && /*#__PURE__*/React.createElement(window.OnboardingModal, {
    accountId: onboarding.accountId,
    accountName: onboarding.accountName,
    initialMembers: onboarding.initialMembers,
    initialMode: onboarding.initialMode,
    initialDaily: onboarding.initialDaily,
    busy: onboardingBusy,
    onCancel: cancelOnboarding,
    onComplete: completeOnboarding
  }), qr && /*#__PURE__*/React.createElement(window.QrModal, {
    qr: qr,
    onClose: closeQr,
    onRetry: () => openQr(qr.account_id || "")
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
    accountLabel: `${accounts.find(item => item.id === addTargetId)?.name || "当前账号"} · ${accounts.find(item => item.id === addTargetId)?.plan?.mode_label || "按账号计划"}`
  }), dialog === "medals" && /*#__PURE__*/React.createElement(window.MedalsModal, {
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
  }), dialog?.type === "plan" && planTarget && /*#__PURE__*/React.createElement(window.AccountPlanModal, {
    key: planTarget.id,
    account: planTarget,
    plan: planData,
    busy: dialogBusy,
    onClose: closeDialog,
    onSubmit: async payload => {
      if (dialogBusy) return;
      setDialogBusy(true);
      try {
        const result = await call("apply_account_plan", payload, planTarget.id);
        toast(result.message || result.error || (result.ok ? "计划已保存" : "保存失败"), result.ok ? "info" : "warn");
        if (result.ok) {
          setDialog(null);
          await refresh();
        }
      } catch {
        toast("计划保存异常", "error");
      } finally {
        setDialogBusy(false);
      }
    },
    onSetPaused: setAccountPaused
  }), dialog?.type === "coinPreview" && /*#__PURE__*/React.createElement(window.CoinPreviewModal, {
    accountId: dialog.accountId,
    accountName: dialog.accountName,
    onClose: closeDialog,
    onDone: refresh,
    onRefreshDaily: refreshDaily
  }), dialog?.type === "dailyPreview" && /*#__PURE__*/React.createElement(window.DailyPreviewModal, {
    preview: dialog.preview,
    accountName: viewedAccountObj?.name,
    onClose: closeDialog,
    onConfirm: confirmDailyPreview,
    onRefreshDaily: async () => {
      closeDialog();
      await refreshDaily();
    },
    busy: dialogBusy
  }), dialog?.type === "roomPreview" && /*#__PURE__*/React.createElement(window.RoomTaskPreviewModal, {
    preview: dialog.preview,
    onClose: closeDialog,
    onConfirm: confirmRoomPreview,
    busy: dialogBusy,
    onCheckOnly: () => checkRoomOnly(dialog.preview.room),
    onContinueWatch: async () => {
      const roomId = dialog.preview.room;
      closeDialog();
      if (!viewedRunning) await setAccountRunning(viewId, true);else await roomAction("reconnect", roomId);
    },
    onOpenSafety: () => {
      setDialog(null);
      openSafety(viewedAccountObj);
    },
    onResumeAccount: async () => {
      closeDialog();
      if (viewed.paused) await setAccountPaused(viewId, false);else await setAccountRunning(viewId, true);
    },
    onEditScope: () => {
      setDialog(null);
      setSelectedId(dialog.preview.room);
      setPage("monitor");
    }
  }), dialog?.type === "autoCoin" && /*#__PURE__*/React.createElement(window.AutoCoinAuthModal, {
    preview: dialog.preview,
    onClose: closeDialog,
    onConfirm: confirmAutoCoin,
    busy: dialogBusy
  }), dialog?.type === "about" && /*#__PURE__*/React.createElement(window.Modal, {
    title: "BiliOshi \u5982\u4F55\u8FD0\u884C",
    desc: "\u628A\u6BCF\u4E00\u6B21\u81EA\u52A8\u884C\u4E3A\u90FD\u653E\u5728\u660E\u9762\u4E0A",
    onClose: closeDialog,
    actions: /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: closeDialog
    }, "\u6211\u77E5\u9053\u4E86")
  }, /*#__PURE__*/React.createElement("div", {
    className: "plan-option-list"
  }, /*#__PURE__*/React.createElement("div", {
    className: "plan-option chosen"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "bell",
    size: 18
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, "\u9ED8\u8BA4\u4EC5\u63D0\u9192"), /*#__PURE__*/React.createElement("small", null, "\u65B0\u8D26\u53F7\u767B\u5F55\u540E\u53EA\u63A5\u6536\u5F00\u64AD\u63D0\u9192\uFF0C\u4E0D\u8FDB\u5165\u76F4\u64AD\u95F4\u3001\u4E0D\u53D1\u5F39\u5E55\u3001\u4E0D\u6295\u5E01\u3002"))), /*#__PURE__*/React.createElement("div", {
    className: "plan-option"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "eye",
    size: 18
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, "\u76F4\u64AD\u8BA1\u5212\u5206\u7EA7"), /*#__PURE__*/React.createElement("small", null, "\u53EF\u5207\u6362\u300C\u4EC5\u5F00\u64AD\u63D0\u9192 / \u81EA\u52A8\u89C2\u770B / \u89C2\u770B\u4E0E\u4E92\u52A8\u300D\uFF0C\u516C\u5F00\u5F39\u5E55\u9700\u5355\u72EC\u786E\u8BA4\u6587\u6848\u6388\u6743\u3002"))), /*#__PURE__*/React.createElement("div", {
    className: "plan-option"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "shield",
    size: 18
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, "\u624B\u52A8\u5199\u64CD\u4F5C\u5148\u9884\u89C8"), /*#__PURE__*/React.createElement("small", null, "\u6295\u5E01\u3001\u8865\u505A\u5F39\u5E55\u548C\u70B9\u8D5E\u90FD\u5148\u7ED9\u51FA\u4E00\u6B21\u6027\u6388\u6743\u9884\u89C8\uFF1B\u63D0\u4EA4\u540E\u533A\u5206\u300C\u5F85\u786E\u8BA4\u300D\u4E0E\u300C\u5DF2\u786E\u8BA4\u300D\u3002"))))), dialog === "diagnostic" && /*#__PURE__*/React.createElement(window.DiagnosticModal, {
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
  }), dialog?.type === "exclusive" && dialog.account && /*#__PURE__*/React.createElement(window.ConfirmModal, {
    title: `只监控「${dialog.account.name}」的直播？`,
    desc: "\u6B64\u64CD\u4F5C\u4F1A\u5207\u6362\u76F4\u64AD\u76D1\u63A7\u7684\u8FD0\u884C\u8D26\u53F7\uFF0C\u8BF7\u6838\u5BF9\u5F71\u54CD\u8303\u56F4\u540E\u518D\u786E\u8BA4\u3002",
    confirmLabel: "\u786E\u8BA4\u4EC5\u76D1\u63A7\u6B64\u53F7",
    busy: dialogBusy,
    onConfirm: confirmAction,
    onClose: closeDialog,
    body: /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(window.Receipt, {
      pairs: [["开始 / 保留直播监控", `${dialog.account.name} · ${dialog.account.plan?.mode_label || "按账号计划"}`], ["停止其他账号直播监控", exclusiveOthers.length ? exclusiveOthers.map(item => item.name).join("、") : "当前无其他账号在直播监控"], ["各账号每日签到", "保持原设置（已开启的仍执行）"]]
    }), /*#__PURE__*/React.createElement("div", {
      className: "studio-warning-note"
    }, "\u5176\u4ED6\u8D26\u53F7\u5DF2\u6388\u6743\u7684\u81EA\u52A8\u6295\u5E01\u548C\u6BCF\u65E5\u7B7E\u5230\u4E0D\u4F1A\u56E0\u4E3A\u53EA\u76D1\u63A7\u6B64\u53F7\u800C\u5173\u95ED\u3002\u53EF\u5728\u300C\u7BA1\u7406\u4EFB\u52A1\u300D\u4E2D\u5355\u72EC\u8C03\u6574\u6216\u6682\u505C\u3002"))
  }), dialog?.type && dialogCopy[dialog.type] && /*#__PURE__*/React.createElement(window.ConfirmModal, _extends({}, dialogCopy[dialog.type], {
    onConfirm: confirmAction,
    onClose: closeDialog,
    busy: dialogBusy,
    body: dialog.type === "batchRemove" ? /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "batch-target-list studio-receipt"
    }, (dialog.rooms || []).map(room => /*#__PURE__*/React.createElement("div", {
      key: room.room,
      className: "studio-receipt-row"
    }, /*#__PURE__*/React.createElement("span", null, room.name), /*#__PURE__*/React.createElement("b", null, "\u623F\u95F4 ", room.room)))), /*#__PURE__*/React.createElement("div", {
      className: "studio-inline-note"
    }, "\u786E\u8BA4\u79FB\u9664\u540E 120 \u79D2\u5185\u53EF\u64A4\u9500\u3002\u82E5\u5728\u786E\u8BA4\u524D\u4FEE\u6539\u4E86\u7B5B\u9009\u6216\u70B9\u53D6\u6D88\uFF0C\u539F\u52FE\u9009\u4E0D\u4F1A\u88AB\u6E05\u7A7A\u3002")) : dialog.type === "logout" || dialog.type === "removeAccount" ? /*#__PURE__*/React.createElement("div", {
      className: "account-preview"
    }, /*#__PURE__*/React.createElement(window.AccountAvatar, {
      account: dialog.account,
      size: "lg",
      image: modalAvatar
    }), /*#__PURE__*/React.createElement("div", {
      className: "account-preview-main"
    }, /*#__PURE__*/React.createElement("strong", null, dialog.account?.name), /*#__PURE__*/React.createElement("span", null, "UID ", dialog.account?.uid, " \xB7 \u5173\u6CE8 ", dialog.account?.room_count, " \u4F4D\u4E3B\u64AD"))) : null
  })), menu && /*#__PURE__*/React.createElement(window.RoomMenu, {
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
