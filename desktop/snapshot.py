from desktop.health import number, heartbeat_timeout, in_wake_grace
from datetime import datetime, timezone, timedelta
import os
import time
from bilioshi.runtime import APP_VERSION, task_day
from bilioshi.safety import blocks_watch, describe_hold, format_task_errors
from bilioshi.services.watch_progress import (
    CHECK_INTERVAL,
    OFFLINE_TASK_TTL,
    has_no_fans_medal,
    parse_watch_task,
    room_daily_complete,
)
from bilioshi.services.account_plan import effective_member_config, member_watch_mode


def project_inactive_rows(account_id, members, saved_rows):
    """Use the current follow list and only stable details from the same room owner."""
    previous = {
        (row["room"], row["uid"]): row
        for row in (saved_rows if isinstance(saved_rows, list) else [])
        if isinstance(row, dict) and type(row.get("room")) is int and type(row.get("uid")) is int
    }
    rows = []
    for member in members:
        room, uid = member["room"], member["uid"]
        old = previous.get((room, uid), {})
        rows.append({
            "room": room, "uid": uid, "name": member["name"], "account_id": account_id,
            "avatar_url": old.get("avatar_url", ""),
            "medal_name": old.get("medal_name", ""), "medal_level": old.get("medal_level", 0),
            "last_live_status": old.get("live_status"),
            "last_checked_at": old.get("status_updated") or old.get("updated") or 0,
            "watch_mode": member_watch_mode(member), "auto_watch": False,
            "inactive": True, "active": False, "live_status": None, "phase": "未监控",
            "status_stale": True, "tasks_stale": True, "tasks_updated": 0,
            "heartbeat_healthy": False, "heartbeat_stale": False, "last_heartbeat": None,
            "reconnecting": False, "reconnect_allowed": False, "reconnect_message": "",
            "worker_retry": {}, "connection_warning": "", "wake_grace": False,
            "watch_progress": {}, "watch_note": "", "watch_warning": "", "task_error": "",
            "intimacy_gain": None, "medals_at": 0, "daily_complete": False,
            "no_medal": False, "tasks": [], "reach_free_intimacy_limit": False,
        })
    return rows


def _observation_ttl(config):
    return max(180, number(config.get("check_minutes"), 30) * 60 + 180)


def saved_room_totals(status, members, config, *, now, running, live_monitoring):
    """Account tabs read saved status without waiting for the room engine lock."""
    ttl = _observation_ttl(config)
    if (not running or status.get("stale") or status.get("exited") or status.get("suspended")
            or not 0 <= now - number(status.get("updated")) <= ttl):
        return 0, None, True
    if not live_monitoring or not isinstance(status.get("rows"), list):
        return 0, None, False
    owners = {m["room"]: m["uid"] for m in members}
    same_day = status.get("today") == task_day()
    live, gain = 0, None
    for item in status["rows"]:
        if (not isinstance(item, dict) or type(item.get("room")) is not int
                or type(item.get("uid")) is not int or owners.get(item["room"]) != item["uid"]):
            continue
        if (item.get("live_status") == 1 and not item.get("status_stale")
                and 0 <= now - number(item.get("status_updated")) <= ttl):
            live += 1
        value = item.get("intimacy_gain")
        if (same_day and type(value) is int and value >= 0
                and 0 <= now - number(item.get("medals_at")) <= ttl):
            gain = (gain or 0) + value
    return live, gain, False


def project_snapshot(engine, states, now):
    import datetime

    rows = []
    for member in engine.members:
        rows.append(project_row(engine, member, states[member["room"]], now))
    safety_state = dict(getattr(engine, "safety", None) or {"blocked": False})
    if safety_state.get("blocked"):
        safety_state.update(describe_hold(safety_state, engine.members))
    auto_watch = bool(engine.config.get("auto_watch", True))
    notify_on_live = bool(engine.config.get("notify_on_live", True))
    live_monitoring = auto_watch or notify_on_live
    ttl = _observation_ttl(engine.config)
    confirm_window = ttl if live_monitoring else max(86400, ttl)
    return {
        "paused": engine.paused,
        "safety": safety_state,
        "checking": engine.probe is not None or (
            bool(getattr(engine, "force_probe", False))
            and not getattr(engine, "suspended", False)
            and not blocks_watch(safety_state)
        ),
        "error": engine.error,
        "account": engine.account,
        "rows": rows,
        "account_confirmed": bool(
            engine.account
            and engine.account_checked_at
            and (now - engine.account_checked_at <= confirm_window)
        ),
        "account_checked_at": engine.account_checked_at,
        "medals": engine.medals,
        "medals_at": getattr(engine, "medals_at", 0),
        "tasks": engine.tasks,
        "daily": dict(getattr(engine, "daily", {}) or {}),
        "daily_running": bool(getattr(engine, "daily_running", False)),
        "profile": dict(getattr(engine, "profile", {}) or {}),
        "auto_watch": auto_watch,
        "live_monitoring": live_monitoring,
        "today": task_day(),
        "last_check": engine.last_check,
        "next_check": engine.next_check,
        "pid": os.getpid(),
        "updated": time.time(),
        "running": True,
        "stale": False,
        "version": APP_VERSION,
    }


