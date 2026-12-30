"""Read-only daily EXP and coin previews for explicit user authorization."""

from bilioshi.runtime import read_json, task_day
from bilioshi import safety
from .daily_exp import (
    check_daily_profile,
    collect_candidate_videos,
    query_reward_ledger,
)


def _public_video(video):
    return {
        "aid": int(video["aid"]),
        "bvid": str(video.get("bvid") or ""),
        "cid": int(video.get("cid") or 0),
        "title": str(video.get("title") or "未命名视频"),
        "author": str(video.get("author") or ""),
        "source": str(video.get("source") or "popular"),
        "duration": int(video.get("duration") or 0),
    }


def format_daily_receipt(res):
    res = res if isinstance(res, dict) else {}
    ok = bool(res.get("ok"))
    tasks = [t for t in (res.get("tasks") or []) if isinstance(t, dict)]
    failed = [str(t.get("error") or t.get("message") or "未完成") for t in tasks if not t.get("success")]
    share_limited = any(t.get("task") == "share" and t.get("limited") and t.get("skipped") for t in tasks)
    gain = int(res.get("submitted_gain") or 0)
    pending = bool(res.get("pending_settlement"))
    if ok and share_limited:
        return True, (
            "已提交今日任务（分享接口受限已跳过，其余正常）"
            if gain > 0
            else "其余任务已完成，分享接口暂受限已跳过（可稍后重试）"
        )
    if ok and pending:
        return True, f"已提交签到任务（预计 +{gain} 经验），等待平台确认"
    if ok and gain > 0:
        return True, f"签到任务已完成（本次 +{gain} 经验）"
    if ok:
        return True, "今日经验任务已全部完成"
    return False, failed[0] if failed else (res.get("error") or "部分任务未完成")


def summarize_daily_plan(daily, config, today, *, only_task=None):
    cfg = config if isinstance(config, dict) else {}
    value = daily if isinstance(daily, dict) else {}
    is_today = bool(value.get("day") and value.get("day") == today)
    ledger = (value.get("ledger") or value.get("ledger_after") or {}) if is_today else {}
    target_coin_count = (
        max(0, min(5, int(cfg.get("coin_target", 5) or 0))) if cfg.get("do_coin") else 0
    )
    login_done = bool(ledger.get("login"))
    watch_done = bool(ledger.get("watch"))
    share_done = bool(ledger.get("share"))
    coins_count = int(ledger.get("coins_count") or 0)
    coins_exp = int(ledger.get("coins_exp") or coins_count * 10)
    earned_exp = int(
        ledger.get("earned_exp")
        or ((5 if login_done else 0) + (5 if watch_done else 0) + (5 if share_done else 0) + coins_exp)
    )
    auto_plan = 15 + (10 * target_coin_count if cfg.get("auto_daily_exp", True) else 0)
    plan_progress = (5 if login_done else 0) + (5 if watch_done else 0) + (5 if share_done else 0)
    if cfg.get("auto_daily_exp", True):
        plan_progress += min(coins_count, target_coin_count) * 10
    pending = bool(is_today and value.get("pending_settlement"))
    non_coin_done = login_done and watch_done and share_done
    plan_done = non_coin_done and (not target_coin_count or coins_count >= target_coin_count)
    return {
        "is_today": is_today,
        "day": today,
        "ledger": ledger,
        "login_done": login_done,
        "watch_done": watch_done,
        "share_done": share_done,
        "coins_count": coins_count if is_today else None,
        "coins_exp": coins_exp if is_today else None,
        "earned_exp": earned_exp if is_today else None,
        "platform_limit": 65,
        "plan_target_exp": auto_plan if cfg.get("auto_daily_exp", True) else 15,
        "plan_progress": plan_progress if is_today else None,
        "target_coin_count": target_coin_count,
        "auto_daily_exp": bool(cfg.get("auto_daily_exp", True)),
        "pending_settlement": pending,
        "non_coin_done": non_coin_done,
        "plan_done": plan_done,
        "only_task": only_task,
    }


def _needs_video(tasks, summary):
    return ("watch" in tasks and not summary["watch_done"]) or (
        "share" in tasks and not summary["share_done"]
    )


