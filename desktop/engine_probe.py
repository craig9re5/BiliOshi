"""Probe status application and live-room worker reconciliation mixin for Engine."""

import logging
import sys
import time

from bilioshi.growth import record_samples
from bilioshi.safety import blocks_watch
from desktop.health import number
from desktop.snapshot import is_room_daily_complete
from bilioshi.services.account_plan import effective_member_config


def _task_day():
    return sys.modules["desktop.engine"].task_day()


class _EngineProbeMixin:
    def _apply_probe_failure(self, result, now):
        """Record a failed or auth-rejected probe without losing member error visibility."""
        for request in self.manual_reconnects.values():
            if request["state"] == "checking":
                request.update(state="failed", message="重连检查失败，请检查网络后再试。")
        for retry in self.worker_retries.values():
            retry["until"] = max(retry["until"], time.monotonic() + 300)
        self.error = self.error or "检查进程未返回结果，请查看日志。"
        self.status_errors = {str(m["room"]): self.error for m in self.members}
        if result.get("auth_invalid"):
            logging.warning("Bilibili credentials were rejected; signing out")
            self.account = ""
            self.account_checked_at = 0
            self.stop_children("auth_invalid")
        self.next_check = now + 300

    def _record_probe_statuses(self, result, now):
        """Apply live statuses, fan medals, growth samples, and task counters from probe."""
        self.account = result.get("account", "")
        self.account_checked_at = now
        if self.account:
            self._probe_verified_for_daily = True
        observed = result.get("observed", now)
        received = {str(k): v for k, v in result["statuses"].items()}
        self.status_errors = {}
        failed_rooms = []
        for member in self.members:
            key = str(member["room"])
            if received.get(key, {}).get("live_status") in (0, 1, 2):
                self.status_times[key] = observed
                self.statuses[key] = received[key]
            else:
                self.status_errors[key] = "直播状态查询失败"
                failed_rooms.append(key)
        if failed_rooms:
            logging.warning("Probe missing live_status for rooms=%s", failed_rooms)
        if "medals" in result and isinstance(result["medals"], dict):
            self.medals = result["medals"]
            self.medals_at = number(result.get("medals_at") or self.probe_started or now)
            try:
                record_samples(
                    self.root,
                    self.account_id,
                    self.members,
                    self.medals,
                    self.medals_at,
                    now=now,
                )
            except Exception:
                logging.exception("Recording fan-medal growth failed")
        if "tasks" in result and isinstance(result["tasks"], dict):
            self.tasks.update(result["tasks"])
        self.task_errors = result.get("task_errors", {})
        return observed, received

    def _reconcile_live_member(self, member, status, observed):
        """Update manual reconnect / live transition / worker spawn state for one member."""
        room = member["room"]
        key = str(room)
        request = self.manual_reconnects.get(room, {})
        manual = request.get("state") == "checking"
        if manual and observed < request["requested_at"]:
            self.next_check = 0
            return
        valid_status = bool(status and status.get("live_status") in (0, 1, 2))
        if manual and not valid_status:
            request.update(state="failed", message="直播状态无法确认，请检查网络后重试。")
        live_status = status.get("live_status") if status else None
        if live_status == 1 and request and request.get("state") in ("offline", "done"):
            if time.time() >= request.get("cooldown_until", 0):
                self.manual_reconnects.pop(room, None)
                request = {}
            elif request.get("state") == "offline":
                request.update(state="done", message="", skip_actions=False)
        if live_status in (0, 2):
            if request:
                request.update(state="offline", message="房间已下播，无需重连。", skip_actions=False)
            self.worker_retries.pop(room, None)
        elif not valid_status:
            retry = self.worker_retries.get(room)
            if retry:
                retry["until"] = max(retry["until"], time.monotonic() + 300)
        if live_status == 1:
            if room not in self.known_live:
                self.known_live.add(room)
                logging.info("Room went live room=%s name=%s", room, member["name"])
                room_policy = effective_member_config(self.config, member)
                if room_policy.get("notify_on_live", True) and callable(self.notify_callback):
                    try:
                        self.notify_callback(member["name"], status.get("title", ""))
                    except Exception:
                        logging.exception("Desktop notification failed")
        elif live_status in (0, 2):
            if room in self.known_live:
                logging.info("Room went offline room=%s name=%s", room, member["name"])
            self.known_live.discard(room)
        room_policy = effective_member_config(self.config, member)
        if not room_policy.get("auto_watch", True):
            self.worker_retries.pop(room, None)
            if manual and request:
                request.update(state="failed", message="此房间或账号未开启看播，请先调整运行范围。")
            return
        if (
            self.suspended
            or self.paused
            or blocks_watch(self.safety)
            or live_status != 1
            or room in self.workers
            or time.monotonic() < self.worker_retries.get(room, {}).get("until", 0)
        ):
            return
        if is_room_daily_complete(
            room_policy,
            self.tasks.get(key),
            self._read_room_state(room),
            _task_day(),
            task_error=self.task_errors.get(key, ""),
        ):
            self.worker_retries.pop(room, None)
            if request and request.get("state") == "checking":
                request.update(
                    state="done",
                    message="今日全部任务已完成，无需重连。",
                    skip_actions=False,
                )
            return
        args = ["--worker", key]
        skip_actions = request.get("skip_actions", False)
        if skip_actions:
            args.append("--watch-only")
        try:
            proc = self.spawn(*args)
        except OSError:
            if request:
                request.update(state="failed", message="无法启动看播连接，请检查程序安装后重试。")
            self._schedule_worker_recovery(room, "start_failed", time.time(), minimum=60)
            logging.exception("Cannot start room worker room=%s", room)
            return
        self.workers[room] = proc
        logging.info(
            "Room worker started room=%s name=%s pid=%s watch_only=%s",
            room,
            member["name"],
            proc.pid,
            skip_actions,
        )
        self.worker_health[room] = {
            "pid": proc.pid,
            "started": time.monotonic(),
            "progress": time.monotonic(),
        }
        if skip_actions:
            request.update(state="starting", message="已启动新连接，等待成功心跳。")

    def _apply_probe(self, result, now):
        if self.suspended:
            return
        message = result.get("error") or result.get("warning", "")
        if message and message != self.error:
            logging.warning("Status check reported: %s", message)
        self.error = message
        if "statuses" not in result:
            self._apply_probe_failure(result, now)
            self._bump_rev()
            return
        observed, received = self._record_probe_statuses(result, now)
        for member in self.members:
            self._reconcile_live_member(member, received.get(str(member["room"])), observed)
        self._bump_rev()