def watch_warning_signature(watch, warning, *, expired=False):
    """Identify the active watch warning episode so dismissing one stays scoped."""
    if not warning:
        return None
    watch = watch if isinstance(watch, dict) else {}
    checked = number(watch.get("checked_at"))
    signature = {
        "day": task_day(),
        "status": "expired" if expired else str(watch.get("status") or ""),
        "warning_since": number(watch.get("warning_since")),
        "warning": str(warning),
    }
    if expired:
        signature["checked_at"] = checked
    elif signature["status"] == "stalled" and signature["warning_since"]:
        # Elapsed minutes change on every observation of the same episode.
        signature.pop("warning")
        signature["recovery"] = (watch.get("recovery") or {}).get("status", "none")
    return signature


def _completed_task_kinds(state, task_entry, tasks_stale):
    """Identify failed task branches superseded by a newer verified server probe."""
    if tasks_stale or not isinstance(task_entry, dict) or task_entry.get("day") != task_day():
        return set()
    recorded_at = number(state.get("task_updated"))
    if recorded_at <= 0 or number(task_entry.get("updated")) <= recorded_at:
        return set()
    task_result = state.get("task_result") or {}
    tasks = task_entry.get("tasks") or []
    completed = set()
    for capability, jump_type in (("danmaku", "sendDanmu"), ("like", "like")):
        branch = task_result.get(capability)
        if not (isinstance(branch, dict) and branch.get("error")):
            continue
        task = next((t for t in tasks if isinstance(t, dict) and t.get("jump_type") == jump_type), None)
        if not (task and task.get("is_done")):
            continue
        if capability == "danmaku" and task_entry.get("is_lighted") is False:
            continue
        completed.add(capability)
    return completed


def _row_task_error(state, room_blocks, safety_blocked, *, task_entry=None, tasks_stale=True):
    """Format an active day's task failure while suppressing covered blocks."""
    task_result = state.get("task_result") or {}
    blocked_caps = {
        item.get("kind")
        for item in room_blocks
        if (task_result.get(item.get("kind") or "") or {}).get("room_blocked")
    }
    completed_caps = _completed_task_kinds(state, task_entry, tasks_stale)
    if (
        task_result.get("day") == task_day()
        and not task_result.get("success")
        and not task_result.get("dismissed")
    ):
        return format_task_errors(
            task_result,
            skip_kinds=blocked_caps | completed_caps,
            suppress_safety=not safety_blocked,
        )
    return ""


def _room_completion_source(task_entry, state, today, *, task_error=""):
    """Pick the freshest same-day verified club task snapshot for this room."""
    entry_day = task_entry.get("day") if isinstance(task_entry, dict) else None
    entry_updated = number(task_entry.get("updated")) if isinstance(task_entry, dict) else 0
    watch = state.get("watch_progress") if isinstance(state, dict) else None
    watch_day = watch.get("day") if isinstance(watch, dict) else None
    watch_updated = number(watch.get("verified_at")) if isinstance(watch, dict) else 0
    entry_valid = bool(
        entry_day == today
        and not task_error
        and isinstance((task_entry or {}).get("tasks"), list)
        and parse_watch_task(task_entry) is not None
    )
    watch_valid = bool(
        watch_day == today
        and isinstance((watch or {}).get("tasks"), list)
        and parse_watch_task(watch) is not None
    )
    if entry_valid and watch_valid:
        return task_entry if entry_updated >= watch_updated else watch
    if entry_valid:
        return task_entry
    if watch_valid:
        return watch
    return None


