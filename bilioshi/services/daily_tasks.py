import logging
import time
import uuid
from typing import Dict
from ..policies import *
from .. import safety
from ..task_window import task_window, TaskDeferred, check_window, remaining


def redo_member_tasks(
    room_id: int,
    anchor_uid: int,
    sessdata: str,
    bili_jct: str,
    task_type: str = "all",
    *,
    auto_revive=None,
    auto_intimacy=None,
    auto_like=None,
    _gateway,
) -> Dict:
    """手动执行/补齐主播的任务（danmaku / like / all）"""
    if task_type not in ("all", "danmaku", "like", "custom"):
        return {"success": False, "error": "未知任务类型"}
    defaults = {
        "all": (True, True, True),
        "danmaku": (True, True, False),
        "like": (False, False, True),
        "custom": (False, False, False),
    }[task_type]
    revive = defaults[0] if auto_revive is None else bool(auto_revive)
    intimacy = defaults[1] if auto_intimacy is None else bool(auto_intimacy)
    like = defaults[2] if auto_like is None else bool(auto_like)
    runner = _gateway.DailyTaskRunner(
        room_id,
        anchor_uid,
        sessdata,
        bili_jct,
        auto_revive=revive,
        auto_intimacy=intimacy,
        auto_like=like,
    )
    token = _gateway.EVENT_CONTEXT.set(
        {
            "action_id": str(uuid.uuid4()),
            "room_id": room_id,
            "account_key": _gateway.account_key(sessdata),
            "source": "manual",
        }
    )
    try:
        return runner.check()
    finally:
        _gateway.EVENT_CONTEXT.reset(token)


