"""Pure impact previews for manual room task execution."""

from bilioshi.policies import _DANMAKU_MSGS
from .account_plan import member_watch_mode


def room_action_preview(row, config, member=None, *, task_type="all"):
    room_mode = member_watch_mode(member or {})
    override_blocks_public = room_mode in ("notify", "watch")
    live = row.get("live_status") == 1
    blocked = bool(row.get("room_blocks")) or bool(config.get("_safety_blocked"))
    tasks = [t for t in (row.get("tasks") or []) if isinstance(t, dict)]

    def task_done(words):
        if row.get("tasks_stale"):
            return None
        found = next(
            (t for t in tasks if any(word in str(t.get("title") or "") for word in words)),
            None,
        )
        return bool(found.get("is_done")) if found else None

    light_done = row.get("is_lighted") == 1 if not row.get("tasks_stale") else None
    danmaku_done = task_done(("弹幕",))
    like_done = task_done(("点赞",))
    watch_done = task_done(("观看", "看播"))
    common_allowed = live and not blocked and room_mode != "notify"
    scope_reason = "此主播当前设为只提醒或只看播，公开互动不会执行。"
    stale_reason = "任务进度尚未更新或当前无需补做。"
    scope = task_type if task_type in ("danmaku", "like") else "all"

    def entry(key, label, detail, allowed, reason):
        return {
            "key": key,
            "label": label,
            "detail": detail,
            "allowed": bool(allowed),
            "checked": bool(allowed),
            "public": True,
            "reason": reason,
        }

    revive_ok = common_allowed and not override_blocks_public and light_done is not True and scope != "like"
    danmaku_ok = common_allowed and not override_blocks_public and danmaku_done is not True and scope != "like"
    like_ok = common_allowed and not override_blocks_public and like_done is not True and scope != "danmaku"
    public_reason = scope_reason if override_blocks_public or room_mode == "notify" else stale_reason
    items = [
        entry("revive", "点亮粉丝牌", "未点亮时发送点亮弹幕（最多 10 条）", revive_ok, public_reason),
        entry("danmaku", "发送弹幕", "补齐每日弹幕任务差额（任务上限 5 条）", danmaku_ok, public_reason),
        entry("like", "直播点赞", "补齐直播点赞任务（平台计数）", like_ok, public_reason),
    ]
    for item in items:
        known_unfinished = {
            "revive": light_done is False,
            "danmaku": danmaku_done is False,
            "like": like_done is False,
        }[item["key"]]
        item["checked"] = bool(item["allowed"] and known_unfinished)
        if item["allowed"] and not known_unfinished:
            item["detail"] += "（当前进度待更新，提交前由任务服务复核）"
    return {
        "room": row.get("room"),
        "name": row.get("name", ""),
        "live_status": row.get("live_status"),
        "live": live,
        "tasks_stale": bool(row.get("tasks_stale")),
        "watch_done": watch_done,
        "watch_text": "等待更新" if watch_done is None else ("已完成" if watch_done else "需继续看播并等待结算"),
        "room_watch_mode": room_mode,
        "auto_wear": bool(config.get("auto_wear", True)) and not override_blocks_public,
        "actions": items,
        "message_preview": list(_DANMAKU_MSGS[:6]),
        "observed_at": row.get("status_updated") or 0,
    }
