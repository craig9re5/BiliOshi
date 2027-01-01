/* Growth page: daily fan-medal intimacy per room, from Api.growth.
   Missing samples stay "待同步"/"未记录" and never become +0. */

const { useState, useEffect, useRef } = React;
const { Icon, Modal, call, colorFor, bridgeReady } = window;

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const GROWTH_DAYS = 7;
const GROWTH_REFRESH_MS = 60000;

const pad2 = (value) => String(value).padStart(2, "0");

function dayParts(iso) {
  const [year, month, day] = String(iso || "").split("-").map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  if (!year || !month || !day || Number.isNaN(date.getTime())) {
    return { md: String(iso || "—"), week: "" };
  }
  return { md: `${pad2(month)}/${pad2(day)}`, week: WEEKDAYS[date.getUTCDay()] };
}

/* Days are UTC+8 by contract; render times in the same zone even when the
   machine clock is set elsewhere. */
function chinaClock(timestamp, withDate = true) {
  const date = new Date((Number(timestamp) + 8 * 3600) * 1000);
  if (!Number.isFinite(date.getTime())) return "";
  const time = `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
  return withDate ? `${pad2(date.getUTCMonth() + 1)}/${pad2(date.getUTCDate())} ${time}` : time;
}

function numberText(value) {
  return Number.isFinite(value) ? value.toLocaleString("zh-CN") : "—";
}

function shortNumber(value) {
  return value >= 10000 ? `${(value / 10000).toFixed(1).replace(/\.0$/, "")}万` : numberText(value);
}

function cellAt(room, index) {
  return room.cells[index] || { recorded: false, value: null };
}

const GrowthState = ({ icon, title, text, action, onAction }) => (
  <section className="growth-state card">
    <Icon name={icon} size={24} />
    <strong>{title}</strong>
    {text ? <span>{text}</span> : null}
    {action ? <button type="button" className="btn sm" onClick={onAction}>{action}</button> : null}
  </section>
);

function GrowthPage({ viewId, images = {}, onNeedAvatar, onOpenAccount, onOpenMonitor, onOpenActivity, onSummary, selection, onSelectionChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [rangeDays, setRangeDays] = useState(7);
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const [selectedRoom, setSelectedRoom] = useState(selection?.room ?? null);
  const [selectedDay, setSelectedDay] = useState(selection?.day ?? null);
  const [onlyGained, setOnlyGained] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
  const lastViewIdRef = useRef(viewId);
  const imagesRef = useRef(images);
  imagesRef.current = images;

  useEffect(() => {
    if (!data?.rooms || typeof onNeedAvatar !== "function") return;
    const currentImages = imagesRef.current || {};
    for (const room of data.rooms) {
      if (room.uid && !currentImages[room.uid]) onNeedAvatar(room.uid);
    }
  }, [data?.rooms, onNeedAvatar]);

  useEffect(() => {
    let live = true;
    const generation = ++request.current;
    let lastLoadAt = Date.now();
    let skippedHidden = false;
    const viewChanged = lastViewIdRef.current !== viewId;
    lastViewIdRef.current = viewId;
    if (viewChanged) {
      setData(null);
      setOnlyGained(false);
    }
    setError("");

    const load = async (silent) => {
      lastLoadAt = Date.now();
      skippedHidden = false;
      if (!silent) setRefreshing(true);
      try {
        if (!(await bridgeReady())) throw new Error("bridge-unavailable");
        const result = await call("growth", rangeDays, viewId && viewId !== "all" ? viewId : "");
        if (!live || generation !== request.current) return;
        if (!result || result.available === false) {
          const message = result?.error || "成长记录暂时无法读取。";
          setData(null);
          setError(message);
          setAnnouncement(message);
          return;
        }
        setData(result);
        setError("");
        if (!silent) {
          const count = Array.isArray(result.rooms) ? result.rooms.length : 0;
          setAnnouncement(count ? `已载入 ${count} 个直播间的成长记录。` : "还没有成长记录。");
        }
      } catch {
        if (!live || generation !== request.current) return;
        if (!silent) {
          setData(null);
          setError("无法读取成长记录，稍后重试。");
        }
        setAnnouncement("无法读取成长记录，稍后重试。");
      } finally {
        if (live && generation === request.current && !silent) setRefreshing(false);
      }
    };

    load(false);
    const timer = window.setInterval(() => {
      if (document.hidden) {
        skippedHidden = true;
        return;
      }
      load(true);
    }, GROWTH_REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden && (skippedHidden || Date.now() - lastLoadAt >= GROWTH_REFRESH_MS)) {
        load(true);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      request.current += 1;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [viewId, attempt, rangeDays]);

  useEffect(() => {
    if (!selection) return;
    setSelectedRoom(selection.room ?? null);
    setSelectedDay(selection.day ?? null);
  }, [selection]);
  useEffect(() => {
    if (typeof onSelectionChange === "function") onSelectionChange({ day: selectedDay, room: selectedRoom });
  }, [selectedDay, selectedRoom, onSelectionChange]);
  useEffect(() => {
    if (selectedRoom !== null && data?.rooms && !data.rooms.some((r) => r.room === selectedRoom)) setSelectedRoom(null);
  }, [data?.rooms, selectedRoom]);
  const retry = () => setAttempt((value) => value + 1);
  const accountName = data?.account_name || "";

  if (!data) {
    return (
      <div className="growth-page">
        <div className="growth-inner">
          <span className="growth-sr" aria-live="polite">{announcement}</span>
          {error
            ? <GrowthState icon="alert" title="成长记录暂时无法读取" text={error} action="重试" onAction={retry} />
            : <GrowthState icon="clock" title="正在读取成长记录…" />}
        </div>
      </div>
    );
  }

  const days = Array.isArray(data.days) ? data.days : [];
  const rooms = (Array.isArray(data.rooms) ? data.rooms : []).map((room) => ({
    ...room,
    cells: Array.isArray(room.cells) ? room.cells : [],
  }));
  const foundToday = days.indexOf(data.today);
  const todayIndex = foundToday >= 0 ? foundToday : Math.max(0, days.length - 1);
  const today = days[todayIndex] || "";
  const foundSelectedDay = selectedDay ? days.indexOf(selectedDay) : -1;
  const activeDayIndex = foundSelectedDay >= 0 ? foundSelectedDay : todayIndex;
  const activeDay = days[activeDayIndex] || today;
  const isViewingToday = activeDayIndex === todayIndex;
  const activeParts = dayParts(activeDay);

  const selectDay = (day, index) => {
    if (index === todayIndex || selectedDay === day) {
      setSelectedDay(null);
      setAnnouncement("已切换回今天。");
      return;
    }
    const parts = dayParts(day);
    setSelectedDay(day);
    setAnnouncement(`已切换查看 ${parts.md} ${parts.week}。`);
  };

  const followedRooms = rooms.filter((room) => room.tracked);
  const removedRooms = rooms.filter((room) => !room.tracked);
  const removedTotal = removedRooms.reduce(
    (total, room) => total + (Number.isFinite(room.recorded_total) ? room.recorded_total : 0), 0
  );

  // Top KPIs and bar chart reconcile strictly with currently monitored rooms.
  const activeDayHasRecords = followedRooms.some((room) => cellAt(room, activeDayIndex).recorded);
  const recordedDays = days.reduce(
    (count, _day, index) => count + (followedRooms.some((room) => cellAt(room, index).recorded) ? 1 : 0), 0);
  const dayValue = (index) => followedRooms.reduce(
    (total, room) => { const cell = cellAt(room, index); return cell.recorded ? total + cell.value : total; }, 0);
  const activeDayTotal = dayValue(activeDayIndex);
  const grandTotal = followedRooms.reduce((total, room) => (
    total + (Number.isFinite(room.recorded_total) ? room.recorded_total : 0)), 0);
  const average = recordedDays ? Math.round(grandTotal / recordedDays) : 0;

  let activeDayLast = 0;
  for (const room of followedRooms) {
    const cell = cellAt(room, activeDayIndex);
    if (cell.recorded && Number.isFinite(cell.last_at)) {
      activeDayLast = Math.max(activeDayLast, cell.last_at);
    }
  }

  const activeRooms = followedRooms.filter((room) =>
    (room.recorded_total || 0) > 0 || (cellAt(room, todayIndex).value || 0) > 0
  );
  const visibleRooms = onlyGained ? activeRooms : followedRooms;
  const compareRooms = (left, right) => {
    const a = cellAt(left, activeDayIndex);
    const b = cellAt(right, activeDayIndex);
    if (a.recorded !== b.recorded) return a.recorded ? -1 : 1;
    if (a.recorded && b.recorded && b.value !== a.value) return b.value - a.value;
    const totalDiff = (right.recorded_total || 0) - (left.recorded_total || 0);
    if (totalDiff !== 0) return totalDiff;
    return (right.recorded_days || 0) - (left.recorded_days || 0);
  };
  const trackedRows = visibleRooms.slice().sort(compareRooms);

  const MINI_MAX_DAYS = 14;
  const miniStart = Math.max(0, days.length - MINI_MAX_DAYS);
  const miniSpan = Math.max(1, Math.min(MINI_MAX_DAYS, days.length || rangeDays));

  let maxMini = 1;
  for (const room of followedRooms) {
    for (const cell of room.cells.slice(miniStart)) {
      if (cell.recorded && cell.value > maxMini) maxMini = cell.value;
    }
  }

  const selected = selectedRoom !== null
    ? visibleRooms.find((room) => room.room === selectedRoom) || null
    : null;
  const chartValues = selected
    ? days.map((_day, index) => (cellAt(selected, index).recorded ? cellAt(selected, index).value : null))
    : days.map((_day, index) => (
      followedRooms.some((room) => cellAt(room, index).recorded) ? dayValue(index) : null));
  const chartTitle = selected
    ? `${selected.name || `直播间 ${selected.room}`} · 近 ${rangeDays} 日`
    : `每日总成长 · 近 ${rangeDays} 日`;
  let maxChart = 1;
  for (const value of chartValues) {
    if (Number.isFinite(value) && value > maxChart) maxChart = value;
  }
  const chartLabel = `近 ${rangeDays} 日${selected ? selected.name || `直播间 ${selected.room}` : "每日总成长"}：` + days.map((day, index) => {
    const value = chartValues[index];
    const missing = !Number.isFinite(value);
    return `${index === todayIndex ? "今天" : dayParts(day).md} ${
      missing ? "暂无记录" : `+${numberText(value)}`}`;
  }).join("，");

  let banner = null;
  if (data.status === "needs_login") {
    banner = { text: "登录已失效", action: "重新登录", run: onOpenAccount };
  } else if (data.status === "protection") {
    banner = { text: "账号已暂停互动", action: "查看原因", run: onOpenAccount };
  } else if (!data.running && data.status === "global_paused") {
    banner = {
      text: "全部挂机已暂停",
      action: "去直播总览", run: onOpenMonitor,
    };
  } else if (!data.running && data.paused) {
    banner = {
      text: "已暂停挂机",
      action: "去直播总览", run: onOpenMonitor,
    };
  } else if (!data.running) {
    banner = {
      text: "未开启挂机",
      action: "去直播总览", run: onOpenMonitor,
    };
  }

  const activeDaySub = activeDayHasRecords
    ? (isViewingToday
      ? `${data.running ? "截至" : "上次记录"} ${chinaClock(activeDayLast, false)}`
      : (activeDayLast ? `截至 ${chinaClock(activeDayLast, false)}` : "已记录"))
    : (isViewingToday ? "待同步" : "未记录");
  const activeDayHeading = isViewingToday ? "今日" : `${activeParts.md} ${activeParts.week}`;

  const roomRow = (room) => {
    const todayCell = cellAt(room, todayIndex);
    const dayCell = cellAt(room, activeDayIndex);
    const name = room.name || `直播间 ${room.room}`;
    const isSelected = selectedRoom === room.room;
    const image = images?.[room.uid];
    const dayMissing = !dayCell.recorded;
    const dayLabel = dayMissing
      ? (isViewingToday ? "待同步" : "未记录")
      : `+${numberText(dayCell.value)}`;
    const dayClass = `growth-room-today${dayMissing ? " missing" : dayCell.value === 0 ? " zero" : ""}`;
    const totalGain = room.recorded_total || 0;
    const hasDays = Boolean(room.recorded_days);
    const totalLabel = hasDays ? `+${numberText(totalGain)}` : "未记录";
    const totalClass = `growth-room-total${!hasDays ? " missing" : totalGain === 0 ? " zero" : ""}`;
    const todayMissing = !todayCell.recorded;
    const statusTag = !hasDays && todayMissing
      ? "待同步"
      : (hasDays && totalGain === 0 && (todayMissing || todayCell.value === 0) ? `近 ${rangeDays} 日 +0` : "");
    const medalTag = room.medal_name ? `${room.medal_name}${room.level ? ` Lv.${room.level}` : ""}` : "";
    const subTag = [medalTag, statusTag].filter(Boolean).join(" · ");
    const miniCells = room.cells.slice(miniStart);
    return (
      <button type="button" key={room.room} className="growth-row" aria-pressed={isSelected}
        title={`${name}${room.tracked ? "" : " · 已移除"} · 查看近 ${rangeDays} 日`}
        onClick={() => setSelectedRoom((current) => (current === room.room ? null : room.room))}>
        <span className="growth-room-id">
          <span className="growth-avatar" style={{ background: colorFor(room.room) }}>
            {image ? <img src={image} alt="" /> : Array.from(name.trim())[0] || "?"}
          </span>
          <span className="growth-room-meta">
            <span className="growth-room-name">{name}</span>
            {subTag && <span className="growth-room-tag">{subTag}</span>}
          </span>
        </span>
        <span className="growth-mini" aria-hidden="true">
          {miniCells.map((cell, i) => {
            const index = miniStart + i;
            const missing = !cell.recorded;
            const zero = !missing && cell.value === 0;
            const isActiveBar = index === activeDayIndex;
            const height = missing ? 0 : Math.max(zero ? 0 : 2, Math.round((cell.value / maxMini) * 100));
            return (
              <i key={cell.day || index}
                className={`${missing ? "missing" : zero ? "zero" : ""}${
                  isActiveBar && !missing && !zero ? " active-day" : ""
                }${isActiveBar && missing ? " active-missing" : ""}`}
                style={missing ? undefined : { height: `${height}%` }}
                title={`${dayParts(cell.day).md} ${missing
                  ? (index === todayIndex ? "待同步" : "未记录")
                  : `· +${numberText(cell.value)}`}`} />
            );
          })}
        </span>
        <span className={dayClass}>{dayLabel}</span>
        <span className={totalClass}>{totalLabel}</span>
      </button>
    );
  };

  const rowNodes = trackedRows.map((room) => roomRow(room));
  const isWarnBanner = data.status === "needs_login" || data.status === "protection";
  const showFilter = activeRooms.length < followedRooms.length || onlyGained;

  return (
    <div className="growth-page">
      <div className="growth-inner">
        <span className="growth-sr" aria-live="polite">{announcement}</span>

        {banner ? <div className={`growth-banner${isWarnBanner ? " warn" : ""}`} role="status">
          <Icon name={isWarnBanner ? "alert" : "info"} size={14} />
          <span>{banner.text}</span>
          {banner.action ? <button type="button" className="btn sm" onClick={banner.run}>{banner.action}</button> : null}
        </div> : null}

        {followedRooms.length === 0
          ? <GrowthState icon="trend" title="还没有监控的直播间"
            text="开始挂机后自动记录每日亲密度。"
            action={onOpenMonitor ? "去直播总览" : ""} onAction={onOpenMonitor} />
          : <>
            <section className={`growth-panel card${refreshing ? " refreshing" : ""}`} aria-busy={refreshing}>
              <div className="growth-kpis">
                {selected ? (() => {
                  const selDay = cellAt(selected, activeDayIndex);
                  const selDaySub = selDay.recorded
                    ? (isViewingToday
                      ? activeDaySub
                      : (Number.isFinite(selDay.last_at) ? `截至 ${chinaClock(selDay.last_at, false)}` : activeDaySub))
                    : (isViewingToday ? "待同步" : "未记录");
                  const selHasDays = Boolean(selected.recorded_days);
                  const selTotal = selected.recorded_total || 0;
                  return <>
                    <div className="growth-kpi">
                      <span className="growth-kpi-label">{activeDayHeading}亲密度</span>
                      <strong className="growth-kpi-value tnum">
                        {!selDay.recorded ? (isViewingToday ? "待同步" : "未记录") : `+${numberText(selDay.value)}`}
                      </strong>
                      <span className="growth-kpi-sub">{selDaySub}</span>
                    </div>
                    <div className="growth-kpi">
                      <span className="growth-kpi-label">近 {rangeDays} 日合计</span>
                      <strong className="growth-kpi-value tnum">
                        {selHasDays ? `+${numberText(selTotal)}` : "未记录"}
                      </strong>
                      <span className="growth-kpi-sub">
                        {selected.medal_name ? `${selected.medal_name}${selected.level ? ` Lv.${selected.level}` : ""}` : `房间 ${selected.room}`}
                      </span>
                    </div>
                    <div className="growth-kpi">
                      <span className="growth-kpi-label">有效记录</span>
                      <strong className="growth-kpi-value tnum">{selected.recorded_days || 0}<small> / {days.length} 天</small></strong>
                      <span className="growth-kpi-sub">未记录日期不补 +0</span>
                    </div>
                  </>;
                })() : <>
                  <div className="growth-kpi">
                    <span className="growth-kpi-label">{activeDayHeading}获得</span>
                    <strong className="growth-kpi-value accent tnum">
                      {activeDayHasRecords ? `+${numberText(activeDayTotal)}` : (isViewingToday ? "待同步" : "未记录")}
                    </strong>
                    <span className="growth-kpi-sub">{activeDaySub}</span>
                  </div>
                  <div className="growth-kpi">
                    <span className="growth-kpi-label">近 {rangeDays} 日累计</span>
                    <strong className="growth-kpi-value tnum">
                      {recordedDays ? `+${numberText(grandTotal)}` : "未记录"}
                    </strong>
                    <span className="growth-kpi-sub">{recordedDays ? `共记录 ${recordedDays} 天` : "未记录"}</span>
                  </div>
                  <div className="growth-kpi">
                    <span className="growth-kpi-label">有记录日均</span>
                    <strong className="growth-kpi-value tnum">
                      {recordedDays ? `+${numberText(average)}` : "未记录"}
                    </strong>
                    <span className="growth-kpi-sub tnum">
                      按 {recordedDays} 个有记录日计
                    </span>
                  </div>
                </>}
              </div>
              {(() => {
                const dense = rangeDays > 7;
                const inspectIdx = hoveredIndex != null && hoveredIndex >= 0 && hoveredIndex < days.length ? hoveredIndex : activeDayIndex;
                const inspectDay = days[inspectIdx];
                const inspectVal = chartValues[inspectIdx];
                const inspectParts = inspectDay ? dayParts(inspectDay) : { md: "", week: "" };
                const inspectIsToday = inspectIdx === todayIndex;
                const inspectText = !inspectDay ? "" : (
                  `${inspectIsToday ? "今天" : `${inspectParts.md} ${inspectParts.week}`} · ${!Number.isFinite(inspectVal) ? (inspectIsToday ? "待同步" : "未记录") : `+${numberText(inspectVal)}`}`
                );
                const axisTicks = [];
                if (dense && days.length > 1) {
                  const tickCount = rangeDays >= 60 ? 6 : 5;
                  for (let i = 0; i <= tickCount; i += 1) {
                    const idx = i === tickCount ? days.length - 1 : Math.round((i * (days.length - 1)) / tickCount);
                    if (!axisTicks.length || axisTicks[axisTicks.length - 1].idx !== idx) {
                      axisTicks.push({ idx, day: days[idx], label: idx === todayIndex ? "今天" : dayParts(days[idx]).md });
                    }
                  }
                }
                return <>
              <div className="growth-panel-head">
                <div className="growth-panel-title-wrap">
                  <div className="growth-panel-title" title={selected ? "每日观测峰值，点击柱条切换当天明细" : "当前监控直播间当日合计，点击柱条查看明细"}>
                    {chartTitle}
                  </div>
                  {dense && inspectText && (
                    <span className="growth-inspect-pill tnum">{inspectText}</span>
                  )}
                </div>
                <div className="growth-panel-note">
                  <span className="growth-range-switch" role="group" aria-label="时间范围">
                    {[7, 30, 90].map((n) => (
                      <button type="button" key={n} className="growth-filter-btn"
                        aria-pressed={rangeDays === n} onClick={() => { setHoveredIndex(null); setRangeDays(n); }}>{n} 天</button>
                    ))}
                  </span>
                  <span className="growth-note-sep" aria-hidden="true" />
                  {!isViewingToday && (
                    <button type="button" className="growth-link growth-action-btn" onClick={() => setSelectedDay(null)}>回到今天</button>
                  )}
                  {selected && (
                    <button type="button" className="growth-link growth-action-btn" onClick={() => setSelectedRoom(null)}>查看全部</button>
                  )}
                  {onSummary && (!selected || selected.tracked) && (
                    <button
                      type="button"
                      className="growth-link growth-action-btn"
                      aria-haspopup="dialog"
                      disabled={!isViewingToday}
                      title={isViewingToday ? "" : "仅支持查看今天"}
                      onClick={() => { if (isViewingToday) onSummary(selected?.room ?? null); }}
                    >
                      {selected ? "升级预估" : "今日小结"}
                    </button>
                  )}
                  {onOpenActivity && (
                    <button type="button" className="growth-link growth-action-btn" onClick={() => onOpenActivity({ day: activeDay, room: selected ? selected.room : undefined, accountId: viewId })}>
                      查看当天事件
                    </button>
                  )}
                </div>
              </div>
              <div className="growth-chart-wrap" onMouseLeave={() => setHoveredIndex(null)}>
              <div className={`growth-chart${dense ? " dense" : ""}`} data-range={rangeDays} role="group" aria-label={chartLabel}>
                {days.map((day, index) => {
                  const value = chartValues[index];
                  const missing = !Number.isFinite(value);
                  const zero = !missing && value === 0;
                  const isToday = index === todayIndex;
                  const isSelectedDay = index === activeDayIndex;
                  const height = missing ? 0 : Math.max(zero ? 0 : 2, Math.round((value / maxChart) * 100));
                  const recordedCount = followedRooms.reduce(
                    (count, room) => count + (cellAt(room, index).recorded ? 1 : 0), 0
                  );
                  const totalTracked = followedRooms.length;
                  const parts = dayParts(day);
                  const coverageText = !selected && recordedCount > 0 && recordedCount < totalTracked
                    ? ` · ${recordedCount}/${totalTracked}` : "";
                  const tip = missing
                    ? `${parts.md} ${isToday ? "今天" : parts.week} · ${isToday ? "待同步" : "未记录"} · 点击查看当天`
                    : (selected
                      ? `${parts.md} ${isToday ? "今天" : parts.week} · +${numberText(value)}`
                      : `${parts.md} ${isToday ? "今天" : parts.week} · 合计 +${numberText(value)} · ${recordedCount}/${totalTracked} 间有记录`);
                  const dayAriaLabel = isToday
                    ? `今天${missing ? "，待同步" : `，+${numberText(value)}`}`
                    : `${parts.md} ${parts.week}${missing ? "，未记录" : `，+${numberText(value)}`}`;
                  return (
                    <button
                      type="button"
                      className={`growth-chart-col${isSelectedDay ? " selected" : ""}${isToday ? " is-today" : ""}`}
                      key={day}
                      data-day={day}
                      aria-pressed={isSelectedDay}
                      aria-label={dayAriaLabel}
                      title={tip}
                      onMouseEnter={dense ? () => setHoveredIndex(index) : undefined}
                      onFocus={dense ? () => setHoveredIndex(index) : undefined}
                      onClick={() => selectDay(day, index)}
                    >
                      {!dense && (
                        <span className={`growth-chart-value${missing ? " missing" : isSelectedDay ? " strong" : ""}`}>
                          {missing ? "" : shortNumber(value)}
                        </span>
                      )}
                      <span className="growth-chart-area">
                        {missing
                          ? <span className={`growth-chart-missing${isSelectedDay ? " active" : ""}`} aria-hidden="true" />
                          : <span className={`growth-chart-bar${zero ? " zero" : ""}${isSelectedDay ? " active" : isToday ? " today-muted" : ""}`}
                            style={{ height: `${height}%` }} />}
                      </span>
                      {!dense && (
                        <span className="growth-chart-day">
                          {isToday || isSelectedDay ? <strong>{isToday ? "今天" : parts.md}</strong> : parts.md}
                          <span className="cover">
                            {isToday
                              ? (missing ? "" : data.running ? <span className="ongoing">进行中</span> : "未挂机")
                              : parts.week}
                            {coverageText}
                          </span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {dense && axisTicks.length > 0 && (
                <div className="growth-axis tnum" aria-hidden="true">
                  {axisTicks.map((tick) => (
                    <span key={tick.day} className={tick.idx === activeDayIndex ? "active" : ""}>{tick.label}</span>
                  ))}
                </div>
              )}
              </div>
              <div className="growth-legend">
                <span className="growth-legend-item"><i className="growth-legend-swatch" aria-hidden="true" />增长</span>
                <span className="growth-legend-item"><i className="growth-legend-swatch baseline" aria-hidden="true" />+0</span>
                <span className="growth-legend-item"><i className="growth-legend-swatch missing" aria-hidden="true" />未记录</span>
                <span className="spacer" />
                <details className="info-disclosure">
                  <summary><Icon name="info" size={12} /><span>统计说明</span></summary>
                  <div className="info-disclosure-body">
                    <p>仅统计当前监控主播；未记录日期不补 +0。</p>
                    {recordedDays < rangeDays && (
                      <p>当前近 {rangeDays} 日中仅 {recordedDays} 天存在记录（非全周期）。</p>
                    )}
                    {removedRooms.length > 0 && (
                      <p>另有 {removedRooms.length} 位已移除主播的历史记录（近 {rangeDays} 日共 +{numberText(removedTotal)}），未计入上方合计。</p>
                    )}
                  </div>
                </details>
              </div>
              </>;
              })()}
            </section>

            <section className="growth-rooms card">
              <div className="growth-rooms-bar">
                <span className="growth-rooms-summary">
                  当前监控 {followedRooms.length} 位
                  {activeRooms.length < followedRooms.length ? ` · ${activeRooms.length} 位近 ${rangeDays} 日有增长` : ""}
                </span>
                {selected && onOpenActivity && (
                  <button type="button" className="growth-link" onClick={() => onOpenActivity({ room: selected.room, accountId: viewId })}>查看此房间事件</button>
                )}
                {showFilter && (
                  <div className="growth-filter" role="group" aria-label="直播间筛选">
                    <button type="button" className="growth-filter-btn" aria-pressed={!onlyGained}
                      onClick={() => setOnlyGained(false)}>全部 {followedRooms.length}</button>
                    <button type="button" className="growth-filter-btn" aria-pressed={onlyGained}
                      onClick={() => setOnlyGained(true)}>有增长 {activeRooms.length}</button>
                  </div>
                )}
              </div>
              <div className="growth-cols">
                <span>直播间</span>
                <span>近 {miniSpan} 日</span>
                <span>{isViewingToday ? "今日" : activeParts.md}</span>
                <span>近 {rangeDays} 日合计</span>
              </div>
              {rowNodes.length ? rowNodes : (
                <div className="growth-filter-empty">
                  <span>近 {rangeDays} 日暂无亲密度增长记录</span>
                  <button type="button" className="btn sm" onClick={() => setOnlyGained(false)}>显示全部监控</button>
                </div>
              )}
            </section>
          </>}
      </div>
    </div>
  );
}

function SupportTotals({ report, onRoom }) {
  const { growth, watch_done: done, watch_known: known, earned_exp: exp, attention } = report;
  const coverage = "已记录 " + growth.recorded + " / " + growth.tracked + " 位";
  return <>
    {report.conclusion && (
      <div className="notice neutral" role="status">
        <Icon name="info" size={14} />
        <span className="notice-body">{report.conclusion}</span>
      </div>
    )}
    <dl className="workflow-receipt support-totals tnum">
      <div className="workflow-receipt-row">
        <dt>亲密度</dt>
        <dd>{growth.gain === null ? "待更新" : "+" + numberText(growth.gain)}</dd>
        <dd>{coverage}{growth.removed > 0 ? "，另含已移除 " + growth.removed + " 位" : ""}</dd>
      </div>
      <div className="workflow-receipt-row">
        <dt>看播任务</dt><dd>{known ? done + " 间已完成" : "待更新"}</dd>
        <dd>{known ? "已核对 " + known + " 间" : "暂无可核对进度"}</dd>
      </div>
      <div className="workflow-receipt-row">
        <dt>签到经验</dt><dd>{exp === null ? "待更新" : "+" + numberText(exp)}</dd>
        <dd>{report.pending_exp ? "另有提交待确认" : exp === null ? "暂无今日记录" : "平台已确认"}</dd>
      </div>
    </dl>
    {report.note && !report.conclusion && <p>{report.note}</p>}
    {attention.length > 0 && <section className="support-issues" aria-label="当前需关注的房间">
      <h4>需关注 <span>{attention.length}</span></h4>
      {attention.map((issue) => (
        <div className="support-issue" key={issue.room}>
          <b title={issue.name}>{issue.name}</b><span>{issue.reason}</span>
          <button type="button" className="growth-link" onClick={() => onRoom(issue.room)}
            aria-label={"查看房间 " + issue.name}>查看房间</button>
        </div>
      ))}
    </section>}
    {report.waiting > 0 && <p>{report.waiting} 个房间等待恢复或核对，暂无需操作。</p>}
    <div className="workflow-inline-note">
      亲密度合计取各房间今日峰值，未记录的不计入。{growth.last_at ? "最近采集于 " + chinaClock(growth.last_at, false) + "。" : ""}
    </div>
  </>;
}

function LevelEstimate({ report, roomId }) {
  const estimate = report.levels?.[roomId];
  if (!estimate) return <p role="status">该主播已不在当前账号的监控列表中。</p>;
  const { remaining, level, sample_days: samples, average, days, name, reason } = estimate;
  return <>
    <div className="level-forecast">
      <strong>{name}</strong>
      {level != null && <span className="tnum">Lv.{level} → Lv.{level + 1}</span>}
    </div>
    <dl className="workflow-receipt support-totals tnum">
      <div className="workflow-receipt-row">
        <dt>还差亲密度</dt><dd>{numberText(remaining)}</dd>
        <dd>{estimate.updated ? "截至 " + chinaClock(estimate.updated, false) : "待更新"}</dd>
      </div>
      <div className="workflow-receipt-row">
        <dt>日均增长</dt><dd>{numberText(average)}</dd>
        <dd>日末记录 {samples} / 7 天</dd>
      </div>
      <div className="workflow-receipt-row">
        <dt>预计还需</dt><dd>{days == null ? "暂不估算" : "约 " + numberText(days) + " 天"}</dd>
        <dd>{days != null && "按历史日均推算"}</dd>
      </div>
    </dl>
    {report.note && <p>{report.note}</p>}
    {reason && <p role="status">{reason}</p>}
    <details className="info-disclosure">
      <summary><Icon name="info" size={12} /><span>估算口径说明</span></summary>
      <div className="info-disclosure-body">
        取近 7 天 23:55–24:00 有记录日期（含 +0，不含今天），实际受开播与结算影响。
      </div>
    </details>
  </>;
}

function SupportSummaryModal({ accountId, roomId, today, onClose, onRoom, onActivity }) {
  const [report, setReport] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setReport(null);
    call("support_summary", accountId).then((result) => {
      if (!current) return;
      if (result?.ok && (!accountId || result.account_id === accountId)) setReport(result);
      else setReport({ error: result?.error || "账号已变化，请重新打开小结。" });
    }).catch(() => { if (current) setReport({ error: "暂时无法读取本机记录。" }); });
    return () => { current = false; };
  }, [accountId, today, retry]);
  return (
    <Modal title={roomId ? "粉丝牌升级预估" : "今日应援小结"} className="workflow-modal support-report" onClose={onClose}
      desc={report?.ok ? [report.account_name || "当前账号", report.day, "北京时间"].join(" · ") : ""}
      actions={<>
        {report?.ok && <button type="button" className="btn" onClick={() => onActivity(report.day)}>查看当天事件</button>}
        {report?.error && <button type="button" className="btn" onClick={() => setRetry(retry + 1)}>重试</button>}
        <button type="button" className="btn primary" onClick={onClose}>关闭</button>
      </>}>
      {!report?.ok ? <p role="status">{report?.error || "正在读取本机记录…"}</p>
        : roomId ? <LevelEstimate report={report} roomId={roomId} />
        : <SupportTotals report={report} onRoom={onRoom} />}
    </Modal>
  );
}

Object.assign(window, { GrowthPage, SupportSummaryModal });
