/* Overview and room detail. Labels describe verified state from the engine. */

const { Icon, relativeTime, absoluteTime, durationLabel, numberLabel } = window;

const copyTimers = new WeakMap();
let lastCopyMessage = "";

function legacyCopyText(text) {
  const field = Object.assign(document.createElement("textarea"), { value: text });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try { return document.execCommand("copy"); } finally { field.remove(); }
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
  window.requestAnimationFrame(() => { if (tip) tip.textContent = message; });
  copyTimers.set(button, window.setTimeout(() => {
    button.removeAttribute("data-copied");
    button.removeAttribute("data-failed");
    if (tip) tip.textContent = "";
  }, 1800));
}

async function copyTargetText(button, target) {
  const raw = target.matches?.("input, textarea") ? target.value : (target.innerText || target.textContent || "");
  const text = String(raw).trim();
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else if (!legacyCopyText(text)) throw new Error("Copy failed");
    reportCopyStatus(button, true);
  } catch {
    if (legacyCopyText(text)) reportCopyStatus(button, true);
    else reportCopyStatus(button, false);
  }
}

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  if ("CommandEvent" in window) {
    document.addEventListener("command", (event) => {
      if (event.command === "--copy" && event.source && event.target) {
        copyTargetText(event.source, event.target);
      }
    }, true);
  } else {
    document.addEventListener("click", (event) => {
      const button = event.target?.closest?.('button[command="--copy"]');
      if (!button) return;
      const target = document.getElementById(button.getAttribute("commandfor"));
      if (target) copyTargetText(button, target);
    });
  }
}

const Avatar = ({ room, image, active = false }) => (
  <span className={`avatar studio-portrait ${active ? "air" : ""}`} style={{ background: room.color }} aria-hidden="true">
    {image ? <img src={image} alt="" /> : room.initial}
  </span>
);

const TASK_ICONS = {
  watch: "eye",
  light: "medal",
  danmaku: "chat",
  like: "heart",
};

const ROOM_SCOPE_OPTIONS = [
  { value: "account", label: "按账号计划" },
  { value: "notify", label: "只提醒" },
  { value: "watch", label: "只看播" },
];

const RoomRow = React.memo(({ room, selected, focusable, onSelect, onContextMenu, image, managing, checked, onToggleCheck }) => {
  let subline = room.medal_name ? `${room.medal_name}${room.medal_level ? ` Lv.${room.medal_level}` : ""}` : `房间 ${room.room}`;
  if (room.live && !room.inactive && room.title) subline = room.title;
  else if (room.healthy) subline = `已连接 ${durationLabel(room.minutes)}${room.medal_name ? ` · ${room.medal_name}` : ""}`;
  const showDot = room.live && !room.inactive && !["保护暂停", "互动暂停"].includes(room.state);
  return (
    <button type="button" className={`room ${managing ? "managing" : ""} ${checked || (!managing && selected) ? "selected" : ""} ${checked ? "batch-checked" : ""}`}
      role="option" aria-selected={managing ? checked : selected} tabIndex={focusable ? 0 : -1}
      data-room={room.room} onClick={() => (managing ? onToggleCheck(room.room) : onSelect(room.room))}
      onContextMenu={(event) => !managing && onContextMenu(event, room.room)}>
      {managing && <span className={`room-check ${checked ? "checked" : ""}`} aria-hidden="true">
        {checked && <Icon name="check" size={11} />}
      </span>}
      <Avatar room={room} image={image} active={room.live && room.healthy} />
      <span className="room-main">
        <span className="room-name"><span>{room.name}</span></span>
        <span className="room-meta room-subline" title={subline}>{subline}</span>
      </span>
      <span className="room-side">
        <span className={`studio-room-state ${room.tone === "warn" ? "warn" : room.healthy ? "live" : "muted"}`}>
          {room.tone === "warn" ? <Icon name="alert" size={13} /> : showDot ? <i className="state-dot" aria-hidden="true" /> : null}
          {room.state}
        </span>
      </span>
    </button>
  );
});

