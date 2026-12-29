import sys
import time
import uuid
from pathlib import Path
from typing import Optional, Dict
from ..policies import *
from .. import safety
from ..context import CURRENT
from ..operating_mode import current_profile
from ..runtime import file_stat_signature, read_json
from .credit_clock import CreditClock
from .watch_progress import WatchProgressMonitor, room_daily_complete


def _stop_event():
    context = CURRENT.get()
    return getattr(context, "stop_event", None) if context is not None else None


def _is_stopping():
    event = _stop_event()
    return bool(event is not None and event.is_set())


def _sync_live_policy(task_runner, tasks_schedule, root, state_cache, member=None):
    """Hot-reload reaction switches when settings.json changes mid-stream."""
    settings_path = root / "settings.json"
    sig = file_stat_signature(settings_path)
    if sig is None or sig == state_cache.get("sig"):
        return
    state_cache["sig"] = sig
    try:
        saved = read_json(settings_path, {})
    except (OSError, ValueError):
        return
    if not isinstance(saved, dict):
        return
    if member is not None:
        from .account_plan import effective_member_config

        saved = effective_member_config(saved, member)
    revive = bool(saved.get("auto_revive", getattr(task_runner, "auto_revive", True)))
    intimacy = bool(saved.get("auto_danmaku_intimacy", getattr(task_runner, "auto_intimacy", True)))
    like = bool(saved.get("auto_like", getattr(task_runner, "auto_like", False)))
    if hasattr(task_runner, "auto_revive"):
        task_runner.auto_revive = revive
    if hasattr(task_runner, "auto_intimacy"):
        task_runner.auto_intimacy = intimacy
    if hasattr(task_runner, "auto_like"):
        task_runner.auto_like = like
    tasks_schedule.enabled = bool(revive or intimacy or like)
    tasks_schedule.likes = bool(like)


def intimacy_change(before, after, start_day, end_day, *, _gateway):
    result = {"intimacy_before": before, "intimacy_after": after, "intimacy_delta": None}
    if start_day != end_day:
        result["intimacy_note"] = "跨日，今日亲密度计数重置，无法直接计算本轮增量"
    elif before is None or after is None:
        result["intimacy_note"] = "未取得完整亲密度数据"
    elif after < before:
        result["intimacy_note"] = "今日计数回退，无法确认本轮增量"
    else:
        result["intimacy_delta"] = after - before
    return result


def _watch_error(name: str, room_id: int, error: str, *, stopped_reason: str = "") -> Dict:
    """Build a standardized failure payload for watch setup."""
    payload = {
        "name": name,
        "room": room_id,
        "success": False,
        "error": error,
        "beats_ok": 0,
        "beats_total": 0,
        "minutes": 0,
    }
    if stopped_reason:
        payload["stopped_reason"] = stopped_reason
    return payload


def _watch_completed_result(
    name: str,
    room_id: int,
    beats_ok: int,
    beats_total: int,
    start_time: float,
    progress_monitor,
) -> Dict:
    """Build a completed payload when all enabled daily room tasks are done."""
    return {
        "name": name,
        "room": room_id,
        "success": True,
        "beats_ok": beats_ok,
        "beats_total": beats_total,
        "minutes": max(0, int((time.time() - start_time) / 60)),
        "stopped_reason": "completed",
        "x25kn": True,
        "watch_progress": progress_monitor.result if progress_monitor else {},
    }


def _enabled_task_flags(task_runner, send_danmaku, send_live_likes, auto_revive, auto_intimacy):
    revive = bool(
        send_danmaku
        and (
            getattr(task_runner, "auto_revive", send_danmaku)
            if auto_revive is None
            else auto_revive
        )
    )
    intimacy = bool(
        send_danmaku
        and (
            getattr(task_runner, "auto_intimacy", send_danmaku)
            if auto_intimacy is None
            else auto_intimacy
        )
    )
    return revive, intimacy, bool(send_live_likes)