def is_room_daily_complete(config, task_entry, state, today, *, task_error=""):
    """Return True only when watchLive and every enabled reaction task are done today."""
    source = _room_completion_source(task_entry, state, today, task_error=task_error)
    if source is None:
        return False
    cfg = config if isinstance(config, dict) else {}
    return room_daily_complete(
        source,
        auto_revive=bool(cfg.get("auto_revive", True)),
        auto_intimacy=bool(cfg.get("auto_danmaku_intimacy", True)),
        auto_like=bool(cfg.get("auto_like", False)),
    )


def _resolve_row_phase(
    engine,
    state,
    *,
    active,
    heartbeat_stale,
    query_error,
    status_stale,
    observed,
    live_status,
    daily_complete=False,
    auto_watch=True,
    live_monitoring=True,
):
    """Choose the primary status label for a projected room row."""
    if heartbeat_stale:
        return "心跳已过期，等待恢复"
    if active:
        return state.get("phase", "正在连接")
    if engine.paused:
        return "已暂停"
    if not auto_watch:
        if query_error:
            return "查询失败"
        if live_status == 1:
            return "直播中 · 已关挂机"
        if live_status in (0, 2):
            return "未开播"
        return "已关直播监控" if not live_monitoring else "已关直播挂机"
    if query_error:
        return "查询失败"
    if status_stale and observed:
        return "状态已过期"
    if live_status == 1 and daily_complete:
        return "今日已完成"
    if state.get("phase") == "运行失败" and live_status == 1:
        return "等待重试"
    if live_status == 1:
        return "直播中，等待检查"
    if live_status in (0, 2):
        return "未开播"
    return "等待检查"


def _row_connection_state(
    engine,
    state,
    recovery,
    *,
    active,
    heartbeat_stale,
    live_status,
    safety_blocked,
    recovering,
    daily_complete,
    auto_watch=True,
    now,
):
    """Compute heartbeat health, warning banner, and manual reconnect eligibility."""
    heartbeat_healthy = bool(
        active
        and state.get("last_heartbeat")
        and number(state.get("last_heartbeat")) >= getattr(engine, "resumed_from_sleep_at", 0)
        and not heartbeat_stale
        and not safety_blocked
        and not engine.paused
    )
    connection_warning = ""
    if heartbeat_stale and not engine.paused and not safety_blocked:
        connection_warning = "长时间未收到成功心跳，看播可能中断。请检查网络，必要时重新连接。"
        if state.get("task_started"):
            connection_warning += " 当前任务仍在执行，重连会停止该任务并只恢复看播。"
    elif recovery.get("state") == "failed" and not engine.paused and not safety_blocked:
        connection_warning = recovery.get("message", "重连失败，请稍后再试。")
    reconnect_allowed = bool(
        auto_watch
        and (active or (live_status == 1 and not daily_complete) or connection_warning)
        and not engine.paused
        and not safety_blocked
        and not recovering
        and not (daily_complete and not active)
        and now >= recovery.get("cooldown_until", 0)
    )
    return heartbeat_healthy, connection_warning, reconnect_allowed


def _row_intimacy_gain(medal, checked, now, ttl):
    """A successful login or watch task read cannot refresh the medal counter."""
    if checked <= 0 or not 0 <= now - checked <= ttl:
        return None
    today_value = medal.get("today_intimacy")
    medal_day = datetime.fromtimestamp(checked, timezone(timedelta(hours=8))).date().isoformat()
    if (
        medal_day == task_day()
        and isinstance(today_value, int)
        and not isinstance(today_value, bool)
        and today_value >= 0
    ):
        return today_value
    return None


def _worker_retry(engine, room, now):
    retry = getattr(engine, "worker_retries", {}).get(room)
    if not retry:
        return {}
    remaining = retry["until"] - time.monotonic()
    return {
        "attempt": retry["attempt"], "reason": retry.get("reason", ""),
        "since": retry.get("since"),
        "retry_at": round(now + remaining) if remaining > 0 else 0,
    }


def _reconnect_message(recovery, live_status, heartbeat_healthy, now):
    if recovery.get("state") == "offline" and live_status == 1:
        return ""
    if recovery.get("state") == "starting" and heartbeat_healthy:
        settled_at = number(recovery.get("settled_at"), now)
        return "重连成功，已收到服务端心跳。" if now - settled_at <= 15 else ""
    return recovery.get("message", "")


