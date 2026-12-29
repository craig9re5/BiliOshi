"""Verify watch rewards independently of heartbeat acceptance and reaction tasks."""

import logging
import re
import sys
import time
from .. import safety
from ..operating_mode import current_profile
from ..redaction import redact

CHECK_INTERVAL = 10 * 60
OFFLINE_TASK_TTL = 30 * 60
MIN_STALL_SECONDS = 30 * 60
MAX_REWARD_RECONNECTS = 2
# Allow delayed room credit while other rooms on the account still progress.
ACCOUNT_STALL_SECONDS = 60 * 60
ROTATION_GRACE_SECONDS = 30 * 60


def level_progress(club):
    """Never turn an absent level counter into a confirmed zero at a new level."""
    current, target = club.get("intimacy"), club.get("next_intimacy")
    if type(current) is not int or type(target) is not int or current < 0 or target <= 0:
        return {"intimacy": 0, "next_intimacy": 0}
    return {"intimacy": current, "next_intimacy": target}


def has_no_fans_medal(club):
    """Return True when GetActivatedMedalInfo confirms no fan medal/tasks exist."""
    if not isinstance(club, dict) or not club:
        return False
    tasks = club.get("task_info") if "task_info" in club else club.get("tasks")
    if tasks not in (None, []):
        return False
    return (
        "next_intimacy" in club
        and club.get("next_intimacy") == 0
        and not club.get("intimacy")
        and not club.get("is_lighted")
    )


def _task_items(club):
    if not isinstance(club, dict):
        return []
    tasks = club.get("task_info")
    if isinstance(tasks, list):
        return tasks
    tasks = club.get("tasks")
    return tasks if isinstance(tasks, list) else []


def _parse_counter_task(club, jump_type):
    tasks = _task_items(club)
    task = next((t for t in tasks if isinstance(t, dict) and t.get("jump_type") == jump_type), None)
    if not task:
        return None
    subtitle = task.get("sub_title")
    match = re.search(r"(\d+)\s*/\s*(\d+)", subtitle) if isinstance(subtitle, str) else None
    if not match:
        return {"task": task, "current": None, "limit": None, "done": True} if task.get("is_done") else None
    current, limit = map(int, match.groups())
    if limit < 1 or current > limit:
        return None
    return {
        "task": task,
        "current": current,
        "limit": limit,
        "done": bool(task.get("is_done")) or current >= limit,
    }


def parse_watch_task(club):
    parsed = _parse_counter_task(club, "watchLive")
    if not parsed:
        return None
    if parsed["current"] is None:
        return {"done": True}
    title = parsed["task"].get("title")
    minutes = re.search(r"(\d+)\s*分钟", title) if isinstance(title, str) else None
    round_minutes = int(minutes[1]) if minutes else 15
    if not 1 <= round_minutes <= 120:
        round_minutes = 15
    return {
        "current": parsed["current"],
        "limit": parsed["limit"],
        "done": parsed["done"],
        "threshold": max(MIN_STALL_SECONDS, 2 * round_minutes * 60),
    }


def parse_danmaku_task(club):
    parsed = _parse_counter_task(club, "sendDanmu")
    if not parsed:
        return None
    return {key: parsed[key] for key in ("current", "limit", "done")}


def parse_like_task(club):
    parsed = _parse_counter_task(club, "like")
    if not parsed:
        return None
    return {key: parsed[key] for key in ("current", "limit", "done")}


def room_daily_complete(club, *, auto_revive=True, auto_intimacy=True, auto_like=False):
    """Return True only when watchLive and every enabled reaction task are verified done."""
    if not isinstance(club, dict):
        return False
    watch = parse_watch_task(club)
    if not watch or not watch.get("done"):
        return False
    if auto_revive or auto_intimacy:
        if "is_lighted" not in club or not bool(club.get("is_lighted")):
            return False
        if auto_intimacy:
            danmaku = parse_danmaku_task(club)
            if not danmaku or not danmaku.get("done"):
                return False
    if auto_like:
        like = parse_like_task(club)
        if not like or not like.get("done"):
            return False
    return True