def _maybe_finish_completed(
    progress_monitor,
    task_runner,
    *,
    send_danmaku,
    send_live_likes,
    auto_revive,
    auto_intimacy,
    refreshed_keys,
) -> bool:
    """Return True when watchLive and every enabled reaction task are verified done today."""
    if progress_monitor is None:
        return False
    revive, intimacy, like = _enabled_task_flags(
        task_runner, send_danmaku, send_live_likes, auto_revive, auto_intimacy
    )
    if room_daily_complete(
        progress_monitor.verified,
        auto_revive=revive,
        auto_intimacy=intimacy,
        auto_like=like,
    ):
        return True
    day = progress_monitor.gateway.task_day()
    if progress_monitor.result.get("status") != "complete" or progress_monitor.result.get("day") != day:
        return False
    runner_day = getattr(task_runner, "day", None)
    danmaku_flag = getattr(task_runner, "danmaku_done", None)
    like_flag = getattr(task_runner, "like_done", None)
    danmaku_done = (not (revive or intimacy)) or (runner_day == day and danmaku_flag is True)
    like_done = (not like) or (runner_day == day and like_flag is True)
    if not (danmaku_done and like_done):
        return False
    key = (day, danmaku_done, like_done)
    if key in refreshed_keys:
        return False
    if len(refreshed_keys) >= 4:
        refreshed_keys.clear()
    refreshed_keys.add(key)
    progress_monitor.check(force=True)
    return room_daily_complete(
        progress_monitor.verified,
        auto_revive=revive,
        auto_intimacy=intimacy,
        auto_like=like,
    )


def _setup_watch_chain(
    member: Dict,
    sessdata: str,
    bili_jct: str,
    interval: int,
    send_danmaku: bool,
    send_live_likes: bool,
    auto_revive: bool,
    auto_intimacy: bool,
    _gateway,
    *,
    until_offline: bool = False,
):
    """Enter the room, build task/progress trackers, and initialize the X25Kn chain."""
    room_id = member["room"]
    up_id = member["uid"]
    name = member["name"]
    root = _gateway._runtime_path("_TASK_STATE_DIR").parent.parent
    credit_clock = CreditClock(root, safety.identity(sessdata, root))
    progress_monitor = WatchProgressMonitor(
        room_id, up_id, name, sessdata, bili_jct, _gateway, clock=credit_clock
    )
    progress_monitor.check(force=True)
    if until_offline and room_daily_complete(
        progress_monitor.verified,
        auto_revive=send_danmaku and auto_revive,
        auto_intimacy=send_danmaku and auto_intimacy,
        auto_like=send_live_likes,
    ):
        print("    ✅ 今日该直播间全部任务已完成，跳过进入房间以释放看播名额", file=sys.stderr)
        return None, _watch_completed_result(name, room_id, 0, 0, time.time(), progress_monitor)
    if not _gateway.enter_room(room_id, sessdata, bili_jct):
        return None, _watch_error(name, room_id, "进入直播间失败")
    room_info = _gateway._get_room_info(room_id, sessdata, bili_jct)
    area_id = room_info.get("area_id", 0) if room_info else 0
    parent_area_id = room_info.get("parent_area_id", 0) if room_info else 0
    buvid = _gateway._ensure_live_buvid(sessdata, bili_jct)
    if not buvid:
        return None, _watch_error(
            name, room_id, "无法取得服务器设备会话，本轮停止连接", stopped_reason="session"
        )
    task_runner = _gateway.DailyTaskRunner(
        room_id,
        up_id,
        sessdata,
        bili_jct,
        auto_revive=send_danmaku and auto_revive,
        auto_intimacy=send_danmaku and auto_intimacy,
        auto_like=send_live_likes,
    )
    uuid_str = str(uuid.uuid4())
    e_data = _gateway.x25kn_enter_room(
        room_id, parent_area_id, area_id, up_id, buvid, uuid_str, sessdata, bili_jct
    )
    if not e_data:
        return None, _watch_error(name, room_id, "X25Kn E 失败")
    chain = HeartbeatChain(
        room_id,
        parent_area_id,
        area_id,
        up_id,
        buvid,
        uuid_str,
        sessdata,
        bili_jct,
        e_data,
        interval,
        _gateway,
    )
    print(
        f"    📱 X25Kn 心跳已就绪（服务端间隔 {chain.heartbeat_interval}s，看播涨亲密度）",
        file=sys.stderr,
    )
    return (chain, task_runner, progress_monitor), None


