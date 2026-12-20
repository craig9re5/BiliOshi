"""Shared Daily EXP scheduling and safety auto-probe decision logic.

Both ``Engine`` (active accounts) and ``AccountHost`` (background accounts
without an active Engine) consume this single state machine so retry backoff,
share-limit cooldowns, and settlement refreshes stay identical.
"""

from datetime import datetime, timedelta, timezone
import hashlib
import inspect

from bilioshi import safety as _safety
from bilioshi.runtime import task_day

DAILY_TRANSIENT_BACKOFFS = (120.0, 600.0, 1800.0)
DAILY_MAX_TRANSIENT_RETRIES = len(DAILY_TRANSIENT_BACKOFFS)
DAILY_MAX_SHARE_AUTO_ATTEMPTS = 2
DAILY_SETTLE_DELAY_SECONDS = 20.0


def daily_window_timestamp(day_str, account_seed, stagger_index=0):
    """Return a deterministic China-time daytime target (09:10+ CST) staggered by slot."""
    midnight = datetime.strptime(str(day_str), "%Y-%m-%d").replace(
        tzinfo=timezone(timedelta(hours=8))
    )
    slot = max(0, int(stagger_index or 0))
    digest = hashlib.sha256(f"{account_seed}:{day_str}".encode("utf-8")).digest()
    base_minutes = 9 * 60 + 10 + slot * 35
    jitter_seconds = int.from_bytes(digest[:4], "big") % (30 * 60)
    return midnight.timestamp() + base_minutes * 60 + jitter_seconds


def daily_coin_target(config):
    if not isinstance(config, dict):
        return 0
    return max(0, min(5, int(config.get("coin_target", 5) or 0)))


def daily_settings_expanded(old_config, new_config):
    """Return True when a settings update enables additional daily EXP tasks."""
    old = old_config if isinstance(old_config, dict) else {}
    new = new_config if isinstance(new_config, dict) else {}
    if new.get("auto_daily_exp", True) and not old.get("auto_daily_exp", True):
        return True
    if new.get("do_coin") and not old.get("do_coin"):
        return True
    if new.get("do_coin") and old.get("do_coin") and daily_coin_target(new) > daily_coin_target(old):
        return True
    return False


def daily_needs_run(config, daily, today):
    """Return True when today's daily EXP ledger still has incomplete enabled tasks."""
    cfg = config if isinstance(config, dict) else {}
    if not cfg.get("auto_daily_exp", True):
        return False
    if not isinstance(daily, dict) or daily.get("day") != today or not daily.get("ok"):
        return True
    ledger = daily.get("ledger") or {}
    if not isinstance(ledger, dict):
        return True
    if not (ledger.get("login") and ledger.get("watch") and ledger.get("share")):
        return True
    if cfg.get("do_coin"):
        if int(ledger.get("coins_count") or 0) < daily_coin_target(cfg):
            return True
    return False


def call_run_daily(application, *, manual=False, **kwargs):
    """Call application.run_daily, forwarding manual=True when supported."""
    fn = application.run_daily
    if manual:
        try:
            params = inspect.signature(fn).parameters
            if "manual" in params or any(
                p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()
            ):
                kwargs["manual"] = True
        except (TypeError, ValueError):
            kwargs["manual"] = True
    return fn(**kwargs)


def _share_task_limited(res):
    if not isinstance(res, dict):
        return False
    tasks = res.get("tasks")
    if not isinstance(tasks, list):
        return False
    return any(
        isinstance(item, dict)
        and item.get("task") == "share"
        and item.get("limited")
        and item.get("skipped")
        for item in tasks
    )


def _daily_share_cooldown_until(application, res=None):
    fn = getattr(_safety, "daily_share_cooldown_until", None)
    if callable(fn) and application is not None:
        try:
            saved = application._read_credentials()
            sessdata = saved.get("SESSDATA") if isinstance(saved, dict) else None
            if sessdata:
                until = float(fn(sessdata, root=application.root) or 0.0)
                if until > 0:
                    return until
        except Exception:
            pass
    if isinstance(res, dict):
        for item in res.get("tasks") or []:
            if isinstance(item, dict) and item.get("task") == "share":
                try:
                    until = float(item.get("cooldown_until") or 0.0)
                except (TypeError, ValueError):
                    until = 0.0
                if until > 0:
                    return until
    return 0.0


