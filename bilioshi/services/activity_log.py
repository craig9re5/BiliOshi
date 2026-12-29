"""Readable local activity history built from existing evidence logs."""

from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path

from ..runtime import activity_archives

CHINA_TZ = timezone(timedelta(hours=8))


def _stamp(record):
    try:
        value = float(record.get("ts") or 0)
        return value if math.isfinite(value) and 0 < value < 253402000000 else 0
    except (ValueError, TypeError, OverflowError):
        return 0


def _room_of(record):
    operation = record.get("operation")
    value = record.get("room_id") or record.get("room") or (operation.get("room") if isinstance(operation, dict) else None)
    try:
        return int(value) if value and int(value) > 0 else None
    except (TypeError, ValueError, OverflowError):
        return None


def _source(record):
    if record.get("type") == "manual_reconnect" or record.get("stopped_reason") == "manual_reconnect":
        return "manual"
    return "manual" if str(record.get("source") or "").lower() in ("manual", "user") else "auto"


def _watch_event(kind, record):
    """Status describes the recorded event, never infer a payout from a connection."""
    if kind == "manual_reconnect":
        return "已请求重新连接，等待确认直播状态", "waiting", False
    if kind == "worker_recovery":
        reason = {"progress_timeout": "看播心跳超时", "worker_exited": "看播进程异常退出",
                  "start_failed": "看播连接启动失败"}.get(record.get("reason"), "看播连接中断")
        attempt, delay = int(record.get("attempt") or 1), int(record.get("delay") or 0)
        return f"{reason}，已安排第 {attempt} 次重试（等候 {delay} 秒）", "waiting", attempt >= 3
    if kind == "worker_recovered":
        return "看播连接已恢复，新连接已收到至少 5 次心跳", "confirmed", False
    if kind == "watch_interrupted":
        reason = record.get("stopped_reason")
        label = {
            "paused": "监控已暂停", "manual_reconnect": "手动重连前结束上次看播",
            "member_removed": "关注列表或房间范围已调整", "settings_changed": "设置已更新，结束本轮看播",
            "watch_disabled": "自动看播已关闭", "suspended": "账号已停止监控",
            "account_safety": "账号保护已暂停看播", "auth_invalid": "登录失效，看播暂停",
            "shutdown": "应用退出，结束看播", "stopped": "本轮看播已停止",
        }.get(reason)
        if label:
            return label, "confirmed", False
        return "看播连接中断，等待检查", "waiting", False
    if kind == "watch_reward_reconnect":
        if record.get("success"):
            return "看播已自动重连，等待任务进度更新", "waiting", False
        return "自动重连未成功，请检查网络并核对看播进度", "failed", True
    if kind == "watch_progress_warning":
        recovery = record.get("recovery") or {}
        waiting = (record.get("status") == "stalled" and recovery.get("status") not in ("failed", "pending_rewards")
                   and not (recovery.get("max_attempts") and recovery.get("attempts") == recovery["max_attempts"]))
        label = str(record.get("warning") or "看播进度需要核对")
        return label, "waiting" if waiting else "failed", not waiting
    if kind == "watch_progress_recovered":
        if record.get("status") == "complete":
            return "今日看播任务已完成", "confirmed", False
        if record.get("advanced"):
            return "平台已确认看播进度增长", "confirmed", False
        return "看播进度提醒已解除", "confirmed", False
    return None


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
    elif kind == "manual_room_action":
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
    else:
        event = _watch_event(kind, record)
        if event is None:
            return None
        group = "watch"
        label, status, attention = event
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


def _records(path, day):
    archives = activity_archives(path)
    legacy = path.with_name("activity.1.jsonl")
    if not day:
        previous = archives[-1] if archives else legacy
        yield from _read_tail(previous, max_bytes=1024 * 1024)
        yield from _read_tail(path)
        return
    try:
        start = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=CHINA_TZ).timestamp()
    except (TypeError, ValueError, OverflowError, OSError):
        return
    # A calendar drill-down must also find events that left the recent tail.
    # Archive names use machine-local time. Only the event timestamp defines the day.
    for source in [legacy, *archives, path]:
        try:
            if source != path and source.stat().st_mtime < start:
                continue
            with source.open(encoding="utf-8-sig", errors="replace") as stream:
                for line in stream:
                    try:
                        record = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(record, dict) and start <= _stamp(record) < start + 86400:
                        yield record
        except OSError:
            continue


def _events(path, day):
    """Combine the interruption and its immediate retry decision into one entry."""
    pending = {}
    items = []
    for index, record in enumerate(_records(path, day)):
        ts = _stamp(record)
        if not ts:
            continue
        try:
            event = _classify(record)
            if not event:
                continue
            stamp_day = datetime.fromtimestamp(ts, CHINA_TZ).date().isoformat()
        except (TypeError, ValueError, OverflowError, OSError, AttributeError):
            # A malformed legacy event must not hide later recovery evidence.
            continue
        item = {"id": f"{int(ts)}-{index}", "ts": ts, "day": stamp_day, **event}
        room = item["room"]
        kind = record.get("type")
        if room and item["group"] == "watch":
            previous = pending.pop(room, None)
            if previous and previous[0] == kind and 0 <= ts - items[previous[1]]["ts"] <= 5:
                items[previous[1]] = item
                continue
            reason = record.get("stopped_reason")
            if kind == "watch_interrupted" and reason in ("worker_timeout", "worker_exited", "manual_reconnect"):
                pending[room] = ("manual_reconnect" if reason == "manual_reconnect" else "worker_recovery", len(items))
            elif kind == "watch_reward_reconnect" and record.get("success") is False:
                pending[room] = ("watch_progress_warning", len(items))
        items.append(item)
    return sorted(items, key=lambda item: item["ts"])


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
    newest_first = []
    for item in reversed(_events(path, day)):
        if not _matches(item, room, day, source, status):
            continue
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