def watch_room(
    member: Dict,
    sessdata: str,
    bili_jct: str,
    duration_min: int = WATCH_MINUTES,
    interval: int = HEARTBEAT_INTERVAL,
    until_offline: bool = False,
    title: str = "",
    send_danmaku: bool = True,
    send_live_likes: bool = False,
    medal_info: Optional[Dict] = None,
    auto_revive: bool = True,
    auto_intimacy: bool = True,
    watch_only: bool = False,
    *,
    _gateway,
) -> Dict:
    """对一个直播间进行 X25Kn 心跳挂机。until_offline=True 时持续到任务完成或下播为止。"""
    setup, error_result = _setup_watch_chain(
        member,
        sessdata,
        bili_jct,
        interval,
        send_danmaku,
        send_live_likes,
        auto_revive,
        auto_intimacy,
        _gateway,
        until_offline=until_offline,
    )
    if error_result is not None:
        return error_result
    chain, task_runner, progress_monitor = setup
    if until_offline:
        ctx = CURRENT.get()
        effective_watch_only = bool(watch_only or (ctx is not None and getattr(ctx, "watch_only", False)))
        return _watch_until_offline(
            chain,
            task_runner,
            member["name"],
            member["room"],
            title,
            interval,
            duration_min,
            send_danmaku,
            send_live_likes,
            sessdata,
            bili_jct,
            _gateway,
            progress_monitor=progress_monitor,
            auto_revive=auto_revive,
            auto_intimacy=auto_intimacy,
            watch_only=effective_watch_only,
            policy_member=member,
        )
    return _watch_duration(
        chain,
        task_runner,
        member["name"],
        member["room"],
        title,
        interval,
        duration_min,
        send_danmaku,
        send_live_likes,
        sessdata,
        bili_jct,
        _gateway,
        progress_monitor=progress_monitor,
    )


