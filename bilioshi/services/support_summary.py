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


def build_support_summary(history, snapshot):
    """Day and account must agree even when the user switches during an async read."""
    account_id, today = history["account_id"], history["today"]
    if snapshot.get("account_id") not in (None, "", account_id) or snapshot.get("today") not in (None, today):
        return {"ok": False, "error": "账号或日期已变化，请重新打开小结。"}
    if snapshot.get("engine_busy") or (history.get("running") and snapshot.get("inactive")):
        return {"ok": False, "error": "监控状态正在更新，请稍后重试。"}
    safety = snapshot.get("safety") or {}
    paused = snapshot.get("paused") or snapshot.get("global_paused") or history.get("paused")
    inactive = snapshot.get("inactive") or snapshot.get("suspended") or snapshot.get("stale")
    note = ""
    if blocks_watch(safety):
        note = "账号保护已暂停看播，请在账号管理中查看恢复步骤。"
    elif inactive:
        note = "该账号未运行，仅显示本机已记录的今日数据。"
    elif paused:
        note = "监控已暂停，显示暂停前的记录。"
    elif safety.get("blocked"):
        note = "公开互动处于保护暂停中，仍可按计划看播。"

    tracked = {r["room"]: r.get("uid") for r in history["rooms"] if r.get("tracked")}
    attention = []
    done = known = waiting = 0
    if not inactive:
        for row in snapshot.get("rows") or []:
            room = row["room"]
            if room not in tracked or (tracked[room] and tracked[room] != row.get("uid")):
                continue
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
    return {
        "ok": True, "account_id": account_id, "account_name": history.get("account_name") or "",
        "day": today, "note": note, "growth": _today_growth(history),
        "watch_done": done, "watch_known": known, "earned_exp": exp, "pending_exp": pending,
        "attention": attention, "waiting": waiting,
    }
