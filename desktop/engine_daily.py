"""Daily EXP scheduling, cache management, and execution mixin for Engine."""

import logging
import sys
import threading
import time

from bilioshi.runtime import read_json
from desktop.daily_scheduler import (
    call_run_daily,
    daily_coin_target,
    daily_needs_run,
    daily_window_timestamp,
    next_daily_action,
)


def _task_day():
    return sys.modules["desktop.engine"].task_day()


class _EngineDailyMixin:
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
        if self.suspended or self.paused or self.safety.get("blocked"):
            return 0.0
        today = _task_day()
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
                            run_day or _task_day(),
                            time.time(),
                            application=self.application,
                        )
                    if not self.stopping.is_set() and not self.suspended:
                        self.persist()
                self._bump_rev()

    def _maybe_schedule_daily(self, now):
        today = _task_day()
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

    def execute_daily_sync(
        self,
        *,
        only_task=None,
        refresh_only=False,
        manual=True,
        candidate_videos=None,
        coin_quota=None,
        coin_with_like=None,
    ):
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
                    if only_task == "coin" and coin_quota is None:
                        do_coin = True
                        if coin_target <= 0:
                            coin_target = 5
                    elif coin_quota is not None:
                        do_coin = True
                    elif candidate_videos is not None:
                        do_coin = False
                        coin_target = 0
                    extra = {}
                    if candidate_videos is not None:
                        extra["candidate_videos"] = candidate_videos
                    if coin_quota is not None:
                        extra["coin_quota"] = coin_quota
                    like_flag = (
                        bool(coin_with_like)
                        if coin_with_like is not None
                        else bool(cfg.get("coin_with_like", False))
                    )
                    res = call_run_daily(
                        self.application,
                        manual=bool(manual),
                        do_coin=do_coin,
                        coin_target=coin_target,
                        prefer_medals=bool(cfg.get("prefer_medals", True)),
                        coin_with_like=like_flag,
                        only_task=only_task,
                        members=members,
                        **extra,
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
                                time.time(), res.get("day") or _task_day()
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