def _watch_until_offline(
    chain,
    task_runner,
    name,
    room_id,
    title,
    interval,
    duration_min,
    send_danmaku,
    send_live_likes,
    sessdata,
    bili_jct,
    _gateway,
    progress_monitor=None,
    auto_revive=None,
    auto_intimacy=None,
    watch_only=False, policy_member=None,
):
    title_str = f"「{title}」" if title else ""
    start_clock = time.strftime("%H:%M")
    _gateway._notify(f"🔴 **{name}** 开播啦！{title_str}\n开始时间：{start_clock}，自动挂机中...")
    tasks = TaskSchedule(task_runner, room_id, _gateway,
                         enabled=send_danmaku or send_live_likes, likes=send_live_likes)
    policy_root = getattr(task_runner, "root", None)
    if not isinstance(policy_root, Path):
        policy_root = None
    policy_cache = {}
    ctx = CURRENT.get()
    watch_only = bool(watch_only or (ctx is not None and getattr(ctx, "watch_only", False)))
    if not watch_only and policy_root is not None:
        policy_cache["sig"] = file_stat_signature(policy_root / "settings.json")
    refreshed_keys = set()
    beats_ok = 0
    beat_num = 0
    last_status_check_beat = 0
    consecutive_fail = 0
    start_time = time.time()
    tasks.check(chain)
    if _maybe_finish_completed(
        progress_monitor,
        task_runner,
        send_danmaku=send_danmaku,
        send_live_likes=send_live_likes,
        auto_revive=auto_revive,
        auto_intimacy=auto_intimacy,
        refreshed_keys=refreshed_keys,
    ):
        print("    ✅ 今日该直播间全部任务已完成，自动结束挂机以释放看播名额", file=sys.stderr)
        return _watch_completed_result(name, room_id, beats_ok, beat_num, start_time, progress_monitor)
    print(f"    ⏱  开始挂机直到下播（每 {interval}s 心跳一次）...", file=sys.stderr)
    while True:
        if _is_stopping():
            return {
                "name": name,
                "room": room_id,
                "success": beats_ok > 0,
                "beats_ok": beats_ok,
                "beats_total": beat_num,
                "minutes": int((time.time() - start_time) / 60),
                "stopped_reason": "stopped",
                "x25kn": True,
                "watch_progress": progress_monitor.result if progress_monitor else {},
            }
        hold = safety.status(sessdata)
        if safety.blocks_watch(hold):
            return {
                "name": name,
                "room": room_id,
                "success": False,
                "error": hold["reason"],
                "stopped_reason": "safety",
                "beats_ok": beats_ok,
                "beats_total": beat_num,
                "minutes": int((time.time() - start_time) / 60),
                "x25kn": True,
            }
        beat_num += 1
        result = chain.beat()
        if _is_stopping():
            return {
                "name": name,
                "room": room_id,
                "success": beats_ok > 0 or bool(result),
                "beats_ok": beats_ok + (1 if result else 0),
                "beats_total": beat_num,
                "minutes": int((time.time() - start_time) / 60),
                "stopped_reason": "stopped",
                "x25kn": True,
                "watch_progress": progress_monitor.result if progress_monitor else {},
            }
        if result:
            beats_ok += 1
            consecutive_fail = 0
            if progress_monitor:
                progress_monitor.heartbeat(chain.heartbeat_interval)
                if _maybe_finish_completed(
                    progress_monitor,
                    task_runner,
                    send_danmaku=send_danmaku,
                    send_live_likes=send_live_likes,
                    auto_revive=auto_revive,
                    auto_intimacy=auto_intimacy,
                    refreshed_keys=refreshed_keys,
                ):
                    print("    ✅ 今日该直播间全部任务已完成，自动结束挂机以释放看播名额", file=sys.stderr)
                    return _watch_completed_result(
                        name, room_id, beats_ok, beat_num, start_time, progress_monitor
                    )
        else:
            consecutive_fail += 1
        elapsed_min = int((time.time() - start_time) / 60)
        if beat_num % 5 == 0:
            print(
                f"    💓 心跳 {beat_num}(X25Kn)  已挂 {elapsed_min} 分钟  ok:{beats_ok}",
                file=sys.stderr,
            )
        should_check_status = (
            beat_num <= 2
            or not result
            or (beat_num - last_status_check_beat) >= 2
        )
        status = None
        if should_check_status:
            last_status_check_beat = beat_num
            status = _gateway._get_single_room_status(room_id, sessdata, bili_jct)
        if status and status.get("live_status") != 1:
            if progress_monitor:
                progress_monitor.check(force=True)
            elapsed_min = int((time.time() - start_time) / 60)
            end_clock = time.strftime("%H:%M")
            h, m = divmod(elapsed_min, 60)
            dur_str = f"{h}小时{m}分钟" if h else f"{m}分钟"
            _gateway._notify(
                f"📴 **{name}** 下播了\n直播时长：{start_clock} - {end_clock}（{dur_str}）"
            )
            print(f"    📴 检测到下播，共挂机 {elapsed_min} 分钟", file=sys.stderr)
            return {
                "name": name,
                "room": room_id,
                "success": beats_ok > 0,
                "beats_ok": beats_ok,
                "beats_total": beat_num,
                "minutes": elapsed_min,
                "stopped_reason": "offline",
                "x25kn": True,
                "watch_progress": progress_monitor.result if progress_monitor else {},
            }
        if consecutive_fail >= 10:
            elapsed_min = int((time.time() - start_time) / 60)
            print(f"    ❌ 连续 {consecutive_fail} 次心跳失败，退出", file=sys.stderr)
            return {
                "name": name,
                "room": room_id,
                "success": False,
                "error": "连续心跳失败",
                "beats_ok": beats_ok,
                "beats_total": beat_num,
                "minutes": elapsed_min,
                "stopped_reason": "error",
                "x25kn": True,
            }
        if result and progress_monitor:
            progress_monitor.maybe_recover(chain)
        if not watch_only and policy_root is not None:
            _sync_live_policy(task_runner, tasks, policy_root, policy_cache, policy_member)
            auto_revive = getattr(task_runner, "auto_revive", auto_revive)
            auto_intimacy = getattr(task_runner, "auto_intimacy", auto_intimacy)
            send_danmaku = bool(
                getattr(task_runner, "auto_revive", send_danmaku)
                or getattr(task_runner, "auto_intimacy", send_danmaku)
            )
            send_live_likes = bool(getattr(task_runner, "auto_like", send_live_likes))
        tasks.check(chain)
        if _maybe_finish_completed(
            progress_monitor,
            task_runner,
            send_danmaku=send_danmaku,
            send_live_likes=send_live_likes,
            auto_revive=auto_revive,
            auto_intimacy=auto_intimacy,
            refreshed_keys=refreshed_keys,
        ):
            print("    ✅ 今日该直播间全部任务已完成，自动结束挂机以释放看播名额", file=sys.stderr)
            return _watch_completed_result(name, room_id, beats_ok, beat_num, start_time, progress_monitor)