def project_row(engine, member, state, now):
    room = member["room"]
    uid = member.get("uid")
    room_str = str(room)
    medal = engine.medals.get(uid) or engine.medals.get(str(uid)) or {}
    task_entry = engine.tasks.get(room_str, {})
    live_info = engine.statuses.get(room_str, {})
    ttl = _observation_ttl(engine.config)
    observed = engine.status_times.get(room_str, 0)
    status_stale = not observed or now - observed > ttl
    query_error = engine.status_errors.get(room_str, "")
    live_status = live_info.get("live_status") if not status_stale and (not query_error) else None
    task_ttl = max(ttl, OFFLINE_TASK_TTL) if live_status in (0, 2) else ttl
    tasks_stale = (
        status_stale
        or bool(query_error)
        or task_entry.get("day") != task_day()
        or (now - number(task_entry.get("updated")) > task_ttl)
        or bool(engine.task_errors.get(room_str))
    )
    live_time_val = live_info.get("live_time")
    live_duration = elapsed_label(live_status, live_time_val, now)
    safety = getattr(engine, "safety", {})
    safety_blocked = blocks_watch(safety)
    room_blocks = [
        item
        for item in (getattr(engine, "room_blocks", None) or {}).values()
        if isinstance(item, dict) and str(item.get("room")) == room_str
    ]
    active = room in engine.workers and engine.workers[room].poll() is None
    room_policy = effective_member_config(engine.config, member)
    daily_complete = is_room_daily_complete(
        room_policy,
        task_entry,
        state,
        task_day(),
        task_error=engine.task_errors.get(room_str, ""),
    )
    auto_watch = bool(room_policy.get("auto_watch", True))
    live_monitoring = auto_watch or bool(room_policy.get("notify_on_live", True))
    resumed_at = getattr(engine, "resumed_from_sleep_at", 0)
    wake_grace = (active and in_wake_grace(resumed_at, now)
                  and number(state.get("last_heartbeat")) < resumed_at)
    heartbeat_stale = active and not wake_grace and now - number(
        state.get("last_heartbeat"), number(state.get("started"), now)
    ) > heartbeat_timeout(state)
    phase = _resolve_row_phase(
        engine,
        state,
        active=active,
        heartbeat_stale=heartbeat_stale,
        query_error=query_error,
        status_stale=status_stale,
        observed=observed,
        live_status=live_status,
        daily_complete=daily_complete,
        auto_watch=auto_watch,
        live_monitoring=live_monitoring,
    )
    recovery = getattr(engine, "manual_reconnects", {}).get(room, {})
    can_retry = auto_watch and not daily_complete and not engine.paused and not safety_blocked
    retry = _worker_retry(engine, room, now) if can_retry else {}
    recovering = recovery.get("state") == "checking"
    if recovering and not safety_blocked and not engine.paused:
        phase = "重连中，正在确认直播"
    elif wake_grace:
        phase = "唤醒后正在确认连接"
    elif retry and not active and not query_error:
        phase = "等待重试"
    heartbeat_healthy, connection_warning, reconnect_allowed = _row_connection_state(
        engine,
        state,
        recovery,
        active=active,
        heartbeat_stale=heartbeat_stale,
        live_status=live_status,
        safety_blocked=safety_blocked,
        recovering=recovering,
        daily_complete=daily_complete,
        auto_watch=auto_watch,
        now=now,
    )
    has_medal = bool(medal) or bool(isinstance(task_entry, dict) and task_entry.get("has_medal"))
    watch, watch_warning, watch_note, task_entry, tasks_stale = watch_observation(
        state,
        task_entry,
        active,
        tasks_stale,
        now,
        manual_checked_at=getattr(engine, "manual_check_at", 0),
        has_medal=has_medal,
        auto_watch=auto_watch,
    )
    no_medal = bool(
        not tasks_stale
        and not medal
        and (
            has_no_fans_medal(task_entry)
            or (isinstance(task_entry, dict) and task_entry.get("has_medal") is False)
        )
    )
    if safety_blocked or engine.paused or heartbeat_stale or wake_grace:
        watch_warning = ""
        watch_note = ""
    elif active and state.get("watch_only") and not watch_note:
        watch_note = "当前连接处于仅看播模式。如需公开互动，请先打开任务预览确认范围。"
    task_error = _row_task_error(
        state,
        room_blocks,
        safety_blocked,
        task_entry=task_entry,
        tasks_stale=tasks_stale,
    )
    if state.get("state_error"):
        phase = "状态记录异常"
        task_error = state["state_error"]
    if safety_blocked:
        phase = "账号保护暂停"
        task_error = safety.get("reason", "需要处理账号异常")
    medals_at = number(getattr(engine, "medals_at", 0))
    gain = _row_intimacy_gain(medal, medals_at, now, ttl)
    return {
        **member,
        "phase": phase,
        "daily_complete": bool(daily_complete),
        "no_medal": no_medal,
        "room_blocks": room_blocks,
        "active": active,
        "status_stale": status_stale,
        "status_error": query_error,
        "status_updated": observed,
        "heartbeat_stale": heartbeat_stale,
        "heartbeat_healthy": heartbeat_healthy,
        "connection_warning": connection_warning,
        "reconnect_allowed": reconnect_allowed,
        "reconnect_cooldown_until": recovery.get("cooldown_until", 0),
        "reconnecting": recovering or (recovery.get("state") == "starting" and not heartbeat_healthy and active),
        "reconnect_message": _reconnect_message(recovery, live_status, heartbeat_healthy, now),
        "worker_retry": retry, "wake_grace": wake_grace,
        "tasks_stale": tasks_stale,
        "tasks_updated": number(task_entry.get("updated")) if not tasks_stale else 0,
        "medals_at": medals_at if gain is not None else 0,
        "reach_free_intimacy_limit": bool(not tasks_stale and task_entry.get("reach_free_intimacy_limit")),
        "session_id": state.get("session_id"),
        "task_error": task_error,
        "watch_warning": watch_warning,
        "watch_note": watch_note, "watch_mode": member_watch_mode(member), "auto_watch": auto_watch,
        "watch_progress": watch,
        "started": state.get("started"),
        "beats": state.get("beats", 0), "last_heartbeat": state.get("last_heartbeat"),
        "error": state.get("error", "") if active else "",
        "title": live_info.get("title", ""),
        "avatar_url": live_info.get("face", ""),
        "area_name": live_info.get("area_name", ""),
        "live_status": live_status,
        "live_time": live_time_val or "",
        "live_duration": live_duration,
        **_medal_details(medal, task_entry, tasks_stale, gain),
    }


