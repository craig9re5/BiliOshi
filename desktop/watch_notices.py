"""Coalesce actionable room warnings once per account and episode."""

from bilioshi.safety import blocks_watch
from bilioshi.services.watch_diagnosis import retry_needs_attention, watch_needs_attention


def _room_warning(row):
    if row.get("inactive") or row.get("wake_grace"):
        return None
    retry = row.get("worker_retry") or {}
    session = row.get("session_id") or row.get("started")
    if retry_needs_attention(retry.get("attempt")) and not row.get("active"):
        return ("retry", retry.get("since")), "连接反复中断，请检查网络和运行记录。", "连接"
    if row.get("connection_warning"):
        return ("connection", session, row.get("last_heartbeat")), row["connection_warning"], "连接"
    watch = row.get("watch_progress") or {}
    if row.get("watch_warning") and watch_needs_attention(watch):
        status = watch.get("effective_status", watch.get("status"))
        stamp = watch.get("checked_at") if status == "expired" else watch.get("warning_since")
        return ("watch", session, status, stamp), row["watch_warning"], "看播收益"
    return None


def watch_notice(snapshot, seen, account_id="", account_name=""):
    if (snapshot.get("inactive") or snapshot.get("paused") or snapshot.get("global_paused")
            or snapshot.get("stale") or snapshot.get("engine_busy")
            or snapshot.get("suspended") or blocks_watch(snapshot.get("safety"))):
        return None
    pending = {}
    for row in snapshot.get("rows") or []:
        alert = _room_warning(row)
        if not alert:
            continue
        identity, message, category = alert
        key = (account_id, row["room"], identity)
        if key not in seen:
            pending[key] = (str(row.get("name") or row["room"]), message, category)
    if not pending:
        return None
    prefix = f"{account_name} · " if account_name else ""
    if len(pending) == 1:
        name, message, category = next(iter(pending.values()))
        body = f"【{name}】{message}"
    else:
        category = "看播"
        names = "、".join(item[0] for item in list(pending.values())[:2])
        body = f"{names}等 {len(pending)} 个房间需要核对，请查看直播总览。"
    return {"keys": set(pending), "body": prefix + body, "title": f"ビリ推し · {category}提醒"}