def _watch_duration(
    chain,
    task_runner,
    name,
    room_id,
    title,
    interval,
    duration_min,
    send_danmaku,
    send_live_likes,
    sessdata,
    bili_jct,
    _gateway,
    progress_monitor=None,
):
    started = time.monotonic()
    deadline = started + max(0, duration_min) * 60
    tasks = TaskSchedule(task_runner, room_id, _gateway,
                         enabled=send_danmaku or send_live_likes, likes=send_live_likes)
    tasks.check(chain, limit=deadline)
    print(
        f"    ⏱  开始挂机 {duration_min} 分钟（当前服务端间隔 {chain.heartbeat_interval}s）...",
        file=sys.stderr,
    )
    beats_ok = 0
    beats_total = 0
    for _ in range(max(0, int(duration_min * 60 // 5)) + 1):
        if safety.blocks_watch(safety.status(sessdata)):
            break
        now = time.monotonic()
        ready_at = max(now, chain.last_response_at + chain.heartbeat_interval)
        if ready_at > deadline or now >= deadline:
            break
        result = chain.beat()
        beats_total += 1
        if result:
            beats_ok += 1
            if progress_monitor:
                progress_monitor.heartbeat(chain.heartbeat_interval)
        elapsed_min = int((time.monotonic() - started) / 60)
        if beats_total % 5 == 0:
            print(f"    💓 心跳 {beats_total}(X25Kn)  已挂 {elapsed_min} 分钟", file=sys.stderr)
        if result and progress_monitor and time.monotonic() + chain.heartbeat_interval < deadline:
            progress_monitor.maybe_recover(chain)
        tasks.check(chain, limit=deadline)
    actual_minutes = int((time.monotonic() - started) / 60)
    hold = safety.status(sessdata)
    watch_blocked = safety.blocks_watch(hold)
    if progress_monitor and not watch_blocked:
        progress_monitor.check(force=True)
    return {
        "name": name,
        "room": room_id,
        "success": beats_ok > 0 and not watch_blocked,
        "beats_ok": beats_ok,
        "beats_total": beats_total,
        "minutes": actual_minutes,
        "x25kn": True,
        "watch_progress": progress_monitor.result if progress_monitor else {},
        **({"error": hold["reason"], "stopped_reason": "safety"} if watch_blocked else {}),
    }


class HeartbeatChain:

    def __init__(
        self,
        room_id,
        parent_area_id,
        area_id,
        up_id,
        buvid,
        uuid_str,
        sessdata,
        bili_jct,
        e_data,
        interval,
        gateway,
    ):
        self.room_id, self.parent_area_id, self.area_id, self.up_id = (
            room_id,
            parent_area_id,
            area_id,
            up_id,
        )
        self.buvid, self.uuid_str, self.sessdata, self.bili_jct = (
            buvid,
            uuid_str,
            sessdata,
            bili_jct,
        )
        self.gateway = gateway
        self.secret_key = e_data["secret_key"]
        self.secret_rule = e_data["secret_rule"]
        self.ets = e_data["timestamp"]
        self.heartbeat_interval = int(e_data.get("heartbeat_interval") or interval)
        if self.heartbeat_interval < 5 or self.heartbeat_interval > 300:
            self.heartbeat_interval = self.gateway.HEARTBEAT_INTERVAL
        self.protocol_seq = 0
        self.last_response_at = time.monotonic()
        self.day = self._current_day()
        print(f"    📡 X25Kn E 已通过，rule={self.secret_rule}", file=sys.stderr)

    def _current_day(self):
        try:
            day = self.gateway.task_day()
        except (OSError, ValueError, RuntimeError):
            return None
        return day if isinstance(day, str) else None

    def _crossed_day(self):
        """The server retires a day's E chain; sending X across midnight is rejected."""
        day = self._current_day()
        return bool(day and self.day and day != self.day)

    def restart(self) -> bool:
        """重新发送 E，更新密钥、时间戳和序号；保留登录和设备会话。"""
        restarted = self.gateway.x25kn_enter_room(
            self.room_id,
            self.parent_area_id,
            self.area_id,
            self.up_id,
            self.buvid,
            self.uuid_str,
            self.sessdata,
            self.bili_jct,
        )
        self.last_response_at = time.monotonic()
        if not restarted:
            return False
        secret_key, secret_rule, ets = (restarted["secret_key"], restarted["secret_rule"],
                                       restarted["timestamp"])
        heartbeat_interval = int(
            restarted.get("heartbeat_interval") or self.gateway.HEARTBEAT_INTERVAL
        )
        if heartbeat_interval < 5 or heartbeat_interval > 300:
            heartbeat_interval = self.gateway.HEARTBEAT_INTERVAL
        self.secret_key, self.secret_rule, self.ets = secret_key, secret_rule, ets
        self.heartbeat_interval = heartbeat_interval
        self.protocol_seq = 0
        self.day = self._current_day()
        print("    🔄 已重建 X25Kn 心跳链", file=sys.stderr)
        return True

    def beat(self):
        """按服务端时间窗口发一次 X，并递推下一轮协议状态。"""
        schedule = getattr(self, "task_schedule", None)
        if schedule is not None:
            schedule.wait(self)
        self.gateway._wait_for_heartbeat_window(self.last_response_at, self.heartbeat_interval)
        # Check after the wait so a sleep that ends past midnight still re-enters.
        if self._crossed_day():
            # Re-enter instead of spending the day's first beat on a rejection.
            if not self.restart():
                return None
            self.gateway._wait_for_heartbeat_window(self.last_response_at, self.heartbeat_interval)
        next_seq = self.protocol_seq + 1
        result = self.gateway.x25kn_heartbeat(
            self.room_id,
            self.parent_area_id,
            self.area_id,
            self.up_id,
            next_seq,
            self.buvid,
            self.uuid_str,
            self.ets,
            self.secret_key,
            self.secret_rule,
            self.heartbeat_interval,
            self.sessdata,
            self.bili_jct,
        )
        self.last_response_at = time.monotonic()
        if result:
            self.protocol_seq = next_seq
            self.secret_key = result.get("secret_key", self.secret_key)
            self.secret_rule = result.get("secret_rule", self.secret_rule)
            self.ets = result.get("timestamp", self.ets)
            next_interval = int(result.get("heartbeat_interval") or self.heartbeat_interval)
            if 5 <= next_interval <= 300:
                self.heartbeat_interval = next_interval
            self.gateway._log(
                {
                    "type": "x25kn_x_success",
                    "room_id": self.room_id,
                    "seq": self.protocol_seq,
                    "interval": self.heartbeat_interval,
                }
            )
        else:
            if not safety.blocks_watch(safety.status(self.sessdata)):
                self.restart()
        return result


def _beat_due_at(chain):
    return chain.last_response_at + chain.heartbeat_interval


def _task_deadline(chain, work_budget, limit=None):
    """Leave room to send the next heartbeat before the server expects it."""
    now = time.monotonic()
    budget = max(0.0, min(work_budget, _beat_due_at(chain) - HEARTBEAT_TASK_MARGIN - now))
    deadline = now + budget
    return deadline if limit is None else min(deadline, limit)


def _task_window_open(chain, minimum=HEARTBEAT_TASK_MARGIN):
    """Skip optional work when the beat that is already due cannot wait."""
    return _beat_due_at(chain) - time.monotonic() >= minimum


def _run_tasks(task_runner, room_id, _gateway, deadline=None, like_batches=None, likes_only=False):
    """Run one task check, optionally bounded and narrowed to a single kind."""
    _gateway._log({"type": "task_check_start", "room_id": room_id})
    try:
        options = {"deadline": deadline, "like_batches": like_batches}
        if likes_only:
            options["likes_only"] = True
        result = task_runner.check(**options)
        if not result["success"]:
            detail = safety.format_task_errors(result)
            if detail:
                print("    ⚠️  " + detail, file=sys.stderr)
        return result
    except Exception as exc:
        _gateway._log({"type": "task_check_error", "room_id": room_id, "error": type(exc).__name__})
    finally:
        _gateway._log({"type": "task_check_end", "room_id": room_id})


class TaskSchedule:
    """Continue verified like rounds without accelerating ordinary task checks."""

    def __init__(self, runner, room, gateway, *, enabled, likes):
        self.runner, self.room, self.gateway = runner, room, gateway
        self.enabled, self.likes = enabled, likes
        self.day = None
        self.next_check = self.next_like = 0
        self.last_like_check = 0
        self.continuing = False
        self.limit = None

    def wait(self, chain):
        """Use idle time for due tasks, leaving the server heartbeat margin intact."""
        if not (self.enabled and self.likes):
            return
        while self.enabled:
            if _is_stopping():
                return
            now = time.monotonic()
            end = _beat_due_at(chain) - HEARTBEAT_TASK_MARGIN - 1
            if self.limit is not None:
                end = min(end, self.limit)
            if now >= end or safety.status(chain.sessdata)["blocked"]:
                return
            due = self._like_due()
            if due >= end:
                return
            if now < due:
                # Re-read mode during long waits so an applied change takes effect.
                delay = min(5, due - now, end - now)
                stop = _stop_event()
                if stop is not None:
                    stop.wait(delay)
                else:
                    time.sleep(delay)
            else:
                self.check(chain, limit=self.limit)
                if not self.continuing:
                    return

    def _like_due(self):
        if self.continuing:
            return self.last_like_check + current_profile().like_recheck_seconds
        return self.next_like

    def check(self, chain, *, limit=None):
        self.limit = limit
        if isinstance(chain, HeartbeatChain):
            chain.task_schedule = self
        now = time.monotonic()
        if not self.enabled or (limit is not None and now >= limit) or not _task_window_open(chain):
            return
        day = self.gateway.task_day()
        regular = day != self.day or now >= self.next_check
        if not regular and (not self.likes or now < self._like_due()):
            return
        if regular:
            self.day = day
            self.next_check = now + self.gateway.DANMAKU_RECHECK_INTERVAL
        result = _run_tasks(
            self.runner, self.room, self.gateway,
            deadline=_task_deadline(chain, self.gateway.DANMAKU_WORK_BUDGET, limit),
            like_batches=1 if self.likes else None, likes_only=not regular,
        ) or {}
        like = result.get("like") or {}
        # Fast continuation only after confirmed credit, or a local time-window
        # deferral. Unconfirmed/rejected writes retain the normal read cadence.
        continuing = like.get("success") is True and like.get("done") is False
        deferred = ((like.get("deferred") is True and like.get("pending_current") is None)
                    or result.get("deferred") is True
                    or ((result.get("danmaku") or {}).get("deferred") is True and not like))
        self.continuing = continuing or deferred
        self.last_like_check = now
        delay = (current_profile().like_recheck_seconds if self.continuing
                 else self.gateway.DANMAKU_RECHECK_INTERVAL)
        self.next_like = now + delay
