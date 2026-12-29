/* BiliOshi JSX {"code_sha256":"ca0af1939aaec897b168d29274d6f99cd4454720a09db1ea05172ae62a1406d8","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"growth.jsx","source_sha256":"d7a49c3962f791456d5338fb3b15454d388ecffbba5e147b2e0464b57db57ccf"} */
(function () {
"use strict";
/* Growth page: daily fan-medal intimacy per room, from Api.growth.
   Missing samples stay "未记录"/"尚未同步" and never become 0. */

const {
  useState,
  useEffect,
  useRef
} = React;
const {
  Icon,
  Modal,
  call,
  colorFor,
  bridgeReady
} = window;
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const GROWTH_DAYS = 7;
const GROWTH_REFRESH_MS = 60000;
const pad2 = value => String(value).padStart(2, "0");
function dayParts(iso) {
  const [year, month, day] = String(iso || "").split("-").map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  if (!year || !month || !day || Number.isNaN(date.getTime())) {
    return {
      md: String(iso || "—"),
      week: ""
    };
  }
  return {
    md: `${pad2(month)}/${pad2(day)}`,
    week: WEEKDAYS[date.getUTCDay()]
  };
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
  return room.cells[index] || {
    recorded: false,
    value: null
  };
}
const GrowthState = ({
  icon,
  title,
  text,
  action,
  onAction
}) => /*#__PURE__*/React.createElement("section", {
  className: "growth-state card"
}, /*#__PURE__*/React.createElement(Icon, {
  name: icon,
  size: 24
}), /*#__PURE__*/React.createElement("strong", null, title), text ? /*#__PURE__*/React.createElement("span", null, text) : null, action ? /*#__PURE__*/React.createElement("button", {
  type: "button",
  className: "btn sm",
  onClick: onAction
}, action) : null);
function GrowthPage({
  viewId,
  images = {},
  onNeedAvatar,
  onOpenAccount,
  onOpenMonitor,
  onOpenActivity,
  onSummary,
  selection,
  onSelectionChange
}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [rangeDays, setRangeDays] = useState(7);
  const [selectedRoom, setSelectedRoom] = useState(selection?.room ?? null);
  const [selectedDay, setSelectedDay] = useState(selection?.day ?? null);
  const [onlyGained, setOnlyGained] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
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
    setData(null);
    setError("");
    setOnlyGained(false);
    const load = async silent => {
      lastLoadAt = Date.now();
      skippedHidden = false;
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
    if (typeof onSelectionChange === "function") onSelectionChange({
      day: selectedDay,
      room: selectedRoom
    });
  }, [selectedDay, selectedRoom, onSelectionChange]);
  useEffect(() => {
    if (selectedRoom !== null && data?.rooms && !data.rooms.some(r => r.room === selectedRoom)) setSelectedRoom(null);
  }, [data?.rooms, selectedRoom]);
  const retry = () => setAttempt(value => value + 1);
  const accountName = data?.account_name || "";
  if (!data) {
    return /*#__PURE__*/React.createElement("div", {
      className: "growth-page"
    }, /*#__PURE__*/React.createElement("div", {
      className: "growth-inner"
    }, /*#__PURE__*/React.createElement("span", {
      className: "growth-sr",
      "aria-live": "polite"
    }, announcement), error ? /*#__PURE__*/React.createElement(GrowthState, {
      icon: "alert",
      title: "\u6210\u957F\u8BB0\u5F55\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6",
      text: error,
      action: "\u91CD\u8BD5",
      onAction: retry
    }) : /*#__PURE__*/React.createElement(GrowthState, {
      icon: "clock",
      title: "\u6B63\u5728\u8BFB\u53D6\u6210\u957F\u8BB0\u5F55\u2026"
    })));
  }
  const days = Array.isArray(data.days) ? data.days : [];
  const rooms = (Array.isArray(data.rooms) ? data.rooms : []).map(room => ({
    ...room,
    cells: Array.isArray(room.cells) ? room.cells : []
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
  const activeDayHasRecords = rooms.some(room => cellAt(room, activeDayIndex).recorded);
  const recordedDays = days.reduce((count, _day, index) => count + (rooms.some(room => cellAt(room, index).recorded) ? 1 : 0), 0);
  const dayValue = index => rooms.reduce((total, room) => {
    const cell = cellAt(room, index);
    return cell.recorded ? total + cell.value : total;
  }, 0);
  const activeDayTotal = dayValue(activeDayIndex);
  const grandTotal = rooms.reduce((total, room) => total + (Number.isFinite(room.recorded_total) ? room.recorded_total : 0), 0);
  const average = recordedDays ? Math.round(grandTotal / recordedDays) : 0;
  let activeDayLast = 0;
  for (const room of rooms) {
    const cell = cellAt(room, activeDayIndex);
    if (cell.recorded && Number.isFinite(cell.last_at)) {
      activeDayLast = Math.max(activeDayLast, cell.last_at);
    }
  }
  const followedRooms = rooms.filter(room => room.tracked);
  const activeRooms = followedRooms.filter(room => (room.recorded_total || 0) > 0 || (cellAt(room, todayIndex).value || 0) > 0);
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
  let maxMini = 1;
  for (const room of followedRooms) {
    for (const cell of room.cells) {
      if (cell.recorded && cell.value > maxMini) maxMini = cell.value;
    }
  }
  const selected = selectedRoom !== null ? visibleRooms.find(room => room.room === selectedRoom) || null : null;
  const chartValues = selected ? days.map((_day, index) => cellAt(selected, index).recorded ? cellAt(selected, index).value : null) : days.map((_day, index) => rooms.some(room => cellAt(room, index).recorded) ? dayValue(index) : null);
  const chartTitle = selected ? `${selected.name || `直播间 ${selected.room}`} · 近 7 日` : "每日总成长";
  let maxChart = 1;
  for (const value of chartValues) {
    if (Number.isFinite(value) && value > maxChart) maxChart = value;
  }
  const chartLabel = `近 ${rangeDays} 日${selected ? selected.name || `直播间 ${selected.room}` : "每日总成长"}：` + days.map((day, index) => {
    const value = chartValues[index];
    const missing = !Number.isFinite(value);
    return `${index === todayIndex ? "今天" : dayParts(day).md} ${missing ? "" : `+${numberText(value)}`}`;
  }).join("，");
  let banner = null;
  if (data.status === "needs_login") {
    banner = {
      text: "当前账号登录已失效，历史记录仍可查看。",
      action: "前往重新登录",
      run: onOpenAccount
    };
  } else if (data.status === "protection") {
    banner = {
      text: "账号已暂停互动，请先在平台完成安全验证。",
      action: "前往查看",
      run: onOpenAccount
    };
  } else if (!data.running && data.status === "global_paused") {
    banner = {
      text: "全部挂机已暂停，恢复后将继续记录成长。",
      action: "去直播总览",
      run: onOpenMonitor
    };
  } else if (!data.running && data.paused) {
    banner = {
      text: "当前账号已暂停挂机，恢复后将继续记录成长。",
      action: "去直播总览",
      run: onOpenMonitor
    };
  } else if (!data.running) {
    banner = {
      text: "当前账号未挂机，开启挂机后将自动记录成长。",
      action: "去直播总览",
      run: onOpenMonitor
    };
  }
  const activeDaySub = activeDayHasRecords ? isViewingToday ? `${data.running ? "截至" : "上次记录"} ${chinaClock(activeDayLast, false)}` : activeDayLast ? `截至 ${chinaClock(activeDayLast, false)}` : "当日已记录" : isViewingToday ? data.running ? "等待首次同步" : "尚未同步" : "当日暂无记录";
  const activeDayHeading = isViewingToday ? "今日" : `${activeParts.md} ${activeParts.week}`;
  const roomRow = room => {
    const todayCell = cellAt(room, todayIndex);
    const dayCell = cellAt(room, activeDayIndex);
    const name = room.name || `直播间 ${room.room}`;
    const isSelected = selectedRoom === room.room;
    const image = images?.[room.uid];
    const dayMissing = !dayCell.recorded;
    const dayLabel = dayMissing ? isViewingToday && room.tracked ? "尚未同步" : "未记录" : `${dayCell.value > 0 ? "+" : ""}${numberText(dayCell.value)}`;
    const dayClass = `growth-room-today${dayMissing ? " missing" : dayCell.value === 0 ? " zero" : ""}`;
    const totalGain = room.recorded_total || 0;
    const hasDays = Boolean(room.recorded_days);
    const totalLabel = hasDays ? totalGain > 0 ? `+${numberText(totalGain)}` : "0" : "无记录";
    const totalClass = `growth-room-total${!hasDays ? " missing" : totalGain === 0 ? " zero" : ""}`;
    const todayMissing = !todayCell.recorded;
    const statusTag = !hasDays && todayMissing ? "尚无同步记录" : hasDays && totalGain === 0 && (todayMissing || todayCell.value === 0) ? `近 ${rangeDays} 日无增量` : "";
    const medalTag = room.medal_name ? `${room.medal_name}${room.level ? ` Lv.${room.level}` : ""}` : "";
    const subTag = [medalTag, statusTag].filter(Boolean).join(" · ");
    return /*#__PURE__*/React.createElement("button", {
      type: "button",
      key: room.room,
      className: "growth-row",
      "aria-pressed": isSelected,
      title: `${name}${room.tracked ? "" : " · 已移除"} · 查看近 ${rangeDays} 日`,
      onClick: () => setSelectedRoom(current => current === room.room ? null : room.room)
    }, /*#__PURE__*/React.createElement("span", {
      className: "growth-room-id"
    }, /*#__PURE__*/React.createElement("span", {
      className: "growth-avatar",
      style: {
        background: colorFor(room.room)
      }
    }, image ? /*#__PURE__*/React.createElement("img", {
      src: image,
      alt: ""
    }) : Array.from(name.trim())[0] || "?"), /*#__PURE__*/React.createElement("span", {
      className: "growth-room-meta"
    }, /*#__PURE__*/React.createElement("span", {
      className: "growth-room-name"
    }, name), subTag && /*#__PURE__*/React.createElement("span", {
      className: "growth-room-tag"
    }, subTag))), /*#__PURE__*/React.createElement("span", {
      className: "growth-mini",
      "aria-hidden": "true"
    }, room.cells.map((cell, index) => {
      const missing = !cell.recorded;
      const zero = !missing && cell.value === 0;
      const isActiveBar = index === activeDayIndex;
      const height = missing ? 0 : Math.max(zero ? 0 : 2, Math.round(cell.value / maxMini * 100));
      return /*#__PURE__*/React.createElement("i", {
        key: cell.day || index,
        className: `${missing ? "missing" : zero ? "zero" : ""}${isActiveBar && !missing && !zero ? " active-day" : ""}${isActiveBar && missing ? " active-missing" : ""}`,
        style: missing ? undefined : {
          height: `${height}%`
        },
        title: `${dayParts(cell.day).md} ${missing ? index === todayIndex && room.tracked ? "尚未同步" : "未记录" : `· +${numberText(cell.value)}`}`
      });
    })), /*#__PURE__*/React.createElement("span", {
      className: dayClass
    }, dayLabel), /*#__PURE__*/React.createElement("span", {
      className: totalClass
    }, totalLabel));
  };
  const rowNodes = trackedRows.map(room => roomRow(room));
  const isWarnBanner = data.status === "needs_login" || data.status === "protection";
  const showFilter = activeRooms.length < followedRooms.length || onlyGained;
  return /*#__PURE__*/React.createElement("div", {
    className: "growth-page"
  }, /*#__PURE__*/React.createElement("div", {
    className: "growth-inner"
  }, /*#__PURE__*/React.createElement("span", {
    className: "growth-sr",
    "aria-live": "polite"
  }, announcement), banner ? /*#__PURE__*/React.createElement("div", {
    className: `growth-banner${isWarnBanner ? " warn" : ""}`,
    role: "status"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: isWarnBanner ? "alert" : "info",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, banner.text), banner.action ? /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: banner.run
  }, banner.action) : null) : null, followedRooms.length === 0 ? /*#__PURE__*/React.createElement(GrowthState, {
    icon: "trend",
    title: "\u8FD8\u6CA1\u6709\u5173\u6CE8\u7684\u76F4\u64AD\u95F4",
    text: "\u5173\u6CE8\u4E3B\u64AD\u5E76\u5F00\u59CB\u6302\u673A\u540E\uFF0C\u8FD9\u91CC\u4F1A\u81EA\u52A8\u8BB0\u5F55\u6BCF\u5929\u7684\u7C89\u4E1D\u724C\u4EB2\u5BC6\u5EA6\u3002",
    action: onOpenMonitor ? "去直播总览" : "",
    onAction: onOpenMonitor
  }) : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("section", {
    className: "growth-panel card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "growth-kpis"
  }, selected ? (() => {
    const selDay = cellAt(selected, activeDayIndex);
    const selDaySub = selDay.recorded ? isViewingToday ? activeDaySub : Number.isFinite(selDay.last_at) ? `截至 ${chinaClock(selDay.last_at, false)}` : activeDaySub : isViewingToday ? "今日尚未同步" : "当日未记录";
    const selHasDays = Boolean(selected.recorded_days);
    const selTotal = selected.recorded_total || 0;
    return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
      className: "growth-kpi"
    }, /*#__PURE__*/React.createElement("span", {
      className: "growth-kpi-label"
    }, activeDayHeading, "\u4EB2\u5BC6\u5EA6"), /*#__PURE__*/React.createElement("strong", {
      className: "growth-kpi-value tnum"
    }, !selDay.recorded ? "—" : `${selDay.value > 0 ? "+" : ""}${numberText(selDay.value)}`), /*#__PURE__*/React.createElement("span", {
      className: "growth-kpi-sub"
    }, selDaySub)), /*#__PURE__*/React.createElement("div", {
      className: "growth-kpi"
    }, /*#__PURE__*/React.createElement("span", {
      className: "growth-kpi-label"
    }, "\u8FD1 ", rangeDays, " \u65E5\u5408\u8BA1"), /*#__PURE__*/React.createElement("strong", {
      className: "growth-kpi-value tnum"
    }, selHasDays ? `${selTotal > 0 ? "+" : ""}${numberText(selTotal)}` : "—"), /*#__PURE__*/React.createElement("span", {
      className: "growth-kpi-sub"
    }, selected.medal_name ? `${selected.medal_name}${selected.level ? ` Lv.${selected.level}` : ""}` : `房间 ${selected.room}`)), /*#__PURE__*/React.createElement("div", {
      className: "growth-kpi"
    }, /*#__PURE__*/React.createElement("span", {
      className: "growth-kpi-label"
    }, "\u6709\u6548\u8BB0\u5F55"), /*#__PURE__*/React.createElement("strong", {
      className: "growth-kpi-value tnum"
    }, selected.recorded_days || 0, /*#__PURE__*/React.createElement("small", null, " / ", days.length, " \u5929")), /*#__PURE__*/React.createElement("span", {
      className: "growth-kpi-sub"
    }, "\u672A\u8BB0\u5F55\u65E5\u671F\u4E0D\u8865 0")));
  })() : /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "growth-kpi"
  }, /*#__PURE__*/React.createElement("span", {
    className: "growth-kpi-label"
  }, activeDayHeading, "\u83B7\u5F97"), /*#__PURE__*/React.createElement("strong", {
    className: "growth-kpi-value accent tnum"
  }, activeDayHasRecords ? `${activeDayTotal > 0 ? "+" : ""}${numberText(activeDayTotal)}` : "—"), /*#__PURE__*/React.createElement("span", {
    className: "growth-kpi-sub"
  }, activeDaySub)), /*#__PURE__*/React.createElement("div", {
    className: "growth-kpi"
  }, /*#__PURE__*/React.createElement("span", {
    className: "growth-kpi-label"
  }, "\u8FD1 ", rangeDays, " \u65E5\u7D2F\u8BA1"), /*#__PURE__*/React.createElement("strong", {
    className: "growth-kpi-value tnum"
  }, recordedDays ? `${grandTotal > 0 ? "+" : ""}${numberText(grandTotal)}` : "—"), /*#__PURE__*/React.createElement("span", {
    className: "growth-kpi-sub"
  }, recordedDays ? `共记录 ${recordedDays} 天` : "暂无有效记录")), /*#__PURE__*/React.createElement("div", {
    className: "growth-kpi"
  }, /*#__PURE__*/React.createElement("span", {
    className: "growth-kpi-label"
  }, "\u6709\u8BB0\u5F55\u65E5\u5747"), /*#__PURE__*/React.createElement("strong", {
    className: "growth-kpi-value tnum"
  }, recordedDays ? `${average > 0 ? "+" : ""}${numberText(average)}` : "—"), /*#__PURE__*/React.createElement("span", {
    className: "growth-kpi-sub tnum",
    title: `近 ${rangeDays} 天中只有 ${recordedDays} 天存在记录，未记录日期不补 0`
  }, "\u6309 ", recordedDays, " \u4E2A\u6709\u8BB0\u5F55\u65E5\u8BA1", recordedDays < rangeDays ? "（非全周期）" : "")))), /*#__PURE__*/React.createElement("div", {
    className: "growth-panel-head"
  }, /*#__PURE__*/React.createElement("div", {
    className: "growth-panel-title",
    title: selected ? "该直播间每日观测峰值；点击任意日期柱条可切换当天明细" : "柱高为当日有记录直播间的合计；点击任意日期柱条可查看当天明细"
  }, chartTitle), /*#__PURE__*/React.createElement("div", {
    className: "growth-panel-note"
  }, /*#__PURE__*/React.createElement("span", {
    className: "growth-range-switch",
    role: "group",
    "aria-label": "\u65F6\u95F4\u8303\u56F4"
  }, [7, 30, 90].map(n => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: n,
    className: "growth-filter-btn",
    "aria-pressed": rangeDays === n,
    onClick: () => setRangeDays(n)
  }, n, " \u5929"))), !isViewingToday && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-link",
    onClick: () => setSelectedDay(null)
  }, "\u56DE\u5230\u4ECA\u5929"), selected && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-link",
    onClick: () => setSelectedRoom(null)
  }, "\u67E5\u770B\u5168\u90E8"), isViewingToday && onSummary && (!selected || selected.tracked) && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-link",
    "aria-haspopup": "dialog",
    onClick: () => onSummary(selected?.room ?? null)
  }, selected ? "升级预估" : "今日小结"), onOpenActivity && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-link",
    onClick: () => onOpenActivity({
      day: activeDay,
      room: selected ? selected.room : undefined,
      accountId: viewId
    })
  }, "\u67E5\u770B\u5F53\u5929\u4E8B\u4EF6"))), /*#__PURE__*/React.createElement("div", {
    className: "growth-chart-scroll",
    "data-range": rangeDays
  }, /*#__PURE__*/React.createElement("div", {
    className: "growth-chart",
    style: rangeDays > 7 ? {
      minWidth: `${Math.max(100, rangeDays * 18)}px`
    } : undefined,
    role: "group",
    "aria-label": chartLabel
  }, days.map((day, index) => {
    const value = chartValues[index];
    const missing = !Number.isFinite(value);
    const zero = !missing && value === 0;
    const isToday = index === todayIndex;
    const isSelectedDay = index === activeDayIndex;
    const height = missing ? 0 : Math.max(zero ? 0 : 2, Math.round(value / maxChart * 100));
    const coverage = data.coverage?.[day] || {};
    const parts = dayParts(day);
    const coverageText = !selected && coverage.rooms_recorded > 0 && coverage.rooms_recorded < coverage.rooms_recordable ? ` · ${coverage.rooms_recorded}/${coverage.rooms_recordable}` : "";
    const tip = missing ? `${parts.md} ${isToday ? "今天" : parts.week} · 暂无记录 · 点击查看当天` : selected ? `${parts.md} ${isToday ? "今天" : parts.week} · +${numberText(value)}` : `${parts.md} ${isToday ? "今天" : parts.week} · 合计 ${numberText(value)} · ${coverage.rooms_recorded}/${coverage.rooms_recordable} 间有记录`;
    const dayAriaLabel = isToday ? `今天${missing ? "，暂无记录" : `，${numberText(value)}`}` : `${parts.md} ${parts.week}${missing ? "，暂无记录" : `，${numberText(value)}`}`;
    return /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: `growth-chart-col${isSelectedDay ? " selected" : ""}${isToday ? " is-today" : ""}`,
      key: day,
      "data-day": day,
      "aria-pressed": isSelectedDay,
      "aria-label": dayAriaLabel,
      title: tip,
      onClick: () => selectDay(day, index)
    }, /*#__PURE__*/React.createElement("span", {
      className: `growth-chart-value${missing ? " missing" : isSelectedDay ? " strong" : ""}`
    }, missing ? "" : shortNumber(value)), /*#__PURE__*/React.createElement("span", {
      className: "growth-chart-area"
    }, missing ? /*#__PURE__*/React.createElement("span", {
      className: `growth-chart-missing${isSelectedDay ? " active" : ""}`,
      "aria-hidden": "true"
    }) : /*#__PURE__*/React.createElement("span", {
      className: `growth-chart-bar${zero ? " zero" : ""}${isSelectedDay ? " active" : isToday ? " today-muted" : ""}`,
      style: {
        height: `${height}%`
      }
    })), /*#__PURE__*/React.createElement("span", {
      className: "growth-chart-day"
    }, isToday || isSelectedDay ? /*#__PURE__*/React.createElement("strong", null, isToday ? "今天" : parts.md) : parts.md, /*#__PURE__*/React.createElement("span", {
      className: "cover"
    }, isToday ? missing ? "" : data.running ? /*#__PURE__*/React.createElement("span", {
      className: "ongoing"
    }, "\u8FDB\u884C\u4E2D") : "未挂机" : parts.week, coverageText)));
  })))), /*#__PURE__*/React.createElement("section", {
    className: "growth-rooms card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "growth-rooms-bar"
  }, /*#__PURE__*/React.createElement("span", {
    className: "growth-rooms-summary"
  }, "\u5F53\u524D\u5173\u6CE8 ", followedRooms.length, " \u4F4D", activeRooms.length < followedRooms.length ? ` · ${activeRooms.length} 位近 ${rangeDays} 日有增长` : ""), selected && onOpenActivity && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-link",
    onClick: () => onOpenActivity({
      room: selected.room,
      accountId: viewId
    })
  }, "\u67E5\u770B\u6B64\u623F\u95F4\u4E8B\u4EF6"), showFilter && /*#__PURE__*/React.createElement("div", {
    className: "growth-filter",
    role: "group",
    "aria-label": "\u76F4\u64AD\u95F4\u7B5B\u9009"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-filter-btn",
    "aria-pressed": !onlyGained,
    onClick: () => setOnlyGained(false)
  }, "\u5168\u90E8 ", followedRooms.length), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-filter-btn",
    "aria-pressed": onlyGained,
    onClick: () => setOnlyGained(true)
  }, "\u6709\u589E\u957F ", activeRooms.length))), /*#__PURE__*/React.createElement("div", {
    className: "growth-cols"
  }, /*#__PURE__*/React.createElement("span", null, "\u76F4\u64AD\u95F4"), /*#__PURE__*/React.createElement("span", null, "\u8FD1 ", rangeDays, " \u65E5"), /*#__PURE__*/React.createElement("span", null, isViewingToday ? "今日" : activeParts.md), /*#__PURE__*/React.createElement("span", null, "\u5408\u8BA1")), rowNodes.length ? rowNodes : /*#__PURE__*/React.createElement("div", {
    className: "growth-filter-empty"
  }, /*#__PURE__*/React.createElement("span", null, "\u8FD1 ", rangeDays, " \u65E5\u6682\u65E0\u4EB2\u5BC6\u5EA6\u589E\u957F\u8BB0\u5F55"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: () => setOnlyGained(false)
  }, "\u663E\u793A\u5168\u90E8\u5173\u6CE8"))))));
}
function SupportTotals({
  report,
  onRoom
}) {
  const {
    growth,
    watch_done: done,
    watch_known: known,
    earned_exp: exp,
    attention
  } = report;
  const coverage = "已记录 " + growth.recorded + " / " + growth.tracked + " 位";
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("dl", {
    className: "workflow-receipt support-totals tnum"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt-row"
  }, /*#__PURE__*/React.createElement("dt", null, "\u4EB2\u5BC6\u5EA6"), /*#__PURE__*/React.createElement("dd", null, growth.gain === null ? "待更新" : "+" + numberText(growth.gain)), /*#__PURE__*/React.createElement("dd", null, coverage, growth.removed > 0 ? "，另含已移除 " + growth.removed + " 位" : "")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt-row"
  }, /*#__PURE__*/React.createElement("dt", null, "\u770B\u64AD\u4EFB\u52A1"), /*#__PURE__*/React.createElement("dd", null, known ? done + " 间已完成" : "待更新"), /*#__PURE__*/React.createElement("dd", null, known ? "已核对 " + known + " 间" : "暂无可核对进度")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt-row"
  }, /*#__PURE__*/React.createElement("dt", null, "\u7B7E\u5230\u7ECF\u9A8C"), /*#__PURE__*/React.createElement("dd", null, exp === null ? "待更新" : "+" + numberText(exp)), /*#__PURE__*/React.createElement("dd", null, report.pending_exp ? "另有提交待确认" : exp === null ? "暂无今日记录" : "平台已确认"))), report.note && /*#__PURE__*/React.createElement("p", null, report.note), attention.length > 0 && /*#__PURE__*/React.createElement("section", {
    className: "support-issues",
    "aria-label": "\u5F53\u524D\u9700\u5173\u6CE8\u7684\u623F\u95F4"
  }, /*#__PURE__*/React.createElement("h4", null, "\u9700\u5173\u6CE8 ", /*#__PURE__*/React.createElement("span", null, attention.length)), attention.map(issue => /*#__PURE__*/React.createElement("div", {
    className: "support-issue",
    key: issue.room
  }, /*#__PURE__*/React.createElement("b", {
    title: issue.name
  }, issue.name), /*#__PURE__*/React.createElement("span", null, issue.reason), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "growth-link",
    onClick: () => onRoom(issue.room),
    "aria-label": "查看房间 " + issue.name
  }, "\u67E5\u770B\u623F\u95F4")))), report.waiting > 0 && /*#__PURE__*/React.createElement("p", null, report.waiting, " \u4E2A\u623F\u95F4\u6B63\u5728\u81EA\u52A8\u6062\u590D\u6216\u7B49\u5F85\u6838\u5BF9\uFF0C\u6682\u65F6\u65E0\u9700\u64CD\u4F5C\u3002"), /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u4EB2\u5BC6\u5EA6\u5408\u8BA1\u53D6\u5404\u623F\u95F4\u4ECA\u65E5\u5CF0\u503C\uFF0C\u672A\u8BB0\u5F55\u7684\u4E0D\u8BA1\u5165\u3002", growth.last_at ? "最近采集于 " + chinaClock(growth.last_at, false) + "。" : ""));
}
function LevelEstimate({
  report,
  roomId
}) {
  const estimate = report.levels?.[roomId];
  if (!estimate) return /*#__PURE__*/React.createElement("p", {
    role: "status"
  }, "\u8BE5\u4E3B\u64AD\u5DF2\u4E0D\u5728\u5F53\u524D\u8D26\u53F7\u7684\u5173\u6CE8\u5217\u8868\u4E2D\u3002");
  const {
    remaining,
    level,
    sample_days: samples,
    average,
    days,
    name,
    reason
  } = estimate;
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "level-forecast"
  }, /*#__PURE__*/React.createElement("strong", null, name), level != null && /*#__PURE__*/React.createElement("span", {
    className: "tnum"
  }, "Lv.", level, " \u2192 Lv.", level + 1)), /*#__PURE__*/React.createElement("dl", {
    className: "workflow-receipt support-totals tnum"
  }, /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt-row"
  }, /*#__PURE__*/React.createElement("dt", null, "\u8FD8\u5DEE\u4EB2\u5BC6\u5EA6"), /*#__PURE__*/React.createElement("dd", null, numberText(remaining)), /*#__PURE__*/React.createElement("dd", null, estimate.updated ? "截至 " + chinaClock(estimate.updated, false) : "待更新")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt-row"
  }, /*#__PURE__*/React.createElement("dt", null, "\u65E5\u5747\u589E\u957F"), /*#__PURE__*/React.createElement("dd", null, numberText(average)), /*#__PURE__*/React.createElement("dd", null, "\u65E5\u672B\u8BB0\u5F55 ", samples, " / 7 \u5929")), /*#__PURE__*/React.createElement("div", {
    className: "workflow-receipt-row"
  }, /*#__PURE__*/React.createElement("dt", null, "\u9884\u8BA1\u8FD8\u9700"), /*#__PURE__*/React.createElement("dd", null, days == null ? "暂不估算" : "约 " + numberText(days) + " 天"), /*#__PURE__*/React.createElement("dd", null, days != null && "按历史日均推算"))), report.note && /*#__PURE__*/React.createElement("p", null, report.note), reason && /*#__PURE__*/React.createElement("p", {
    role: "status"
  }, reason), /*#__PURE__*/React.createElement("div", {
    className: "workflow-inline-note"
  }, "\u53D6\u8FC7\u53BB 7 \u5929\u4E2D\u5317\u4EAC\u65F6\u95F4 23:55 \u81F3\u5348\u591C\u6709\u8BB0\u5F55\u7684\u65E5\u671F\uFF0C\u5305\u542B\u96F6\u589E\u957F\u65E5\u3002\u4ECA\u5929\u4E0D\u53C2\u4E0E\u4F30\u7B97\u3002\u5B9E\u9645\u8FDB\u5EA6\u53D7\u5F00\u64AD\u548C\u5E73\u53F0\u7ED3\u7B97\u5F71\u54CD\u3002"));
}
function SupportSummaryModal({
  accountId,
  roomId,
  today,
  onClose,
  onRoom,
  onActivity
}) {
  const [report, setReport] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setReport(null);
    call("support_summary", accountId).then(result => {
      if (!current) return;
      if (result?.ok && (!accountId || result.account_id === accountId)) setReport(result);else setReport({
        error: result?.error || "账号已变化，请重新打开小结。"
      });
    }).catch(() => {
      if (current) setReport({
        error: "暂时无法读取本机记录。"
      });
    });
    return () => {
      current = false;
    };
  }, [accountId, today, retry]);
  return /*#__PURE__*/React.createElement(Modal, {
    title: roomId ? "粉丝牌升级预估" : "今日应援小结",
    className: "workflow-modal support-report",
    onClose: onClose,
    desc: report?.ok ? [report.account_name || "当前账号", report.day, "北京时间"].join(" · ") : "",
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, report?.ok && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: () => onActivity(report.day)
    }, "\u67E5\u770B\u5F53\u5929\u4E8B\u4EF6"), report?.error && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: () => setRetry(retry + 1)
    }, "\u91CD\u8BD5"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onClose
    }, "\u5173\u95ED"))
  }, !report?.ok ? /*#__PURE__*/React.createElement("p", {
    role: "status"
  }, report?.error || "正在读取本机记录…") : roomId ? /*#__PURE__*/React.createElement(LevelEstimate, {
    report: report,
    roomId: roomId
  }) : /*#__PURE__*/React.createElement(SupportTotals, {
    report: report,
    onRoom: onRoom
  }));
}
Object.assign(window, {
  GrowthPage,
  SupportSummaryModal
});
})();