def _medal_details(medal, task_entry, tasks_stale, gain):
    return {
        "medal_name": medal.get("medal_name", ""),
        "medal_level": medal.get("level", 0),
        "is_lighted": (int(task_entry["is_lighted"]) if not tasks_stale
                       and isinstance(task_entry.get("is_lighted"), bool) else medal.get("is_lighted", 0)),
        "today_intimacy": medal.get("today_intimacy", 0),
        "intimacy_gain": gain,
        "day_limit": medal.get("day_limit", 0),
        "tasks": [] if tasks_stale else (task_entry.get("tasks") or []),
        "intimacy": task_entry.get("intimacy", 0),
        "next_intimacy": task_entry.get("next_intimacy", 0),
        "task_light_days": task_entry.get("task_light_days", 0),
    }


def watch_observation(
    state,
    task_entry,
    active,
    tasks_stale,
    now,
    *,
    manual_checked_at=0,
    has_medal=True,
    auto_watch=True,
):
    """Project verified task rows without making an old medal counter look fresh."""
    watch = state.get("watch_progress", {}) if active else {}
    if not auto_watch and not active:
        return {}, "", "", task_entry, tasks_stale
    if watch.get("day") != task_day():
        note = ""
        if active and not tasks_stale and not has_medal and has_no_fans_medal(task_entry):
            note = "尚未拥有该主播粉丝牌，看播不会累计粉丝牌亲密度；加入粉丝团后即可统计进度。"
        return {}, "", note, task_entry, tasks_stale
    no_medal_entry = (
        not tasks_stale
        and not has_medal
        and (
            has_no_fans_medal(task_entry)
            or (isinstance(task_entry, dict) and task_entry.get("has_medal") is False)
        )
    )
    ttl = CHECK_INTERVAL * 2 + 180
    checked_at = number(watch.get("checked_at"))
    current = 0 <= now - checked_at <= ttl
    status = watch.get("status")
    if no_medal_entry or (status == "no_medal" and current and not has_medal):
        note = "尚未拥有该主播粉丝牌，看播不会累计粉丝牌亲密度。"
        if tasks_stale and watch.get("verified_at") and 0 <= now - number(watch.get("verified_at")) <= ttl:
            task_entry = {"has_medal": False, "tasks": [], "updated": watch["verified_at"]}
            tasks_stale = False
        return {**watch, "effective_status": "no_medal"}, "", note, task_entry, tasks_stale
    note = warning = ""
    expired = False
    fresh_probe = (
        not tasks_stale
        and task_entry.get("day") == task_day()
        and number(task_entry.get("updated")) > checked_at
        and parse_watch_task({"task_info": task_entry.get("tasks", [])}) is not None
    )
    if current:
        warning = watch.get("warning", "")
        if (number(watch.get("verified_at")) >= task_entry.get("updated", 0)
                and 0 <= now - number(watch.get("verified_at")) <= ttl
                and isinstance(watch.get("tasks"), list)):
            task_entry = {
                **task_entry,
                "day": watch["day"],
                **{
                    key: watch[key]
                    for key in (
                        "tasks",
                        "intimacy",
                        "next_intimacy",
                        "is_lighted",
                        "reach_free_intimacy_limit",
                        "free_intimacy",
                    )
                    if key in watch
                },
                "updated": max(number(task_entry.get("updated")), number(watch.get("verified_at"))),
            }
            tasks_stale = False
    elif watch.get("status") != "complete":
        manual_fresh = (
            fresh_probe
            and manual_checked_at > checked_at
            and 0 <= now - number(manual_checked_at) <= ttl
            and number(task_entry.get("updated")) >= number(manual_checked_at)
        )
        if not manual_fresh:
            warning = "看播进度核验已过期，无法确认亲密度是否到账，请点击立即检查。"
            expired = True
    if fresh_probe and not expired:
        if status in ("unavailable", "no_medal") or not current:
            warning = ""
            status = "tracking"
        elif status == "limited":
            limit_cleared = (
                "reach_free_intimacy_limit" in task_entry
                and not task_entry["reach_free_intimacy_limit"]
            )
            lighted_after = (
                watch.get("is_lighted") is False
                and task_entry.get("is_lighted") is True
            )
            if limit_cleared or lighted_after:
                warning = ""
                status = "tracking"
    progress = parse_watch_task({"task_info": task_entry.get("tasks", [])})
    previous = watch.get("progress") or {}
    if not tasks_stale and progress:
        if progress.get("done"):
            status, warning, expired = "complete", "", False
        elif fresh_probe and previous and (
            progress.get("current") != previous.get("current") or progress.get("limit") != previous.get("limit")
        ):
            status, warning, expired = "tracking", "", False
    if expired:
        status = "expired"
    minutes = int(number(watch.get("unchanged_minutes")))
    if (current and status == "tracking" and watch.get("rotation") and minutes >= 30
            and not tasks_stale and progress and progress.get("current") == previous.get("current")
            and progress.get("limit") == previous.get("limit")):
        note = f"本房间看播进度约 {minutes} 分钟未变，同账号其他直播间有进展。可先等待下次核对。"
    dismissed = state.get("watch_warning_dismissed")
    if warning and isinstance(dismissed, dict) and dismissed == watch_warning_signature(
        watch, warning, expired=expired
    ):
        warning = ""
    return {**watch, "effective_status": status, "other_room_progress": bool(note)}, warning, note, task_entry, tasks_stale


