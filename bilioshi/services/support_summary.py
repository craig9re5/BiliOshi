"""Read-only daily support totals for one account, from local verified data."""

from ..safety import blocks_watch
from .watch_diagnosis import retry_needs_attention, watch_needs_attention
from .watch_progress import parse_watch_task


def _today_growth(history):
    values, times = [], []
    tracked = recorded = removed = 0
    for room in history["rooms"]:
        tracked += int(room["tracked"])
        cell = room["cells"][-1] if room.get("cells") else {}
        if cell.get("day") != history["today"] or not cell.get("recorded"):
            continue
        if type(cell.get("value")) is not int or cell["value"] < 0:
            continue
        values.append(cell["value"])
        if cell.get("last_at"):
            times.append(cell["last_at"])
        if room["tracked"]:
            recorded += 1
        else:
            removed += 1
    return {
        "gain": sum(values) if values else None, "last_at": max(times, default=None),
        "tracked": tracked, "recorded": recorded, "removed": removed,
    }


def _daily_exp(snapshot, today):
    daily = snapshot.get("daily") or {}
    if daily.get("day") != today:
        return None, False
    ledger = daily.get("ledger") or daily.get("ledger_after") or {}
    exp = daily.get("confirmed_exp_today")
    if exp is None and ledger.get("ok") is not False:
        exp = ledger.get("earned_exp")
    return (exp if type(exp) is int and exp >= 0 else None), bool(daily.get("pending_settlement"))


def _room_status(row):
    diagnosis = row.get("watch_diagnosis") or {}
    if row.get("connection_warning"):
        return "连接异常"
    if not row.get("active") and retry_needs_attention((row.get("worker_retry") or {}).get("attempt")):
        return "连接反复中断"
    if row.get("watch_warning") and watch_needs_attention(row.get("watch_progress") or {}):
        return diagnosis.get("title") or "看播进度待核实"
    if row.get("room_blocks"):
        return "房间互动受限"
    if row.get("task_error"):
        return "互动任务未完成"
    if row.get("status_error"):
        return "直播状态查询失败"
    return ""


def _level_estimate(room, row, today):
    # The report loads today plus seven prior calendar days. A real zero is data.
    samples = [
        cell["value"] for cell in room["cells"][-8:]
        if cell.get("day") < today and cell.get("day_end_sample") and cell.get("recorded")
        and type(cell.get("value")) is int and cell["value"] >= 0
    ]
    count, total = len(samples), sum(samples)
    estimate = {
        "name": room["name"], "room": room["room"], "sample_days": count,
        "average": round(total / count, 1) if count else None,
        "level": None, "remaining": None, "days": None, "reason": "",
    }
    current, target = row.get("intimacy"), row.get("next_intimacy")
    level = row.get("medal_level")
    if row.get("no_medal"):
        estimate["reason"] = "尚未持有该主播的粉丝牌。"
    elif (not row.get("medals_at") or not row.get("tasks_updated") or row.get("tasks_stale")
          or type(current) is not int or type(target) is not int or current < 0 or target <= 0
          or type(level) is not int or level < 1):
        estimate["reason"] = "缺少最新等级进度，等下次粉丝牌和任务数据同步后再查看。"
    elif current >= target:
        estimate["reason"] = "当前进度已达到目标，请等待平台更新粉丝牌等级。"
    else:
        remaining = target - current
        estimate.update(level=level, remaining=remaining, updated=row["tasks_updated"])
        if row.get("reach_free_intimacy_limit"):
            estimate["reason"] = "储蓄亲密度已达上限，暂不推算升级时间。"
        elif count < 3:
            estimate["reason"] = "需要至少 3 天的日末记录才能估算。"
        elif not total:
            estimate["reason"] = "可用记录中没有亲密度增长，暂时无法估算天数。"
        else:
            # Round the number of days up using the unrounded average.
            estimate["days"] = (remaining * count + total - 1) // total
    return estimate