class ProgressTracker:
    """A fresh baseline, elapsed time and accepted heartbeats are all required."""

    def __init__(self):
        self.day = None
        self.baseline = None
        self.baseline_at = None
        self.accepted_at = 0
        self.last_valid = None
        self.valid = None

    def observe(self, club, day, now, accepted_seconds, account=None):
        if day != self.day:
            self.__init__()
            self.day = day
            self.baseline_at = now
            self.accepted_at = accepted_seconds
        progress = parse_watch_task(club)
        if progress is None:
            if self.valid is None and has_no_fans_medal(club):
                return {"status": "no_medal", "warning": "", "progress": None}
            age = max(0, now - (self.last_valid if self.last_valid is not None else self.baseline_at))
            warning = ("长时间无法核验看播任务，心跳成功不能证明亲密度到账，请点击立即检查或在 B 站核对。"
                       if age >= MIN_STALL_SECONDS else "")
            return {"status": "unavailable", "warning": warning, "progress": self.valid,
                    "unchanged_minutes": int(age / 60)}
        self.last_valid = now
        self.valid = progress
        if progress["done"]:
            return {"status": "complete", "warning": "", "progress": progress}
        if club.get("reach_free_intimacy_limit"):
            self.baseline = None
            self.baseline_at = now
            self.accepted_at = accepted_seconds
            return {"status": "limited", "warning": "储蓄亲密度已达上限，看播可能无法继续获得亲密度，请在 B 站核对。",
                    "progress": progress}
        key = (progress["current"], progress["limit"])
        # A rollback, target change or delayed credit establishes a new baseline.
        if self.baseline != key:
            self.baseline, self.baseline_at, self.accepted_at = key, now, accepted_seconds
        unchanged = max(0, now - self.baseline_at)
        accepted = max(0, accepted_seconds - self.accepted_at)
        # With an account view, a single room staying flat only matters once the
        # whole account has gone quiet too. Without one, keep the local baseline.
        since = (account or {}).get("seconds_since_credit")
        account_quiet = account is None or since is None or since >= ACCOUNT_STALL_SECONDS
        # Sleep and long request gaps advance the clock without accepting beats.
        # A quiet account only extends the observation window, never replaces it.
        stalled = (unchanged >= progress["threshold"] * (2 if account is not None else 1)
                   and accepted >= progress["threshold"] and account_quiet)
        warning = (f"看播进度约 {int(unchanged / 60)} 分钟未增长（{progress['current']}/{progress['limit']}）。"
                   "已收到心跳，奖励仍待确认，请在 B 站核对。" if stalled else "")
        return {"status": "stalled" if stalled else "tracking", "warning": warning,
                "progress": progress, "unchanged_minutes": int(unchanged / 60),
                "accepted_minutes": int(accepted / 60)}


