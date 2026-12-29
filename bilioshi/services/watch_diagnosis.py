"""Explain a room's last observations without scheduling any account operations."""

from ..safety import blocks_watch
from .watch_progress import CHECK_INTERVAL, parse_watch_task


def retry_needs_attention(attempt):
    return isinstance(attempt, int) and attempt >= 3


def watch_needs_attention(watch):
    """Keep bounded recovery quiet until it fails or a full recheck passes."""
    status = watch.get("effective_status", watch.get("status"))
    if status != "stalled":
        return True
    recovery = watch.get("recovery") if isinstance(watch.get("recovery"), dict) else {}
    state = recovery.get("status")
    if state == "reconnected":
        return False
    if state in ("failed", "pending_rewards"):
        return True
    maximum, attempts = recovery.get("max_attempts"), recovery.get("attempts", 0)
    if type(maximum) is not int or type(attempts) is not int or attempts >= maximum:
        return True
    checked, since = watch.get("checked_at"), watch.get("warning_since")
    if not isinstance(checked, (int, float)) or not isinstance(since, (int, float)):
        return True
    return checked - since >= CHECK_INTERVAL


def _connection(row, *, inactive, paused, protected):
    if inactive:
        return "账号未运行"
    if protected:
        return "账号保护暂停"
    if paused:
        return "已暂停"
    if row.get("wake_grace"):
        return "唤醒后等待心跳"
    if row.get("reconnecting"):
        return "正在重连"
    if row.get("heartbeat_stale"):
        return "心跳超时"
    if row.get("heartbeat_healthy"):
        return "已收到心跳"
    if row.get("active"):
        return "等待首次心跳"
    if row.get("worker_retry"):
        return "等待自动重试"
    if row.get("daily_complete"):
        return "今日已结束"
    if not row.get("auto_watch", True):
        return "未启用看播"
    if row.get("live_status") in (0, 2):
        return "未开播"
    return "尚未连接"


def _progress_label(progress, row, status):
    if row.get("no_medal"):
        return "未持有粉丝牌"
    if not progress:
        return "待更新"
    if progress.get("current") is None:
        return "已完成"
    pair = f"{progress['current']} / {progress['limit']}"
    if status in ("unavailable", "expired"):
        return f"上次 {pair}"
    return pair + (" · 已完成" if progress.get("done") else "")


