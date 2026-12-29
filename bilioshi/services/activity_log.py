"""Readable local activity history built from existing evidence logs."""

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path


def _room_of(record):
    value = record.get("room_id") or record.get("room") or (record.get("operation") or {}).get("room")
    try:
        return int(value) if value and int(value) > 0 else None
    except (TypeError, ValueError):
        return None


def _source(record):
    return "manual" if str(record.get("source") or "").lower() in ("manual", "user") else "auto"


def _classify(record):
    kind = str(record.get("type") or "")
    ok = record.get("ok", record.get("success"))
    room = _room_of(record)
    member = str(record.get("member") or record.get("name") or "")
    status = "confirmed" if ok is not False else "failed"
    attention = False
    if kind in ("daily_exp_run", "daily_preview_result", "manual_daily_result"):
        group = "daily"
        pending = bool(record.get("pending_settlement"))
        submitted = int(record.get("submitted_gain") or 0)
        label = (
            f"每日任务已提交 {submitted} 经验，等待到账确认"
            if pending
            else (f"每日任务已确认（今日已记录 {record.get('confirmed_exp_today', '—')} 经验）" if ok else "每日任务部分未完成")
        )
        status = "waiting" if pending else status
        attention = not ok and not pending
    elif kind == "manual_coin_result":
        group = "daily"
        count = int(record.get("count") or 0)
        label = f"手动投币已提交 {count} 枚，等待到账核对" if count else "手动投币未完成"
        status = "waiting" if count else ("failed" if not ok else "confirmed")
        attention = not ok and not count
    elif kind in ("danmaku_tasks", "task_check"):
        group = "danmaku"
        sent = int(record.get("total_sent") or 0)
        done = bool(record.get("done", ok))
        label = f"弹幕任务{'已完成' if done else '待确认'}" + (f"，本轮发送 {sent} 条" if sent else "")
        status = "confirmed" if done else "waiting"
        attention = bool(record.get("error") and not done)
    elif kind in ("live_like", "live_like_batch", "room_like_result"):
        group = "like"
        label = "直播点赞已提交" if ok is not False else "直播点赞未确认"
        status = "confirmed" if ok is not False else "failed"
        attention = ok is False and not record.get("pending")
    elif kind in ("manual_room_action", "manual_reconnect"):
        group = "task"
        label = str(record.get("summary") or ("手动房间操作已完成" if ok else "手动房间操作未完成"))
        attention = ok is False
    elif kind in ("account_control", "plan_changed", "onboarding_completed", "room_scope_changed", "members_changed"):
        group = "plan"
        label = str(record.get("summary") or "运行计划已调整")
    elif kind in ("safety_hold", "auth_error", "room_capability_blocked"):
        group = "safety"
        label = str(record.get("reason") or record.get("summary") or record.get("message") or "账号或房间互动触发保护")
        status = "failed"
        attention = True
    elif kind in ("safety_resumed", "safety_auto_resumed", "safety_probation_passed", "room_capability_cleared"):
        group = "safety"
        label = str(record.get("summary") or "保护状态已恢复")
    elif kind in ("watch_start", "watch_end"):
        group = "watch"
        label = f"{member or '直播间'} {'开始看播' if kind == 'watch_start' else '本轮看播结束'}"
        status = "confirmed" if kind == "watch_start" or ok is not False else "failed"
    elif kind in ("watch_progress_warning", "worker_recovery", "watch_interrupted"):
        group = "watch"
        label = str(record.get("warning") or record.get("reason") or "看播连接中断或进度异常")
        status = "failed"
        attention = True
    elif kind == "watch_progress_recovered":
        group = "watch"
        label = "看播进度已自行恢复"
    else:
        return None
    detail = str(record.get("error") or "")[:180]
    if detail and detail == label:
        detail = ""
    return {
        "room": room,
        "member": member,
        "source": _source(record),
        "group": group,
        "status": status,
        "attention": bool(attention),
        "title": label[:180],
        "detail": detail,
    }


def _read_tail(path, max_bytes=2 * 1024 * 1024):
    path = Path(path)
    try:
        size = path.stat().st_size
        with path.open("rb") as stream:
            if size > max_bytes:
                stream.seek(size - max_bytes)
            raw = stream.read().decode("utf-8", errors="replace")
    except OSError:
        return []
    lines = raw.splitlines()
    if size > max_bytes and lines:
        lines = lines[1:]
    out = []
    for line in lines[-4000:]:
        try:
            item = json.loads(line)
        except ValueError:
            continue
        if isinstance(item, dict):
            out.append(item)
    return out


def _matches(item, room, day, source, status):
    if room and item["room"] != room:
        return False
    if day and item["day"] != str(day):
        return False
    if source in ("auto", "manual") and item["source"] != source:
        return False
    if status == "attention":
        return item["attention"]
    if status in ("waiting", "confirmed"):
        return item["status"] == status
    return True


def load_activity(root, *, room=None, day="", source="all", status="all", limit=120):
    path = Path(root) / "logs" / "activity.jsonl"
    records = _read_tail(path) + _read_tail(path.with_name("activity.1.jsonl"), max_bytes=1024 * 1024)
    records.sort(key=lambda item: float(item.get("ts") or 0))
    zone = timezone(timedelta(hours=8))
    items = []
    for index, record in enumerate(records):
        ts = float(record.get("ts") or 0)
        if ts <= 0:
            continue
        stamp_day = datetime.fromtimestamp(ts, zone).date().isoformat()
        item = {
            "id": f"{int(ts)}-{index}",
            "ts": ts,
            "day": stamp_day,
            **(_classify(record) or {}),
        }
        if "title" in item and _matches(item, room, day, source, status):
            items.append(item)
    newest_first = []
    for item in reversed(items):
        prev = newest_first[-1] if newest_first else None
        if (
            prev
            and not item["attention"]
            and not prev["attention"]
            and item["source"] == "auto"
            and prev["source"] == "auto"
            and item["group"] == prev["group"]
            and item["room"] == prev["room"]
            and item["title"] == prev["title"]
            and prev["ts"] - item["ts"] <= 600
        ):
            prev["count"] = prev.get("count", 1) + 1
            continue
        newest_first.append(item)
        if len(newest_first) >= max(1, min(int(limit or 120), 300)):
            break
    return {"ok": True, "events": newest_first, "truncated": len(newest_first) >= int(limit or 120)}