def build_daily_preview(root, credentials, config, members, *, only_task=None, collect=None):
    sessdata, bili_jct = credentials
    today = task_day()
    hold = safety.status(sessdata, root)
    if hold.get("blocked"):
        return {"ok": False, "error": hold.get("reason", "当前账号处于保护暂停"), "error_kind": "safety"}
    valid, message, user = check_daily_profile(sessdata, bili_jct)
    if not valid:
        return {"ok": False, "error": message or "登录状态验证失败", "error_kind": "auth"}
    ledger = query_reward_ledger(sessdata, bili_jct)
    if not ledger.get("ok"):
        return {"ok": False, "error": ledger.get("error") or "无法读取今日签到进度"}
    tasks = {only_task} if only_task in ("watch", "share") else {"login", "watch", "share"}
    summary = summarize_daily_plan({"day": today, "ledger": ledger}, config, today, only_task=only_task)
    summary.update(
        user=user,
        balance=int(max(0.0, float(user.get("coins") or 0))),
        safety=hold,
    )
    if summary["pending_settlement"]:
        return {
            "ok": True,
            "blocked_reason": "上次提交仍在等待平台确认，请先核对到账，避免重复执行。",
            "summary": summary,
            "candidates": [],
        }
    if only_task in ("watch", "share"):
        todo = not summary["watch_done"] if only_task == "watch" else not summary["share_done"]
    else:
        todo = not (summary["login_done"] and summary["watch_done"] and summary["share_done"])
    if not todo:
        return {"ok": True, "nothing_to_do": True, "summary": summary, "candidates": []}
    videos = []
    if _needs_video(tasks, summary):
        fetch = collect or collect_candidate_videos
        videos = [
            _public_video(item)
            for item in fetch(
                sessdata,
                bili_jct,
                prefer_medals=bool((config or {}).get("prefer_medals", True)),
                for_coin=False,
                members=members,
                needed=3,
            )[:3]
        ]
    if _needs_video(tasks, summary) and not videos:
        return {"ok": False, "error": "暂时找不到可预览的候选视频，未执行任何操作"}
    return {
        "ok": True,
        "only_task": only_task if only_task in ("watch", "share") else None,
        "summary": summary,
        "candidates": videos,
        "will_login": "login" in tasks and not summary["login_done"],
        "will_watch": "watch" in tasks and not summary["watch_done"],
        "will_share": "share" in tasks and not summary["share_done"],
        "do_coin": False,
    }


def build_coin_preview(root, credentials, config, members, *, quantity=1, with_like=False, collect=None):
    sessdata, bili_jct = credentials
    hold = safety.status(sessdata, root)
    if hold.get("blocked"):
        return {"ok": False, "error": hold.get("reason", "当前账号处于保护暂停"), "error_kind": "safety"}
    if type(quantity) is not int or not 1 <= quantity <= 5:
        return {"ok": False, "error": "本次投币数量需为 1 到 5 的整数。"}
    if type(with_like) is not bool:
        return {"ok": False, "error": "点赞选项无效，请重新勾选后重试。"}
    valid, message, user = check_daily_profile(sessdata, bili_jct)
    if not valid:
        return {"ok": False, "error": message or "登录状态验证失败", "error_kind": "auth"}
    ledger = query_reward_ledger(sessdata, bili_jct)
    if not ledger.get("ok"):
        return {"ok": False, "error": ledger.get("error") or "无法读取今日投币进度"}
    cached_daily = read_json(root / "state" / "daily-exp.json", {}) or {}
    summary = summarize_daily_plan({"day": task_day(), "ledger": ledger}, config, task_day())
    if cached_daily.get("pending_settlement"):
        return {
            "ok": False,
            "needs_settlement": True,
            "error": "有已提交任务仍在等待经验或硬币确认，请先刷新核对到账后再投币。",
        }
    balance = int(max(0.0, float(user.get("coins") or 0)))
    coins_count = int(ledger.get("coins_count") or 0)
    remaining_platform = max(0, 5 - coins_count)
    max_coins = min(quantity, remaining_platform, balance)
    if max_coins < 1:
        reason = "今日已达到平台 5 枚投币上限" if remaining_platform < 1 else "当前可用硬币不足 1 枚"
        return {"ok": False, "error": reason, "balance": balance, "coins_count": coins_count}
    prefer_medals = bool((config or {}).get("prefer_medals", True))
    fetch = collect or collect_candidate_videos
    videos = fetch(
        sessdata,
        bili_jct,
        prefer_medals=prefer_medals,
        for_coin=True,
        members=members,
        needed=max(3, min(6, quantity + 2)),
        sleep_fn=lambda _seconds: None,
    )
    public_videos = [_public_video(item) for item in videos[:10] if item.get("aid")]
    if not public_videos:
        return {"ok": False, "error": "没有找到可投币的候选视频，未执行任何操作"}
    return {
        "ok": True,
        "quantity": max_coins,
        "requested_quantity": quantity,
        "with_like": bool(with_like),
        "prefer_medals": prefer_medals,
        "balance": balance,
        "coins_count": coins_count,
        "remaining_platform": remaining_platform,
        "summary": summary,
        "candidates": public_videos,
    }