def _assessment(row, progress, status, recovery, *, inactive, paused, protected):
    if inactive:
        return "inactive", "quiet", "此账号未运行", "启动该账号的直播监控后，才能核对当前进度。"
    if protected:
        return "protected", "attention", "账号保护已暂停看播", "请先在账号保护提示中查看原因和恢复步骤。"
    if paused:
        return "paused", "quiet", "看播已暂停", "恢复监控后将重新检查直播状态。"
    if row.get("wake_grace"):
        return "waking", "waiting", "正在确认唤醒后的连接", "等待新的心跳，暂时无需手动重连。"
    if row.get("reconnecting"):
        return "connecting", "waiting", "正在重新建立连接", "收到新心跳后会继续核对进度，无需重复操作。"
    if row.get("worker_retry") and not row.get("active"):
        if retry_needs_attention(row["worker_retry"].get("attempt")):
            return "retry", "attention", "看播连接反复中断", "请检查网络并查看运行记录。程序稍后会重新检查直播状态。"
        return "retry", "waiting", "连接中断，已安排重试", "程序将先检查直播状态。仍在开播且允许看播时会自动连接。"
    if row.get("heartbeat_stale") or row.get("connection_warning"):
        return "connection", "attention", "连接需要检查", "先检查网络。如果连接一直没有恢复，可在房间详情中重新连接。"
    if row.get("status_error"):
        return "unknown", "waiting", "暂时无法确认直播状态", "请等待下次检查，或使用「立即检查」更新直播状态。"
    if row.get("daily_complete") or (progress and progress.get("done")):
        return "complete", "quiet", "今日看播任务已完成", "看播进度已达到目标。亲密度以粉丝牌最近一次查询为准。"
    if row.get("no_medal"):
        return "no_medal", "quiet", "尚未持有该主播的粉丝牌", "没有可核对的粉丝牌进度，无需重连。"
    if not row.get("auto_watch", True):
        return "disabled", "quiet", "未启用自动看播", "如需自动观看，可查看账号计划和该直播间的房间范围。"
    if not row.get("active"):
        if row.get("live_status") in (0, 2):
            return "offline", "quiet", "主播暂未开播", "下次开播后会按当前计划看播。"
        return "pending", "waiting", "等待建立看播连接", "程序会在确认开播和账号状态后连接。"
    if status == "limited" or row.get("reach_free_intimacy_limit"):
        return "limited", "attention", "储蓄亲密度已达上限", "请在 B 站核对粉丝牌状态和点亮条件。重连无法解除上限。"
    if status == "stalled":
        if recovery == "failed":
            return "failed", "attention", "自动重连未成功", "同一次停滞不会反复重连。请检查网络并在 B 站核对任务。"
        if recovery == "pending_rewards":
            return "pending_rewards", "attention", "重连后看播进度仍未增长", "已继续观察至少 30 分钟。请在 B 站核对任务，避免反复重连。"
        if recovery == "reconnected":
            return "reconnected", "waiting", "已重连，等待任务进度更新", "连接已重新建立，仍需等待平台返回新的进度。"
        if not watch_needs_attention(row["watch_progress"]):
            return "checking", "waiting", "正在核对停滞原因", "程序会重新核对任务和开播状态，暂时无需手动重连。"
        return "stalled", "attention", "看播进度持续未增长", "有成功心跳，尚未确认任务增长。请在 B 站核对进度。"
    if status in ("expired", "unavailable"):
        tone = "attention" if row.get("watch_warning") else "waiting"
        return status, tone, "看播进度有待核实", "最近的任务核验已过期或未成功。可等待自动更新，或使用「立即检查」。"
    if not row.get("heartbeat_healthy"):
        return "connecting", "waiting", "等待首次成功心跳", "建立连接后会继续核对看播进度。"
    if not progress:
        return "pending", "waiting", "等待看播任务数据", "已收到心跳，尚未获取可核对的任务进度。"
    if (row.get("watch_progress") or {}).get("other_room_progress") and row.get("watch_note"):
        return "other_room", "waiting", "本房间进度暂未更新", row["watch_note"]
    if row.get("intimacy_gain") is None:
        return "medal_pending", "waiting", "等待粉丝牌数据", "已有看播进度，今日亲密度要等粉丝牌数据更新后才能确认。"
    return "tracking", "quiet", "正在跟踪看播进度", "心跳用于确认连接。今日亲密度包含该粉丝牌当日的全部已记录收益。"


def diagnose_watch(snapshot, row):
    """Keep task counters, accepted heartbeats and medal gains independently dated."""
    scope = {
        "inactive": bool(row.get("inactive") or snapshot.get("inactive")),
        "paused": bool(snapshot.get("paused") or snapshot.get("global_paused")),
        "protected": blocks_watch(snapshot.get("safety")),
    }
    watch = row.get("watch_progress") or {}
    status = watch.get("effective_status", watch.get("status"))
    recovery = watch.get("recovery") or {}
    progress = None if row.get("tasks_stale") else parse_watch_task(row)
    code, tone, title, advice = _assessment(row, progress, status, recovery.get("status"), **scope)
    gain = row.get("intimacy_gain")
    connected = row.get("active") and not any(scope.values())
    facts = [
        {"label": "看播连接", "value": _connection(row, **scope),
         "at": row.get("last_heartbeat") if connected else None},
        {"label": "看播任务", "value": _progress_label(progress, row, status),
         "at": row.get("tasks_updated") if progress else None},
        {"label": "今日亲密度", "value": f"+{gain:,}" if type(gain) is int and gain >= 0 else "待更新",
         "at": row.get("medals_at") if gain is not None else None},
    ]
    retry = row.get("worker_retry")
    if retry and code == "retry":
        facts.append({"label": "自动重试", "value": f"第 {retry['attempt']} 次" +
                      (" · 预计" if retry.get("retry_at") else " · 等待检查"), "at": retry.get("retry_at")})
    if status == "stalled" and connected and not row.get("wake_grace"):
        minutes = watch.get("unchanged_minutes")
        if isinstance(minutes, int) and minutes > 0:
            facts.append({"label": "进度未变", "value": f"约 {minutes} 分钟"})
        if recovery.get("attempts") and recovery.get("max_attempts"):
            facts.append({"label": "本轮自动重连",
                          "value": f"{recovery['attempts']} / {recovery['max_attempts']} 次",
                          "at": recovery.get("attempted_at")})
    return {"code": code, "tone": tone, "title": title, "advice": advice, "facts": facts}
