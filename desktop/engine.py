from desktop.daily_scheduler import (
    DAILY_MAX_SHARE_AUTO_ATTEMPTS,
    DAILY_MAX_TRANSIENT_RETRIES,
    DAILY_SETTLE_DELAY_SECONDS,
    DAILY_TRANSIENT_BACKOFFS,
    DailyScheduleState,
    _daily_share_cooldown_until,
    _share_task_limited,
    call_run_daily,
    daily_coin_target,
    daily_needs_run,
    daily_settings_expanded,
    daily_window_timestamp,
    is_safety_probe_due,
    next_daily_action,
)
from desktop.inproc_worker import spawn_inproc
from desktop.health import check_progress, heartbeat_timeout, number, recovery_delay
from desktop.snapshot import (
    current_watch_warning_signature,
    is_room_daily_complete,
    project_snapshot,
)
from bilioshi.application import AppContext
from datetime import datetime, timedelta, timezone
import logging
import hashlib
import inspect
import json
import os
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from desktop.storage import load_config, read_json, write_json, read_status
from desktop.windows import Job
from bilioshi import runtime as _runtime
from bilioshi import safety as _safety
from bilioshi.runtime import file_stat_signature, update_json, append_event, task_day
from bilioshi.safety import blocks_watch, format_task_errors
from bilioshi.growth import record_samples
from bilioshi.operating_mode import profile_for
try:
    from bilioshi.notifications.service import DailyNotifications
except ImportError:
    DailyNotifications = None

# The GUI reads Engine.snapshot() directly; status.json only serves other processes,
# and read_status accepts 15 seconds of age. Publishing every tick was pure disk churn.
STATUS_PUBLISH_SECONDS = 5.0
_DEFAULT_LOAD_CONFIG = load_config
_DEFAULT_READ_JSON = read_json


def _use_inproc_workers():
    flag = os.environ.get("BILIOSHI_INPROC_WORKERS")
    if flag is not None and flag.strip() != "":
        return flag.strip().lower() not in ("0", "false", "no", "off")
    return bool(getattr(sys, "frozen", False))


def command(*args):
    if getattr(sys, "frozen", False):
        return [sys.executable, *args]
    return [sys.executable, str(Path(__file__).resolve().parents[1] / "tray_app.py"), *args]