class DailyTaskRunner:
    """Confirm backend progress on restart, with an account/room/day send budget."""

    def __init__(
        self,
        room,
        uid,
        sessdata,
        bili_jct,
        *,
        auto_revive=True,
        auto_intimacy=True,
        auto_like=False,
        messages=None,
        delay=0,
        requested_count=None,
        like_batches=None,
        _gateway,
    ):
        self.gateway = _gateway
        self.requested_count, self.like_batches = requested_count, like_batches
        self.batch_options = {"messages": messages, "delay": delay} if messages is not None else {}
        self.room, self.uid = (room, uid)
        self.sessdata, self.bili_jct = (sessdata, bili_jct)
        self.auto_revive, self.auto_intimacy, self.auto_like = (
            auto_revive,
            auto_intimacy,
            auto_like,
        )
        self.root = self.gateway._runtime_path("_TASK_STATE_DIR").parent.parent
        self.key = safety.identity(sessdata, self.root)
        self.path = self.gateway._runtime_path("_TASK_STATE_DIR") / f"{self.key}-{room}.json"
        self.day = None
        self.danmaku_done = self.like_done = False

    def check(self, *, deadline=None, like_batches=None, likes_only=False):
        with task_window(deadline):
            try:
                check_window()
                return self._check(deadline=deadline, like_batches=like_batches, likes_only=likes_only)
            except TaskDeferred:
                return {"success": False, "done": False, "deferred": True,
                        "day": self.gateway.task_day(), "error": "本轮任务时间不足，等待下次检查"}

    def _check(self, *, deadline=None, like_batches=None, likes_only=False):
        hold = safety.status(self.sessdata, self.root)
        if hold["blocked"]:
            return {"success": False, "error": hold["reason"], "safety": hold}
        if not self.key.startswith("uid-"):
            uid = self.gateway.get_viewer_uid(self.sessdata, self.bili_jct)
            if uid is None:
                return {"success": False, "error": "无法认证账号身份，本次跳过任务"}
            self.key = safety.bind_account(self.sessdata, uid, self.root)
            self.path = (
                self.gateway._runtime_path("_TASK_STATE_DIR") / f"{self.key}-{self.room}.json"
            )
        day = self.gateway.task_day()
        if day != self.day:
            self.day = day
            self.danmaku_done = self.like_done = False
        output = {"danmaku": None, "like": None, "success": True, "day": day}
        check_window()
        left = remaining()
        with self.gateway.FileLock(
            self.gateway._runtime_path("_LOCK_DIR") / f"tasks-{self.key}-{self.room}.lock",
            timeout=min(2, left) if left is not None else 0,
        ) as lock:
            if not lock.acquired:
                return {**output, "success": False, "error": "该直播间任务正在执行，请稍后检查"}
            saved = self.gateway.read_json(self.path, {})
            if saved.get("day") != day:
                saved = {
                    "day": day,
                    "account_key": self.key,
                    "room": self.room,
                    "attempted": 0,
                    "like_attempted": 0,
                }
            if self.auto_like:
                self._refresh_like_context(saved, output)
            if not likes_only and (self.auto_revive or self.auto_intimacy) and (not self.danmaku_done):
                self._check_danmaku(saved, output, deadline)
            if (self.auto_like and (not self.like_done)
                    and (deadline is None or time.monotonic() < deadline)):
                hold = safety.status(self.sessdata, self.root)
                if hold["blocked"]:
                    output.update(success=False, safety=hold)
                    if not safety.format_task_errors(output):
                        output["error"] = hold["reason"]
                else:
                    self._check_like(saved, output, like_batches)
            saved.update(
                danmaku_done=self.danmaku_done, like_done=self.like_done, updated=time.time()
            )
            self.gateway.write_json(self.path, saved)
            hold = safety.status(self.sessdata, self.root)
            if hold["blocked"]:
                output.update(success=False, safety=hold)
                if not safety.format_task_errors(output):
                    output["error"] = hold["reason"]
        self.gateway._log({"type": "task_check", "room_id": self.room, "day": day, **output})
        return output

    def _refresh_like_context(self, saved, output):
        # Login context changes do not restore a UID's daily attempt allowance.
        saved.pop("like_context", None)

    def _check_danmaku(self, saved, output, deadline=None):
        room_block = safety.room_capability_blocked(self.sessdata, self.room, "danmaku", self.root)
        if room_block:
            output["danmaku"] = {
                "done": False,
                "skipped": True,
                "room_blocked": True,
                "error": room_block["reason"],
            }
            output["success"] = False
            return
        used = saved.get("attempted", 0)
        allowance = min(
            self.gateway.DANMAKU_ATTEMPTS_PER_CHECK,
            max(0, self.gateway.DANMAKU_SESSION_ATTEMPT_LIMIT - used),
        )
        if self.requested_count is not None:
            allowance = min(allowance, self.requested_count)
        budget = time.monotonic() + self.gateway.DANMAKU_WORK_BUDGET
        if deadline is not None:
            # The watch loop reserves the next heartbeat; never plan past it.
            budget = min(budget, deadline)
            if allowance and budget - time.monotonic() < self.gateway.DANMAKU_DELAY:
                return
        saved["attempted"] = used + allowance
        self.gateway.write_json(self.path, saved)
        try:
            with task_window(budget):
                result = self.gateway.send_medal_danmaku_tasks(
                    self.room,
                    self.uid,
                    self.sessdata,
                    self.bili_jct,
                    auto_revive=self.auto_revive,
                    auto_intimacy=self.auto_intimacy,
                    max_attempts=allowance,
                    deadline=budget,
                    **self.batch_options,
                )
            saved["attempted"] = used + result.get("attempted", 0)
            self.danmaku_done = bool(result.get("done"))
            if not self.danmaku_done and (not result.get("error")):
                result["error"] = (
                    "今日发送尝试已达上限，任务尚未确认完成"
                    if saved["attempted"] >= self.gateway.DANMAKU_SESSION_ATTEMPT_LIMIT
                    else "任务尚未确认完成，留待下次巡检"
                )
        except Exception as exc:
            logging.exception("Daily danmaku task failed room=%s", self.room)
            result = {"done": False, "error": f"任务执行失败（{type(exc).__name__}）"}
        output["danmaku"] = result
        output["success"] = output["success"] and self.danmaku_done

    def _check_like(self, saved, output, batches=None):
        room_block = safety.room_capability_blocked(self.sessdata, self.room, "like", self.root)
        if room_block:
            output["like"] = {
                "success": False,
                "done": False,
                "skipped": True,
                "room_blocked": True,
                "error": room_block["reason"],
            }
            output["success"] = False
            return
        # The HTTP boundary reserves the actual POST budget. A read, a deferred
        # check, or a completed task must not spend a legacy five-batch allowance.
        batches = batches if batches is not None else self.like_batches
        options = {"batches": 1 if batches is None else batches}
        if "like_pending" in saved:
            options["pending_current"] = saved["like_pending"]

        def checkpoint(current):
            saved["like_pending"] = current
            self.gateway.write_json(self.path, saved)

        options["checkpoint"] = checkpoint
        try:
            result = self.gateway.like_live_room(
                self.room, self.uid, self.sessdata, self.bili_jct, **options,
            )
        except Exception as exc:
            logging.exception("Daily live-like task failed room=%s", self.room)
            result = {"success": False, "error": f"任务执行失败（{type(exc).__name__}）"}
        self.like_done = bool(result.get("success") and result.get("done", False))
        if result.get("pending_current") is not None:
            saved["like_pending"] = result["pending_current"]
        elif "pending_current" in result or result.get("success"):
            saved.pop("like_pending", None)
        output["like"] = result
        output["success"] = output["success"] and self.like_done
        self.gateway._log({"type": "live_like", "room_id": self.room, **result})