const DetailPanel = ({
  room, image, busy, accountName = "", accountScopeText = "", onAction, onOpen, onMore, moreOpen,
  onClearRoomBlock, onDismissTaskError, onDismissWatchWarning, onOpenSafety, onCheckOnly,
  onSetRoomScope, onOpenActivity, onBack, dimmed, selectedBatchCount = 0,
}) => {
  const classes = `detail studio-detail${dimmed ? " detail-dim" : ""}`;
  if (!room) return (
    <aside className={classes} aria-label="直播间详情">
      <div className="empty studio-detail-empty">
        <Icon name={dimmed ? "list" : "eye"} size={28} />
        <strong>{dimmed ? `已选择 ${selectedBatchCount} 位主播` : "从左侧选择一位主播"}</strong>
        <span>{dimmed ? "批量操作只作用于确认时选中的目标，右侧面板不会执行房间任务。" : "选择后查看该主播的任务与操作。筛选结果之外的房间不会在此处被误操作。"}</span>
      </div>
    </aside>
  );
  const taskMap = Object.fromEntries((room.tasks || []).map((task) => [task.key, task]));
  const operation = room.operation || {};
  const pending = Boolean(busy || operation.pending);
  const knownExperience = !room.tasks_stale && room.next_intimacy > 0 && Number.isFinite(room.intimacy);
  const progress = knownExperience ? Math.min(100, Math.max(0, room.intimacy / room.next_intimacy * 100)) : 0;
  const safetyHold = Boolean(room.protectedAccount || room.interactionPaused);
  const roomWatchOnly = room.watchMode === "notify" || room.watchMode === "watch";
  const modeText = { account: "按账号计划", notify: "只提醒（不自动看播、不发互动）", watch: "只看播（不发送弹幕或点赞）" }[room.watchMode] || "按账号计划";

  const taskRows = [
    { key: "watch", label: "观看直播", task: taskMap.watch, checked: Boolean(taskMap.watch?.done && !room.tasks_stale) },
    { key: "light", label: "点亮粉丝牌", task: room.no_medal ? { text: "无粉丝牌" } : taskMap.light, checked: !room.no_medal && Boolean(taskMap.light?.done && !room.tasks_stale) },
    { key: "danmaku", label: "发送弹幕", task: room.interactionPaused && !taskMap.danmaku?.done ? { text: "待核对" } : taskMap.danmaku, checked: Boolean(taskMap.danmaku?.done && !room.tasks_stale && !room.interactionPaused) },
    { key: "like", label: "直播点赞", task: taskMap.like, checked: Boolean(taskMap.like?.done && !room.tasks_stale), manual: !taskMap.like?.done && !room.tasks_stale },
  ];
  const completedCount = taskRows.filter((item) => item.checked).length;

  let primaryButton;
  if (safetyHold || room.protectedAccount) {
    primaryButton = <button type="button" className="btn primary" onClick={onOpenSafety}><Icon name="shield" size={14} />查看原因与恢复</button>;
  } else if (roomWatchOnly && room.watchMode === "watch" && room.live) {
    primaryButton = <button type="button" className="btn primary" disabled={pending} onClick={() => onAction("reconnect", room.room)}><Icon name="play" size={14} />继续看播</button>;
  } else {
    primaryButton = (
      <button type="button" className="btn primary" disabled={pending} onClick={() => onAction("redo", room.room, "all")}
        title="先预览本次要补做的公开互动，确认后才执行">
        <Icon name={pending ? "refresh" : "check"} size={14} className={pending ? "spin" : ""} />
        {pending ? "正在处理…" : "预览补做…"}
      </button>
    );
  }

  return (
    <aside className={classes} aria-label="直播间详情" data-screen-label={`详情 · ${room.name}`}>
      <div className="studio-detail-inner" key={room.room}>
        <div className="roomMeta">
          {onBack && <button type="button" className="mobile-back-btn" aria-label="返回列表" title="返回列表" onClick={onBack}><Icon name="chevron" size={16} className="back-chevron" /></button>}
          {room.live && !room.inactive ? (
            <>
              <span className="live-pill"><i aria-hidden="true" />LIVE</span>
              {room.healthy && <span className="watch-state-text">{room.state}</span>}
              {room.healthy && <span className="room-duration tnum">{durationLabel(room.minutes)}</span>}
            </>
          ) : (
            <span className="idle-state-text"><i className="state-dot off" aria-hidden="true" />{room.state}</span>
          )}
          <span className="spacer" />
          <span className="room-code-wrap">
            <button type="button" className="room-code-link" onClick={() => onOpen(room.room)} title="在浏览器打开直播间">
              房间 <span id={`room-code-${room.room}`}>{room.room}</span><Icon name="external" size={13} />
            </button>
            <span className="copy-inline">
              <button type="button" className="copy-room-btn" command="--copy" commandfor={`room-code-${room.room}`} aria-label="复制直播间号" title="复制直播间号">
                <Icon name="copy" size={12} />
              </button>
              <span className="copy-tip" role="status" />
            </span>
          </span>
          <button type="button" className={`btn ghost icon-button${moreOpen ? " active" : ""}`} title="更多操作"
            aria-label="更多操作" aria-haspopup="menu" aria-expanded={Boolean(moreOpen)}
            onClick={onMore}><Icon name="more" size={17} /></button>
        </div>

        <header className="studio-title-block">
          <h2 className="studio-room-name">{room.name}</h2>
          <p>{room.live && !room.inactive ? (room.title || "直播中") : `${room.state} · 上次状态仅供参考`}</p>
          <div className="studio-scope-line">
            <span>{accountName ? `账号：${accountName} · ` : ""}{modeText}</span>
            {onOpenActivity && <button type="button" className="link-btn" onClick={() => onOpenActivity({ room: room.room })}>查看运行记录</button>}
          </div>
        </header>

        {(safetyHold || room.connection_warning || room.watch_warning || room.task_error) && (
          <div className={`studio-note ${safetyHold || room.connection_warning ? "warn" : ""}`} role="status">
            <div className="grow">
              <strong>{room.interactionPaused ? "互动已暂停，看播继续" : room.protectedAccount ? "账号保护暂停" : "运行提示"}</strong>
              <p>{room.connection_warning || room.watch_warning || room.task_error || (room.interactionPaused
                ? "上一条公开互动的结果需要核对，已停止自动弹幕与点赞，直播观看不受影响。"
                : "账号当前暂停自动任务，可在核对平台状态后恢复。")}</p>
            </div>
            <div className="studio-note-actions">
              {(safetyHold) && <button type="button" className="btn sm primary" onClick={onOpenSafety}>查看原因与恢复</button>}
              {!room.connection_warning && room.watch_warning && onDismissWatchWarning && (
                <button type="button" className="btn sm" disabled={pending} onClick={() => onDismissWatchWarning(room.room)}>知道了</button>
              )}
              {!room.connection_warning && room.task_error && !room.watch_warning && onDismissTaskError && (
                <button type="button" className="btn sm" disabled={pending} onClick={() => onDismissTaskError(room.room)}>知道了</button>
              )}
            </div>
          </div>
        )}

        {Array.isArray(room.room_blocks) && room.room_blocks.map((block) => (
          <div className="studio-note warn" key={`${block.kind || "cap"}-${block.since || 0}`} role="status">
            <div className="grow"><strong>{block.kind_label || "单房间互动受限"}</strong><p>{block.reason || "该直播间互动权限受限，不影响看播。"}</p></div>
            {onClearRoomBlock && <button type="button" className="btn sm" disabled={pending} onClick={() => onClearRoomBlock(room.room, block.kind || null)}>解除限制</button>}
          </div>
        ))}

        {room.inactive && (
          <div className="studio-note neutral"><div className="grow"><p>此账号当前未运行，显示上次记录。状态检查与手动补做前会先重新核对实时进度。</p></div></div>
        )}

        <section className="studio-level" aria-label="粉丝牌进度">
          <div className="grow">
            <div className="studio-level-head">
              <h3><small>粉丝牌</small>{room.medal_name || "未持有粉丝牌"}{room.medal_name && room.medal_level ? <span className="level-num">Lv.{room.medal_level}</span> : null}</h3>
              <span className="level-points tnum">{knownExperience ? numberLabel(room.intimacy) : "—"} <small>/ {room.next_intimacy ? numberLabel(room.next_intimacy) : "—"}</small></span>
            </div>
            <div className="bar studio-level-bar" role="progressbar" aria-label="粉丝牌升级进度"
              aria-valuenow={knownExperience ? room.intimacy : 0} aria-valuemin={0} aria-valuemax={room.next_intimacy || 1}>
              <i style={{ width: `${progress}%` }} />
            </div>
          </div>
          <div className="studio-gain-block">
            <small>今日亲密度</small>
            <strong className="tnum">{room.gain === null ? "—" : `+${numberLabel(room.gain)}`}</strong>
          </div>
        </section>

        <section className="studio-room-scope" aria-label="房间运行范围">
          <div className="room-scope-label"><b>房间运行范围</b><span>只收窄账号权限，不会扩大自动能力</span></div>
          <div className="room-scope-segment" role="group" aria-label="选择房间运行范围">
            {ROOM_SCOPE_OPTIONS.map((option) => (
              <button type="button" key={option.value} aria-pressed={room.watchMode === option.value}
                className={room.watchMode === option.value ? "active" : ""} disabled={pending || !onSetRoomScope}
                onClick={() => onSetRoomScope(room.room, option.value)}>{option.label}</button>
            ))}
          </div>
        </section>

        <section className="tasks studio-tasks">
          <div className="studio-task-title">
            <h3>今日应援 <small>{room.tasks_stale ? "等待更新" : `${completedCount} / 4 已完成`}</small></h3>
            {primaryButton}
          </div>
          <div className="studio-task-list">
            {taskRows.map((item) => (
              <div className="studio-task-row" key={item.key}>
                <span className="studio-task-name"><Icon name={TASK_ICONS[item.key]} size={17} />{item.label}</span>
                <span className="studio-task-value">
                  {item.manual && <small className="manual-tag">手动</small>}
                  <span className={!item.task?.text ? "muted-val" : ""}>{item.task?.text || "待更新"}</span>
                  {item.checked ? <span className="task-ok" aria-label="已完成"><Icon name="check" size={12} /></span> : <span className="task-todo" aria-hidden="true" />}
                </span>
              </div>
            ))}
          </div>
        </section>

        <div className="studio-detail-footer">
          <div className="btn-row">
            {onCheckOnly && <button type="button" className="btn" disabled={pending} onClick={() => onCheckOnly(room.room)}><Icon name="refresh" size={13} />仅核对进度</button>}
            {room.live && !room.inactive && (
              <button type="button" className="btn ghost" disabled={pending || Boolean(room.actions.reconnect)} title={room.actions.reconnect || ""}
                onClick={() => onAction("reconnect", room.room)}><Icon name="reconnect" size={13} />重新连接</button>
            )}
          </div>
          {operation.message && <p className="studio-operation-msg" role="status">{operation.message}</p>}
          {room.inactive && accountScopeText && <p className="studio-operation-msg">{accountScopeText}</p>}
        </div>
      </div>
    </aside>
  );
};