class Engine:

    def __init__(self, root, *, job=None, account_id=""):
        self.root = root
        self.account_id = str(account_id or "")
        self.application = AppContext(root)
        from bilioshi.notifications import AVAILABLE
        self.notifications = DailyNotifications(root) if AVAILABLE and DailyNotifications else None
        self.lock = threading.RLock()
        self._safety_lock = threading.Lock()
        self._safety_probe_running = False
        self.stopping = threading.Event()
        self._wake = threading.Event()
        self._rev = 0
        self.change_callback = None
        self.job = job if job is not None else Job()
        self.suspended = False
        self.generation = 0
        self.probe_generation = 0
        self.force_probe = False
        self._started = False
        self._notifications_started = False
        self.workers = {}
        self.worker_health = {}
        self.worker_retries = {}
        self.manual_reconnects = {}
        self.started_at = time.time()
        self.last_tick = 0
        self.resumed_from_sleep_at = 0
        self.last_status_publish = 0
        self.last_health_publish = 0
        self.publish_error = ""
        self.state_errors = {}
        self.probe = None
        self.probe_path = None
        self.probe_started = 0
        self.next_check = 0
        self.last_check = 0
        self.manual_check_at = 0
        self.error = ""
        self.account = ""
        self.account_checked_at = 0
        self.safety = {"blocked": False}
        self.room_blocks = {}
        self.statuses = {}
        self.status_times = {}
        self.status_errors = {}
        self.task_errors = {}
        status = read_status(root)
        self.medals = status.get("medals", {})
        self.tasks = status.get("tasks", {})
        self.daily_lock = threading.Lock()
        self.daily_running = False
        self.daily_thread = None
        self.daily = {}
        self.profile = {}
        self._daily_state = DailyScheduleState()
        self._daily_stagger_index = 0
        self._daily_not_before = 0.0
        self._probe_verified_for_daily = False
        self._load_daily_cache()
        self.known_live = set()
        self.notify_callback = None
        self._config_files_sig = None
        self._cred_cache_key = None
        self._cred_sig_value = ""
        self._room_state_cache = {}
        self._last_task_day = task_day()
        try:
            self.config, self.members = load_config(root)
            if load_config is _DEFAULT_LOAD_CONFIG:
                self._config_files_sig = self._config_signature()
        except ValueError as exc:
            self.config, self.members = ({"check_minutes": 30}, [])
            self.error = f"配置错误：{exc}"
        self.paused = bool(self.config.get("paused", False))
        self.credentials_signature = self._credentials_signature()
        if (
            not self.account
            and self.credentials_signature
            and not self._live_monitoring_enabled()
            and isinstance(self.daily, dict)
            and self.daily.get("ok")
            and self.daily.get("day") == task_day()
        ):
            name = (self.daily.get("user") or {}).get("name", "")
            if name:
                self.account = name
                self.account_checked_at = number(self.daily.get("updated"), time.time())
        self.thread = threading.Thread(target=self.run, name="monitor", daemon=True)

    def _live_watch_enabled(self):
        return bool(self.config.get("auto_watch", True))

    def _live_monitoring_enabled(self):
        return self._live_watch_enabled() or bool(self.config.get("notify_on_live", True))

    def start(self):
        if self._started:
            return
        self._started = True
        logging.info(
            "Engine starting account=%s members=%s paused=%s check_minutes=%s",
            self.account_id,
            len(self.members),
            self.paused,
            self.config.get("check_minutes"),
        )
        if not self.suspended:
            self._start_notifications()
        self.thread.start()

    def _start_notifications(self):
        if self.notifications is not None and not self._notifications_started:
            self.notifications.start()
            self._notifications_started = True

    def _stop_notifications(self):
        if self.notifications is not None and self._notifications_started:
            self.notifications.stop()
            self._notifications_started = False

    def confirm_account(self, name):
        """A freshly validated QR login is authoritative until the next probe."""
        with self.lock:
            self.account = str(name or "")
            self.account_checked_at = time.time()
            logging.info("Account confirmed via QR login user=%s", self.account)

    def _config_signature(self):
        return (
            file_stat_signature(self.root / "settings.json"),
            file_stat_signature(self.root / "members.json"),
        )

    def _credentials_signature(self):
        path = self.root / "credentials.json"
        if read_json is _DEFAULT_READ_JSON:
            sig = file_stat_signature(path)
            if sig is None:
                self._cred_cache_key = None
                self._cred_sig_value = ""
                return ""
            key = (sig, id(_runtime.unseal))
            if self._cred_cache_key == key:
                return self._cred_sig_value
        elif not path.exists():
            return ""
        try:
            value = json.dumps(read_json(path, {}), sort_keys=True).encode("utf-8")
        except (RuntimeError, ValueError):
            value = path.read_bytes()
        digest = hashlib.sha256(value).hexdigest()
        if read_json is _DEFAULT_READ_JSON:
            new_sig = file_stat_signature(path)
            self._cred_cache_key = (new_sig, id(_runtime.unseal)) if new_sig is not None else None
            self._cred_sig_value = digest
        return digest

    def reload_settings(self):
        """Apply settings before another worker can continue with an old policy."""
        with self.lock:
            files_sig = self._config_signature() if load_config is _DEFAULT_LOAD_CONFIG else None
            config_cached = files_sig is not None and files_sig == self._config_files_sig
            try:
                if config_cached:
                    config, members = self.config, self.members
                else:
                    config, members = load_config(self.root)
                    if load_config is _DEFAULT_LOAD_CONFIG:
                        self._config_files_sig = self._config_signature()
                signature = self._credentials_signature()
            except (OSError, ValueError):
                self._config_files_sig = None
                self.stop_children("invalid_config")
                raise
            policy_changed = any(
                (
                    config.get(k) != self.config.get(k)
                    for k in ("auto_watch", "auto_revive", "auto_danmaku_intimacy", "auto_like")
                )
            )
            hard_policy_changed = (
                config.get("auto_watch") != self.config.get("auto_watch")
                or any(
                    bool(self.config.get(k)) and not bool(config.get(k))
                    for k in ("auto_revive", "auto_danmaku_intimacy", "auto_like")
                )
            )
            credentials_changed = signature != self.credentials_signature
            changed = config != self.config or members != self.members or credentials_changed
            if hard_policy_changed or credentials_changed:
                self.stop_children("settings_changed")
                self.manual_reconnects.clear()
            if credentials_changed:
                self.account = ""
                self.account_checked_at = 0
                from desktop.avatars import clear_account_profile

                clear_account_profile(self.root)
                self.medals, self.tasks, self.statuses = ({}, {}, {})
                self.status_times, self.status_errors, self.task_errors = ({}, {}, {})
                self.daily = {}
                self.profile = {}
                self._daily_state.reset()
                self._probe_verified_for_daily = False
            elif daily_settings_expanded(self.config, config):
                self._daily_state.reset()
            keep = {m["room"] for m in members}
            self.manual_reconnects = {room: request for room, request in self.manual_reconnects.items() if room in keep}
            self.worker_retries = {room: retry for room, retry in self.worker_retries.items() if room in keep}
            for room in list(self.workers):
                if room not in keep:
                    proc = self.workers.pop(room)
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait(timeout=5)
                    self._record_interruption(room, "member_removed")
            self.config, self.members = (config, members)
            self.credentials_signature = signature
            if not self._live_watch_enabled() and self.workers:
                self.stop_children("watch_disabled")
            if not self._live_monitoring_enabled():
                self.known_live.clear()
            paused = bool(config.get("paused", False))
            if paused and (not self.paused):
                self.stop_children("paused")
            self.paused = paused
            if changed and self._live_monitoring_enabled():
                self.next_check = 0
                self.wake()
            if changed:
                self._bump_rev()
            if policy_changed and not self._live_watch_enabled():
                try:
                    self.persist()
                except OSError:
                    logging.warning("Cannot persist settings update for %s", self.account_id or "root")
            return changed

    def wake(self):
        self._wake.set()

    def _bump_rev(self, *, notify=True):
        self._rev += 1
        if notify and callable(self.change_callback):
            try:
                self.change_callback()
            except Exception:
                logging.exception("Engine change callback failed")

    def spawn(self, *args):
        if _use_inproc_workers():
            handle = spawn_inproc(self.root, args, on_done=self.wake)
            if handle is not None:
                return handle
        env = {
            **os.environ,
            "BILIOSHI_APP_DATA": str(self.root),
            "PYTHONIOENCODING": "utf-8",
            "PYINSTALLER_RESET_ENVIRONMENT": "1",
        }
        proc = subprocess.Popen(
            command(*args),
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            env=env,
            cwd=str(Path(sys.executable).parent),
        )
        self.job.add(proc)
        return proc

    def stop_children(self, reason="stopped"):
        rooms = list(self.workers)
        if rooms:
            logging.info("Stopping room workers rooms=%s reason=%s", rooms, reason)
        processes = list(self.workers.values()) + ([self.probe] if self.probe else [])
        for proc in processes:
            if proc.poll() is None:
                proc.terminate()
        if processes:
            deadline = time.monotonic() + 5.0
            pending = []
            for proc in processes:
                if proc.poll() is not None:
                    continue
                remaining = max(0.0, deadline - time.monotonic())
                try:
                    proc.wait(timeout=remaining)
                except subprocess.TimeoutExpired:
                    pending.append(proc)
            if pending:
                for proc in pending:
                    if proc.poll() is None:
                        proc.kill()
                kill_deadline = time.monotonic() + 2.0
                for proc in pending:
                    if proc.poll() is not None:
                        continue
                    remaining = max(0.0, kill_deadline - time.monotonic())
                    try:
                        proc.wait(timeout=remaining)
                    except subprocess.TimeoutExpired:
                        pass
        for room in rooms:
            try:
                self._record_interruption(room, reason)
            except (OSError, ValueError, TimeoutError):
                logging.exception("Cannot record worker interruption")
        self.workers.clear()
        self.worker_health.clear()
        if self.probe_path is not None:
            try:
                self.probe_path.unlink(missing_ok=True)
            except OSError:
                pass
            self.probe_path = None
        self.probe = None
        if rooms or processes:
            self._bump_rev()

    def _record_interruption(self, room, reason, expected_pid=None):
        try:
            state = read_json(self.root / "state" / f"{room}.json", {})
        except (OSError, ValueError):
            logging.warning("Cannot read interrupted room state room=%s", room)
            return
        if not isinstance(state, dict) or (expected_pid is not None and state.get("pid") != expected_pid):
            return
        session_id = state.get("session_id")
        if session_id and (not state.get("result")):
            append_event(
                self.root / "logs" / "activity.jsonl",
                {
                    "type": "watch_interrupted",
                    "session_id": session_id,
                    "account_key": state.get("account_key"),
                    "room": room,
                    "member": state.get("name", str(room)),
                    "stopped_reason": reason,
                    "minutes": max(0, int((time.time() - number(state.get("started"), time.time())) / 60)),
                    "beats_ok": state.get("beats", 0),
                    "success": False,
                },
            )

    def set_paused(self, paused):
        with self.lock:
            update_json(
                self.root / "settings.json",
                lambda settings: {**settings, "paused": bool(paused)},
                {},
            )
            self.paused = bool(paused)
            logging.info("Monitoring %s", "paused" if paused else "resumed")
            if paused:
                self.stop_children("paused")
                self.error = ""
            else:
                self.next_check = 0
                self.wake()
            self.persist()
            self._bump_rev()

    def check_now(self):
        with self.lock:
            self.next_check = 0
            self.force_probe = True
            self.manual_check_at = time.time()
            self._bump_rev()
            self.wake()

    def stagger_initial_check(self, delay_seconds):
        with self.lock:
            if delay_seconds and delay_seconds > 0:
                self.next_check = max(self.next_check, time.time() + float(delay_seconds))

    def stagger_daily_run(self, stagger_index, startup_delay=0.0):
        with self.lock:
            self._daily_stagger_index = max(0, int(stagger_index or 0))
            if startup_delay and startup_delay > 0:
                self._daily_not_before = max(
                    self._daily_not_before, time.time() + float(startup_delay)
                )

    def suspend(self, reason="account_suspended"):
        """Stop this account's IO but keep its Engine, thread and Job alive."""
        with self.lock:
            if self.suspended:
                return
            self.suspended = True
            self.generation += 1
            self.force_probe = False
            self._stop_notifications()
            self.stop_children(reason)
            try:
                self._write_last_snapshot()
            except (OSError, ValueError):
                logging.exception("Cannot write last account snapshot")
            try:
                self.persist()
            except (OSError, ValueError):
                logging.exception("Cannot persist suspended account status")
            logging.info("Engine suspended account=%s reason=%s", self.account_id, reason)

    def activate(self):
        """Resume a suspended Engine without rebuilding it or reading a QR code."""
        with self.lock:
            if not self.suspended:
                self.next_check = 0
                self.force_probe = True
                return
            self.suspended = False
            self.generation += 1
            self.next_check = 0
            self.force_probe = True
            try:
                self.reload_settings()
            except (OSError, ValueError):
                self.suspended = True
                raise
            self._start_notifications()
            self.persist()
            self._bump_rev()
            self.wake()
            logging.info("Engine activated account=%s", self.account_id)

    def _status_snapshot(self):
        """A suspended account keeps a stale snapshot instead of looking live."""
        snapshot = self.snapshot()
        if self.suspended:
            snapshot.update({
                "account_id": self.account_id,
                "active": False,
                "running": False,
                "stale": True,
                "suspended": True,
            })
        return snapshot

    def _write_last_snapshot(self):
        write_json(self.root / "state" / "last-snapshot.json", self._status_snapshot())

    def reconnect_room(self, room):
        """Replace only the selected worker, after a fresh live-status probe."""
        with self.lock:
            if self.suspended:
                return False, "账号当前未运行，请先切换到此账号。"
            if not any(member["room"] == room for member in self.members):
                return False, "该直播间已不在关注列表中。"
            self.safety = self.application.safety_status()
            if blocks_watch(self.safety):
                return False, "账号保护暂停中，请先处理账号异常。"
            if self.paused:
                return False, "挂机已暂停，请先点击恢复挂机。"
            if not self._live_watch_enabled():
                return False, "已关闭此账号的直播自动挂机，请先在设置中开启后再重连。"
            previous = self.manual_reconnects.get(room, {})
            now = time.time()
            if previous.get("cooldown_until", 0) > now:
                return False, "重连请求已提交，请稍后再试。"
            proc = self.workers.get(room)
            if not proc and is_room_daily_complete(
                self.config,
                self.tasks.get(str(room)),
                self._read_room_state(room),
                task_day(),
                task_error=self.task_errors.get(str(room), ""),
            ):
                return False, "今日看播与已启用互动任务均已完成，无需重连挂机。"
            if proc:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait(timeout=5)
                self._record_interruption(room, "manual_reconnect", expected_pid=proc.pid)
                self.workers.pop(room, None)
                self.worker_health.pop(room, None)
            self.worker_retries.pop(room, None)
            self.manual_reconnects[room] = {"state": "checking", "requested_at": now,
                                           "cooldown_until": now + 60, "skip_actions": True}
            self.next_check = 0
            self.force_probe = True
            self.wake()
            append_event(self.root / "logs/activity.jsonl", {"type": "manual_reconnect", "room": room})
            self.persist()
            self._bump_rev()
            return True, "已请求重连，正在确认直播状态；只恢复看播连接。"

    def resume_safety(self, confirmed=False):
        with self._safety_lock:
            ok, message = self.application.resume_safety(confirmed)
            hold = self.application.safety_status()
        with self.lock:
            self.safety = hold
            if ok:
                self._was_safety_blocked = False
                self.error = ""
                self.next_check = 0
                self._clear_safety_task_results()
                self.wake()
            self.persist()
            self._bump_rev()
            return ok, message

    def check_safety(self, *, auto_resume=False):
        with self._safety_lock:
            result = self.application.probe_safety(auto=False, auto_resume=auto_resume)
            hold = result.get("hold") or self.application.safety_status()
            room_blocks = self.application.room_safety_blocks()
        with self.lock:
            self.safety = hold
            self.room_blocks = room_blocks
            if not self.safety.get("blocked"):
                self._was_safety_blocked = False
                self.error = ""
                self.next_check = 0
                self._clear_safety_task_results()
                self.wake()
            self.persist()
            self._bump_rev()
            return result

    def _update_room_task_result(self, room, updater):
        path = self.root / "state" / f"{room}.json"
        if not path.is_file():
            return False

        def change(current):
            if not isinstance(current, dict):
                return current
            task_result = current.get("task_result")
            if not isinstance(task_result, dict):
                return current
            updated = updater(dict(task_result))
            return {**current, "task_result": updated}

        try:
            update_json(path, change, {})
            self._room_state_cache.pop(room, None)
            return True
        except (OSError, ValueError):
            logging.warning("Cannot update room task result room=%s", room)
            return False

    def _clear_safety_task_results(self):
        def strip_safety(task_result):
            if not format_task_errors(task_result):
                return task_result
            remaining = format_task_errors(task_result, suppress_safety=True)
            if not remaining:
                return {**task_result, "error": "", "dismissed": True}
            out = {**task_result, "error": remaining}
            for key in ("danmaku", "like"):
                branch = out.get(key)
                if isinstance(branch, dict) and branch.get("error"):
                    if not format_task_errors({key: branch}, suppress_safety=True):
                        out[key] = {**branch, "error": ""}
            return out

        for member in list(self.members):
            self._update_room_task_result(member["room"], strip_safety)

    def record_task_result(self, room, result):
        with self.lock:
            path = self.root / "state" / f"{room}.json"
            payload = dict(result or {})
            payload.setdefault("day", task_day())

            def change(current):
                base = dict(current) if isinstance(current, dict) else {"room": room}
                base["task_result"] = payload
                base["task_updated"] = time.time()
                return base

            try:
                update_json(path, change, {})
                self._room_state_cache.pop(room, None)
            except (OSError, ValueError):
                logging.warning("Cannot save room task result room=%s", room)

    def dismiss_task_error(self, room):
        with self.lock:
            if not any(m["room"] == room for m in self.members):
                return False, "该直播间已不在关注列表中。"

            def clear_error(task_result):
                out = {**task_result, "dismissed": True}
                out.pop("error", None)
                for key in ("danmaku", "like"):
                    branch = out.get(key)
                    if isinstance(branch, dict) and "error" in branch:
                        updated_branch = dict(branch)
                        updated_branch.pop("error", None)
                        out[key] = updated_branch
                return out

            self._update_room_task_result(room, clear_error)
            self.persist()
            return True, "已清除该直播间的任务提示。"

    def dismiss_watch_warning(self, room):
        with self.lock:
            member = next((m for m in self.members if m["room"] == room), None)
            if member is None:
                return False, "该直播间已不在关注列表中。"
            state = self._read_room_state(room)
            signature = current_watch_warning_signature(self, member, state, time.time())
            if not signature:
                return True, "当前没有待确认的收益提醒。"
            path = self.root / "state" / f"{room}.json"

            def save_dismissal(current):
                base = dict(current) if isinstance(current, dict) else {"room": room}
                base["watch_warning_dismissed"] = signature
                return base

            try:
                update_json(path, save_dismissal, {})
            except (OSError, ValueError):
                logging.warning("Cannot save watch warning dismissal room=%s", room)
                return False, "无法保存收益提醒确认状态，请稍后重试。"
            self._room_state_cache.pop(room, None)
            self.persist()
            return True, "已确认并清除该直播间的收益提醒。"

    def clear_room_block(self, room, capability=None):
        with self.lock:
            ok, message = self.application.clear_room_safety_block(room, capability)
            self.room_blocks = self.application.room_safety_blocks()
            if ok:
                targets = (capability,) if capability else ("danmaku", "like")

                def strip_room_block(task_result):
                    out = dict(task_result)
                    for key in targets:
                        branch = out.get(key)
                        if isinstance(branch, dict) and branch.get("room_blocked"):
                            if out.get("error") == branch.get("error"):
                                out.pop("error", None)
                            cleaned = dict(branch)
                            cleaned.pop("error", None)
                            cleaned.pop("room_blocked", None)
                            out[key] = cleaned
                    return out

                self._update_room_task_result(room, strip_room_block)
            self.persist()
            return ok, message

    def close(self):
        self.stopping.set()
        self._wake.set()
        self._stop_notifications()
        with self.lock:
            self.suspended = True
            self.generation += 1
            self.stop_children("exited")
            self.job.close()
            self.persist(exited=True)
        if self.thread.is_alive():
            self.thread.join(timeout=5)
        daily_thread = getattr(self, "daily_thread", None)
        if daily_thread is not None and daily_thread.is_alive():
            daily_thread.join(timeout=5)
        # This runs in the control executor, not Tk. Finish any accepted IO before exit.
        if self.notifications is not None:
            self.notifications.join(timeout=5)

    @property
    def auto_daily_attempted_day(self):
        return self._daily_state.completed_day

    @auto_daily_attempted_day.setter
    def auto_daily_attempted_day(self, value):
        val = str(value or "")
        if not val:
            self._daily_state.reset()
        else:
            self._daily_state.completed_day = val
            self._daily_state.day = val
            self._daily_state.retry_at = 0.0

    def _load_daily_cache(self):
        try:
            saved = read_json(self.root / "state" / "daily-exp.json", {})
        except (OSError, ValueError):
            saved = {}
        if isinstance(saved, dict):
            self.daily = saved
            user = saved.get("user")
            if isinstance(user, dict):
                self.profile = dict(user)

    def _daily_needs_run(self, today):
        return daily_needs_run(self.config, self.daily, today)

    def _daily_ready_at(self, today):
        seed = self.account_id or str(self.root)
        return max(
            daily_window_timestamp(today, seed, self._daily_stagger_index),
            self._daily_not_before,
        )

    def _daily_next_run_at(self, now=None):
        if (
            self.suspended
            or self.paused
            or self.safety.get("blocked")
        ):
            return 0.0
        today = task_day()
        if self._daily_state.settle_at > 0 and self._daily_state.settle_day == today:
            return self._daily_state.settle_at
        if not self.config.get("auto_daily_exp", True):
            return 0.0
        if self._daily_state.completed_day == today:
            return 0.0
        if not self._daily_needs_run(today):
            return 0.0
        return max(self._daily_ready_at(today), self._daily_state.retry_at)

    def _apply_daily_user_locked(self, res):
        if isinstance(res, dict) and isinstance(res.get("user"), dict):
            user = res["user"]
            self.profile = dict(user)
            if user.get("name"):
                self.account = user["name"]
                self.account_checked_at = max(
                    self.account_checked_at,
                    float(res.get("updated") or time.time()),
                )
                self._probe_verified_for_daily = True

    def _run_daily_settle_worker(self):
        res = None
        try:
            with self.daily_lock:
                with self.lock:
                    if self.suspended or self.paused or self.stopping.is_set() or self.safety.get("blocked"):
                        return None
                    cfg = dict(self.config)
                res = self.application.daily_status(
                    do_coin=bool(cfg.get("do_coin", False)),
                    coin_target=daily_coin_target(cfg),
                )
                return res
        except Exception:
            logging.exception("Daily EXP settlement refresh failed")
            return None
        finally:
            with self.lock:
                self.daily_running = False
                if isinstance(res, dict) and ("ledger" in res or "tasks" in res):
                    self.daily = res
                else:
                    self._load_daily_cache()
                self._apply_daily_user_locked(res)
                self.safety = self.application.safety_status()
                if not self.stopping.is_set() and not self.suspended:
                    self.persist()
                self._bump_rev()

    def _run_daily_worker(self, *, auto=False, only_task=None, run_day=None):
        res = None
        aborted_pre_run = False
        try:
            if auto:
                with self.daily_lock:
                    with self.lock:
                        cfg = dict(self.config)
                        members = list(self.members)
                        if self.suspended or self.paused or self.stopping.is_set() or self.safety.get("blocked"):
                            aborted_pre_run = True
                            return None
                    res = call_run_daily(
                        self.application,
                        manual=False,
                        do_coin=bool(cfg.get("do_coin", False)),
                        coin_target=daily_coin_target(cfg),
                        prefer_medals=bool(cfg.get("prefer_medals", True)),
                        coin_with_like=bool(cfg.get("coin_with_like", False)),
                        members=members,
                    )
            else:
                res = self.execute_daily_sync(only_task=only_task)
            return res
        except Exception:
            logging.exception("Daily EXP background execution failed")
            return None
        finally:
            with self.lock:
                self.daily_running = False
                if auto:
                    if isinstance(res, dict) and ("ledger" in res or "tasks" in res):
                        self.daily = res
                    else:
                        self._load_daily_cache()
                    self._apply_daily_user_locked(res)
                    self.safety = self.application.safety_status()
                    if not aborted_pre_run:
                        self._daily_state.record_auto_outcome(
                            res,
                            run_day or task_day(),
                            time.time(),
                            application=self.application,
                        )
                    if not self.stopping.is_set() and not self.suspended:
                        self.persist()
                self._bump_rev()

    def _maybe_schedule_daily(self, now):
        today = task_day()
        if (
            self.suspended
            or self.paused
            or self.stopping.is_set()
            or self.safety.get("blocked")
            or self.daily_running
        ):
            self._daily_state.ensure_day(today)
            return
        verified = self._probe_verified_for_daily or (
            not self._live_monitoring_enabled() and bool(self.credentials_signature)
        )
        decision = next_daily_action(
            self._daily_state,
            self.config,
            self.daily,
            today=today,
            now=now,
            ready_at=self._daily_ready_at(today),
            verified=verified,
        )
        if decision in ("settle", "startup_settle"):
            self.daily_running = True
            self.daily_thread = threading.Thread(
                target=self._run_daily_settle_worker,
                name="daily-exp-settle",
                daemon=True,
            )
            self.daily_thread.start()
            return
        if decision == "run":
            self.daily_running = True
            self.daily_thread = threading.Thread(
                target=self._run_daily_worker,
                kwargs={"auto": True, "run_day": today},
                name="daily-exp",
                daemon=True,
            )
            self.daily_thread.start()

    def execute_daily_sync(self, *, only_task=None, refresh_only=False, manual=True):
        with self.daily_lock:
            with self.lock:
                self.daily_running = True
                cfg = dict(self.config)
                members = list(self.members)
            try:
                do_coin = bool(cfg.get("do_coin", False))
                coin_target = daily_coin_target(cfg)
                if refresh_only:
                    res = self.application.daily_status(do_coin=do_coin, coin_target=coin_target)
                else:
                    if only_task == "coin":
                        do_coin = True
                        if coin_target <= 0:
                            coin_target = 5
                    res = call_run_daily(
                        self.application,
                        manual=bool(manual),
                        do_coin=do_coin,
                        coin_target=coin_target,
                        prefer_medals=bool(cfg.get("prefer_medals", True)),
                        coin_with_like=bool(cfg.get("coin_with_like", False)),
                        only_task=only_task,
                        members=members,
                    )
                with self.lock:
                    if isinstance(res, dict) and ("ledger" in res or "tasks" in res):
                        self.daily = res
                    else:
                        self._load_daily_cache()
                    self._apply_daily_user_locked(res)
                    if isinstance(res, dict) and res.get("ok"):
                        if not refresh_only and res.get("pending_settlement"):
                            self._daily_state.schedule_settle(
                                time.time(), res.get("day") or task_day()
                            )
                        else:
                            self._daily_state.clear_settle()
                    self.safety = self.application.safety_status()
                    if not self.stopping.is_set() and not self.suspended:
                        self.persist()
                        self._bump_rev()
                return res
            finally:
                with self.lock:
                    self.daily_running = False

    def _read_room_state(self, room):
        path = self.root / "state" / f"{room}.json"
        if read_json is _DEFAULT_READ_JSON:
            sig = file_stat_signature(path)
            if sig is None:
                self._room_state_cache.pop(room, None)
                self.state_errors.pop(room, None)
                return {}
            cached = self._room_state_cache.get(room)
            if cached is not None and cached[0] == sig:
                value = dict(cached[1])
                self.state_errors.pop(room, None)
                health = self.worker_health.get(room)
                if health and value.get("pid") != health["pid"]:
                    return {"state_error": "等待当前进程发布状态", "started": self.started_at}
                return value
        try:
            value = read_json(path, {})
            if not isinstance(value, dict):
                raise ValueError("Room state must be an object")
        except (OSError, ValueError) as exc:
            self._room_state_cache.pop(room, None)
            error = type(exc).__name__
            if self.state_errors.get(room) != error:
                logging.warning("Room state unreadable room=%s error=%s", room, error)
            self.state_errors[room] = error
            return {"state_error": "房间状态无法读取，等待重新发布"}
        if read_json is _DEFAULT_READ_JSON:
            sig = file_stat_signature(path)
            if sig is not None:
                self._room_state_cache[room] = (sig, dict(value))
        self.state_errors.pop(room, None)
        health = self.worker_health.get(room)
        if health and value.get("pid") != health["pid"]:
            return {"state_error": "等待当前进程发布状态", "started": self.started_at}
        return value

    def snapshot(self, *, blocking=True):
        if not self.lock.acquire(blocking=blocking):
            return None
        try:
            now = time.time()
            states = {m["room"]: self._read_room_state(m["room"]) for m in self.members}
            result = project_snapshot(self, states, now)
            result.update({
                "account_id": self.account_id,
                "suspended": self.suspended,
                "generation": self.generation,
                "daily_next_run_at": self._daily_next_run_at(now),
            })
            if self.publish_error:
                result["error"] = "运行快照发布失败：" + self.publish_error
            return result
        finally:
            self.lock.release()

    def persist(self, exited=False):
        write_json(self.root / "status.json", {**self._status_snapshot(), "exited": exited})
        self.last_status_publish = time.time()
        self.publish_error = ""

    def cycle(self):
        """A publish failure must not disable scheduling or erase its diagnostics."""
        pre_tick = time.time()
        if self.last_tick > 0 and pre_tick - self.last_tick > 180:
            self.resumed_from_sleep_at = pre_tick
            self.next_check = 0
        try:
            self.tick()
            self.last_tick = time.time()
        except Exception as exc:
            logging.exception("Monitor cycle failed")
            self.error = f"配置或运行错误：{type(exc).__name__}"
            self.next_check = time.time() + 60
        now = time.time()
        # A suspended account keeps its suspend-time status; refreshing it would
        # make stale rows look like a live connection to the dashboard.
        if not self.suspended and (
            self.publish_error or now - self.last_status_publish >= STATUS_PUBLISH_SECONDS
        ):
            try:
                # Recovery clears the previous publication error only after an actual write.
                snapshot = self._status_snapshot()
                snapshot["error"] = self.error
                write_json(self.root / "status.json", {**snapshot, "exited": False})
                self.last_status_publish = time.time()
                self.publish_error = ""
            except Exception as exc:
                error = type(exc).__name__
                if error != self.publish_error:
                    logging.exception("Status publication failed")
                self.publish_error = error
        if now - self.last_health_publish >= STATUS_PUBLISH_SECONDS:
            try:
                write_json(self.root / "monitor-health.json", {
                    "pid": os.getpid(), "started": self.started_at, "updated": time.time(),
                    "last_tick": self.last_tick, "last_status_publish": self.last_status_publish,
                    "publish_error": self.publish_error,
                })
                self.last_health_publish = time.time()
            except OSError:
                logging.warning("Cannot publish monitor health")

    def _watch_workers(self, now):
        clock = time.monotonic()
        for room, proc in list(self.workers.items()):
            if proc.poll() is not None:
                state = self._read_room_state(room)
                completed = (state.get("result") or {}).get("stopped_reason") == "completed"
                if completed:
                    logging.info("Room worker completed daily tasks room=%s", room)
                    self.worker_retries.pop(room, None)
                    self.manual_reconnects.pop(room, None)
                    member = next((m for m in self.members if m["room"] == room), None)
                    still_done = bool(
                        member
                        and is_room_daily_complete(
                            self.config,
                            self.tasks.get(str(room)),
                            state,
                            task_day(),
                            task_error=self.task_errors.get(str(room), ""),
                        )
                    )
                    if not still_done:
                        self.next_check = min(self.next_check, now)
                else:
                    if proc.returncode:
                        logging.warning("Room worker exited unexpectedly room=%s code=%s", room, proc.returncode)
                    else:
                        logging.info("Room worker exited room=%s code=%s", room, proc.returncode)
                    self._record_interruption(room, "worker_exited")
                    self.next_check = min(self.next_check, now + 300)
                del self.workers[room]
                self.worker_health.pop(room, None)
                if completed:
                    self.persist()
                self._bump_rev()
                continue
            state = self._read_room_state(room)
            request = self.manual_reconnects.get(room)
            if request and request.get("state") == "starting":
                heartbeat_healthy = bool(
                    state.get("last_heartbeat")
                    and now - number(state.get("last_heartbeat"), number(state.get("started"), now))
                    <= heartbeat_timeout(state)
                )
                if heartbeat_healthy:
                    request.setdefault("settled_at", now)
                    if now - request["settled_at"] >= 15:
                        request.update(state="done", message="", skip_actions=False)
                else:
                    request.pop("settled_at", None)
            record = self.worker_health.setdefault(room, {
                "pid": proc.pid, "started": clock, "progress": clock,
            })
            if "signature" in record:
                record.setdefault("beat_signature", record["signature"][0])
            record.setdefault("beat_progress", record.get("progress", record["started"]))
            if not check_progress(state, record, clock):
                if state.get("pid") == proc.pid and number(state.get("beats")) >= 5:
                    self.worker_retries.pop(room, None)
                continue
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)
            del self.workers[room]
            self.worker_health.pop(room, None)
            attempt = self.worker_retries.get(room, {}).get("attempt", 0) + 1
            profile = profile_for(self.config.get("run_mode", "stable"))
            delay = recovery_delay(attempt) * profile.recovery_base_seconds // 60
            logging.warning("Room worker stalled room=%s attempt=%s retry_minutes=%s", room, attempt, delay)
            self.worker_retries[room] = {"attempt": attempt, "until": clock + delay}
            self._record_interruption(room, "worker_timeout", expected_pid=proc.pid)
            append_event(self.root / "logs/activity.jsonl", {
                "type": "worker_recovery", "room": room, "attempt": attempt,
                "delay": delay, "reason": "progress_timeout",
            })
            self.next_check = min(self.next_check, now + delay)
        for room, retry in self.worker_retries.items():
            if room not in self.workers and self.probe is None:
                self.next_check = min(self.next_check, now + max(0, retry["until"] - clock))

    def _run_auto_safety_probe(self):
        try:
            with self._safety_lock:
                if self.stopping.is_set() or self.suspended:
                    return
                result = self.application.probe_safety(auto=True)
                hold = result.get("hold") or self.application.safety_status()
                room_blocks = self.application.room_safety_blocks()
            with self.lock:
                self.safety = hold
                self.room_blocks = room_blocks
                if not self.safety.get("blocked"):
                    self._was_safety_blocked = False
                    self.error = ""
                    self.next_check = 0
                    self._clear_safety_task_results()
                    self.persist()
                self._bump_rev()
                self.wake()
        except Exception:
            logging.exception("Background safety auto-probe failed account=%s", self.account_id)
        finally:
            with self.lock:
                self._safety_probe_running = False

    def _probe_due_safety_hold(self, now, grace):
        if self._safety_probe_running:
            return False
        if not is_safety_probe_due(self.safety, paused=self.paused, now=now, grace=grace):
            return False
        if self._started:
            self._safety_probe_running = True
            threading.Thread(
                target=self._run_auto_safety_probe,
                name="safety-probe",
                daemon=True,
            ).start()
            return False
        with self._safety_lock:
            result = self.application.probe_safety(auto=True)
        self.safety = result.get("hold") or self.application.safety_status()
        if not self.safety.get("blocked"):
            self._was_safety_blocked = False
            self.error = ""
            self.next_check = 0
            self._clear_safety_task_results()
            self.persist()
            self._bump_rev()
            return True
        return False

    def tick(self):
        if self.suspended:
            return
        self.reload_settings()
        current_day = task_day()
        if current_day != self._last_task_day:
            self._last_task_day = current_day
            self._daily_state.reset(current_day)
            if any(
                (self.statuses.get(str(m["room"])) or {}).get("live_status") == 1
                and m["room"] not in self.workers
                for m in self.members
            ):
                self.next_check = 0
        now = time.time()
        self.safety = self.application.safety_status()
        self.room_blocks = self.application.room_safety_blocks()
        if self.safety["blocked"]:
            self._was_safety_blocked = True
            grace = (
                self.safety.get("kind") == "uncertain" and now - self.safety.get("since", 0) < 20
            )
            if blocks_watch(self.safety):
                if self.safety.get("kind") in ("auth", "credentials"):
                    self.account = ""
                    self.account_checked_at = 0
                # IO guards block new writes immediately; let a bounded read finish.
                if (self.workers or self.probe) and not grace:
                    self.stop_children("account_safety")
                if self._probe_due_safety_hold(now, grace):
                    self._watch_workers(now)
                    return
                self.error = self.safety["reason"]
                candidates = [
                    t
                    for t in (
                        self.safety.get("until"),
                        self.safety.get("next_probe_at"),
                        (self.safety.get("since", 0) + 20) if grace else None,
                        now + 300,
                    )
                    if t
                ]
                self.next_check = min(candidates)
                self.force_probe = False
                return
            self._probe_due_safety_hold(now, grace)
            self.error = ""
        elif getattr(self, "_was_safety_blocked", False):
            self._was_safety_blocked = False
            self.error = ""
            self.next_check = 0
            self._clear_safety_task_results()
            self.persist()
        self._watch_workers(now)
        if self.probe:
            if self.probe.poll() is None and now - self.probe_started > 180:
                logging.warning("Probe timed out after 180s pid=%s", self.probe.pid)
                self.probe.kill()
                try:
                    self.probe.wait(timeout=5.0)
                except subprocess.TimeoutExpired:
                    logging.warning("Timed-out probe did not exit within 5s pid=%s; abandoning", self.probe.pid)
                self.error = "网络检查超时，稍后重试。"
                if self.probe.poll() is None:
                    if self.probe_path is not None:
                        try:
                            self.probe_path.unlink(missing_ok=True)
                        except OSError:
                            pass
                        self.probe_path = None
                    self.probe = None
                    return
            if self.probe.poll() is not None:
                holder = getattr(self.probe, "_probe_holder", None)
                if isinstance(holder, dict) and isinstance(holder.get("result"), dict):
                    result = holder["result"]
                else:
                    result = read_json(self.probe_path, {})
                self.probe_path.unlink(missing_ok=True)
                self.probe = None
                self.last_check = now
                if self.probe_generation == self.generation:
                    self._apply_probe(result, now)
        allow_probe = self._live_monitoring_enabled() or getattr(self, "force_probe", False)
        if (
            not self.suspended
            and not self.probe
            and allow_probe
            and now >= self.next_check
            and (not self.paused or getattr(self, "force_probe", False))
        ):
            was_forced = bool(getattr(self, "force_probe", False))
            self.force_probe = False
            self.probe_path = self.root / "state" / f"probe-{uuid.uuid4().hex}.json"
            self.probe_generation = self.generation
            probe_args = ["--probe", str(self.probe_path)]
            if was_forced:
                probe_args.append("--force-tasks")
            try:
                self.probe = self.spawn(*probe_args)
            except OSError:
                for request in self.manual_reconnects.values():
                    if request.get("state") == "checking":
                        request.update(state="failed", message="无法启动直播检查，请检查程序安装后重试。")
                raise
            self.probe_started = now
            self.next_check = now + self.config["check_minutes"] * 60
        self._maybe_schedule_daily(now)

    def _idle_wait_seconds(self):
        if self.stopping.is_set():
            return 0.0
        if self.suspended:
            return 3.0
        if self.probe is not None:
            return 1.0
        now = time.time()
        candidates = [2.0 if self.workers else 3.0]
        next_publish = self.last_status_publish + STATUS_PUBLISH_SECONDS
        candidates.append(next_publish - now)
        if self._live_monitoring_enabled() and not self.paused and self.next_check > 0:
            candidates.append(self.next_check - now)
        return max(0.2, min(3.0, min(candidates)))

    def run(self):
        while not self.stopping.is_set():
            with self.lock:
                self.cycle()
                wait_seconds = self._idle_wait_seconds()
            if wait_seconds > 0:
                self._wake.wait(wait_seconds)
                self._wake.clear()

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
            try:
                record_samples(
                    self.root,
                    self.account_id,
                    self.members,
                    self.medals,
                    result.get("medals_at") or self.probe_started,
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
                if self.config.get("notify_on_live", True) and callable(self.notify_callback):
                    try:
                        self.notify_callback(member["name"], status.get("title", ""))
                    except Exception:
                        logging.exception("Desktop notification failed")
        elif live_status in (0, 2):
            if room in self.known_live:
                logging.info("Room went offline room=%s name=%s", room, member["name"])
            self.known_live.discard(room)
        if not self._live_watch_enabled():
            if manual and request:
                request.update(state="failed", message="已关闭此账号的直播自动挂机，请先开启后再重连。")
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
            self.config,
            self.tasks.get(key),
            self._read_room_state(room),
            task_day(),
            task_error=self.task_errors.get(key, ""),
        ):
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
            self.worker_retries[room] = {"attempt": 1, "until": time.monotonic() + 60}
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