def is_safety_probe_due(safety_hold, *, paused, now, grace=False):
    """Return True when a review/uncertain safety hold is due for an automatic read-only probe."""
    if paused or grace or not isinstance(safety_hold, dict) or not safety_hold.get("blocked"):
        return False
    next_probe = safety_hold.get("next_probe_at") or 0
    return (
        safety_hold.get("kind") in ("uncertain", "review")
        and not safety_hold.get("until")
        and bool(next_probe)
        and now >= float(next_probe)
    )


class DailyScheduleState:
    """Bounded retry, share-cooldown follow-up, and settlement refresh state."""

    def __init__(self):
        self.day = ""
        self.completed_day = ""
        self.retry_at = 0.0
        self.transient_retries = 0
        self.share_attempts = 0
        self.settle_at = 0.0
        self.settle_day = ""
        self.startup_settled_day = ""

    def reset(self, day=""):
        self.day = str(day or "")
        self.completed_day = ""
        self.retry_at = 0.0
        self.transient_retries = 0
        self.share_attempts = 0
        self.settle_at = 0.0
        self.settle_day = ""
        self.startup_settled_day = ""

    def ensure_day(self, today):
        if self.day and self.day != today:
            self.reset(today)
        elif not self.day:
            self.day = today

    def schedule_settle(self, now, day, delay=DAILY_SETTLE_DELAY_SECONDS):
        self.settle_at = float(now) + float(delay)
        self.settle_day = str(day or task_day())

    def clear_settle(self):
        self.settle_at = 0.0
        self.settle_day = ""

    def record_auto_outcome(self, res, run_day, now, *, application=None):
        self.ensure_day(run_day)
        now = float(now)
        if not isinstance(res, dict) or res.get("error_kind") in ("busy", "network", "api"):
            self.transient_retries += 1
            if self.transient_retries <= DAILY_MAX_TRANSIENT_RETRIES:
                delay = DAILY_TRANSIENT_BACKOFFS[self.transient_retries - 1]
                self.retry_at = now + delay
                self.completed_day = ""
            else:
                self.completed_day = run_day
                self.retry_at = 0.0
            return

        if res.get("error_kind") == "safety":
            hold_until = 0.0
            if isinstance(res.get("safety"), dict):
                try:
                    hold_until = float(res["safety"].get("until") or 0.0)
                except (TypeError, ValueError):
                    hold_until = 0.0
            self.retry_at = max(now + 60.0, hold_until)
            self.completed_day = ""
            return

        self.transient_retries = 0

        if not res.get("ok"):
            self.completed_day = run_day
            self.retry_at = 0.0
            return

        if res.get("pending_settlement"):
            self.schedule_settle(now, run_day)
        else:
            self.clear_settle()

        if _share_task_limited(res):
            self.share_attempts += 1
            cooldown_until = _daily_share_cooldown_until(application, res)
            if self.share_attempts < DAILY_MAX_SHARE_AUTO_ATTEMPTS and cooldown_until > now:
                self.completed_day = ""
                self.retry_at = cooldown_until + 5.0
                return

        self.completed_day = run_day
        self.retry_at = 0.0


def next_daily_action(state, config, daily, *, today, now, ready_at, verified=True):
    """Decide the next daily EXP action ('settle', 'startup_settle', 'run', or None)."""
    state.ensure_day(today)
    if state.settle_at > 0:
        if state.settle_day != today:
            state.clear_settle()
        elif now >= state.settle_at:
            state.clear_settle()
            return "settle"
        else:
            return None
    cfg = config if isinstance(config, dict) else {}
    if not verified or not cfg.get("auto_daily_exp", True):
        return None
    if state.completed_day == today:
        return None
    if now < max(float(ready_at), float(state.retry_at)):
        return None
    if not daily_needs_run(cfg, daily, today):
        state.completed_day = today
        state.retry_at = 0.0
        return None
    if (
        isinstance(daily, dict)
        and daily.get("day") == today
        and daily.get("ok")
        and daily.get("pending_settlement")
        and state.startup_settled_day != today
    ):
        state.startup_settled_day = today
        return "startup_settle"
    return "run"