class WatchProgressMonitor:
    def __init__(self, room, uid, name, sessdata, bili_jct, gateway, clock=None):
        self.room, self.uid, self.name = room, uid, name
        self.credentials = (sessdata, bili_jct)
        self.gateway = gateway
        self.clock = clock
        self.tracker = ProgressTracker()
        self.next_check = 0
        self.check_interval = current_profile().watch_check_seconds
        self.accepted_seconds = 0
        self.warning_kind = ""
        self.warning_episode = None
        self.warning_since = None
        self.result = {}
        self.verified = {}
        self.reconnects = 0
        self.recovery_episodes = {}
        self.next_recovery_check = 0

    def heartbeat(self, interval):
        self.accepted_seconds += interval
        self.check()

    def check(self, force=False):
        now = time.monotonic()
        if (not force and self.result.get("status") == "complete"
                and self.result.get("day") == self.gateway.task_day()):
            return
        interval = current_profile().watch_check_seconds
        self.next_check += interval - self.check_interval
        self.check_interval = interval
        if not force and now < self.next_check:
            return
        self.next_check = now + interval
        try:
            club = self.gateway.get_fans_club_task_info(self.room, self.uid, *self.credentials)
        except (OSError, ValueError, RuntimeError) as exc:
            logging.warning("Watch progress query failed room=%s err=%s", self.room, redact(str(exc)), exc_info=True)
            self.gateway._log({"type": "watch_progress_query_error", "room_id": self.room,
                               "error": type(exc).__name__, "detail": redact(str(exc))[:180]})
            club = {}
        progress = parse_watch_task(club)
        account = None
        if self.clock is not None and progress is not None and not progress.get("done"):
            try:
                account = self.clock.observe(self.room, self.gateway.task_day(), progress["current"])
            except (OSError, ValueError, RuntimeError, TimeoutError) as exc:
                logging.warning("Watch credit clock failed room=%s err=%s", self.room, redact(str(exc)), exc_info=True)
                self.gateway._log({"type": "watch_credit_clock_error", "room_id": self.room,
                                   "error": type(exc).__name__, "detail": redact(str(exc))[:180]})
        self.result = self.tracker.observe(club, self.gateway.task_day(), now,
                                           self.accepted_seconds, account)
        self.result.update(day=self.tracker.day, checked_at=time.time())
        if account is not None:
            self.result["account"] = account
            since = account.get("seconds_since_credit")
            other = account.get("last_credit_room")
            self.result["rotation"] = bool(
                other and str(other) != str(self.room) and account.get("pass_overs", 0) > 0
                and since is not None and 0 <= since < ACCOUNT_STALL_SECONDS
                and since <= now - self.tracker.baseline_at
            )
        if self.verified.get("day") != self.tracker.day:
            self.verified = {}
        if progress is not None:
            # Only a validated read can supply fresh task rows to the desktop.
            verified = {
                "day": self.tracker.day,
                "verified_at": time.time(),
                "has_medal": True,
                "tasks": [
                    {key: task.get(key) for key in ("jump_type", "title", "sub_title", "is_done")}
                    for task in club.get("task_info", [])
                    if isinstance(task, dict)
                ],
                **level_progress(club),
                "is_lighted": bool(club.get("is_lighted", False)),
                "reach_free_intimacy_limit": bool(club.get("reach_free_intimacy_limit", False)),
            }
            free_intimacy = club.get("free_intimacy")
            if isinstance(free_intimacy, int) and not isinstance(free_intimacy, bool):
                verified["free_intimacy"] = free_intimacy
            self.verified = verified
        elif has_no_fans_medal(club) and not self.verified.get("has_medal"):
            self.verified = {
                "day": self.tracker.day,
                "verified_at": time.time(),
                "has_medal": False,
                "tasks": [],
                "intimacy": 0,
                "next_intimacy": 0,
                "is_lighted": False,
                "reach_free_intimacy_limit": False,
            }
        self.result.update(self.verified)
        self._publish()

    def _episode(self):
        progress = self.result.get("progress") or {}
        return (self.result.get("day"), progress.get("current"), progress.get("limit"))

    def maybe_recover(self, chain):
        """One E per stalled progress value; never restart on an unverified read."""
        now = time.monotonic()
        if (self.result.get("status") != "stalled" or now < self.next_recovery_check
                or self._episode() in self.recovery_episodes
                or self.reconnects >= MAX_REWARD_RECONNECTS
                or safety.blocks_watch(safety.status(self.credentials[0]))):
            return
        account = self.result.get("account") or {}
        since = account.get("seconds_since_credit")
        if since is not None and since < ROTATION_GRACE_SECONDS:
            # The account is still earning elsewhere, so the connection is fine;
            # only take back a settlement turn once this room has been passed over.
            passes = account.get("pass_overs")
            if not isinstance(passes, int) or passes < 2:
                return
        self.next_recovery_check = now + CHECK_INTERVAL
        # Delayed credit may have arrived since the last scheduled observation.
        self.check(force=True)
        if self.result.get("status") != "stalled":
            return
        if self._episode() in self.recovery_episodes:
            return
        try:
            live = self.gateway._get_single_room_status(self.room, *self.credentials)
        except (OSError, ValueError, RuntimeError) as exc:
            logging.warning("Watch reward live status query failed room=%s err=%s", self.room, redact(str(exc)), exc_info=True)
            self.gateway._log({"type": "watch_reward_live_query_error", "room_id": self.room,
                               "error": type(exc).__name__, "detail": redact(str(exc))[:180]})
            return
        if (not live or live.get("live_status") != 1
                or safety.blocks_watch(safety.status(self.credentials[0]))):
            return
        self.reconnects += 1
        episode = self._episode()
        recovery = {"status": "failed", "attempt": self.reconnects,
                    "attempted_at": time.time(), "started": time.monotonic(),
                    "accepted_at": self.accepted_seconds}
        # Record before IO so even a failed restart consumes this episode's budget.
        self.recovery_episodes[episode] = recovery
        try:
            if chain.restart():
                recovery["status"] = "reconnected"
        except (OSError, ValueError, RuntimeError, KeyError, TypeError) as exc:
            logging.warning("Watch reward reconnect failed room=%s err=%s", self.room, redact(str(exc)), exc_info=True)
            self.gateway._log({"type": "watch_reward_reconnect_error", "room_id": self.room,
                               "error": type(exc).__name__, "detail": redact(str(exc))[:180]})
        self.gateway._log({"type": "watch_reward_reconnect", "room_id": self.room,
                           "attempt": self.reconnects, "success": recovery["status"] == "reconnected"})
        self._publish()

    def _publish(self):
        recovery = self.recovery_episodes.get(self._episode())
        if recovery and self.result["status"] == "stalled":
            elapsed = max(0, time.monotonic() - recovery["started"])
            if (recovery["status"] == "reconnected" and elapsed >= MIN_STALL_SECONDS
                    and self.accepted_seconds - recovery["accepted_at"] >= MIN_STALL_SECONDS):
                recovery["status"] = "pending_rewards"
            message = {
                "reconnected": "已自动重建该房间心跳，正在等待服务端结算；同一次停滞不再重连。",
                "failed": "自动重建心跳未成功，同一次停滞不再重试，请检查网络或在 B 站核对。",
                "pending_rewards": "重建心跳后又观察至少 30 分钟，仍未确认看播增长；请在 B 站核对，不继续重连。",
            }[recovery["status"]]
            progress = self.result["progress"]
            self.result["warning"] = f"看播进度 {progress['current']}/{progress['limit']}：{message}"
        elif self.result["status"] == "stalled" and self.reconnects >= MAX_REWARD_RECONNECTS:
            self.result["warning"] += " 本轮收益恢复重连次数已达上限，请手动核对。"
        self.result["recovery"] = {"attempts": self.reconnects, "max_attempts": MAX_REWARD_RECONNECTS,
                                   "status": recovery["status"] if recovery else "none",
                                   "attempted_at": recovery["attempted_at"] if recovery else None}
        kind = self.result["status"] if self.result["warning"] else ""
        if kind == "stalled" and recovery and recovery["status"] in {"failed", "pending_rewards"}:
            kind += ":" + recovery["status"]
        if kind and kind != self.warning_kind:
            self.warning_since = time.time()
            self.warning_episode = self._episode()
        elif not kind and self.result["status"] != "unavailable":
            self.warning_since = None
        self.result["warning_since"] = self.warning_since
        event = {"type": "watch_progress", "room_id": self.room, **self.result}
        self.gateway._log(event)
        if kind and kind != self.warning_kind:
            print("    ⚠️  " + self.result["warning"], file=sys.stderr)
            self.gateway._log({**event, "type": "watch_progress_warning"})
            self.gateway._notify(f"⚠️ **{self.name}**：{self.result['warning']}")
        elif self.warning_kind and not kind and self.result["status"] != "unavailable":
            old_day, old_value, old_limit = self.warning_episode or (None, None, None)
            day, value, limit = self._episode()
            advanced = (day == old_day and limit == old_limit and old_value is not None
                        and value is not None and value > old_value)
            self.gateway._log({**event, "type": "watch_progress_recovered", "advanced": advanced})
            self.warning_episode = None
        # Short read failures must not re-arm notifications for the same stall.
        if kind or self.result["status"] != "unavailable":
            self.warning_kind = kind
