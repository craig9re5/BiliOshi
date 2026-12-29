"""Process adapters. Desktop and CLI invoke the same application services."""

import logging
import os
from pathlib import Path
import threading
import time
from bilioshi.application import AppContext
from bilioshi.runtime import update_json
from desktop.storage import load_config, write_json
from desktop.windows import Mutex, instance_name


def prepare(root, members=None):
    """Compatibility constructor; never mutates a module or command arguments."""
    return AppContext(root)


def probe(root, output=None, *, force_tasks=False, sink=None):
    try:
        _, members = load_config(root)
        previous_tasks = None
        previous_statuses = None
        if not force_tasks:
            from bilioshi.runtime import read_json

            try:
                status = read_json(root / "status.json", {})
            except (OSError, ValueError):
                status = {}
            if isinstance(status, dict):
                if isinstance(status.get("tasks"), dict):
                    previous_tasks = status["tasks"]
                rows = status.get("rows")
                if isinstance(rows, list):
                    previous_statuses = {
                        str(r["room"]): {"live_status": r.get("live_status")}
                        for r in rows
                        if isinstance(r, dict) and r.get("room") and not r.get("status_stale")
                    }
        result = prepare(root).probe(
            members,
            previous_tasks=previous_tasks,
            previous_statuses=previous_statuses,
            force_all_tasks=bool(force_tasks),
        )
    except (OSError, ValueError, RuntimeError) as exc:
        # The UI shows cause and next step; the exception type stays in the log.
        missing_login = isinstance(exc, ValueError) and "登录凭证" in str(exc)
        result = {
            "error": "还没有登录，扫码后才能检查直播状态。"
            if missing_login
            else "无法检查直播状态。确认网络和配置后重试。"
        }
        if missing_login:
            result["auth_invalid"] = True
        logging.exception("Probe failed")
    if callable(sink):
        sink(result)
    if output is not None:
        write_json(output, result)
    return 1 if result.get("error") else 0


_DEFAULT_PROBE = probe


class RoomStateRecorder:

    _DISK_OWNED_FIELDS = ("watch_warning_dismissed",)
    _DISK_TASK_FIELDS = ("task_result", "task_updated")

    def __init__(self, path, member, *, watch_only=False, worker_pid=None):
        self.path = path
        self._write_task_result = False
        self.state = {
            "room": member["room"],
            "name": member["name"],
            "phase": "正在连接",
            "beats": 0,
            "pid": worker_pid if worker_pid is not None else os.getpid(),
            "started": time.time(),
            **({"watch_only": True} if watch_only else {}),
        }
        self.save()

    def save(self):
        self.state["updated"] = time.time()
        payload = dict(self.state)
        write_task = self._write_task_result

        def merge(current):
            disk = current if isinstance(current, dict) else {}
            merged = dict(payload)
            for key in self._DISK_OWNED_FIELDS:
                if key in disk:
                    merged[key] = disk[key]
                else:
                    merged.pop(key, None)
            if not write_task:
                for key in self._DISK_TASK_FIELDS:
                    if key in disk:
                        merged[key] = disk[key]
                    else:
                        merged.pop(key, None)
            return merged

        saved = update_json(self.path, merge, {})
        self._write_task_result = False
        if isinstance(saved, dict):
            self.state = saved

    def __call__(self, event):
        kind = event.get("type")
        if kind == "x25kn_x_success":
            self.state.update(
                phase="挂机中",
                beats=self.state["beats"] + 1,
                last_heartbeat=time.time(),
                interval=event.get("interval", 60),
                error="",
            )
        elif kind in {"x25kn_e_error", "x25kn_x_error", "auth_error", "watch_exception"}:
            self.state.update(
                phase="正在重试",
                error=str(event.get("message", event.get("error", "请求失败")))[:180],
            )
        elif kind == "task_check_start":
            self.state.update(phase="执行任务中", task_started=time.time())
        elif kind in ("task_check_end", "task_check_error"):
            self.state.update(phase="挂机中" if self.state.get("last_heartbeat") else "正在连接")
            self.state.pop("task_started", None)
        elif kind == "watch_start":
            self.state.update(
                session_id=event.get("session_id"),
                account_key=event.get("account_key"),
                started=time.time(),
            )
        elif kind == "watch_end":
            phase = "今日已完成" if event.get("stopped_reason") == "completed" else "本轮结束"
            self.state.update(phase=phase, result=event)
        elif kind == "task_check":
            self.state.update(task_result=event, task_updated=time.time())
            self._write_task_result = True
        elif kind == "watch_progress":
            self.state["watch_progress"] = event
        self.save()

    def finish(self, code):
        from bilioshi.runtime import read_json
        from bilioshi import safety

        try:
            saved = read_json(self.path.parent.parent / "credentials.json", {})
            sessdata = saved.get("SESSDATA") if isinstance(saved, dict) else None
            hold = safety.status(sessdata, self.path.parent.parent)
            if safety.blocks_watch(hold):
                self.state.update(phase="账号保护暂停", error=hold["reason"], safety=hold)
                self.save()
                return
        except (OSError, ValueError, RuntimeError):
            logging.warning("Cannot inspect safety status while finishing worker")
        stopped = (self.state.get("result") or {}).get("stopped_reason")
        if code:
            self.state.update(
                phase="运行失败",
                error=self.state.get("error") or "本轮挂机未成功完成，请查看日志",
            )
        elif stopped == "completed":
            self.state["phase"] = "今日已完成"
        else:
            self.state["phase"] = "本轮结束" if self.state["beats"] else "本轮结束（暂无成功心跳）"
        self.save()