def current_watch_warning_signature(engine, member, state, now):
    """Compute the dismissible signature for the active room's watch warning."""
    row = project_row(engine, member, state, now)
    warning = row.get("watch_warning", "")
    if not warning:
        return None
    watch = row.get("watch_progress") or state.get("watch_progress") or {}
    ttl = CHECK_INTERVAL * 2 + 180
    expired = not (0 <= now - number(watch.get("checked_at")) <= ttl)
    return watch_warning_signature(watch, warning, expired=expired)


def elapsed_label(live_status, live_time_val, now):
    import datetime

    live_duration = ""
    if live_status == 1 and live_time_val and (live_time_val != "0000-00-00 00:00:00"):
        try:
            if isinstance(live_time_val, (int, float)) and live_time_val > 0:
                t = float(live_time_val)
            else:
                cn_tz = datetime.timezone(datetime.timedelta(hours=8))
                t = (
                    datetime.datetime.strptime(str(live_time_val), "%Y-%m-%d %H:%M:%S")
                    .replace(tzinfo=cn_tz)
                    .timestamp()
                )
            diff = max(0, int(now - t))
            live_duration = (
                f"已播 {diff / 3600:.1f}h" if diff >= 3600 else f"已播 {max(1, diff // 60)}m"
            )
        except Exception:
            pass
    return live_duration