def _build_conclusion(safety, not_running, stale_only, paused, attention, waiting, tracked, rows, done, known, pending):
    if blocks_watch(safety):
        return "账号保护暂停中，今日自动看播暂未继续。"
    if not_running:
        return "该账号未运行，仅显示本机已记录的今日数据。"
    if stale_only:
        return "数据暂未同步，以下为本机最近记录。"
    if paused:
        return "挂机已暂停，恢复后会继续自动任务。"
    if attention:
        first = attention[0]["reason"]
        suffix = "等" if len(attention) > 1 else ""
        return f"有 {len(attention)} 个房间需关注：{first}{suffix}。"
    if waiting > 0:
        return f"{waiting} 个房间正在等待恢复或核对，暂无需操作。"
    if safety.get("blocked"):
        return "公开互动已暂停（看播正常继续），弹幕/点赞需先处理保护提示。"
    if tracked and all(rows.get(rid, {}).get("live_status") == 0 for rid in tracked):
        return "监控的主播今日暂未开播，看播与互动任务尚未开始。"
    if tracked and known == 0 and any(rows.get(rid, {}).get("no_medal") for rid in tracked):
        return "监控的主播暂未持有粉丝牌，无法累计亲密度任务。"
    if known > 0 and done < known:
        return f"看播任务已完成 {done} / {known} 间，仍有 {known - done} 间待完成。"
    if pending:
        return "今日签到经验已提交，正在等待平台结算。"
    if known > 0 and done == known:
        return "今日已核对的看播任务已全部完成。"
    return ""


def build_support_summary(history, snapshot):
    """Day and account must agree even when the user switches during an async read."""
    account_id, today = history["account_id"], history["today"]
    if snapshot.get("account_id") not in (None, "", account_id) or snapshot.get("today") not in (None, today):
        return {"ok": False, "error": "账号或日期已变化，请重新打开小结。"}
    if snapshot.get("engine_busy") or (history.get("running") and snapshot.get("inactive")):
        return {"ok": False, "error": "监控状态正在更新，请稍后重试。"}
    safety = snapshot.get("safety") or {}
    paused = snapshot.get("paused") or snapshot.get("global_paused") or history.get("paused")
    not_running = bool(snapshot.get("inactive") or snapshot.get("suspended"))
    stale_only = bool(not not_running and snapshot.get("stale"))
    inactive = not_running or stale_only
    note = ""
    if blocks_watch(safety):
        note = "账号保护已暂停看播，请在账号管理中查看恢复步骤。"
    elif not_running:
        note = "该账号未运行，仅显示本机已记录的今日数据。"
    elif stale_only:
        note = "快照暂未更新，以下为本机最近记录。"
    elif paused:
        note = "监控已暂停，显示暂停前的记录。"
    elif safety.get("blocked"):
        note = "公开互动处于保护暂停中，仍可按计划看播。"

    tracked = {r["room"]: r for r in history["rooms"] if r.get("tracked")}
    rows = {}
    attention = []
    done = known = waiting = 0
    if not inactive:
        for row in snapshot.get("rows") or []:
            room = row["room"]
            if room not in tracked or tracked[room].get("uid") != row.get("uid"):
                continue
            rows[room] = row
            task = None if row.get("tasks_stale") else parse_watch_task(row)
            if task or row.get("daily_complete"):
                known += 1
                done += int(bool(row.get("daily_complete") or task.get("done")))
            if paused or blocks_watch(safety):
                continue
            issue = _room_status(row)
            if issue:
                attention.append({"room": room, "name": row.get("name") or str(room), "reason": issue})
            elif row.get("watch_warning") or row.get("worker_retry") or row.get("reconnecting"):
                waiting += 1
    exp, pending = _daily_exp(snapshot, today)
    conclusion = _build_conclusion(
        safety, not_running, stale_only, paused, attention, waiting, tracked, rows, done, known, pending
    )
    return {
        "ok": True, "account_id": account_id, "account_name": history.get("account_name") or "",
        "day": today, "note": note, "conclusion": conclusion, "growth": _today_growth(history),
        "watch_done": done, "watch_known": known, "earned_exp": exp, "pending_exp": pending,
        "attention": attention, "waiting": waiting,
        "levels": {str(rid): _level_estimate(room, rows.get(rid, {}), today) for rid, room in tracked.items()},
    }