_INPROC_ROOM_LOCKS_GUARD = threading.Lock()
_INPROC_ROOM_LOCKS = {}


def _acquire_inproc_room_lock(root, room):
    key = (str(Path(root).resolve()).lower(), int(room))
    with _INPROC_ROOM_LOCKS_GUARD:
        lock = _INPROC_ROOM_LOCKS.setdefault(key, threading.Lock())
    return lock if lock.acquire(blocking=False) else None


def watch(root, room, skip_actions=False, *, watch_only=False, stop_event=None, worker_pid=None):
    from bilioshi.services.account_plan import effective_member_config

    config, members = load_config(root)
    member = next((m for m in members if m["room"] == room), None)
    if watch_only:
        config = {**config, "auto_revive": False, "auto_danmaku_intimacy": False, "auto_like": False}
    if member is None:
        return 0
    policy = effective_member_config(config, member)
    pure_watch = not any(
        policy.get(k) for k in ("auto_revive", "auto_danmaku_intimacy", "auto_like")
    )
    if watch_only:
        policy.update(auto_revive=False, auto_danmaku_intimacy=False, auto_like=False, auto_wear=False)
        pure_watch = True
    mutex = Mutex(instance_name(root) + f"-room-{room}") if stop_event is None else None
    if mutex is not None and not mutex.acquired:
        mutex.close()
        return 0
    inproc_lock = _acquire_inproc_room_lock(root, room) if stop_event is not None else None
    if stop_event is not None and inproc_lock is None:
        logging.warning("Skipping duplicate in-process worker while previous worker is still exiting room=%s", room)
        return 0
    recorder = RoomStateRecorder(
        root / "state" / f"{room}.json",
        member,
        watch_only=watch_only,
        worker_pid=worker_pid,
    )
    code = 1
    try:
        app = AppContext(root, observer=recorder)
        if stop_event is not None or pure_watch or watch_only:
            from dataclasses import is_dataclass, replace

            runtime = getattr(app, "runtime", None)
            if is_dataclass(runtime) and not isinstance(runtime, type):
                app.runtime = replace(
                    runtime, stop_event=stop_event, watch_only=bool(pure_watch or watch_only)
                )
        code = app.run_watch(member, policy)
        return code
    except Exception as exc:
        logging.exception("Watch worker failed room=%s", room)
        detail = f"{type(exc).__name__}: {exc}".strip()
        recorder.state.update(phase="运行失败", error=detail[:180])
        return 1
    finally:
        try:
            recorder.finish(code)
        except Exception:
            logging.exception("Failed to persist worker finish state room=%s", room)
        finally:
            if inproc_lock is not None:
                inproc_lock.release()
            if mutex is not None:
                mutex.close()
