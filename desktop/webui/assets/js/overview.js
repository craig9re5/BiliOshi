/* BiliOshi JSX {"code_sha256":"5e8fa67d1ad24fa663f52857934f23f2c70348254422fe977a656811a4936432","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"overview.jsx","source_sha256":"e387fec1d799d98b125828b3ef5196b5f4b15081f1561643945f3c9e7d14f6a0"} */
(function () {
"use strict";
/* Overview and room detail. Labels describe verified state from the engine. */

const {
  Icon,
  relativeTime,
  absoluteTime,
  durationLabel,
  numberLabel
} = window;
const copyTimers = new WeakMap();
let lastCopyMessage = "";
function legacyCopyText(text) {
  const field = Object.assign(document.createElement("textarea"), {
    value: text
  });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
  }
}
function reportCopyStatus(button, ok) {
  const tip = button.nextElementSibling;
  window.clearTimeout(copyTimers.get(button));
  button.removeAttribute("data-copied");
  button.removeAttribute("data-failed");
  let message = ok ? "已复制" : "复制失败";
  if (message === lastCopyMessage) message += "\u00A0";
  lastCopyMessage = message;
  if (tip) tip.textContent = "";
  void button.offsetWidth;
  button.setAttribute(ok ? "data-copied" : "data-failed", "");
  window.requestAnimationFrame(() => {
    if (tip) tip.textContent = message;
  });
  copyTimers.set(button, window.setTimeout(() => {
    button.removeAttribute("data-copied");
    button.removeAttribute("data-failed");
    if (tip) tip.textContent = "";
  }, 1800));
}
async function copyTargetText(button, target) {
  const raw = target.matches?.("input, textarea") ? target.value : target.innerText || target.textContent || "";
  const text = String(raw).trim();
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);else if (!legacyCopyText(text)) throw new Error("Copy failed");
    reportCopyStatus(button, true);
  } catch {
    if (legacyCopyText(text)) reportCopyStatus(button, true);else reportCopyStatus(button, false);
  }
}
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  if ("CommandEvent" in window) {
    document.addEventListener("command", event => {
      if (event.command === "--copy" && event.source && event.target) {
        copyTargetText(event.source, event.target);
      }
    }, true);
  } else {
    document.addEventListener("click", event => {
      const button = event.target?.closest?.('button[command="--copy"]');
      if (!button) return;
      const target = document.getElementById(button.getAttribute("commandfor"));
      if (target) copyTargetText(button, target);
    });
  }
}
const Avatar = ({
  room,
  image,
  active = false
}) => /*#__PURE__*/React.createElement("span", {
  className: `avatar studio-portrait ${active ? "air" : ""}`,
  style: {
    background: room.color
  },
  "aria-hidden": "true"
}, image ? /*#__PURE__*/React.createElement("img", {
  src: image,
  alt: ""
}) : room.initial);
const TASK_ICONS = {
  watch: "eye",
  light: "medal",
  danmaku: "chat",
  like: "heart"
};
const ROOM_SCOPE_OPTIONS = [{
  value: "account",
  label: "按账号计划"
}, {
  value: "notify",
  label: "只提醒"
}, {
  value: "watch",
  label: "只看播"
}];
const RoomRow = React.memo(({
  room,
  selected,
  focusable,
  onSelect,
  onContextMenu,
  image,
  managing,
  checked,
  onToggleCheck
}) => {
  let subline = room.medal_name ? `${room.medal_name}${room.medal_level ? ` Lv.${room.medal_level}` : ""}` : `房间 ${room.room}`;
  if (room.live && !room.inactive && room.title) subline = room.title;else if (room.healthy) subline = `已连接 ${durationLabel(room.minutes)}${room.medal_name ? ` · ${room.medal_name}` : ""}`;
  const showDot = room.live && !room.inactive && !["保护暂停", "互动暂停"].includes(room.state);
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: `room ${managing ? "managing" : ""} ${checked || !managing && selected ? "selected" : ""} ${checked ? "batch-checked" : ""}`,
    role: "option",
    "aria-selected": managing ? checked : selected,
    tabIndex: focusable ? 0 : -1,
    "data-room": room.room,
    onClick: () => managing ? onToggleCheck(room.room) : onSelect(room.room),
    onContextMenu: event => !managing && onContextMenu(event, room.room)
  }, managing && /*#__PURE__*/React.createElement("span", {
    className: `room-check ${checked ? "checked" : ""}`,
    "aria-hidden": "true"
  }, checked && /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 11
  })), /*#__PURE__*/React.createElement(Avatar, {
    room: room,
    image: image,
    active: room.live && room.healthy
  }), /*#__PURE__*/React.createElement("span", {
    className: "room-main"
  }, /*#__PURE__*/React.createElement("span", {
    className: "room-name"
  }, /*#__PURE__*/React.createElement("span", null, room.name)), /*#__PURE__*/React.createElement("span", {
    className: "room-meta room-subline",
    title: subline
  }, subline)), /*#__PURE__*/React.createElement("span", {
    className: "room-side"
  }, /*#__PURE__*/React.createElement("span", {
    className: `studio-room-state ${room.tone === "warn" ? "warn" : room.healthy ? "live" : "muted"}`
  }, room.tone === "warn" ? /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 13
  }) : showDot ? /*#__PURE__*/React.createElement("i", {
    className: "state-dot",
    "aria-hidden": "true"
  }) : null, room.state)));
});
const DetailPanel = ({
  room,
  image,
  busy,
  accountName = "",
  accountScopeText = "",
  onAction,
  onOpen,
  onMore,
  moreOpen,
  onClearRoomBlock,
  onDismissTaskError,
  onDismissWatchWarning,
  onOpenSafety,
  onCheckOnly,
  onSetRoomScope,
  onOpenActivity,
  onBack,
  dimmed,
  selectedBatchCount = 0
}) => {
  const classes = `detail studio-detail${dimmed ? " detail-dim" : ""}`;
  if (!room) return /*#__PURE__*/React.createElement("aside", {
    className: classes,
    "aria-label": "\u76F4\u64AD\u95F4\u8BE6\u60C5"
  }, /*#__PURE__*/React.createElement("div", {
    className: "empty studio-detail-empty"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: dimmed ? "list" : "eye",
    size: 28
  }), /*#__PURE__*/React.createElement("strong", null, dimmed ? `已选择 ${selectedBatchCount} 位主播` : "从左侧选择一位主播"), /*#__PURE__*/React.createElement("span", null, dimmed ? "批量操作只作用于确认时选中的目标，右侧面板不会执行房间任务。" : "选择后查看该主播的任务与操作。筛选结果之外的房间不会在此处被误操作。")));
  const taskMap = Object.fromEntries((room.tasks || []).map(task => [task.key, task]));
  const operation = room.operation || {};
  const pending = Boolean(busy || operation.pending);
  const knownExperience = !room.tasks_stale && room.next_intimacy > 0 && Number.isFinite(room.intimacy);
  const progress = knownExperience ? Math.min(100, Math.max(0, room.intimacy / room.next_intimacy * 100)) : 0;
  const safetyHold = Boolean(room.protectedAccount || room.interactionPaused);
  const roomWatchOnly = room.watchMode === "notify" || room.watchMode === "watch";
  const modeText = {
    account: "按账号计划",
    notify: "只提醒（不自动看播、不发互动）",
    watch: "只看播（不发送弹幕或点赞）"
  }[room.watchMode] || "按账号计划";
  const taskRows = [{
    key: "watch",
    label: "观看直播",
    task: taskMap.watch,
    checked: Boolean(taskMap.watch?.done && !room.tasks_stale)
  }, {
    key: "light",
    label: "点亮粉丝牌",
    task: room.no_medal ? {
      text: "无粉丝牌"
    } : taskMap.light,
    checked: !room.no_medal && Boolean(taskMap.light?.done && !room.tasks_stale)
  }, {
    key: "danmaku",
    label: "发送弹幕",
    task: room.interactionPaused && !taskMap.danmaku?.done ? {
      text: "待核对"
    } : taskMap.danmaku,
    checked: Boolean(taskMap.danmaku?.done && !room.tasks_stale && !room.interactionPaused)
  }, {
    key: "like",
    label: "直播点赞",
    task: taskMap.like,
    checked: Boolean(taskMap.like?.done && !room.tasks_stale),
    manual: !taskMap.like?.done && !room.tasks_stale
  }];
  const completedCount = taskRows.filter(item => item.checked).length;
  let primaryButton;
  if (safetyHold || room.protectedAccount) {
    primaryButton = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onOpenSafety
    }, /*#__PURE__*/React.createElement(Icon, {
      name: "shield",
      size: 14
    }), "\u67E5\u770B\u539F\u56E0\u4E0E\u6062\u590D");
  } else if (roomWatchOnly && room.watchMode === "watch" && room.live) {
    primaryButton = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: pending,
      onClick: () => onAction("reconnect", room.room)
    }, /*#__PURE__*/React.createElement(Icon, {
      name: "play",
      size: 14
    }), "\u7EE7\u7EED\u770B\u64AD");
  } else {
    primaryButton = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: pending,
      onClick: () => onAction("redo", room.room, "all"),
      title: "\u5148\u9884\u89C8\u672C\u6B21\u8981\u8865\u505A\u7684\u516C\u5F00\u4E92\u52A8\uFF0C\u786E\u8BA4\u540E\u624D\u6267\u884C"
    }, /*#__PURE__*/React.createElement(Icon, {
      name: pending ? "refresh" : "check",
      size: 14,
      className: pending ? "spin" : ""
    }), pending ? "正在处理…" : "预览补做…");
  }
  return /*#__PURE__*/React.createElement("aside", {
    className: classes,
    "aria-label": "\u76F4\u64AD\u95F4\u8BE6\u60C5",
    "data-screen-label": `详情 · ${room.name}`
  }, /*#__PURE__*/React.createElement("div", {
    className: "studio-detail-inner",
    key: room.room
  }, /*#__PURE__*/React.createElement("div", {
    className: "roomMeta"
  }, onBack && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "mobile-back-btn",
    "aria-label": "\u8FD4\u56DE\u5217\u8868",
    title: "\u8FD4\u56DE\u5217\u8868",
    onClick: onBack
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "chevron",
    size: 16,
    className: "back-chevron"
  })), room.live && !room.inactive ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("span", {
    className: "live-pill"
  }, /*#__PURE__*/React.createElement("i", {
    "aria-hidden": "true"
  }), "LIVE"), room.healthy && /*#__PURE__*/React.createElement("span", {
    className: "watch-state-text"
  }, room.state), room.healthy && /*#__PURE__*/React.createElement("span", {
    className: "room-duration tnum"
  }, durationLabel(room.minutes))) : /*#__PURE__*/React.createElement("span", {
    className: "idle-state-text"
  }, /*#__PURE__*/React.createElement("i", {
    className: "state-dot off",
    "aria-hidden": "true"
  }), room.state), /*#__PURE__*/React.createElement("span", {
    className: "spacer"
  }), /*#__PURE__*/React.createElement("span", {
    className: "room-code-wrap"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "room-code-link",
    onClick: () => onOpen(room.room),
    title: "\u5728\u6D4F\u89C8\u5668\u6253\u5F00\u76F4\u64AD\u95F4"
  }, "\u623F\u95F4 ", /*#__PURE__*/React.createElement("span", {
    id: `room-code-${room.room}`
  }, room.room), /*#__PURE__*/React.createElement(Icon, {
    name: "external",
    size: 13
  })), /*#__PURE__*/React.createElement("span", {
    className: "copy-inline"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "copy-room-btn",
    command: "--copy",
    commandfor: `room-code-${room.room}`,
    "aria-label": "\u590D\u5236\u76F4\u64AD\u95F4\u53F7",
    title: "\u590D\u5236\u76F4\u64AD\u95F4\u53F7"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "copy",
    size: 12
  })), /*#__PURE__*/React.createElement("span", {
    className: "copy-tip",
    role: "status"
  }))), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: `btn ghost icon-button${moreOpen ? " active" : ""}`,
    title: "\u66F4\u591A\u64CD\u4F5C",
    "aria-label": "\u66F4\u591A\u64CD\u4F5C",
    "aria-haspopup": "menu",
    "aria-expanded": Boolean(moreOpen),
    onClick: onMore
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "more",
    size: 17
  }))), /*#__PURE__*/React.createElement("header", {
    className: "studio-title-block"
  }, /*#__PURE__*/React.createElement("h2", {
    className: "studio-room-name"
  }, room.name), /*#__PURE__*/React.createElement("p", null, room.live && !room.inactive ? room.title || "直播中" : `${room.state} · 上次状态仅供参考`), /*#__PURE__*/React.createElement("div", {
    className: "studio-scope-line"
  }, /*#__PURE__*/React.createElement("span", null, accountName ? `账号：${accountName} · ` : "", modeText), onOpenActivity && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: () => onOpenActivity({
      room: room.room
    })
  }, "\u67E5\u770B\u8FD0\u884C\u8BB0\u5F55"))), (safetyHold || room.connection_warning || room.watch_warning || room.task_error) && /*#__PURE__*/React.createElement("div", {
    className: `studio-note ${safetyHold || room.connection_warning ? "warn" : ""}`,
    role: "status"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("strong", null, room.interactionPaused ? "互动已暂停，看播继续" : room.protectedAccount ? "账号保护暂停" : "运行提示"), /*#__PURE__*/React.createElement("p", null, room.connection_warning || room.watch_warning || room.task_error || (room.interactionPaused ? "上一条公开互动的结果需要核对，已停止自动弹幕与点赞，直播观看不受影响。" : "账号当前暂停自动任务，可在核对平台状态后恢复。"))), /*#__PURE__*/React.createElement("div", {
    className: "studio-note-actions"
  }, safetyHold && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: onOpenSafety
  }, "\u67E5\u770B\u539F\u56E0\u4E0E\u6062\u590D"), !room.connection_warning && room.watch_warning && onDismissWatchWarning && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: pending,
    onClick: () => onDismissWatchWarning(room.room)
  }, "\u77E5\u9053\u4E86"), !room.connection_warning && room.task_error && !room.watch_warning && onDismissTaskError && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: pending,
    onClick: () => onDismissTaskError(room.room)
  }, "\u77E5\u9053\u4E86"))), Array.isArray(room.room_blocks) && room.room_blocks.map(block => /*#__PURE__*/React.createElement("div", {
    className: "studio-note warn",
    key: `${block.kind || "cap"}-${block.since || 0}`,
    role: "status"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("strong", null, block.kind_label || "单房间互动受限"), /*#__PURE__*/React.createElement("p", null, block.reason || "该直播间互动权限受限，不影响看播。")), onClearRoomBlock && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: pending,
    onClick: () => onClearRoomBlock(room.room, block.kind || null)
  }, "\u89E3\u9664\u9650\u5236"))), room.inactive && /*#__PURE__*/React.createElement("div", {
    className: "studio-note neutral"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("p", null, "\u6B64\u8D26\u53F7\u5F53\u524D\u672A\u8FD0\u884C\uFF0C\u663E\u793A\u4E0A\u6B21\u8BB0\u5F55\u3002\u72B6\u6001\u68C0\u67E5\u4E0E\u624B\u52A8\u8865\u505A\u524D\u4F1A\u5148\u91CD\u65B0\u6838\u5BF9\u5B9E\u65F6\u8FDB\u5EA6\u3002"))), /*#__PURE__*/React.createElement("section", {
    className: "studio-level",
    "aria-label": "\u7C89\u4E1D\u724C\u8FDB\u5EA6"
  }, /*#__PURE__*/React.createElement("div", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("div", {
    className: "studio-level-head"
  }, /*#__PURE__*/React.createElement("h3", null, /*#__PURE__*/React.createElement("small", null, "\u7C89\u4E1D\u724C"), room.medal_name || "未持有粉丝牌", room.medal_name && room.medal_level ? /*#__PURE__*/React.createElement("span", {
    className: "level-num"
  }, "Lv.", room.medal_level) : null), /*#__PURE__*/React.createElement("span", {
    className: "level-points tnum"
  }, knownExperience ? numberLabel(room.intimacy) : "—", " ", /*#__PURE__*/React.createElement("small", null, "/ ", room.next_intimacy ? numberLabel(room.next_intimacy) : "—"))), /*#__PURE__*/React.createElement("div", {
    className: "bar studio-level-bar",
    role: "progressbar",
    "aria-label": "\u7C89\u4E1D\u724C\u5347\u7EA7\u8FDB\u5EA6",
    "aria-valuenow": knownExperience ? room.intimacy : 0,
    "aria-valuemin": 0,
    "aria-valuemax": room.next_intimacy || 1
  }, /*#__PURE__*/React.createElement("i", {
    style: {
      width: `${progress}%`
    }
  }))), /*#__PURE__*/React.createElement("div", {
    className: "studio-gain-block"
  }, /*#__PURE__*/React.createElement("small", null, "\u4ECA\u65E5\u4EB2\u5BC6\u5EA6"), /*#__PURE__*/React.createElement("strong", {
    className: "tnum"
  }, room.gain === null ? "—" : `+${numberLabel(room.gain)}`))), /*#__PURE__*/React.createElement("section", {
    className: "studio-room-scope",
    "aria-label": "\u623F\u95F4\u8FD0\u884C\u8303\u56F4"
  }, /*#__PURE__*/React.createElement("div", {
    className: "room-scope-label"
  }, /*#__PURE__*/React.createElement("b", null, "\u623F\u95F4\u8FD0\u884C\u8303\u56F4"), /*#__PURE__*/React.createElement("span", null, "\u53EA\u6536\u7A84\u8D26\u53F7\u6743\u9650\uFF0C\u4E0D\u4F1A\u6269\u5927\u81EA\u52A8\u80FD\u529B")), /*#__PURE__*/React.createElement("div", {
    className: "room-scope-segment",
    role: "group",
    "aria-label": "\u9009\u62E9\u623F\u95F4\u8FD0\u884C\u8303\u56F4"
  }, ROOM_SCOPE_OPTIONS.map(option => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: option.value,
    "aria-pressed": room.watchMode === option.value,
    className: room.watchMode === option.value ? "active" : "",
    disabled: pending || !onSetRoomScope,
    onClick: () => onSetRoomScope(room.room, option.value)
  }, option.label)))), /*#__PURE__*/React.createElement("section", {
    className: "tasks studio-tasks"
  }, /*#__PURE__*/React.createElement("div", {
    className: "studio-task-title"
  }, /*#__PURE__*/React.createElement("h3", null, "\u4ECA\u65E5\u5E94\u63F4 ", /*#__PURE__*/React.createElement("small", null, room.tasks_stale ? "等待更新" : `${completedCount} / 4 已完成`)), primaryButton), /*#__PURE__*/React.createElement("div", {
    className: "studio-task-list"
  }, taskRows.map(item => /*#__PURE__*/React.createElement("div", {
    className: "studio-task-row",
    key: item.key
  }, /*#__PURE__*/React.createElement("span", {
    className: "studio-task-name"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: TASK_ICONS[item.key],
    size: 17
  }), item.label), /*#__PURE__*/React.createElement("span", {
    className: "studio-task-value"
  }, item.manual && /*#__PURE__*/React.createElement("small", {
    className: "manual-tag"
  }, "\u624B\u52A8"), /*#__PURE__*/React.createElement("span", {
    className: !item.task?.text ? "muted-val" : ""
  }, item.task?.text || "待更新"), item.checked ? /*#__PURE__*/React.createElement("span", {
    className: "task-ok",
    "aria-label": "\u5DF2\u5B8C\u6210"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 12
  })) : /*#__PURE__*/React.createElement("span", {
    className: "task-todo",
    "aria-hidden": "true"
  })))))), /*#__PURE__*/React.createElement("div", {
    className: "studio-detail-footer"
  }, /*#__PURE__*/React.createElement("div", {
    className: "btn-row"
  }, onCheckOnly && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    disabled: pending,
    onClick: () => onCheckOnly(room.room)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13
  }), "\u4EC5\u6838\u5BF9\u8FDB\u5EA6"), room.live && !room.inactive && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn ghost",
    disabled: pending || Boolean(room.actions.reconnect),
    title: room.actions.reconnect || "",
    onClick: () => onAction("reconnect", room.room)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "reconnect",
    size: 13
  }), "\u91CD\u65B0\u8FDE\u63A5")), operation.message && /*#__PURE__*/React.createElement("p", {
    className: "studio-operation-msg",
    role: "status"
  }, operation.message), room.inactive && accountScopeText && /*#__PURE__*/React.createElement("p", {
    className: "studio-operation-msg"
  }, accountScopeText))));
};
const OverviewActions = ({
  signedIn = true,
  blocked = false,
  onStartWatch,
  onOpenLogin,
  onOpenSafety
}) => {
  if (!signedIn) return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn primary sm",
    onClick: onOpenLogin
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "qr",
    size: 13
  }), "\u626B\u7801\u767B\u5F55");
  if (blocked) return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onOpenSafety
  }, "\u67E5\u770B\u539F\u56E0");
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onStartWatch
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "play",
    size: 13
  }), "\u5F00\u542F\u76F4\u64AD\u76D1\u63A7");
};
const Overview = ({
  rooms,
  selectedId,
  onSelect,
  paused,
  globalPaused,
  viewedRunning = true,
  multiAccount = false,
  autoWatch = true,
  onEnableAutoWatch,
  accountName = "",
  accountScopeText = "",
  blocked = false,
  onStartWatch,
  onOpenLogin,
  onOpenSafety,
  onAction,
  onOpen,
  onAddMember,
  onSyncMedals,
  onRemove,
  onContextMenu,
  menuRoom,
  menuMode,
  busyRoom,
  controlBusy,
  error,
  recovery,
  onRecovery,
  interval,
  lastCheck,
  checking,
  images,
  signedIn,
  closing,
  bridgeConnected,
  onBatchRemove,
  onClearRoomBlock,
  onDismissTaskError,
  onDismissWatchWarning,
  onCheckOnly,
  onSetRoomScope,
  onOpenActivity,
  batchResetSignal = 0
}) => {
  const [managing, setManaging] = React.useState(false);
  const [selectedBatch, setSelectedBatch] = React.useState(() => new Set());
  const [roomQuery, setRoomQuery] = React.useState("");
  const [roomFilter, setRoomFilter] = React.useState("all");
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const searchInputRef = React.useRef(null);
  const listRef = React.useRef(null);
  React.useEffect(() => {
    setManaging(false);
    setSelectedBatch(new Set());
    setMobileOpen(false);
  }, [batchResetSignal]);
  React.useEffect(() => {
    const onKeyDown = event => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setMobileOpen(false);
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
      } else if (event.key === "Escape" && mobileOpen && window.matchMedia?.("(max-width:900px)").matches) {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);
  const liveCount = rooms.filter(r => r.live && !r.inactive).length;
  const warnCount = rooms.filter(r => r.tone === "warn" || r.interactionPaused).length;
  const keyword = roomQuery.trim().toLowerCase();
  const filteredRooms = React.useMemo(() => rooms.filter(r => {
    if (roomFilter === "live" && !(r.live && !r.inactive)) return false;
    if (roomFilter === "warn" && !(r.tone === "warn" || r.interactionPaused)) return false;
    if (!keyword) return true;
    return [r.name, r.title, r.medal_name, r.area_name, r.room, r.uid].some(field => String(field || "").toLowerCase().includes(keyword));
  }), [rooms, roomFilter, keyword]);
  React.useEffect(() => {
    setSelectedBatch(current => {
      const allowed = new Set(rooms.map(room => room.room));
      const next = new Set([...current].filter(id => allowed.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [rooms]);
  const selected = filteredRooms.find(room => room.room === selectedId) || null;
  React.useEffect(() => {
    if (mobileOpen && !selected && !managing) setMobileOpen(false);
  }, [mobileOpen, selected, managing]);
  const toggleCheck = React.useCallback(roomId => {
    setSelectedBatch(current => {
      const next = new Set(current);
      if (next.has(roomId)) next.delete(roomId);else next.add(roomId);
      return next;
    });
  }, []);
  const selectFiltered = () => {
    const allSelected = filteredRooms.length > 0 && filteredRooms.every(room => selectedBatch.has(room.room));
    setSelectedBatch(current => {
      const next = allSelected ? new Set([...current].filter(id => !filteredRooms.some(r => r.room === id))) : new Set(current);
      if (!allSelected) for (const room of filteredRooms) next.add(room.room);
      return next;
    });
  };
  const handleBatchRemove = () => {
    if (selectedBatch.size === 0 || typeof onBatchRemove !== "function") return;
    onBatchRemove(rooms.filter(room => selectedBatch.has(room.room)));
  };
  const handleRowSelect = id => {
    onSelect(id);
    setMobileOpen(true);
  };
  const onRoomKey = event => {
    if (!filteredRooms.length) return;
    if (event.key === " " && managing) {
      const focused = event.target.closest?.(".room");
      if (focused) {
        event.preventDefault();
        toggleCheck(Number(focused.dataset.room));
      }
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const focused = event.target.closest?.(".room");
    const current = focused ? Number(focused.dataset.room) : selectedId;
    const index = filteredRooms.findIndex(room => room.room === current);
    const next = event.key === "Home" ? 0 : event.key === "End" ? filteredRooms.length - 1 : index < 0 ? 0 : (index + (event.key === "ArrowDown" ? 1 : -1) + filteredRooms.length) % filteredRooms.length;
    const nextRoom = filteredRooms[next];
    if (!managing) onSelect(nextRoom.room);
    event.currentTarget.querySelector(`[data-room="${nextRoom.room}"]`)?.focus();
  };

  // Selection is resolved inside the filtered result set. When search or filter
  // hides the previously selected room, the detail panel clears immediately.
  const fallbackFocus = selected || filteredRooms[0] || null;
  const readOnlyInactive = Boolean(multiAccount && !viewedRunning && !globalPaused);
  const showErrorBanner = Boolean(error || recovery?.action === "login" || recovery?.action === "resume_global");
  const bannerMessage = error || recovery?.message || (!signedIn ? "请先登录 B 站账号以开始直播监控" : "");
  const cadence = readOnlyInactive ? lastCheck ? `当前未开启直播监控 · 上次记录 ${relativeTime(lastCheck)}` : "当前未开启直播监控 · 状态来自上次记录" : `每 ${interval} 分钟检查一次${lastCheck ? ` · 上次检查 ${relativeTime(lastCheck)}` : ""}`;
  return /*#__PURE__*/React.createElement(React.Fragment, null, showErrorBanner && /*#__PURE__*/React.createElement("div", {
    className: "banner studio-banner",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: recovery?.action === "login" ? "user" : "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, bannerMessage), recovery?.action && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onRecovery
  }, recovery.label || "查看详情")), readOnlyInactive && !showErrorBanner && /*#__PURE__*/React.createElement("div", {
    className: "view-status-bar studio-inactive-bar",
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, "\u5F53\u524D\u672A\u5F00\u542F\u76F4\u64AD\u76D1\u63A7\uFF0C\u72B6\u6001\u6765\u81EA\u4E0A\u6B21\u8BB0\u5F55", lastCheck ? `（${relativeTime(lastCheck)}）` : "", "\u3002\u5217\u8868\u7BA1\u7406\u4ECD\u53EF\u6B63\u5E38\u4F7F\u7528\uFF0C\u624B\u52A8\u4EFB\u52A1\u4F1A\u5148\u91CD\u65B0\u6838\u5BF9\u3002"), signedIn && onStartWatch && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: onStartWatch,
    disabled: controlBusy || closing
  }, "\u5F00\u542F\u76D1\u63A7")), /*#__PURE__*/React.createElement("div", {
    className: `workspace studio-workspace ${mobileOpen ? "mobile-open" : ""}`
  }, /*#__PURE__*/React.createElement("section", {
    className: "list studio-list",
    "aria-label": "\u5173\u6CE8\u7684\u76F4\u64AD\u95F4",
    ref: listRef
  }, /*#__PURE__*/React.createElement("header", {
    className: "list-head studio-list-head"
  }, /*#__PURE__*/React.createElement("h1", {
    className: "studio-list-title"
  }, "\u6211\u7684\u5173\u6CE8 ", /*#__PURE__*/React.createElement("span", {
    className: "studio-count"
  }, rooms.length)), /*#__PURE__*/React.createElement("span", {
    className: "spacer"
  }), /*#__PURE__*/React.createElement("div", {
    className: "list-head-actions"
  }, managing ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: () => {
      setManaging(false);
      setSelectedBatch(new Set());
    }
  }, "\u9000\u51FA\u6279\u91CF") : /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "icon-btn-quiet",
    "aria-label": "\u6279\u91CF\u7BA1\u7406",
    title: "\u6279\u91CF\u7BA1\u7406",
    disabled: !rooms.length || closing,
    onClick: () => setManaging(true)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "list",
    size: 17
  })), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn studio-add-btn",
    onClick: onAddMember,
    disabled: closing
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "plus",
    size: 14
  }), "\u6DFB\u52A0\u4E3B\u64AD"))), /*#__PURE__*/React.createElement("div", {
    className: "list-toolbar studio-list-toolbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "search-box studio-search-box"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "search",
    size: 14
  }), /*#__PURE__*/React.createElement("input", {
    ref: searchInputRef,
    className: "search-input",
    value: roomQuery,
    onChange: e => setRoomQuery(e.target.value),
    onKeyDown: e => {
      if (e.key === "Escape" && roomQuery) {
        e.stopPropagation();
        setRoomQuery("");
      }
      if (e.key === "Enter" && filteredRooms.length) {
        e.preventDefault();
        handleRowSelect(filteredRooms[0].room);
      }
    },
    "aria-label": "\u7B5B\u9009\u76F4\u64AD\u95F4",
    placeholder: "\u641C\u7D22\u4E3B\u64AD\u3001\u6807\u9898\u6216\u623F\u95F4\u53F7"
  }), roomQuery && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "search-clear",
    "aria-label": "\u6E05\u9664\u641C\u7D22",
    onClick: () => setRoomQuery("")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "close",
    size: 11
  }))), !roomQuery && /*#__PURE__*/React.createElement("kbd", {
    className: "search-kbd"
  }, "Ctrl F")), /*#__PURE__*/React.createElement("div", {
    className: "studio-filter-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "studio-filters",
    role: "group",
    "aria-label": "\u72B6\u6001\u7B5B\u9009"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    "aria-pressed": roomFilter === "all",
    className: roomFilter === "all" ? "active" : "",
    onClick: () => setRoomFilter("all")
  }, "\u5168\u90E8 ", /*#__PURE__*/React.createElement("span", null, rooms.length)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    "aria-pressed": roomFilter === "live",
    className: roomFilter === "live" ? "active" : "",
    onClick: () => setRoomFilter("live")
  }, "\u76F4\u64AD\u4E2D ", /*#__PURE__*/React.createElement("span", null, liveCount)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    "aria-pressed": roomFilter === "warn",
    className: roomFilter === "warn" ? "active" : "",
    onClick: () => setRoomFilter("warn")
  }, "\u9700\u5904\u7406 ", /*#__PURE__*/React.createElement("span", null, warnCount))), onSyncMedals && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "sync-medal-link",
    onClick: onSyncMedals,
    disabled: !signedIn || closing,
    title: "\u4ECE\u5DF2\u6709\u7C89\u4E1D\u724C\u540C\u6B65\u4E3B\u64AD"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, "\u540C\u6B65\u7C89\u4E1D\u724C"))), managing && /*#__PURE__*/React.createElement("div", {
    className: "studio-batch-bar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "batch-select-row"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: selectFiltered
  }, "\u5168\u9009\u5F53\u524D\u7ED3\u679C (", filteredRooms.length, ")"), /*#__PURE__*/React.createElement("span", {
    "aria-hidden": "true"
  }, "\xB7"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: () => setSelectedBatch(selectedBatch.size === rooms.length ? new Set() : new Set(rooms.map(r => r.room)))
  }, selectedBatch.size === rooms.length && rooms.length ? "清空全选" : `选择全部关注 (${rooms.length})`)), /*#__PURE__*/React.createElement("div", {
    className: "between batch-remove-row"
  }, /*#__PURE__*/React.createElement("span", null, "\u5DF2\u9009 ", selectedBatch.size, " \u4F4D"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn danger sm",
    disabled: selectedBatch.size === 0 || closing,
    onClick: handleBatchRemove
  }, "\u79FB\u9664\u6240\u9009 (", selectedBatch.size, ")"))), /*#__PURE__*/React.createElement("div", {
    className: "rooms studio-rooms",
    role: "listbox",
    "aria-label": "\u76F4\u64AD\u95F4\u5217\u8868",
    "aria-multiselectable": managing ? "true" : "false",
    onKeyDown: onRoomKey
  }, !rooms.length ? /*#__PURE__*/React.createElement("div", {
    className: "empty list-empty"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "monitor",
    size: 24
  }), /*#__PURE__*/React.createElement("strong", null, "\u8FD8\u6CA1\u6709\u5173\u6CE8\u4E3B\u64AD"), /*#__PURE__*/React.createElement("span", null, "\u6DFB\u52A0\u4E3B\u64AD\u6216\u540C\u6B65\u7C89\u4E1D\u724C\u540E\uFF0C\u5C06\u6309\u5F53\u524D\u8D26\u53F7\u8BA1\u5212\u8FD0\u884C"), /*#__PURE__*/React.createElement("div", {
    className: "empty-actions"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm primary",
    onClick: onAddMember
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "plus",
    size: 12
  }), "\u6DFB\u52A0\u4E3B\u64AD"))) : !filteredRooms.length ? /*#__PURE__*/React.createElement("div", {
    className: "empty list-empty"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "search",
    size: 22
  }), /*#__PURE__*/React.createElement("strong", null, "\u6CA1\u6709\u5339\u914D\u7684\u76F4\u64AD\u95F4"), /*#__PURE__*/React.createElement("span", null, "\u53F3\u4FA7\u5DF2\u6E05\u7A7A\uFF0C\u4E0D\u4F1A\u8BEF\u64CD\u4F5C\u88AB\u7B5B\u6389\u7684\u623F\u95F4"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => {
      setRoomQuery("");
      setRoomFilter("all");
    }
  }, "\u6E05\u9664\u7B5B\u9009")) : filteredRooms.map(room => /*#__PURE__*/React.createElement(RoomRow, {
    key: room.room,
    room: room,
    selected: room.room === selected?.room,
    focusable: fallbackFocus?.room === room.room,
    image: images[room.uid],
    onSelect: handleRowSelect,
    onContextMenu: onContextMenu,
    managing: managing,
    checked: selectedBatch.has(room.room),
    onToggleCheck: toggleCheck
  }))), /*#__PURE__*/React.createElement("div", {
    className: "studio-cadence-note"
  }, checking ? "正在检查直播状态…" : cadence)), /*#__PURE__*/React.createElement(DetailPanel, {
    room: selected,
    image: images[selected?.uid],
    busy: busyRoom === selected?.room,
    accountName: accountName,
    accountScopeText: accountScopeText,
    onAction: onAction,
    onOpen: onOpen,
    onClearRoomBlock: onClearRoomBlock,
    onDismissTaskError: onDismissTaskError,
    onDismissWatchWarning: onDismissWatchWarning,
    onOpenSafety: onOpenSafety,
    onCheckOnly: onCheckOnly,
    onSetRoomScope: onSetRoomScope,
    onOpenActivity: onOpenActivity,
    onBack: () => setMobileOpen(false),
    dimmed: managing,
    selectedBatchCount: selectedBatch.size,
    moreOpen: Boolean(selected && menuMode === "overflow" && menuRoom === selected.room),
    onMore: event => {
      if (selected) onContextMenu(event, selected.room, "overflow");
    }
  })));
};
Object.assign(window, {
  Overview,
  OverviewActions,
  Avatar
});
})();
