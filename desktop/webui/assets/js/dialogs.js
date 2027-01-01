/* BiliOshi JSX {"code_sha256":"362f00a92e4fee932885d76163a6d7706044173cd1d4b2e7dfa460fde243e110","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"dialogs.jsx","source_sha256":"c3f4eae9ffcd59ae0bb3e8c50d91ccfe7fc19a83bdf8bfcc10af217f0ab8090a"} */
(function () {
"use strict";
/* Dialogs keep focus inside the active view and restore it on close. */

const {
  Icon
} = window;
const {
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} = React;
function Modal({
  title,
  desc,
  children,
  actions,
  onClose,
  wide,
  className = "",
  actionsClassName = "",
  busy = false
}) {
  const element = useRef(null);
  const close = useRef(onClose);
  const busyRef = useRef(busy);
  close.current = onClose;
  busyRef.current = busy;
  useEffect(() => {
    const previous = document.activeElement;
    const node = element.current;
    const items = () => [...node.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]')];
    (node.querySelector("[autofocus]") || items()[0] || node).focus();
    const keydown = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busyRef.current) close.current?.();
      }
      if (event.key !== "Tab") return;
      const controls = items();
      if (!controls.length) {
        event.preventDefault();
        return;
      }
      const first = controls[0],
        last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || !node.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !node.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      previous?.focus?.();
    };
  }, []);
  return /*#__PURE__*/React.createElement("div", {
    className: "scrim",
    onMouseDown: event => {
      if (event.target === event.currentTarget && !busyRef.current) onClose?.();
    }
  }, /*#__PURE__*/React.createElement("section", {
    className: `modal ${wide ? "wide" : ""} ${className}`.trim(),
    role: "dialog",
    "aria-modal": "true",
    "aria-label": title,
    ref: element,
    tabIndex: -1
  }, /*#__PURE__*/React.createElement("h3", null, title), desc && /*#__PURE__*/React.createElement("p", null, desc), children, actions && /*#__PURE__*/React.createElement("div", {
    className: `modal-actions${actionsClassName ? ` ${actionsClassName}` : ""}`
  }, actions)));
}
const QrModal = ({
  qr,
  targetAccountName = "",
  onOpenSafety,
  onClose,
  onRetry
}) => {
  const relogin = Boolean(qr.account_id);
  const targetName = targetAccountName || qr.account_name || qr.account || "";
  const safetyBlocked = qr.state === "confirmed" && Boolean(qr.safety_blocked);
  const messages = {
    starting: "正在生成二维码…",
    waiting: "等待扫码",
    scanned: "已扫码，在手机上确认登录",
    confirmed: safetyBlocked ? "登录已更新，但仍需完成安全验证后才能恢复" : "登录已确认",
    expired: "二维码已过期，刷新后重新扫描",
    error: qr.message || "无法连接登录服务，稍后重试"
  };
  return /*#__PURE__*/React.createElement(Modal, {
    title: qr.state === "confirmed" ? safetyBlocked ? "登录已更新" : "已登录" : relogin ? targetName ? `重新登录 · ${targetName}` : "重新登录" : "扫码登录 B 站",
    desc: qr.state === "confirmed" ? safetyBlocked ? "登录已更新，但仍需完成安全验证后才能恢复" : qr.account || targetName : relogin ? targetName ? `仅更新「${targetName}」凭证` : "仅更新当前账号凭证" : "请使用哔哩哔哩客户端扫码",
    onClose: onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose
    }, qr.state === "confirmed" ? safetyBlocked ? "稍后处理" : "完成" : "取消"), safetyBlocked && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: () => {
        if (typeof onOpenSafety === "function") onOpenSafety(qr.account_id);else onClose?.();
      }
    }, "\u67E5\u770B\u5B89\u5168\u8BE6\u60C5"), qr.state !== "confirmed" && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onRetry,
      disabled: qr.state === "starting"
    }, "\u5237\u65B0\u4E8C\u7EF4\u7801"))
  }, /*#__PURE__*/React.createElement("div", {
    className: `qr-wrap ${qr.state === "expired" ? "expired" : ""}`
  }, qr.data_uri ? /*#__PURE__*/React.createElement("img", {
    src: qr.data_uri,
    alt: "B \u7AD9\u767B\u5F55\u4E8C\u7EF4\u7801"
  }) : /*#__PURE__*/React.createElement("span", {
    className: "qr-placeholder"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: qr.state === "error" ? "alert" : "refresh",
    size: 24,
    className: qr.state === "starting" ? "spin" : ""
  }))), /*#__PURE__*/React.createElement("div", {
    className: "qr-hint",
    role: "status"
  }, messages[qr.state]));
};
const AddMemberModal = ({
  query,
  onQuery,
  result,
  loading,
  adding,
  onSearch,
  onAdd,
  onClose,
  onSyncMedals,
  targetAccountName = ""
}) => {
  const [pickedUid, setPickedUid] = useState(null);
  const searchedQueryRef = useRef("");
  const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
  useEffect(() => {
    if (loading) searchedQueryRef.current = query.trim();
  }, [loading, query]);
  useEffect(() => {
    if (candidates.length) {
      const firstValid = candidates.find(item => item.room) || candidates[0];
      setPickedUid(firstValid?.uid || null);
    } else {
      setPickedUid(null);
    }
  }, [result]);
  const trimmedQuery = query.trim();
  const queryMatchesResult = Boolean(result?.ok && (result.query !== undefined ? String(result.query).trim() === trimmedQuery : searchedQueryRef.current === trimmedQuery));
  const picked = candidates.length ? candidates.find(item => item.uid === pickedUid) || null : result?.ok ? result.member : null;
  const canAdd = Boolean(picked && (picked.room || picked.room_id) && !loading && !adding);
  const submitAdd = (candidate = null) => {
    const target = candidate || picked;
    if (!target || !(target.room || target.room_id) || loading || adding) return;
    onAdd(candidates.length || candidate ? target : null);
  };
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u6DFB\u52A0\u4E3B\u64AD",
    desc: targetAccountName ? `将添加到「${targetAccountName}」的监控列表` : "添加到当前账号的监控列表",
    onClose: onClose,
    wide: candidates.length > 0,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose
    }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: () => submitAdd(),
      disabled: !canAdd
    }, adding ? "正在添加…" : "添加主播"))
  }, /*#__PURE__*/React.createElement("form", {
    className: "field-row",
    onSubmit: event => {
      event.preventDefault();
      if (event.nativeEvent?.isComposing || loading || adding) return;
      if (canAdd && queryMatchesResult && !candidates.length) {
        submitAdd();
        return;
      }
      if (trimmedQuery) {
        searchedQueryRef.current = trimmedQuery;
        onSearch();
      }
    }
  }, /*#__PURE__*/React.createElement("input", {
    className: "input",
    value: query,
    onChange: event => onQuery(event.target.value),
    "aria-label": "\u4E3B\u64AD\u641C\u7D22",
    placeholder: "\u8F93\u5165\u76F4\u64AD\u95F4\u53F7\u3001UID\u3001\u6635\u79F0\u6216\u94FE\u63A5",
    autoFocus: true,
    disabled: adding
  }), /*#__PURE__*/React.createElement("button", {
    type: "submit",
    className: "btn",
    disabled: loading || adding || !trimmedQuery
  }, loading ? "查找中…" : "查找")), result?.ok && result.member && /*#__PURE__*/React.createElement("div", {
    className: "member-preview"
  }, /*#__PURE__*/React.createElement("span", {
    className: "account-avatar"
  }, Array.from(result.member.name || "?")[0]), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "account-name"
  }, result.member.name), /*#__PURE__*/React.createElement("div", {
    className: "account-meta"
  }, "\u76F4\u64AD\u95F4 ", result.member.room, " \xB7 UID ", result.member.uid))), candidates.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "candidate-list",
    role: "listbox",
    "aria-label": "\u5339\u914D\u4E3B\u64AD\u5217\u8868"
  }, candidates.map(item => {
    const active = item.uid === pickedUid;
    const hasRoom = Boolean(item.room || item.room_id);
    return /*#__PURE__*/React.createElement("button", {
      type: "button",
      key: item.uid,
      role: "option",
      "aria-selected": active,
      className: `candidate-row ${active ? "selected" : ""} ${!hasRoom ? "no-room" : ""}`,
      onClick: () => setPickedUid(item.uid),
      onDoubleClick: () => {
        if (hasRoom) submitAdd(item);
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "account-avatar small"
    }, Array.from(item.name || "?")[0]), /*#__PURE__*/React.createElement("span", {
      className: "candidate-main"
    }, /*#__PURE__*/React.createElement("span", {
      className: "account-name"
    }, item.name), /*#__PURE__*/React.createElement("span", {
      className: "account-meta"
    }, hasRoom ? `直播间 ${item.room || item.room_id}` : "未开通直播间", " \xB7 \u7C89\u4E1D ", item.fans || "未知")), /*#__PURE__*/React.createElement("span", {
      className: `pill ${item.live_status === "直播中" ? "live" : "muted"}`
    }, item.live_status || "待更新"));
  })), picked && !picked.room && !picked.room_id && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "status"
  }, "\u8BE5\u7528\u6237\u5C1A\u672A\u5F00\u901A\u76F4\u64AD\u95F4\uFF0C\u8BF7\u9009\u62E9\u5176\u4ED6\u4E3B\u64AD\u3002"), result && !result.ok && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, result.error), onSyncMedals && /*#__PURE__*/React.createElement("div", {
    className: "field-note",
    style: {
      marginTop: "12px",
      textAlign: "center"
    }
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: () => {
      onClose();
      onSyncMedals();
    }
  }, "\u4ECE\u5DF2\u6709\u7C89\u4E1D\u724C\u6279\u91CF\u540C\u6B65 \u2192")));
};
const MedalsModal = ({
  accountName,
  data,
  selected,
  onToggle,
  onSetSelection,
  onImport,
  onClose,
  loading,
  importing,
  error,
  onRetry
}) => {
  const [filter, setFilter] = useState("");
  const keyword = filter.trim().toLowerCase();
  const importable = data.filter(item => !item.watched);
  const visible = keyword ? data.filter(medal => [medal.name, medal.medal_name, medal.uid, medal.room].some(field => String(field || "").toLowerCase().includes(keyword))) : data;
  const visibleImportable = visible.filter(item => !item.watched);
  const allVisibleSelected = visibleImportable.length > 0 && visibleImportable.every(item => selected.has(item.uid));
  const toggleAllVisible = () => {
    if (typeof onSetSelection === "function") {
      onSetSelection(current => {
        const next = new Set(current);
        for (const item of visibleImportable) {
          if (allVisibleSelected) next.delete(item.uid);else next.add(item.uid);
        }
        return next;
      });
      return;
    }
    for (const item of visibleImportable) {
      if (allVisibleSelected === selected.has(item.uid)) onToggle(item.uid);
    }
  };
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u540C\u6B65\u7C89\u4E1D\u724C",
    desc: `勾选「${accountName}」要加入监控的主播`,
    wide: true,
    busy: importing,
    onClose: onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: importing
    }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onImport,
      disabled: loading || importing || selected.size === 0 || Boolean(error)
    }, importing ? "正在导入…" : selected.size ? `导入 ${selected.size} 位主播` : "导入主播"))
  }, !loading && !error && data.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "medal-toolbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "medal-summary"
  }, /*#__PURE__*/React.createElement("span", null, "\u5171 ", data.length, " \u679A\u7C89\u4E1D\u724C \xB7 \u53EF\u5BFC\u5165 ", importable.length, " \u4F4D"), visibleImportable.length > 0 && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    disabled: importing,
    onClick: toggleAllVisible
  }, allVisibleSelected ? "取消全选" : keyword ? "全选筛选结果" : "全选未添加")), data.length >= 6 && /*#__PURE__*/React.createElement("div", {
    className: "search-box"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "search",
    size: 13
  }), /*#__PURE__*/React.createElement("input", {
    className: "search-input",
    value: filter,
    onChange: e => setFilter(e.target.value),
    "aria-label": "\u7B5B\u9009\u7C89\u4E1D\u724C\u6216\u4E3B\u64AD",
    placeholder: "\u641C\u7D22\u4E3B\u64AD\u540D\u79F0\u6216\u7C89\u4E1D\u724C\u2026",
    disabled: importing
  }), filter && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "search-clear",
    "aria-label": "\u6E05\u9664\u641C\u7D22",
    onClick: () => setFilter("")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "close",
    size: 11
  })))), /*#__PURE__*/React.createElement("div", {
    className: "medal-list"
  }, loading ? /*#__PURE__*/React.createElement("div", {
    className: "field-note"
  }, "\u6B63\u5728\u8BFB\u53D6\u7C89\u4E1D\u724C\u2026") : error ? /*#__PURE__*/React.createElement("div", {
    className: "field-note"
  }, /*#__PURE__*/React.createElement("p", null, error), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onRetry
  }, "\u91CD\u8BD5")) : !data.length ? /*#__PURE__*/React.createElement("div", {
    className: "field-note"
  }, "\u6682\u65E0\u53EF\u540C\u6B65\u7684\u7C89\u4E1D\u724C") : !visible.length ? /*#__PURE__*/React.createElement("div", {
    className: "field-note"
  }, "\u6CA1\u6709\u5339\u914D\u7684\u7C89\u4E1D\u724C") : visible.map(medal => /*#__PURE__*/React.createElement("label", {
    key: medal.uid,
    className: `medal-row ${medal.watched ? "watched" : ""}`
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: selected.has(medal.uid),
    disabled: medal.watched || importing,
    onChange: () => onToggle(medal.uid)
  }), /*#__PURE__*/React.createElement("span", {
    className: "account-avatar small"
  }, Array.from(medal.name || medal.medal_name || "?")[0]), /*#__PURE__*/React.createElement("span", {
    className: "medal-main"
  }, /*#__PURE__*/React.createElement("span", {
    className: "account-name"
  }, medal.name || medal.medal_name), /*#__PURE__*/React.createElement("span", {
    className: "account-meta"
  }, medal.medal_name, medal.watched ? " · 已添加" : "")), /*#__PURE__*/React.createElement("span", {
    className: "medal-level"
  }, "Lv.", medal.level)))));
};
const ConfirmModal = ({
  title,
  desc,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
  busy,
  body
}) => /*#__PURE__*/React.createElement(Modal, {
  title: title,
  desc: desc,
  onClose: onClose,
  busy: busy,
  className: "confirm-modal",
  actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    onClick: onClose,
    disabled: busy
  }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: `btn ${danger ? "danger" : "primary"}`,
    onClick: onConfirm,
    disabled: busy
  }, busy ? "正在处理…" : confirmLabel))
}, body);
const RoomMenu = ({
  canDirectControl,
  menu,
  room,
  onClose,
  onOpen,
  onAction,
  onRemove,
  onCheckOnly,
  onOpenActivity,
  onSetRoomScope,
  scopeBusy = false
}) => {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const isOverflow = menu?.mode === "overflow";
  const [coords, setCoords] = useState({
    left: menu?.x ?? 8,
    top: menu?.y ?? 8,
    origin: isOverflow ? "top right" : "top left",
    ready: false
  });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !menu) return;
    const rect = node.getBoundingClientRect();
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = menu.x ?? pad;
    let top = menu.y ?? pad;
    let originX = "left";
    let originY = "top";
    if (menu.anchorRect) {
      const anchor = menu.anchorRect;
      left = anchor.right - rect.width;
      originX = "right";
      if (left < pad) {
        left = Math.min(anchor.left, vw - rect.width - pad);
        originX = "left";
      }
      if (anchor.bottom + 6 + rect.height <= vh - pad) {
        top = anchor.bottom + 6;
        originY = "top";
      } else {
        top = anchor.top - rect.height - 6;
        originY = "bottom";
      }
    } else {
      if (left + rect.width > vw - pad) {
        left -= rect.width;
        originX = "right";
      }
      if (top + rect.height > vh - pad) {
        top -= rect.height;
        originY = "bottom";
      }
    }
    setCoords({
      left: Math.max(pad, Math.min(left, vw - rect.width - pad)),
      top: Math.max(pad, Math.min(top, vh - rect.height - pad)),
      origin: `${originY} ${originX}`,
      ready: true
    });
  }, [menu?.x, menu?.y, menu?.mode, menu?.room, menu?.anchorRect]);
  useEffect(() => {
    const previous = document.activeElement;
    const node = ref.current;
    const items = () => Array.from(node?.querySelectorAll('[role="menuitem"]:not([disabled])') || []);
    const focusTimer = window.setTimeout(() => {
      (menu?.fromKeyboard ? items()[0] || node : node)?.focus({
        preventScroll: true
      });
    }, 0);
    const close = event => {
      if (!node?.contains(event.target)) closeRef.current();
    };
    const dismiss = () => closeRef.current();
    const key = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        previous?.focus?.();
        return;
      }
      if (event.key === "Tab") {
        closeRef.current();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const enabled = items();
      if (!enabled.length) return;
      event.preventDefault();
      const idx = enabled.indexOf(document.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? enabled.length - 1 : idx < 0 ? event.key === "ArrowUp" ? enabled.length - 1 : 0 : (idx + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length;
      enabled[next]?.focus();
    };
    const scroller = document.querySelector(".rooms");
    document.addEventListener("pointerdown", close);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", dismiss);
    window.addEventListener("resize", dismiss);
    scroller?.addEventListener("scroll", dismiss, {
      passive: true
    });
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("resize", dismiss);
      scroller?.removeEventListener("scroll", dismiss);
    };
  }, []);
  if (!room) return null;
  const invoke = fn => {
    onClose();
    fn();
  };
  const pending = Boolean(room.operation?.pending);
  const actions = isOverflow ? [{
    key: "wear",
    icon: "medal",
    label: "佩戴粉丝牌",
    disabled: !canDirectControl || Boolean(room.actions.wear) || pending,
    title: !canDirectControl ? "需切为主控账号后操作" : room.actions.wear,
    run: () => onAction("wear", room.room)
  }, ...(onCheckOnly ? [{
    key: "check",
    icon: "check",
    label: "仅核对进度",
    disabled: pending,
    title: "只读核对看播连接、任务进度与今日亲密度",
    run: () => onCheckOnly(room.room)
  }] : []), ...(onOpenActivity ? [{
    key: "activity",
    icon: "clock",
    label: "查看此房间记录",
    disabled: false,
    title: "查看此直播间的运行记录",
    run: () => onOpenActivity({
      room: room.room
    })
  }] : [])] : [{
    key: "open",
    icon: "external",
    label: "打开直播间",
    disabled: Boolean(room.actions.open),
    title: room.actions.open,
    run: () => onOpen(room.room)
  }, {
    key: "reconnect",
    icon: "reconnect",
    label: "重新连接",
    disabled: !canDirectControl || Boolean(room.actions.reconnect) || pending,
    title: !canDirectControl ? "需切为主控账号后操作" : room.actions.reconnect,
    run: () => onAction("reconnect", room.room)
  }, {
    key: "wear",
    icon: "medal",
    label: "佩戴粉丝牌",
    disabled: !canDirectControl || Boolean(room.actions.wear) || pending,
    title: !canDirectControl ? "需切为主控账号后操作" : room.actions.wear,
    run: () => onAction("wear", room.room)
  }, ...(onCheckOnly ? [{
    key: "check",
    icon: "check",
    label: "仅核对进度",
    disabled: pending,
    title: "只读核对看播连接、任务进度与今日亲密度",
    run: () => onCheckOnly(room.room)
  }] : []), ...(onOpenActivity ? [{
    key: "activity",
    icon: "clock",
    label: "查看此房间记录",
    disabled: false,
    title: "查看此直播间的运行记录",
    run: () => onOpenActivity({
      room: room.room
    })
  }] : [])];
  const scopeOptions = [{
    key: "account",
    label: "跟随"
  }, {
    key: "notify",
    label: "仅提醒"
  }, {
    key: "watch",
    label: "仅观看"
  }];
  const currentScope = room.watchMode || "account";
  return /*#__PURE__*/React.createElement("div", {
    className: `room-menu${isOverflow ? " overflow" : ""}${coords.ready ? " ready" : ""}`,
    role: "menu",
    "aria-label": "\u76F4\u64AD\u95F4\u64CD\u4F5C",
    ref: ref,
    tabIndex: -1,
    style: {
      left: coords.left,
      top: coords.top,
      "--menu-origin": coords.origin
    }
  }, !isOverflow && /*#__PURE__*/React.createElement("div", {
    className: "room-menu-head"
  }, /*#__PURE__*/React.createElement("span", {
    className: "room-menu-title"
  }, room.name)), actions.map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.key,
    className: "room-menu-item",
    role: "menuitem",
    disabled: item.disabled,
    title: item.title || "",
    onClick: () => invoke(item.run)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: item.icon,
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, item.label))), onSetRoomScope && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("hr", {
    className: "menu-divider"
  }), /*#__PURE__*/React.createElement("div", {
    className: "room-menu-scope",
    role: "group",
    "aria-label": "\u623F\u95F4\u76D1\u63A7\u8303\u56F4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "room-menu-scope-label"
  }, "\u623F\u95F4\u8303\u56F4\uFF08\u4EC5\u53EF\u8BBE\u5F97\u66F4\u4FDD\u5B88\uFF09"), /*#__PURE__*/React.createElement("div", {
    className: "room-menu-scope-seg"
  }, scopeOptions.map(opt => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: opt.key,
    className: currentScope === opt.key ? "active" : "",
    "aria-pressed": currentScope === opt.key,
    disabled: pending || scopeBusy,
    onClick: event => {
      event.stopPropagation();
      onSetRoomScope(room.room, opt.key);
    }
  }, opt.label))))), /*#__PURE__*/React.createElement("hr", {
    className: "menu-divider"
  }), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "room-menu-item destructive-text",
    role: "menuitem",
    onClick: () => invoke(() => onRemove(room))
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "trash",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, "\u79FB\u9664\u4E3B\u64AD")));
};
function useModalDialog(onClose, busy = false) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    const preferred = dialog.querySelector(".modal-actions .btn.primary:not(:disabled), [data-modal-autofocus]:not(:disabled)");
    if (preferred && !preferred.matches(":focus")) {
      preferred.focus({
        preventScroll: true
      });
    }
    const handleCancel = event => {
      if (busyRef.current) event.preventDefault();
    };
    const handleClose = () => {
      dialog.returnValue = "";
      closeRef.current();
    };
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);

    // Fallback for engines without <dialog closedby="any"> light-dismiss support.
    let cleanupOutside = null;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = e => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = e => {
        pressedOutside = e.target === dialog && outside(e);
      };
      const onUp = e => {
        if (pressedOutside && e.target === dialog && outside(e) && !busyRef.current) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }
    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
      cleanupOutside?.();
      if (dialog.open) dialog.close();
    };
  }, []);
  return dialogRef;
}
const MULTI_ACCOUNT_MODE_LABELS = {
  single: "单账号模式",
  multi: "多账号模式",
  concurrent: "多账号并行",
  exclusive: "单号独享",
  legacy: "兼容单账号"
};
const DiagnosticModal = ({
  preview,
  loading,
  anonymize,
  includeState,
  onChangeAnonymize,
  onChangeIncludeState,
  exporting,
  exported,
  statusText,
  onExport,
  onCopySummary,
  onOpenExports,
  onClose
}) => {
  const dialogRef = useModalDialog(onClose, Boolean(exporting));
  const errors = exported?.recent_errors || preview?.recent_errors || [];
  const env = preview?.environment || {};
  const errCount = preview?.recent_error_count ?? errors.length;
  const sizeKb = exported?.size_bytes ? `${Math.max(1, Math.round(exported.size_bytes / 1024))} KB` : "";
  const modeLabel = env.multi_account_mode ? MULTI_ACCOUNT_MODE_LABELS[env.multi_account_mode] || "多账号模式" : "";
  return /*#__PURE__*/React.createElement("dialog", {
    ref: dialogRef,
    className: "modal wide diag-dialog",
    closedby: exporting ? "none" : "any",
    "aria-labelledby": "diag-dialog-title"
  }, /*#__PURE__*/React.createElement("div", {
    className: "diag-head"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", {
    id: "diag-dialog-title"
  }, "\u5BFC\u51FA\u8BCA\u65AD\u5305"), /*#__PURE__*/React.createElement("p", {
    className: "diag-sub"
  }, "\u5DF2\u81EA\u52A8\u79FB\u9664\u767B\u5F55\u51ED\u8BC1\u4E0E\u9690\u79C1\u8DEF\u5F84\u3002")), env.app_version && /*#__PURE__*/React.createElement("span", {
    className: "version-pill"
  }, "v", env.app_version)), /*#__PURE__*/React.createElement("div", {
    className: "diag-summary-bar"
  }, loading ? /*#__PURE__*/React.createElement("span", null, "\u6B63\u5728\u626B\u63CF\u6700\u8FD1\u65E5\u5FD7\u2026") : errCount > 0 ? /*#__PURE__*/React.createElement("span", {
    className: "diag-warn"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 13
  }), "\u8FD1\u671F\u53D1\u73B0 ", errCount, " \u6761\u544A\u8B66\u6216\u9519\u8BEF") : /*#__PURE__*/React.createElement("span", {
    className: "diag-ok"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 13
  }), "\u8FD1\u671F\u65E0\u5F02\u5E38\u9519\u8BEF"), env.account_count > 0 && /*#__PURE__*/React.createElement("span", {
    className: "diag-meta"
  }, env.account_count, " \u4E2A\u8D26\u53F7", modeLabel ? ` · ${modeLabel}` : "")), errors.length > 0 && /*#__PURE__*/React.createElement("details", {
    className: "diag-details",
    open: errCount > 0
  }, /*#__PURE__*/React.createElement("summary", null, "\u6700\u8FD1\u9519\u8BEF\u8282\u9009\uFF08\u5DF2\u8131\u654F\uFF0C\u5C55\u793A\u6700\u65B0 ", Math.min(errors.length, 12), " \u6761\uFF09"), /*#__PURE__*/React.createElement("pre", {
    className: "diag-preview"
  }, errors.slice(-12).join("\n"))), /*#__PURE__*/React.createElement("form", {
    className: "diag-form",
    onSubmit: event => {
      event.preventDefault();
      onExport();
    }
  }, /*#__PURE__*/React.createElement("fieldset", {
    className: "diag-fieldset"
  }, /*#__PURE__*/React.createElement("legend", null, "\u5305\u542B\u5185\u5BB9"), /*#__PURE__*/React.createElement("label", {
    className: "diag-check",
    htmlFor: "diag-anonymize"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    id: "diag-anonymize",
    name: "anonymize",
    autoFocus: true,
    checked: anonymize,
    disabled: exporting,
    onChange: e => onChangeAnonymize(e.target.checked)
  }), /*#__PURE__*/React.createElement("span", null, "\u9690\u85CF UID\u3001\u8D26\u53F7\u540D\u3001\u4E3B\u64AD\u540D\u4E0E\u623F\u95F4\u53F7\uFF08\u63A8\u8350\uFF09")), /*#__PURE__*/React.createElement("label", {
    className: "diag-check",
    htmlFor: "diag-include-state"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    id: "diag-include-state",
    name: "include_state",
    checked: includeState,
    disabled: exporting,
    onChange: e => onChangeIncludeState(e.target.checked)
  }), /*#__PURE__*/React.createElement("span", null, "\u5305\u542B\u8FD0\u884C\u8BBE\u7F6E\u3001\u76D1\u63A7\u72B6\u6001\u4E0E\u6700\u8FD1\u8BB0\u5F55"))), /*#__PURE__*/React.createElement("div", {
    className: "diag-status-region",
    role: "status",
    "aria-live": "polite"
  }, exported?.ok && /*#__PURE__*/React.createElement("div", {
    className: "diag-result"
  }, /*#__PURE__*/React.createElement("div", {
    className: "diag-result-main"
  }, /*#__PURE__*/React.createElement("strong", null, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 13
  }), "\u5DF2\u5BFC\u51FA\uFF1A", exported.filename, "\uFF08", sizeKb, "\uFF09"), /*#__PURE__*/React.createElement("span", {
    className: "diag-path",
    title: exported.zip_path
  }, exported.zip_path)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onOpenExports
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "folder",
    size: 13
  }), "\u6253\u5F00\u6240\u5728\u6587\u4EF6\u5939")), !exported?.ok && statusText && /*#__PURE__*/React.createElement("div", {
    className: "diag-feedback"
  }, statusText), exported?.ok && statusText && /*#__PURE__*/React.createElement("div", {
    className: "diag-feedback ok"
  }, statusText)), /*#__PURE__*/React.createElement("div", {
    className: "modal-actions"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    onClick: () => dialogRef.current?.close(),
    disabled: exporting
  }, "\u5173\u95ED"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    onClick: onCopySummary,
    disabled: loading || !exported?.summary_markdown && !preview?.summary_markdown
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "copy",
    size: 13
  }), "\u590D\u5236\u6458\u8981"), /*#__PURE__*/React.createElement("button", {
    type: "submit",
    className: "btn primary",
    disabled: exporting
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "download",
    size: 13
  }), exporting ? "正在打包…" : exported ? "重新导出 (.zip)" : "导出诊断包 (.zip)"))));
};
const formatCountdown = (targetSec, nowSec) => {
  const diff = Math.max(0, Math.floor((targetSec || 0) - nowSec));
  if (diff <= 0) return "即将执行";
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    return `约 ${hours} 小时 ${mins % 60} 分钟后`;
  }
  if (mins > 0) return `${mins} 分 ${String(secs).padStart(2, "0")} 秒后`;
  return `${secs} 秒后`;
};
const SafetyModal = ({
  hold,
  account,
  isActive = true,
  probeState,
  busy,
  onCheck,
  onResume,
  onOpenLink,
  onScan,
  onClose
}) => {
  const info = hold || {};
  const lastProbe = probeState?.result || info.last_probe || null;
  const checking = Boolean(probeState?.loading);
  const dialogRef = useModalDialog(onClose, Boolean(busy || checking));
  const maxTarget = Math.max(info.blocked ? info.until || 0 : 0, info.next_probe_at || 0, info.probation_until || 0);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const hasCountdown = maxTarget > nowSec;
  useEffect(() => {
    if (!hasCountdown) return undefined;
    const timer = window.setInterval(() => {
      const current = Math.floor(Date.now() / 1000);
      setNowSec(current);
      if (current >= maxTarget) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasCountdown, maxTarget]);
  const cooldown = Boolean(info.blocked && info.until && info.until > nowSec);
  const needsLogin = info.kind === "auth" || info.kind === "credentials";
  const canAct = Boolean(isActive || account?.id);
  const checks = Array.isArray(lastProbe?.checks) ? lastProbe.checks : [];
  const steps = Array.isArray(info.steps) ? info.steps : [];
  const roomId = info.operation?.room || "";
  const locationParts = [info.room_label, info.operation_label].filter(Boolean);
  return /*#__PURE__*/React.createElement("dialog", {
    ref: dialogRef,
    className: "modal wide safety-dialog",
    closedby: busy || checking ? "none" : "any",
    "aria-labelledby": "safety-dialog-title"
  }, /*#__PURE__*/React.createElement("div", {
    className: "safety-modal-head"
  }, /*#__PURE__*/React.createElement("div", {
    className: "safety-modal-title"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "shield",
    size: 16
  }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h3", {
    id: "safety-dialog-title"
  }, info.kind_label || "账号保护暂停"), /*#__PURE__*/React.createElement("p", {
    className: "safety-modal-sub"
  }, account?.name ? `${account.name} · ` : "", info.since ? `触发于 ${absoluteTime(info.since)}` : "已暂停部分操作以保护账号")))), /*#__PURE__*/React.createElement("div", {
    className: "safety-reason-box"
  }, /*#__PURE__*/React.createElement("strong", null, info.reason || "检测到平台验证或操作受限，已暂停自动化操作。")), steps.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "safety-steps"
  }, /*#__PURE__*/React.createElement("div", {
    className: "safety-section-label"
  }, "\u5EFA\u8BAE\u6B65\u9AA4"), /*#__PURE__*/React.createElement("ol", null, steps.map((step, index) => /*#__PURE__*/React.createElement("li", {
    key: index
  }, step)))), cooldown && /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u51B7\u5374\u4FDD\u62A4\u4E2D\uFF0C\u6700\u65E9\u4E8E ", absoluteTime(info.until), " \u81EA\u52A8\u6062\u590D\uFF08", formatCountdown(info.until, nowSec), "\uFF09\u3002"), lastProbe && /*#__PURE__*/React.createElement("div", {
    className: `safety-probe-box ${lastProbe.passed ? "ok" : "fail"}`,
    role: "status",
    "aria-live": "polite"
  }, /*#__PURE__*/React.createElement("div", {
    className: "safety-probe-summary"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: lastProbe.passed ? "check" : "alert",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, lastProbe.summary || (lastProbe.passed ? "账号状态检测通过" : "账号状态检测未通过")), lastProbe.at && /*#__PURE__*/React.createElement("small", null, absoluteTime(lastProbe.at))), checks.length > 0 && /*#__PURE__*/React.createElement("ul", {
    className: "safety-probe-checks"
  }, checks.map((item, idx) => /*#__PURE__*/React.createElement("li", {
    key: idx,
    className: item.ok ? "ok" : "fail"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: item.ok ? "check" : "alert",
    size: 12
  }), /*#__PURE__*/React.createElement("strong", null, item.name), /*#__PURE__*/React.createElement("span", null, item.detail))))), /*#__PURE__*/React.createElement("details", {
    className: "info-disclosure safety-tech"
  }, /*#__PURE__*/React.createElement("summary", null, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 12
  }), /*#__PURE__*/React.createElement("span", null, "\u66F4\u591A\u8BE6\u60C5\u4E0E\u624B\u52A8\u64CD\u4F5C")), /*#__PURE__*/React.createElement("div", {
    className: "info-disclosure-body"
  }, /*#__PURE__*/React.createElement("div", {
    className: "safety-meta-grid"
  }, info.scope_label && /*#__PURE__*/React.createElement("div", {
    className: "safety-meta-item"
  }, /*#__PURE__*/React.createElement("span", null, "\u4FDD\u62A4\u8303\u56F4"), /*#__PURE__*/React.createElement("strong", null, info.scope_label)), locationParts.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "safety-meta-item"
  }, /*#__PURE__*/React.createElement("span", null, "\u89E6\u53D1\u4F4D\u7F6E"), /*#__PURE__*/React.createElement("strong", null, locationParts.join(" · "))), !cooldown && info.next_probe_at && /*#__PURE__*/React.createElement("div", {
    className: "safety-meta-item"
  }, /*#__PURE__*/React.createElement("span", null, "\u4E0B\u6B21\u81EA\u52A8\u68C0\u6D4B"), /*#__PURE__*/React.createElement("strong", null, absoluteTime(info.next_probe_at), "\uFF08", formatCountdown(info.next_probe_at, nowSec), "\uFF09", typeof info.auto_recover_remaining === "number" && ` · 今日自动恢复剩余 ${info.auto_recover_remaining} 次`)), info.pace_multiplier > 1 && /*#__PURE__*/React.createElement("div", {
    className: "safety-meta-item"
  }, /*#__PURE__*/React.createElement("span", null, "\u4ECA\u65E5\u4FDD\u62A4\u964D\u901F"), /*#__PURE__*/React.createElement("strong", null, "\u4E92\u52A8\u95F4\u9694\u653E\u6162\u81F3 ", info.pace_multiplier, "\xD7", info.probation_until > nowSec ? `（观察期剩余 ${formatCountdown(info.probation_until, nowSec).replace("后", "")}）` : "")), !cooldown && !info.next_probe_at && (info.kind === "uncertain" || info.kind === "review") && /*#__PURE__*/React.createElement("div", {
    className: "safety-meta-item"
  }, /*#__PURE__*/React.createElement("span", null, "\u81EA\u52A8\u68C0\u6D4B\u72B6\u6001"), /*#__PURE__*/React.createElement("strong", null, "\u5DF2\u8FBE\u672C\u8F6E\u81EA\u52A8\u68C0\u6D4B\u6216\u4ECA\u65E5\u6062\u590D\u4E0A\u9650\uFF0C\u8BF7\u4EBA\u5DE5\u786E\u8BA4\u540E\u6062\u590D"))), (info.code !== undefined && info.code !== null || info.raw_message && info.raw_message !== info.reason) && /*#__PURE__*/React.createElement("div", {
    className: "safety-tech-body"
  }, info.code !== undefined && info.code !== null && /*#__PURE__*/React.createElement("div", null, "\u8FD4\u56DE\u4EE3\u7801\uFF1A", info.code), info.raw_message && info.raw_message !== info.reason && /*#__PURE__*/React.createElement("div", null, "\u5E73\u53F0\u8FD4\u56DE\uFF1A", info.raw_message)), /*#__PURE__*/React.createElement("div", {
    className: "safety-links-row"
  }, roomId && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onOpenLink("live", roomId),
    disabled: busy || checking
  }, "\u6253\u5F00\u5BF9\u5E94\u76F4\u64AD\u95F4"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onOpenLink("live", null),
    disabled: busy || checking
  }, "\u6253\u5F00 B \u7AD9\u76F4\u64AD\u9996\u9875"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => onOpenLink("security", null),
    disabled: busy || checking
  }, "\u8D26\u53F7\u5B89\u5168\u4E2D\u5FC3"), canAct && !needsLogin && !cooldown && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onResume,
    disabled: busy || checking
  }, busy ? "处理中…" : "确认已处理并恢复")))), /*#__PURE__*/React.createElement("div", {
    className: "modal-actions"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    autoFocus: !(canAct && (needsLogin || !cooldown)),
    onClick: () => dialogRef.current?.close(),
    disabled: busy || checking
  }, "\u5173\u95ED"), canAct && needsLogin && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    autoFocus: true,
    onClick: () => {
      onClose();
      onScan(account?.id || "");
    },
    disabled: busy
  }, "\u91CD\u65B0\u626B\u7801\u767B\u5F55"), canAct && !needsLogin && !cooldown && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    autoFocus: true,
    onClick: () => onCheck(true),
    disabled: busy || checking
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13,
    className: checking ? "spin" : ""
  }), checking ? "检测中…" : "检测并自动恢复"), !canAct && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary",
    autoFocus: true,
    onClick: () => dialogRef.current?.close()
  }, "\u77E5\u9053\u4E86")));
};
Object.assign(window, {
  Modal,
  QrModal,
  AddMemberModal,
  MedalsModal,
  ConfirmModal,
  RoomMenu,
  DiagnosticModal,
  SafetyModal
});
})();
