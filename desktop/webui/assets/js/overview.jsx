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

const Avatar = ({ room, image }) => (
  <span className="avatar" style={{ background: room.color }} aria-hidden="true">
    {image ? <img src={image} alt="" /> : room.initial}
  </span>
);

const TASK_ICONS = {
  danmaku: "chat",
  like: "heart",
  watch: "monitor",
  light: "medal",
};

const ROOM_SCOPE_LABELS = {
  account: "跟随账号",
  notify: "仅开播提醒",
  watch: "仅自动观看",
};
const formatRoomScope = (mode) => ROOM_SCOPE_LABELS[mode] || "跟随账号";

const RoomRow = React.memo(({ room, selected, onSelect, onContextMenu, image, managing, checked, onToggleCheck, focusable }) => {
  const hasRoomIssue = Boolean(room.task_error || (Array.isArray(room.room_blocks) && room.room_blocks.length > 0));
  const hideAccountHold = room.protectedAccount || (room.interactionPaused && !hasRoomIssue);
  const displayState = hideAccountHold
    ? (room.live ? (room.daily_complete ? "今日已完成" : (room.interactionPaused && room.healthy ? "看播中" : "直播中")) : "未开播")
    : room.state;
  const displayTone = hideAccountHold ? (room.interactionPaused && room.healthy ? "live" : "muted") : room.tone;
  const metaParts = [];
  if (room.healthy) metaParts.push(`已连接 ${durationLabel(room.minutes)}`);
  else if (room.live && room.live_duration) metaParts.push(room.live_duration);
  if (room.gain !== null && (room.gain > 0 || room.healthy)) {
    metaParts.push(`今日 +${numberLabel(room.gain)}`);
  } else if (!room.live && room.medal_name) {
    metaParts.push(`${room.medal_name} Lv.${room.medal_level}`);
  }
  return (
    <button type="button" className={`room ${managing ? "managing" : ""} ${checked ? "batch-checked" : ""}`} role="option"
      aria-selected={managing ? checked : selected}
      tabIndex={focusable ? 0 : -1}
      data-room={room.room} onClick={() => (managing ? onToggleCheck(room.room) : onSelect(room.room))}
      onKeyDown={(event) => {
        if (managing && (event.key === " " || event.key === "Spacebar")) {
          event.preventDefault();
          onToggleCheck(room.room);
        }
      }}
      onContextMenu={(event) => !managing && onContextMenu(event, room.room)}>
      {managing && <span className={`room-check ${checked ? "checked" : ""}`} aria-hidden="true">
        {checked && <Icon name="check" size={11} />}
      </span>}
      <Avatar room={room} image={image} />
      <span className="room-main">
        <span className="room-name">
          {room.live && <i className="live-dot" title="直播中" />}
          <span>{room.name}</span>
          {room.watchMode && room.watchMode !== "account" && (
            <span className="room-scope-tag">{formatRoomScope(room.watchMode)}</span>
          )}
        </span>
        {room.live && room.title && <span className="room-title" title={room.title}>{room.title}</span>}
        {metaParts.length > 0 && (
          <span className="room-meta">
            {metaParts.map((part, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <span className="sep">·</span>}
                <span>{part}</span>
              </React.Fragment>
            ))}
          </span>
        )}
      </span>
      {displayState !== "未开播" && <span className="room-side">
        <span className={`pill ${displayTone}`}>{displayState}</span>
      </span>}
    </button>
  );
});