const OverviewActions = ({ signedIn = true, blocked = false, onStartWatch, onOpenLogin, onOpenSafety }) => {
  if (!signedIn) return <button type="button" className="btn primary sm" onClick={onOpenLogin}><Icon name="qr" size={13} />扫码登录</button>;
  if (blocked) return <button type="button" className="btn sm" onClick={onOpenSafety}>查看原因</button>;
  return <button type="button" className="btn sm" onClick={onStartWatch}><Icon name="play" size={13} />开启直播监控</button>;
};

const Overview = ({
  rooms, selectedId, onSelect, paused, globalPaused,
  viewedRunning = true, multiAccount = false, autoWatch = true, onEnableAutoWatch,
  accountName = "", accountScopeText = "", blocked = false, onStartWatch, onOpenLogin, onOpenSafety,
  onAction, onOpen, onAddMember, onSyncMedals, onRemove, onContextMenu, menuRoom, menuMode,
  busyRoom, controlBusy, error, recovery, onRecovery, interval, lastCheck, checking, images,
  signedIn, closing, bridgeConnected, onBatchRemove, onClearRoomBlock, onDismissTaskError, onDismissWatchWarning,
  onCheckOnly, onSetRoomScope, onOpenActivity, batchResetSignal = 0,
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
    const onKeyDown = (event) => {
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

  const liveCount = rooms.filter((r) => r.live && !r.inactive).length;
  const warnCount = rooms.filter((r) => r.tone === "warn" || r.interactionPaused).length;
  const keyword = roomQuery.trim().toLowerCase();
  const filteredRooms = React.useMemo(
    () => rooms.filter((r) => {
      if (roomFilter === "live" && !(r.live && !r.inactive)) return false;
      if (roomFilter === "warn" && !(r.tone === "warn" || r.interactionPaused)) return false;
      if (!keyword) return true;
      return [r.name, r.title, r.medal_name, r.area_name, r.room, r.uid]
        .some((field) => String(field || "").toLowerCase().includes(keyword));
    }),
    [rooms, roomFilter, keyword],
  );

  React.useEffect(() => {
    setSelectedBatch((current) => {
      const allowed = new Set(rooms.map((room) => room.room));
      const next = new Set([...current].filter((id) => allowed.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [rooms]);

  const selected = filteredRooms.find((room) => room.room === selectedId) || null;
  React.useEffect(() => {
    if (mobileOpen && !selected && !managing) setMobileOpen(false);
  }, [mobileOpen, selected, managing]);

  const toggleCheck = React.useCallback((roomId) => {
    setSelectedBatch((current) => {
      const next = new Set(current);
      if (next.has(roomId)) next.delete(roomId);
      else next.add(roomId);
      return next;
    });
  }, []);

  const selectFiltered = () => {
    const allSelected = filteredRooms.length > 0 && filteredRooms.every((room) => selectedBatch.has(room.room));
    setSelectedBatch((current) => {
      const next = allSelected ? new Set([...current].filter((id) => !filteredRooms.some((r) => r.room === id))) : new Set(current);
      if (!allSelected) for (const room of filteredRooms) next.add(room.room);
      return next;
    });
  };

  const handleBatchRemove = () => {
    if (selectedBatch.size === 0 || typeof onBatchRemove !== "function") return;
    onBatchRemove(rooms.filter((room) => selectedBatch.has(room.room)));
  };

  const handleRowSelect = (id) => {
    onSelect(id);
    setMobileOpen(true);
  };

  const onRoomKey = (event) => {
    if (!filteredRooms.length) return;
    if (event.key === " " && managing) {
      const focused = event.target.closest?.(".room");
      if (focused) { event.preventDefault(); toggleCheck(Number(focused.dataset.room)); }
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const focused = event.target.closest?.(".room");
    const current = focused ? Number(focused.dataset.room) : selectedId;
    const index = filteredRooms.findIndex((room) => room.room === current);
    const next = event.key === "Home" ? 0
      : event.key === "End" ? filteredRooms.length - 1
        : index < 0 ? 0
          : (index + (event.key === "ArrowDown" ? 1 : -1) + filteredRooms.length) % filteredRooms.length;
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
  const cadence = readOnlyInactive
    ? (lastCheck ? `当前未开启直播监控 · 上次记录 ${relativeTime(lastCheck)}` : "当前未开启直播监控 · 状态来自上次记录")
    : `每 ${interval} 分钟检查一次${lastCheck ? ` · 上次检查 ${relativeTime(lastCheck)}` : ""}`;

  return (<>
    {showErrorBanner && <div className="banner studio-banner" role="status">
      <Icon name={recovery?.action === "login" ? "user" : "alert"} size={14} />
      <span>{bannerMessage}</span>
      {recovery?.action && <button type="button" className="btn sm" onClick={onRecovery}>{recovery.label || "查看详情"}</button>}
    </div>}
    {readOnlyInactive && !showErrorBanner && (
      <div className="view-status-bar studio-inactive-bar" role="status">
        <Icon name="info" size={14} />
        <span>当前未开启直播监控，状态来自上次记录{lastCheck ? `（${relativeTime(lastCheck)}）` : ""}。列表管理仍可正常使用，手动任务会先重新核对。</span>
        {signedIn && onStartWatch && <button type="button" className="btn sm primary" onClick={onStartWatch} disabled={controlBusy || closing}>开启监控</button>}
      </div>
    )}
    <div className={`workspace studio-workspace ${mobileOpen ? "mobile-open" : ""}`}>
      <section className="list studio-list" aria-label="关注的直播间" ref={listRef}>
        <header className="list-head studio-list-head">
          <h1 className="studio-list-title">我的关注 <span className="studio-count">{rooms.length}</span></h1>
          <span className="spacer" />
          <div className="list-head-actions">
            {managing ? (
              <button type="button" className="link-btn" onClick={() => { setManaging(false); setSelectedBatch(new Set()); }}>退出批量</button>
            ) : (
              <button type="button" className="icon-btn-quiet" aria-label="批量管理" title="批量管理" disabled={!rooms.length || closing}
                onClick={() => setManaging(true)}><Icon name="list" size={17} /></button>
            )}
            <button type="button" className="btn studio-add-btn" onClick={onAddMember} disabled={closing}>
              <Icon name="plus" size={14} />添加主播
            </button>
          </div>
        </header>

        <div className="list-toolbar studio-list-toolbar">
          <div className="search-box studio-search-box">
            <Icon name="search" size={14} />
            <input ref={searchInputRef} className="search-input" value={roomQuery}
              onChange={(e) => setRoomQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && roomQuery) { e.stopPropagation(); setRoomQuery(""); }
                if (e.key === "Enter" && filteredRooms.length) { e.preventDefault(); handleRowSelect(filteredRooms[0].room); }
              }}
              aria-label="筛选直播间" placeholder="搜索主播、标题或房间号" />
            {roomQuery && (
              <button type="button" className="search-clear" aria-label="清除搜索" onClick={() => setRoomQuery("")}>
                <Icon name="close" size={11} />
              </button>
            )}
          </div>
          {!roomQuery && <kbd className="search-kbd">Ctrl F</kbd>}
        </div>

        <div className="studio-filter-row">
          <div className="studio-filters" role="group" aria-label="状态筛选">
            <button type="button" aria-pressed={roomFilter === "all"} className={roomFilter === "all" ? "active" : ""}
              onClick={() => setRoomFilter("all")}>全部 <span>{rooms.length}</span></button>
            <button type="button" aria-pressed={roomFilter === "live"} className={roomFilter === "live" ? "active" : ""}
              onClick={() => setRoomFilter("live")}>直播中 <span>{liveCount}</span></button>
            <button type="button" aria-pressed={roomFilter === "warn"} className={roomFilter === "warn" ? "active" : ""}
              onClick={() => setRoomFilter("warn")}>需处理 <span>{warnCount}</span></button>
          </div>
          {onSyncMedals && (
            <button type="button" className="sync-medal-link" onClick={onSyncMedals} disabled={!signedIn || closing} title="从已有粉丝牌同步主播">
              <Icon name="refresh" size={13} /><span>同步粉丝牌</span>
            </button>
          )}
        </div>

        {managing && (
          <div className="studio-batch-bar">
            <div className="batch-select-row">
              <button type="button" className="link-btn" onClick={selectFiltered}>全选当前结果 ({filteredRooms.length})</button>
              <span aria-hidden="true">·</span>
              <button type="button" className="link-btn" onClick={() => setSelectedBatch(
                selectedBatch.size === rooms.length ? new Set() : new Set(rooms.map((r) => r.room))
              )}>{selectedBatch.size === rooms.length && rooms.length ? "清空全选" : `选择全部关注 (${rooms.length})`}</button>
            </div>
            <div className="between batch-remove-row">
              <span>已选 {selectedBatch.size} 位</span>
              <button type="button" className="btn danger sm" disabled={selectedBatch.size === 0 || closing} onClick={handleBatchRemove}>
                移除所选 ({selectedBatch.size})
              </button>
            </div>
          </div>
        )}

        <div className="rooms studio-rooms" role="listbox" aria-label="直播间列表" aria-multiselectable={managing ? "true" : "false"} onKeyDown={onRoomKey}>
          {!rooms.length ? (
            <div className="empty list-empty"><Icon name="monitor" size={24} /><strong>还没有关注主播</strong>
              <span>添加主播或同步粉丝牌后，将按当前账号计划运行</span>
              <div className="empty-actions">
                <button type="button" className="btn sm primary" onClick={onAddMember}><Icon name="plus" size={12} />添加主播</button>
              </div>
            </div>
          ) : !filteredRooms.length ? (
            <div className="empty list-empty">
              <Icon name="search" size={22} /><strong>没有匹配的直播间</strong><span>右侧已清空，不会误操作被筛掉的房间</span>
              <button type="button" className="btn sm" onClick={() => { setRoomQuery(""); setRoomFilter("all"); }}>清除筛选</button>
            </div>
          ) : filteredRooms.map((room) => <RoomRow key={room.room} room={room}
            selected={room.room === selected?.room} focusable={fallbackFocus?.room === room.room}
            image={images[room.uid]} onSelect={handleRowSelect} onContextMenu={onContextMenu}
            managing={managing} checked={selectedBatch.has(room.room)} onToggleCheck={toggleCheck} />)}
        </div>
        <div className="studio-cadence-note">{checking ? "正在检查直播状态…" : cadence}</div>
      </section>

      <DetailPanel room={selected} image={images[selected?.uid]} busy={busyRoom === selected?.room}
        accountName={accountName} accountScopeText={accountScopeText}
        onAction={onAction} onOpen={onOpen}
        onClearRoomBlock={onClearRoomBlock} onDismissTaskError={onDismissTaskError}
        onDismissWatchWarning={onDismissWatchWarning} onOpenSafety={onOpenSafety}
        onCheckOnly={onCheckOnly} onSetRoomScope={onSetRoomScope} onOpenActivity={onOpenActivity}
        onBack={() => setMobileOpen(false)}
        dimmed={managing} selectedBatchCount={selectedBatch.size}
        moreOpen={Boolean(selected && menuMode === "overflow" && menuRoom === selected.room)}
        onMore={(event) => { if (selected) onContextMenu(event, selected.room, "overflow"); }} />
    </div>
  </>);
};

Object.assign(window, { Overview, OverviewActions, Avatar });