const DetailPanel = ({ room, image, busy, autoWatch = true, safetyHold = {}, onAction, onOpen, onMore, moreOpen, onClearRoomBlock, onDismissTaskError, onDismissWatchWarning, dimmed, plan, canDirectControl = true, accountName = "", onOpenPlan, onOpenActivity, onSetRoomScope, onCheckOnly, onOpenSafety, scopeBusy = false }) => {
  const classes = `detail card${dimmed ? " detail-dim" : ""}`;
  if (!room) return (
    <aside className={classes} aria-label="直播间详情" aria-hidden={dimmed || undefined}>
      <div className="empty">
        <Icon name="monitor" size={24} />
        <strong>选择一个直播间</strong>
        <span>查看连接状态与今日任务</span>
      </div>
    </aside>
  );
  const taskCount = room.tasks.filter((task) => task.done).length;
  const operation = room.operation;
  const pending = busy || operation.pending || room.updating;
  const knownExperience = !room.tasks_stale && room.next_intimacy > 0;
  const progress = knownExperience ? Math.min(100, Math.max(0, room.intimacy / room.next_intimacy * 100)) : 0;
  const note = room.watch_note || "";
  const lastRecordSummary = (() => {
    if (!room.inactive) return "";
    const statusText = room.last_live_status === 1
      ? "直播中"
      : room.last_live_status === 0
        ? "未开播"
        : "";
    const timeText = room.last_checked_at > 0 ? relativeTime(room.last_checked_at) : "";
    if (!statusText && !timeText) return "";
    return `上次记录：${[statusText, timeText].filter(Boolean).join(" · ")}`;
  })();
  const showStateRow = room.live || room.active || room.reconnecting || room.worker_retry?.attempt || room.tone === "warn" || room.inactive;
  const stateLabel = room.protectedAccount
    ? (room.live ? (room.daily_complete ? "今日已完成" : "直播中") : "未开播")
    : room.state;
  const planLabel = plan?.mode_label || (autoWatch ? "自动观看" : "仅开播提醒");
  const medalLit = !room.tasks_stale && room.is_lighted === 1;
  const medalUnlit = !room.tasks_stale && room.is_lighted === 0;

  const notices = [];
  if (room.protectedAccount || room.interactionPaused) {
    notices.push({
      key: "safety",
      className: "notice notice-action warn",
      icon: "shield",
      title: room.protectedAccount ? "保护暂停中" : (room.healthy ? "互动暂停（看播继续）" : "互动暂停"),
      body: safetyHold?.reason || (room.interactionPaused ? "公开互动已暂停，仍可按计划看播。" : "账号自动化操作已暂停。"),
      actionLabel: onOpenSafety ? "查看原因与恢复" : "",
      actionDisabled: pending,
      onAction: onOpenSafety ? () => onOpenSafety() : null,
    });
  }
  if (room.connection_warning) {
    notices.push({
      key: "conn-warn",
      className: "notice",
      icon: "alert",
      body: room.connection_warning,
    });
  }
  if (room.task_error) {
    notices.push({
      key: "task-error",
      className: `notice${onDismissTaskError ? " notice-action" : ""}`,
      icon: "alert",
      body: room.task_error,
      actionLabel: onDismissTaskError ? "知道了" : "",
      actionDisabled: pending || !canDirectControl,
      actionTitle: !canDirectControl ? "需切为主控账号后操作" : "",
      onAction: onDismissTaskError ? () => onDismissTaskError(room.room) : null,
    });
  }
  if (room.watch_warning) {
    const waiting = room.watch_diagnosis?.tone === "waiting";
    notices.push({
      key: "watch-warn",
      className: `notice${onDismissWatchWarning ? " notice-action" : ""}${waiting ? " neutral" : ""}`,
      icon: waiting ? "info" : "alert",
      body: waiting ? (room.watch_diagnosis?.title || room.watch_warning) : room.watch_warning,
      actionLabel: onDismissWatchWarning ? "知道了" : "",
      actionDisabled: pending || !canDirectControl,
      actionTitle: !canDirectControl ? "需切为主控账号后操作" : "",
      onAction: onDismissWatchWarning ? () => onDismissWatchWarning(room.room) : null,
    });
  }
  if (Array.isArray(room.room_blocks)) {
    for (const block of room.room_blocks) {
      notices.push({
        key: `block-${block.kind || "cap"}-${block.since || 0}`,
        className: `notice${onClearRoomBlock ? " notice-action" : ""}`,
        icon: "alert",
        title: block.kind_label || "单房间互动受限",
        body: block.reason || "该直播间互动权限受限，不影响挂机看播。",
        actionLabel: onClearRoomBlock ? "解除限制" : "",
        actionDisabled: pending || !canDirectControl,
        actionTitle: !canDirectControl ? "需切为主控账号后操作" : "",
        onAction: onClearRoomBlock ? () => onClearRoomBlock(room.room, block.kind || null) : null,
      });
    }
  }
  const visibleNotices = notices.slice(0, 2);
  const extraNotices = notices.slice(2);
  const renderNotice = (item) => (
    <div className={item.className} key={item.key} role="status">
      <Icon name={item.icon} size={14} />
      {item.title ? (
        <div className="notice-body">
          <strong>{item.title}</strong>
          <span>{item.body}</span>
        </div>
      ) : (
        <span className="notice-body">{item.body}</span>
      )}
      {item.actionLabel && item.onAction && (
        <button type="button" className="btn sm" disabled={item.actionDisabled}
          title={item.actionTitle || ""} onClick={item.onAction}>
          {item.actionLabel}
        </button>
      )}
    </div>
  );

  return (
    <aside className={classes} aria-label="直播间详情" inert={dimmed ? "" : undefined} aria-hidden={dimmed || undefined}
      data-screen-label={`详情 · ${room.name}`}>
      <div className="detail-scroll" key={room.room}>
        <div className="detail-heading">
          <Avatar room={room} image={image} />
          <div className="detail-identity">
            <div className="detail-name">{room.name}</div>
            <div className="detail-title" title={room.title}>{room.live ? room.title || "直播中" : stateLabel}</div>
            <div className="detail-submeta">
              <span className="tnum">房间 <span id={`room-code-${room.room}`}>{room.room}</span></span>
              <span className="copy-inline">
                <button type="button" className="copy-room-btn" command="--copy" commandfor={`room-code-${room.room}`}
                  aria-label="复制直播间号" title="复制直播间号">
                  <span className="copy-ico copy-ico-default" aria-hidden="true"><Icon name="copy" size={11} /></span>
                  <span className="copy-ico copy-ico-done" aria-hidden="true"><Icon name="check" size={11} /></span>
                </button>
                <span className="copy-tip" role="status" />
              </span>
              {room.live && room.area_name && <><span className="sep">·</span><span>{room.area_name}</span></>}
              {room.live && room.live_duration && <><span className="sep">·</span><span>{room.live_duration}</span></>}
            </div>
          </div>
          <button type="button" className={`btn ghost icon-button${moreOpen ? " active" : ""}`} title="更多操作"
            aria-label="更多操作" aria-haspopup="menu" aria-expanded={Boolean(moreOpen)}
            onPointerDown={(event) => { if (moreOpen) event.stopPropagation(); }}
            onMouseDown={(event) => { if (moreOpen) event.stopPropagation(); }}
            onClick={onMore}><Icon name="more" size={17} /></button>
        </div>
        {showStateRow && <div className="state-row">
          <span className={`state-label ${!room.protectedAccount && room.tone === "warn" ? "warn" : ""}`}>
            {stateLabel}
            <span className="state-sub" title={room.inactive && room.last_checked_at > 0 ? absoluteTime(room.last_checked_at) : absoluteTime(room.last_heartbeat)}>
              {room.updating ? "正在读取该账号的最新状态"
                : room.inactive ? (lastRecordSummary || "暂未开启监控")
                : room.wake_grace ? "唤醒后正在确认连接"
                : room.worker_retry?.attempt && !room.active ? (room.worker_retry.retry_at
                  ? `预计 ${new Date(room.worker_retry.retry_at * 1000).toTimeString().slice(0, 8)} 再次检查` : "正在等待直播状态检查")
                : room.interactionPaused && room.healthy ? "看播正常继续 · 公开互动已暂停"
                : room.healthy ? `已连接 ${durationLabel(room.minutes)}`
                : room.daily_complete && !room.active ? "今日计划已完成，已结束看播"
                : !autoWatch ? "已关闭此账号直播自动挂机"
                : room.live ? "开播后自动建立连接" : "等待恢复正常"}
              {room.last_heartbeat && room.active && !room.wake_grace ? ` · ${relativeTime(room.last_heartbeat)}同步` : ""}
            </span>
          </span>
          {/* A status line reads better with a quiet link than a button that
              competes with the page actions at the bottom. */}
          {!room.inactive && (
            <button type="button" className="link-btn state-action" onClick={() => onAction("reconnect", room.room)}
              disabled={pending || !canDirectControl || Boolean(room.actions.reconnect)}
              title={!canDirectControl ? "需切为主控账号后操作" : (room.actions.reconnect || "重新建立看播连接")}>
              <Icon name="reconnect" size={11} className={room.reconnecting ? "spin" : ""} />
              {room.reconnecting ? "重连中…" : "重新连接"}
            </button>
          )}
        </div>}
        {room.reconnect_message && <div className="inline-status" role="status">{room.reconnect_message}</div>}
        {visibleNotices.length > 0 && (
          <div className="detail-error-stack">
            {visibleNotices.map(renderNotice)}
            {extraNotices.length > 0 && (
              <details className="info-disclosure">
                <summary>还有 {extraNotices.length} 条提示</summary>
                <div className="detail-error-stack">
                  {extraNotices.map(renderNotice)}
                </div>
              </details>
            )}
          </div>
        )}
        <section className="block">
          <div className="block-head"><span className="block-title">今日任务</span>
            <span className="block-head-right">
              {onCheckOnly && <button type="button" className="link-btn" aria-haspopup="dialog" disabled={pending}
                title="只读查看看播连接、任务进度和今日亲密度"
                onClick={() => onCheckOnly(room.room)}>仅核对进度</button>}
              <span className="block-note tnum">
                {room.no_medal ? "未持有粉丝牌" : room.tasks_stale ? "等待更新" : `${taskCount} / ${room.tasks.length} 已完成`}
              </span>
            </span>
          </div>
          {room.no_medal ? (
            <p className="action-hint">当前账号尚未拥有该主播的粉丝牌，暂不统计每日亲密度任务。</p>
          ) : (
            <div className="task-table">
              {room.tasks.map((task) => {
                const canRedoSingle = !task.done && (task.key === "danmaku" || task.key === "like");
                return (
                  <div className="task" key={task.key}>
                    <span className="task-left">
                      <Icon name={TASK_ICONS[task.key] || "circle"} size={13} />
                      <span className="task-name">{task.name}</span>
                    </span>
                    <span className="task-right">
                      <span className={`task-val ${task.done ? "done" : !task.text ? "pending" : ""}`}>
                        {task.done && <Icon name="check" size={11} />}{task.text || "待更新"}
                      </span>
                      {canRedoSingle && (
                        <button type="button" className="task-redo-btn"
                          disabled={pending || room.watchMode !== "account"}
                          onClick={() => onAction("redo", room.room, task.key)}
                          title={room.watchMode !== "account" ? "房间范围已限制公开互动" : `先确认再补做${task.name}任务`}>
                          补做
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        {note && <div className="notice neutral"><Icon name="info" size={14} /><span>{note}</span></div>}
        <div className="gain-card">
          <div className="gain-head"><span className="gain-label">今日亲密度</span>
            {room.medal_name && (
              <span className={`gain-medal ${medalLit ? "lit" : medalUnlit ? "unlit" : ""}`}>
                {room.medal_name} Lv.{room.medal_level}{medalUnlit ? " · 未点亮" : ""}
              </span>
            )}
          </div>
          <div className={`gain-value${room.gain === null ? " empty" : ""}`}>{room.gain === null ? "—" : `+${numberLabel(room.gain)}`}</div>
          <div className="gain-foot">
            <span>{room.gain === null ? (room.no_medal ? "无此主播粉丝牌" : "等待更新") : "今日已获得"}</span>
            {room.day_limit > 0 && <span className="tnum">每日上限 {numberLabel(room.day_limit)}</span>}
          </div>
          {knownExperience && <>
            <div className="bar level-bar" role="progressbar" aria-label="粉丝牌升级进度"
              aria-valuenow={room.intimacy} aria-valuemin={0} aria-valuemax={room.next_intimacy}>
              <i style={{ width: `${progress}%` }} />
            </div>
            <div className="gain-foot"><span>等级经验（{Math.round(progress)}%）</span>
              <span className="tnum">{numberLabel(room.intimacy)} / {numberLabel(room.next_intimacy)}</span>
            </div>
          </>}
        </div>
        <details className="info-disclosure">
          <summary>
            计划与范围 · {planLabel}{room.inactive && !room.updating ? "（未运行）" : ""} · {formatRoomScope(room.watchMode)}
          </summary>
          <div className="detail-plan">
            <span className="detail-plan-label">账号计划</span>
            <span className={`pill ${!room.inactive && !plan?.paused ? "live" : "muted"}`}>{planLabel}{room.inactive && !room.updating ? " · 未运行" : ""}</span>
            <span className="spacer" />
            {onOpenPlan && <button type="button" className="link-btn" onClick={() => onOpenPlan()}>管理任务 ›</button>}
            {onOpenActivity && <button type="button" className="link-btn detail-activity-link" onClick={() => onOpenActivity({ room: room.room })}>运行记录 ›</button>}
          </div>
          <div className="detail-scope">
            <div className="detail-scope-head">
              <span>房间范围</span>
              <small>{formatRoomScope(room.watchMode)}</small>
            </div>
            <window.ScopeSegment value={room.watchMode || "account"} ariaLabel={`${room.name} 房间范围`}
              onChange={(mode) => onSetRoomScope?.(room.room, mode)} disabled={pending || scopeBusy || !onSetRoomScope} />
          </div>
        </details>
      </div>
      <div className="detail-action-area">
        {operation.message && <p className="action-hint" role="status">{operation.message}</p>}
        <div className="detail-foot">
          <button type="button" className="btn" onClick={() => onOpen(room.room)} disabled={Boolean(room.actions.open)}>
            <Icon name="external" size={13} />打开直播间
          </button>
          <button type="button" className="btn primary" onClick={() => onAction("redo", room.room, "all")}
            disabled={pending} title="先确认要执行的任务，再开始">
            <Icon name={pending ? "refresh" : "check"} size={13} className={pending ? "spin" : ""} />
            {room.updating ? "更新中…" : pending ? "正在打开预览…" : "补做今日任务…"}
          </button>
        </div>
      </div>
    </aside>
  );
};

const OverviewActions = ({
  paused, globalPaused, hideGlobalResume = false, signedIn = true,
  multiAccount = false, viewedRunning = true,
  onTogglePause, onStopWatch, onCheck, onSwitchAndCheck, checking, controlBusy, closing, canDirectControl = true
}) => {
  if (globalPaused) {
    if (hideGlobalResume) return null;
    return (
      <button type="button" className="btn primary" onClick={onTogglePause}
        disabled={controlBusy || closing}>
        <Icon name="play" size={13} />恢复全部
      </button>
    );
  }
  if ((multiAccount && !viewedRunning) || !signedIn) {
    return null;
  }
  const effectivelyPaused = Boolean(paused);
  return (
    <>
      <button type="button" className="btn" onClick={onCheck}
        title={!canDirectControl ? "需切为主控账号后操作" : "检查开播状态与任务进度"}
        disabled={checking || controlBusy || closing || !canDirectControl}>
        <Icon name="refresh" size={13} className={checking ? "spin" : ""} />{checking ? "检查中…" : "立即检查"}</button>
      {!canDirectControl && !effectivelyPaused && onSwitchAndCheck && (
        <button type="button" className="btn" onClick={onSwitchAndCheck}
          title="将此账号切为主控并立即检查（不停止其他运行中的账号）"
          disabled={checking || controlBusy || closing}>
          切为主控并检查</button>
      )}
      {multiAccount && !effectivelyPaused && onStopWatch ? (
        <button type="button" className="btn" onClick={onStopWatch}
          title="停止当前账号的直播挂机（不影响其他挂机中的账号）"
          disabled={controlBusy || closing}>
          <Icon name="pause" size={13} />停止挂机
        </button>
      ) : (
        <button type="button" className={`btn ${effectivelyPaused ? "primary" : ""}`} onClick={onTogglePause}
          disabled={controlBusy || closing}>
          <Icon name={effectivelyPaused ? "play" : "pause"} size={13} />
          {effectivelyPaused ? "恢复挂机" : "暂停挂机"}</button>
      )}
    </>
  );
};

const Overview = ({ rooms, selectedId, onSelect, paused, globalPaused,
  viewedRunning = true, multiAccount = false, autoWatch = true, onEnableAutoWatch,
  accountName = "", blocked = false, onStartWatch, onOpenLogin, onOpenSafety,
  onAction, onOpen, onAddMember, onSyncMedals, onRemove, onContextMenu, menuRoom, menuMode,
  busyRoom, controlBusy, error, recovery, onRecovery, interval, lastCheck, checking, images,
  signedIn, closing, bridgeConnected, onBatchRemove, onClearRoomBlock, onDismissTaskError, onDismissWatchWarning,
  plan = null, canDirectControl = true, safetyHold = {}, batchResetSignal = 0, onSetRoomScope, onOpenPlan, onOpenActivity, onCheckOnly, scopeBusy = false }) => {
  const [managing, setManaging] = React.useState(false);
  const [selectedBatch, setSelectedBatch] = React.useState(new Set());
  const [roomQuery, setRoomQuery] = React.useState("");
  const [roomFilter, setRoomFilter] = React.useState("all");
  const searchInputRef = React.useRef(null);

  const liveCount = rooms.filter((r) => r.live).length;
  const hasRoomWarn = (r) => Boolean(r.task_error || (Array.isArray(r.room_blocks) && r.room_blocks.length > 0));
  const isRowWarn = (r) => !r.protectedAccount && (!r.interactionPaused || hasRoomWarn(r)) && r.tone === "warn";
  const warnCount = rooms.filter(isRowWarn).length;
  const activeFilter = roomFilter;
  const keyword = roomQuery.trim().toLowerCase();
  const showToolbar = managing || rooms.length >= 1;

  React.useEffect(() => {
    if (!showToolbar) return undefined;
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showToolbar]);
  const filteredRooms = React.useMemo(
    () => (
      showToolbar
        ? rooms.filter((r) => {
            if (activeFilter === "live" && !r.live) return false;
            if (activeFilter === "warn" && !isRowWarn(r)) return false;
            if (!keyword) return true;
            return [r.name, r.title, r.medal_name, r.area_name, r.room, r.uid]
              .some((field) => String(field || "").toLowerCase().includes(keyword));
          })
        : rooms
    ),
    [showToolbar, rooms, activeFilter, keyword],
  );

  const validSelectedRooms = rooms.filter((r) => selectedBatch.has(r.room));
  const visibleRoomIds = new Set(filteredRooms.map((r) => r.room));
  const hiddenSelectedCount = validSelectedRooms.filter((r) => !visibleRoomIds.has(r.room)).length;
  const batchRemoveLabel = validSelectedRooms.length
    ? hiddenSelectedCount > 0
      ? `批量移除 (${validSelectedRooms.length}，含 ${hiddenSelectedCount} 个隐藏项)`
      : `批量移除 (${validSelectedRooms.length})`
    : "批量移除";
  const filteredAllChecked = filteredRooms.length > 0 && filteredRooms.every((r) => selectedBatch.has(r.room));
  const toggleFilteredAll = () => {
    setSelectedBatch((current) => {
      const next = new Set(current);
      if (filteredAllChecked) filteredRooms.forEach((r) => next.delete(r.room));
      else filteredRooms.forEach((r) => next.add(r.room));
      return next;
    });
  };
  React.useEffect(() => {
    setManaging(false);
    setSelectedBatch(new Set());
  }, [batchResetSignal]);
  const toggleCheck = React.useCallback((roomId) => {
    setSelectedBatch((current) => {
      const next = new Set(current);
      if (next.has(roomId)) next.delete(roomId);
      else next.add(roomId);
      return next;
    });
  }, []);
  const handleBatchRemove = () => {
    if (validSelectedRooms.length === 0 || typeof onBatchRemove !== "function") return;
    // Selection stays intact until App confirms the backend removal succeeded.
    onBatchRemove(validSelectedRooms);
  };
  const onRoomKey = (event) => {
    if (!filteredRooms.length) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const focused = event.target.closest?.(".room");
    const current = focused ? Number(focused.dataset.room) : selectedId;
    const index = filteredRooms.findIndex((room) => room.room === current);
    const next = event.key === "Home" ? 0
      : event.key === "End" ? filteredRooms.length - 1
        : index < 0 ? 0
          : (index + (event.key === "ArrowDown" ? 1 : -1) + filteredRooms.length) % filteredRooms.length;
    onSelect(filteredRooms[next].room);
    event.currentTarget.querySelector(`[data-room="${filteredRooms[next].room}"]`)?.focus();
  };

  const selected = filteredRooms.find((room) => room.room === selectedId) || null;
  const focusRoomId = filteredRooms.some((r) => r.room === selectedId) ? selectedId : filteredRooms[0]?.room;
  const healthy = rooms.filter((room) => room.healthy).length;
  const doneCount = rooms.filter((room) => room.live && room.daily_complete && !room.healthy).length;
  const unknown = rooms.filter((room) => room.live_status == null).length;
  const readOnlyInactive = Boolean(multiAccount && !viewedRunning && !globalPaused);
  const watchDisabled = Boolean(!readOnlyInactive && !globalPaused && !paused && signedIn && !blocked && autoWatch === false);
  const status = closing ? "正在退出…" : !bridgeConnected ? "正在连接后台…"
    : globalPaused ? "全部挂机已暂停"
    : !signedIn ? "等待登录"
    : blocked ? "保护暂停中"
    : readOnlyInactive ? "当前账号未挂机"
    : paused ? "已暂停挂机"
    : watchDisabled ? (plan?.mode_label || "已关闭直播挂机")
    : error ? "需要处理" : healthy ? `${healthy} 个直播间挂机中`
    : doneCount ? `${doneCount} 个直播间今日已完成`
    : unknown ? "等待检查" : "等待开播";
  // The cadence and the last check belong together: the title bar keeps only
  // the page name, so the footer is the single place this is reported.
  const cadence = readOnlyInactive
    ? (lastCheck ? `上次检查 ${relativeTime(lastCheck)}` : "未开启自动检查")
    : watchDisabled
      ? (lastCheck ? `上次检查 ${relativeTime(lastCheck)}` : "不自动进房")
      : `每 ${interval} 分钟检查一次${lastCheck ? ` · 上次检查 ${relativeTime(lastCheck)}` : ""}`;
  const showErrorBanner = Boolean(error || recovery?.action === "login" || recovery?.action === "resume_global");
  const showInactiveStrip = !showErrorBanner && readOnlyInactive;
  const showBlockedStrip = !showErrorBanner && !showInactiveStrip && blocked;
  const showWatchDisabledStrip = !showErrorBanner && !showInactiveStrip && !showBlockedStrip && watchDisabled;
  const bannerMessage = error || recovery?.message || (!signedIn ? "请先登录 B 站账号以开始挂机" : "");
  const listMutationDisabled = closing;
  const inactiveTip = `仅修改「${accountName}」的监控列表，不开启挂机`;
  const isNotifyOnly = plan?.mode === "notify" || plan?.raw_mode === "notify" || plan?.mode_label === "仅开播提醒";
  return (<>
    {showErrorBanner && <div className="banner" role="status">
      <Icon name={recovery?.action === "login" ? "user" : "alert"} size={14} />
      <span>{bannerMessage}</span>
      {recovery?.action
        ? <button type="button" className="btn sm" onClick={onRecovery}>{recovery.label || "查看详情"}</button>
        : !signedIn && onOpenLogin
          ? <button type="button" className="btn sm primary" onClick={onOpenLogin} disabled={closing}><Icon name="qr" size={12} />扫码登录</button>
          : null}
    </div>}
    {showInactiveStrip && (
      <div className={`view-status-bar ${!signedIn || blocked ? "warn" : ""}`} role="status">
        <Icon name={!signedIn ? "user" : blocked ? "alert" : "info"} size={14} />
        <span>
          {!signedIn
            ? `「${accountName || "此账号"}」未登录或已失效，仅显示上次记录。`
            : blocked
              ? `「${accountName || "此账号"}」保护暂停中，仅显示上次记录。`
              : `「${accountName || "此账号"}」未开启挂机。`}
        </span>
        {!signedIn && onOpenLogin ? (
          <button type="button" className="btn sm primary" onClick={onOpenLogin} disabled={closing}>
            <Icon name="qr" size={12} />扫码登录
          </button>
        ) : blocked && onOpenSafety ? (
          <button type="button" className="btn sm" onClick={onOpenSafety} disabled={closing}>
            查看原因
          </button>
        ) : onStartWatch ? (
          <button type="button" className="btn sm primary" onClick={onStartWatch} disabled={controlBusy || closing}>
            <Icon name="play" size={12} />开启挂机
          </button>
        ) : null}
      </div>
    )}
    {showBlockedStrip && (
      <div className="view-status-bar warn" role="status">
        <Icon name="alert" size={14} />
        <span>
          {safetyHold?.scope === "interaction"
            ? `「${accountName || "此账号"}」公开互动已暂停，看播正常继续。`
            : `「${accountName || "此账号"}」保护暂停中。`}
        </span>
        {onOpenSafety && (
          <button type="button" className="btn sm" onClick={onOpenSafety} disabled={closing}>
            查看原因
          </button>
        )}
      </div>
    )}
    {showWatchDisabledStrip && (
      <div className="view-status-bar" role="status">
        <Icon name="info" size={14} />
        <span>
          {isNotifyOnly
            ? "仅提醒开播，不自动进房。"
            : `「${accountName || "此账号"}」当前为「${plan?.mode_label || "未开启直播挂机"}」，不自动进房。`}
        </span>
        {onEnableAutoWatch && (
          <button type="button" className="btn sm primary" onClick={onEnableAutoWatch} disabled={controlBusy || closing}>
            <Icon name="sliders" size={12} />调整账号计划
          </button>
        )}
      </div>
    )}
    <div className="workspace">
      <section className="list card" aria-label="监控的直播间">
        {!managing ? (
          <header className="list-head">
            <span className="list-title">监控的直播间</span><span className="list-count tnum">{rooms.length}</span>
            <span className="spacer" />
            <button type="button" className="btn ghost sm" onClick={onAddMember} disabled={listMutationDisabled}
              title={readOnlyInactive ? inactiveTip : ""}>
              <Icon name="plus" size={12} />添加主播</button>
            {onSyncMedals && (
              <button type="button" className="btn ghost sm" onClick={onSyncMedals} disabled={listMutationDisabled || !signedIn}
                title={readOnlyInactive ? inactiveTip : !signedIn ? "请先登录账号" : "从账号已有粉丝牌批量导入"}>
                <Icon name="medal" size={12} />同步粉丝牌</button>
            )}
            <button type="button" className="btn ghost sm" onClick={() => setManaging(true)} disabled={listMutationDisabled || !rooms.length}
              title={readOnlyInactive ? inactiveTip : ""}>
              批量管理</button>
          </header>
        ) : (
          <header className="list-head managing-head workflow-batch-head">
            <div className="workflow-batch-links">
              <button type="button" className="batch-all-btn" onClick={toggleFilteredAll}
                title="选中或取消当前搜索/筛选结果中的直播间">
                <span className={`room-check ${filteredAllChecked ? "checked" : ""}`} aria-hidden="true">
                  {filteredAllChecked && <Icon name="check" size={11} />}
                </span>
                <span>{filteredRooms.length < rooms.length ? `全选当前 (${filteredRooms.length})` : `全选 (${rooms.length})`}</span>
              </button>
              {filteredRooms.length < rooms.length && (
                <button type="button" className="link-btn" onClick={() => setSelectedBatch(new Set(rooms.map((r) => r.room)))}>
                  全部 ({rooms.length})
                </button>
              )}
            </div>
            <span className="spacer" />
            <button type="button" className="btn danger sm" disabled={validSelectedRooms.length === 0 || closing}
              onClick={handleBatchRemove}>
              <Icon name="trash" size={12} />{batchRemoveLabel}</button>
            <button type="button" className="btn ghost sm" onClick={() => { setManaging(false); setSelectedBatch(new Set()); }}>
              完成</button>
          </header>
        )}
        {showToolbar && (
          <div className="list-toolbar">
            <div className="search-box">
              <Icon name="search" size={13} />
              <input ref={searchInputRef} className="search-input" value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape" && roomQuery) { e.stopPropagation(); setRoomQuery(""); } }}
                aria-label="筛选直播间" placeholder="搜索主播、标题或房间号… (Ctrl+F)" />
              {roomQuery && (
                <button type="button" className="search-clear" aria-label="清除搜索" onClick={() => setRoomQuery("")}>
                  <Icon name="close" size={11} />
                </button>
              )}
            </div>
            {(liveCount > 0 || warnCount > 0 || activeFilter !== "all") && (
              <div className="list-filters" role="group" aria-label="状态筛选">
                <button type="button" className="growth-filter-btn" aria-pressed={activeFilter === "all"}
                  onClick={() => setRoomFilter("all")}>全部</button>
                {(liveCount > 0 || activeFilter === "live") && (
                  <button type="button" className="growth-filter-btn" aria-pressed={activeFilter === "live"}
                    onClick={() => setRoomFilter("live")}>直播中 {liveCount}</button>
                )}
                {(warnCount > 0 || activeFilter === "warn") && (
                  <button type="button" className="growth-filter-btn" aria-pressed={activeFilter === "warn"}
                    onClick={() => setRoomFilter("warn")}>需关注 {warnCount}</button>
                )}
              </div>
            )}
          </div>
        )}
        {/* A listbox promises arrow-key movement; without it keyboard users
            must Tab through every room. */}
        <div className="rooms" role="listbox" aria-label="直播间列表" aria-multiselectable={managing || undefined} onKeyDown={onRoomKey}>
          {!rooms.length ? (
            <div className="empty list-empty"><Icon name="monitor" size={24} /><strong>还没有关注主播</strong>
              <span>添加主播后将按当前账号计划运行</span>
              <div className="empty-actions">
                <button type="button" className="btn sm primary" onClick={onAddMember}>
                  <Icon name="plus" size={12} />添加主播</button>
                {onSyncMedals && signedIn && (
                  <button type="button" className="btn sm" onClick={onSyncMedals}>
                    <Icon name="medal" size={12} />同步粉丝牌</button>
                )}
              </div>
            </div>
          ) : !filteredRooms.length ? (
            <div className="empty list-empty">
              <Icon name="search" size={22} />
              <strong>
                {activeFilter === "live" && liveCount === 0 && !keyword
                  ? "当前没有直播中的主播"
                  : activeFilter === "warn" && warnCount === 0 && !keyword
                    ? "当前没有需关注的直播间"
                    : "没有匹配的直播间"}
              </strong>
              <span>{activeFilter !== "all" && !keyword ? "可以切回全部直播间查看" : "试试其他关键词或切换筛选条件"}</span>
              <button type="button" className="btn sm" onClick={() => { setRoomQuery(""); setRoomFilter("all"); }}>
                显示全部</button>
            </div>
          ) : filteredRooms.map((room) => <RoomRow key={room.room} room={room} selected={room.room === selectedId}
            image={images[room.uid]} onSelect={onSelect} onContextMenu={onContextMenu}
            managing={managing} checked={selectedBatch.has(room.room)} onToggleCheck={toggleCheck}
            focusable={room.room === focusRoomId} />)}
        </div>
      </section>
      <DetailPanel room={selected} image={images[selected?.uid]} busy={busyRoom === selected?.room} autoWatch={autoWatch} onAction={onAction} onOpen={onOpen}
        onClearRoomBlock={onClearRoomBlock} onDismissTaskError={onDismissTaskError}
        onDismissWatchWarning={onDismissWatchWarning} dimmed={managing}
        plan={plan} canDirectControl={canDirectControl} safetyHold={safetyHold}
        onSetRoomScope={onSetRoomScope} onOpenPlan={onOpenPlan} onOpenActivity={onOpenActivity}
        onCheckOnly={onCheckOnly} onOpenSafety={() => onOpenSafety?.()} scopeBusy={scopeBusy}
        moreOpen={Boolean(selected && menuMode === "overflow" && menuRoom === selected.room)}
        onMore={(event) => {
          if (!selected) return;
          onContextMenu(event, selected.room, "overflow");
        }} />
    </div>
    <footer className="statusbar">
      <span className={healthy && !closing ? "dot-live" : "dot-paused"} aria-hidden="true" /><strong>{status}</strong>
      <span className="spacer" /><span className="low-priority">{checking ? "正在检查直播状态…" : cadence}</span>
    </footer>
  </>);
};

Object.assign(window, { Overview, OverviewActions, Avatar });
