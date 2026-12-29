"""Account view, multi-account control, growth, safety, and room actions mixin for Api."""

import copy
from datetime import datetime
import json
import logging
from pathlib import Path
import sys
import time
import webbrowser

from bilioshi.accounts import ALL_ACCOUNTS, AccountStoreError
from bilioshi.application import AppContext
from bilioshi.growth import CHINA_TZ, load_history
from bilioshi.members import load_account_members, load_members
from bilioshi.runtime import read_json, task_day, update_json
from bilioshi.safety import describe_hold, format_task_errors
from bilioshi.services.account_plan import account_plan_summary, member_watch_mode
from bilioshi.services.support_summary import build_support_summary
from bilioshi.secret_store import is_envelope
from desktop.interaction import recovery_route
from desktop.webui.api_helpers import _SETTING_FLAGS, _positive_id, _public, _signature


class _ApiAccountsMixin:
    def _summary_fields(self, summary):
        return {key: summary.get(key) for key in (
            "id", "uid", "name", "face", "created_at", "last_used_at",
            "last_checked_at", "status", "watch_enabled", "credential_token",
            "signed_in", "engine_active", "running", "live_watching", "auto_watch",
            "auto_daily_exp", "paused", "global_paused", "state", "room_count",
            "live_room_count", "gain", "snapshot_at", "stale", "safety", "account",
            "do_coin", "coin_target", "notify_on_live",
            "plan",
        )}

    def _inactive_rows(self, root, account_id, raw_rows):
        members = load_account_members(root)
        by_room = {item.get("room"): item for item in members}
        rows = copy.deepcopy(raw_rows)
        if not rows:
            rows = [{"room": m["room"], "uid": m["uid"], "name": m.get("name", "")} for m in members]
        for row in rows:
            member = by_room.get(row.get("room"), {})
            last_status = row.get("live_status")
            row.update(
                account_id=account_id, active=False, live_status=None,
                status_stale=True, tasks_stale=True, inactive=True,
                last_live_status=last_status,
                last_checked_at=row.get("status_updated") or row.get("updated") or 0,
                watch_mode=member_watch_mode(member), auto_watch=False,
                heartbeat_healthy=False, heartbeat_stale=False, last_heartbeat=None,
                reconnecting=False, reconnect_allowed=False, reconnect_message="",
                worker_retry={}, connection_warning="", wake_grace=False,
                watch_progress={}, watch_note="", watch_warning="", task_error="",
                intimacy_gain=None, medals_at=0, tasks_updated=0, daily_complete=False,
                no_medal=False, tasks=[], reach_free_intimacy_limit=False,
            )
        return rows

    @staticmethod
    def _attach_plan(view, settings, *, running, paused):
        view["plan"] = account_plan_summary(settings, running=running, paused=paused)
        from bilioshi.services.daily_preview import summarize_daily_plan
        from bilioshi.runtime import task_day

        view["daily_plan"] = summarize_daily_plan(view.get("daily"), settings, view.get("today") or task_day())
        return view

    def _summary_public(self, summary):
        return _public(self._summary_fields(summary))

    def _multi_snapshot(self):
        busy, failed = self._poll_engine_snapshot()
        with self._cache_lock:
            snap = (copy.deepcopy(self._last_snapshot)
                    if self._last_snapshot is not None else self._empty_snapshot())
        controls, rooms, ui_error = self._copy_state_locked()
        if failed:
            ui_error = "界面刷新失败，正在自动重试。"
        from desktop.host import MAX_CONCURRENT_ACCOUNTS

        snap.update(
            schema=2,
            active_account_id=self._host.active_id,
            view_account_id=self._host.view_id,
            mode=self._store.mode,
            max_concurrent_accounts=MAX_CONCURRENT_ACCOUNTS,
            global_paused=self._host.global_paused,
            active=snap.get("active", bool(self._host.active_id)),
            inactive=False,
            engine_busy=busy,
            closing=self._closing.is_set(),
            ui_error=ui_error,
        )
        snap["accounts"] = [self._summary_fields(item) for item in self._host.summaries()]
        view_id = self._host.view_id
        if not view_id and not self._host.active_id and snap["accounts"]:
            view_id = snap["accounts"][0]["id"]
            snap["view_account_id"] = view_id
        viewing_other = bool(view_id) and view_id not in (self._host.active_id, ALL_ACCOUNTS)
        try:
            snap["settings"] = self.settings(None if viewing_other else view_id)
        except Exception:
            logging.exception("Web settings read failed")
            snap["settings"] = dict(self._settings_cache)
            snap["ui_error"] = "设置无法读取，请检查本机配置后重试界面。"
        self._finalize_snapshot(snap, controls, rooms, row_account_id=self._host.active_id or "")
        if view_id and view_id not in (self._host.active_id, ALL_ACCOUNTS):
            snap["view"] = self._view_snapshot(view_id, raw=True)
        return _public(snap)

    @staticmethod
    def _load_daily_cache(root):
        try:
            saved = read_json(Path(root) / "state" / "daily-exp.json", {})
        except (OSError, ValueError):
            saved = {}
        if not isinstance(saved, dict):
            return {}, {}
        user = saved.get("user")
        return saved, (dict(user) if isinstance(user, dict) else {})

    def _view_snapshot(self, account_id, *, raw=False):
        live_engine = self._host.engine_for(account_id) if self._host is not None else None
        if live_engine is not None and not live_engine.suspended:
            try:
                live_snap = live_engine.snapshot(blocking=False)
            except Exception:
                live_snap = None
            if isinstance(live_snap, dict):
                root = self._store.account_root(account_id)
                try:
                    settings = self._cached_settings(root)
                except (OSError, ValueError):
                    settings = {key: False for key in _SETTING_FLAGS}
                    settings["coin_target"] = 5
                    settings["run_mode"] = "stable"
                    settings["check_minutes"] = 5
                summary = self._host.account_summary(account_id)
                rows = copy.deepcopy(live_snap.get("rows") or [])
                hold = live_snap.get("safety") or {"blocked": False}
                view = {
                    **self._empty_snapshot(),
                    **live_snap,
                    "schema": 2,
                    "account_id": account_id,
                    "account": live_snap.get("account") or summary.get("name", ""),
                    "account_confirmed": bool(live_snap.get("account_confirmed") or summary.get("account")),
                    "rows": rows,
                    "settings": settings if raw else _public(settings),
                    "accountInfo": {
                        "signed_in": summary.get("signed_in", False),
                        "name": live_snap.get("account") or summary.get("name", ""),
                        "confirmed": bool(live_snap.get("account_confirmed")),
                        "checked_at": live_snap.get("account_checked_at", 0),
                        "safety": hold,
                        "credentials_error": "",
                    },
                    "operations": {"controls": {}, "rooms": {}},
                    "active": True,
                    "inactive": False,
                    "engine_busy": False,
                    "closing": self._closing.is_set(),
                    "ui_error": "",
                    "notifications": {"available": False},
                }
                for row in view["rows"]:
                    row["account_id"] = account_id
                    self._prepare_room(view, row, {})
                view["recovery"] = recovery_route(view)
                view = self._attach_plan(view, settings, running=True, paused=bool(view.get("paused")))
                return view if raw else _public(view)
        root = self._store.account_root(account_id)
        try:
            status = read_json(root / "state/last-snapshot.json", {})
            if not isinstance(status, dict) or not status.get("rows"):
                status = read_json(root / "status.json", {})
        except (OSError, ValueError):
            status = {}
        if not isinstance(status, dict):
            status = {}
        summary = self._host.account_summary(account_id)
        try:
            settings = self._cached_settings(root)
        except (OSError, ValueError):
            settings = {key: False for key in _SETTING_FLAGS}
            settings["coin_target"] = 5
            settings["run_mode"] = "stable"
            settings["check_minutes"] = 5
        rows = copy.deepcopy(status.get("rows") or [])
        rows = self._inactive_rows(root, account_id, rows)
        hold = status.get("safety")
        if not isinstance(hold, dict):
            hold = {"blocked": False}
        if not hold.get("blocked") and isinstance(summary.get("safety"), dict) and summary["safety"].get("blocked"):
            hold = dict(summary["safety"])
        if summary.get("state") == "protection" and not hold.get("blocked"):
            hold = {"blocked": True, "kind": "review", "reason": "账号保护暂停"}
        if hold.get("blocked") and "steps" not in hold:
            hold = {**hold, **describe_hold(hold, load_account_members(root))}
        daily, profile = self._load_daily_cache(root)
        signed_in = bool(summary.get("signed_in", False))
        daily_user_name = str(profile.get("name") or "").strip() if isinstance(profile, dict) else ""
        account_name = (
            status.get("account")
            or (daily_user_name if signed_in else "")
            or summary.get("name", "")
        )
        confirmed = bool(
            status.get("account_checked_at")
            or summary.get("account")
            or (signed_in and daily_user_name)
        )
        checked_at = status.get("account_checked_at", 0) or (
            daily.get("updated", 0) if signed_in and daily_user_name else 0
        )
        with self._state:
            daily_running = account_id in self._inactive_daily_running
        view = {
            **self._empty_snapshot(),
            **status,
            "schema": 2,
            "account_id": account_id,
            "account": account_name,
            "account_confirmed": confirmed,
            "account_checked_at": checked_at,
            "paused": bool(settings.get("paused")),
            "safety": hold,
            "rows": rows,
            "daily": daily,
            "daily_running": daily_running,
            "today": task_day(),
            "profile": profile,
            "settings": settings if raw else _public(settings),
            "accountInfo": {
                "signed_in": signed_in,
                "name": account_name,
                "confirmed": bool(status.get("account") or confirmed),
                "checked_at": checked_at,
                "safety": hold,
                "credentials_error": "",
            },
            "operations": {"controls": {}, "rooms": {}},
            "active": False,
            "inactive": True,
            "engine_busy": False,
            "closing": self._closing.is_set(),
            "ui_error": "",
            "notifications": {"available": False},
        }
        for row in view["rows"]:
            self._prepare_room(view, row, {})
        view["recovery"] = recovery_route(view)
        return self._attach_plan(view, settings, running=False, paused=bool(view.get("paused")))

    def _credentials_present(self):
        # Inspect only the protected envelope/presence. Refreshing a page must not
        # unseal a login, migrate it, or repeatedly register secrets.
        with self._cache_lock:
            path = self._root / "credentials.json"
            signature = _signature(path)
            if signature != self._credentials_signature:
                saved = json.loads(path.read_text(encoding="utf-8-sig")) if signature else {}
                if not isinstance(saved, dict):
                    raise ValueError("Invalid credentials object")
                present = (bool(saved.get("payload") or saved.get("reference")) if is_envelope(saved)
                           else bool(saved.get("SESSDATA") and saved.get("bili_jct")))
                self._credentials_cache = present, ""
                self._credentials_signature = signature
            return self._credentials_cache

    def _account_info(self, snap):
        error = ""
        if self._store is not None and not self._active_account_id():
            present = False
        else:
            try:
                present, error = self._credentials_present()
            except (OSError, ValueError):
                logging.exception("Cannot inspect saved login")
                present, error = False, "登录信息无法读取，请重新扫码登录。"
        hold = snap.get("safety", {})
        if hold.get("kind") == "credentials":
            error = "登录信息无法读取，请重新扫码登录。"
        return {
            "signed_in": present, "name": snap.get("account", "") or "",
            "confirmed": bool(snap.get("account_confirmed")),
            "checked_at": snap.get("account_checked_at", 0), "safety": hold,
            "credentials_error": error,
        }

    def account(self):
        with self._cache_lock:
            snap = copy.deepcopy(self._last_snapshot)
        if snap is None:
            return self.snapshot()["accountInfo"]
        return _public(self._account_info(snap))

    def support_summary(self, account_id=None):
        """Use local state only. Do not run a probe, a daily task or a preview."""
        history = self.growth(8, account_id)
        if not history.get("available"):
            return {"ok": False, "error": history.get("error") or "成长记录暂时无法读取。"}
        target = history["account_id"]
        snapshot = self._view_snapshot(target, raw=True) if self._host is not None else self.snapshot()
        return _public(build_support_summary(history, snapshot))

    def growth(self, days=7, account_id=None):
        """Daily fan-medal growth for one account; never merged across accounts."""
        self._sync_active()
        if isinstance(days, str) and days.isascii() and days.isdigit():
            days = int(days)
        if type(days) is not int or isinstance(days, bool) or not 1 <= days <= 90:
            return {"available": False, "error": "时间范围需为 1 到 90 天。"}

        target = account_id if isinstance(account_id, str) and account_id else None
        if target in (None, "", ALL_ACCOUNTS):
            target = self._view_account_id()
        if target in (None, "", ALL_ACCOUNTS):
            target = self._active_account_id()
        if not target and self._store is not None:
            try:
                rows = self._store.accounts()
                target = rows[0]["id"] if rows else ""
            except AccountStoreError:
                target = ""

        root = self._root
        account_name = ""
        running = False
        paused = False
        status = ""
        if self._store is not None:
            if not target:
                return {"available": False, "error": "没有可读取的账号，请先登录。"}
            try:
                row = self._store.get(target)
                root = self._store.account_root(target)
                account_name = row.get("name", "") if isinstance(row, dict) else ""
            except (AccountStoreError, OSError, ValueError):
                return {"available": False, "error": "账号不存在或已被移除。"}
            if self._host is not None:
                try:
                    summary = self._host.account_summary(target)
                    running = bool(summary.get("running"))
                    paused = bool(summary.get("paused"))
                    state = summary.get("state") or summary.get("status")
                    status = state if isinstance(state, str) else ""
                except Exception:
                    logging.exception("Reading growth account summary failed")
        else:
            active = self._active_account_id() or ""
            if target and active and target != active:
                return {"available": False, "error": "账号不存在或已被移除。"}
            target = active or target or ""
            account_name = getattr(self._engine, "account", "") if self._engine is not None else ""
            running = bool(
                self._engine is not None
                and not self._engine.paused
                and not self._engine.suspended
            )
            paused = bool(self._engine.paused) if self._engine is not None else False

        try:
            if self._store is not None:
                members = load_account_members(root)
            else:
                members = load_members(root)
        except (OSError, ValueError, TypeError):
            members = []

        # Include the UTC+8 date so the window moves at midnight even when the
        # account is not running and no new sample rewrites the file. Both the
        # signature and the payload use one timestamp to avoid a midnight race.
        now = time.time()
        today = datetime.fromtimestamp(now, CHINA_TZ).date().isoformat()
        signature = (
            target, days, today,
            _signature(root / "state" / "growth.json"),
            _signature(root / "members.json"),
        )
        with self._cache_lock:
            cached = copy.deepcopy(self._growth_cache) if signature == self._growth_signature else None
        if cached is None:
            try:
                cached = load_history(root, target, days, members=members, now=now)
            except (OSError, ValueError, TypeError) as exc:
                logging.warning("Reading fan-medal growth failed: %s", exc)
                return {"available": False, "error": "成长记录暂时无法读取，请查看日志。"}
            with self._cache_lock:
                self._growth_signature = signature
                self._growth_cache = copy.deepcopy(cached)
        cached.update({
            "account_id": target or cached.get("account_id", ""),
            "account_name": account_name if isinstance(account_name, str) else "",
            "running": running,
            "paused": paused,
            "status": status,
            "generated_at": time.time(),
        })
        return _public(cached)

    def set_view_account(self, account_id):
        if self._host is None:
            return {"ok": False, "error": "当前版本只支持单账号。"}
        try:
            self._host.view(account_id or ALL_ACCOUNTS)
        except Exception:
            logging.exception("Switch viewed account failed account_id=%s", account_id)
            return {"ok": False, "error": "账号不存在或已被移除。"}
        self._ui.push_now()
        return {"ok": True, "view": self._host.view_id}

    def switch_account(self, account_id, exclusive=False):
        if self._host is None:
            return {"ok": False, "error": "当前版本只支持单账号。"}
        try:
            with self._mutations, self._control_mutations:
                self._host.switch_to(account_id, exclusive=bool(exclusive))
        except Exception as exc:
            logging.exception("Switch active account failed account_id=%s", account_id)
            message = _public(str(exc)) if str(exc) else "切换账号失败，请稍后重试。"
            return {"ok": False, "error": message}
        self._sync_active()
        self._ui.push_now()
        return {"ok": True, "active": self._host.active_id, "mode": self._store.mode}

    def set_account_running(self, account_id, enabled):
        if self._host is None:
            return {"ok": False, "error": "当前版本只支持单账号。"}
        if type(enabled) is not bool:
            return {"ok": False, "error": "运行状态必须为 true 或 false。"}
        try:
            with self._mutations, self._control_mutations:
                self._host.set_account_running(account_id, enabled)
        except Exception as exc:
            logging.exception("Set account running failed account_id=%s enabled=%s", account_id, enabled)
            message = _public(str(exc)) if str(exc) else "无法修改此账号的挂机状态。"
            return {"ok": False, "error": message}
        self._sync_active()
        self._ui.push_now()
        return {
            "ok": True,
            "active": self._host.active_id,
            "running": enabled,
            "mode": self._store.mode,
        }

    def set_account_paused(self, account_id, paused):
        if self._host is None:
            return {"ok": False, "error": "当前版本只支持单账号。"}
        if type(paused) is not bool:
            return {"ok": False, "error": "暂停状态必须为 true 或 false。"}
        try:
            self._host.set_account_paused(account_id, paused)
        except Exception:
            logging.exception("Set account paused failed account_id=%s", account_id)
            return {"ok": False, "error": "无法保存此账号的暂停状态。"}
        self._ui.push_now()
        return {"ok": True, "paused": paused}

    def set_global_paused(self, paused):
        if self._host is None:
            return {"ok": False, "error": "当前版本只支持单账号。"}
        if type(paused) is not bool:
            return {"ok": False, "error": "暂停状态必须为 true 或 false。"}
        try:
            self._host.set_global_paused(paused)
        except Exception:
            logging.exception("Set global paused failed")
            return {"ok": False, "error": "无法切换全局暂停。"}
        self._sync_active()
        self._ui.push_now()
        return {"ok": True, "global_paused": paused}

    def remove_account(self, account_id):
        if self._host is None:
            return {"ok": False, "error": "当前版本只支持单账号。"}
        try:
            with self._mutations, self._control_mutations:
                self._host.remove_account(account_id)
        except Exception:
            logging.exception("Remove account failed account_id=%s", account_id)
            return {"ok": False, "error": "账号不存在或无法移除。"}
        self._sync_active()
        self._ui.push_now()
        return {"ok": True}

    def set_paused(self, paused):
        if type(paused) is not bool:
            return {"ok": False, "error": "暂停状态必须为 true 或 false。"}
        return self._pause(paused)

    def toggle_pause(self):
        return self._pause(None)

    def _pause(self, value):
        host_global_paused = bool(self._host is not None and self._host.global_paused)

        def change():
            if self._host is not None and self._host.global_paused and value is not True:
                self._host.set_global_paused(False)
                self._sync_active()
                if self._engine is not None and self._engine.paused and value is False:
                    self._engine.set_paused(False)
                self._ui.push_now()
                return {"ok": True, "paused": False, "global_paused": False}
            if self._engine is None:
                return {"ok": False, "error": "当前没有正在运行的账号。"}
            paused = not bool(self._engine.paused) if value is None else value
            self._engine.set_paused(paused)
            return {"ok": True, "paused": paused}

        return self._run("pause", change, allow_without_engine=host_global_paused)

    def check_now(self):
        def check():
            self._engine.check_now()
            self._ui.push_now()
            return {"ok": True}

        return self._run("check", check)

    def _safety_target(self, account_id=None):
        active_id = self._active_account_id()
        explicit = account_id not in (None, "")
        target_id = str(account_id).strip() if explicit else active_id
        if self._store is not None and explicit and not self._store.has(target_id):
            return None, False, None
        is_active = (not target_id) or (target_id == active_id)
        engine = None
        if is_active and self._engine is not None:
            engine = self._engine
        elif target_id and self._host is not None and hasattr(self._host, "engine_for"):
            engine = self._host.engine_for(target_id)
        return target_id, is_active, engine

    def _sync_unblocked_status(self, account_id=None, *, safety=None):
        if self._store is None:
            return
        target_id = account_id or (self._host.active_id if self._host is not None else "")
        if not target_id or not self._store.has(target_id):
            return
        row = self._store.get(target_id)
        blocked = bool((safety or {}).get("blocked"))
        if not blocked and row.get("status") == "blocked":
            next_status = "ok" if self._store.has_credentials(target_id) else "needs_login"
            self._store.update(target_id, status=next_status)
        if safety is not None:
            acc_root = self._store.account_root(target_id)
            update_json(
                acc_root / "status.json",
                lambda s: {**s, "safety": safety} if isinstance(s, dict) else {"safety": safety},
                {},
            )
            last_snap = acc_root / "state" / "last-snapshot.json"
            if last_snap.is_file():
                update_json(
                    last_snap,
                    lambda s: {**s, "safety": safety} if isinstance(s, dict) else s,
                    {},
                )

    def resume_safety(self, account_id=None):
        explicit = account_id not in (None, "")

        def resume():
            target_id, is_active, engine = self._safety_target(account_id)
            if explicit and target_id is None:
                return {"ok": False, "error": "未找到对应账号。"}
            if engine is not None:
                ok, message = engine.resume_safety(confirmed=True)
                hold = engine.safety
            else:
                acc_root = self._account_root(target_id)
                app = AppContext(acc_root)
                ok, message = app.resume_safety(confirmed=True)
                hold = app.safety_status()
            if ok:
                self._sync_unblocked_status(target_id, safety=hold)
                if is_active and self._engine is not None:
                    check_now = getattr(self._engine, "check_now", None)
                    if callable(check_now):
                        check_now()
            return {"ok": bool(ok), "hold": hold, "message" if ok else "error": message}

        return self._run(
            "account_safety" if explicit else "safety",
            resume,
            allow_without_engine=explicit,
        )

    def check_safety(self, auto_resume=False, account_id=None):
        explicit = account_id not in (None, "")

        def check():
            target_id, is_active, engine = self._safety_target(account_id)
            if explicit and target_id is None:
                return {"ok": False, "error": "未找到对应账号。"}
            if engine is not None:
                result = engine.check_safety(auto_resume=bool(auto_resume))
            else:
                acc_root = self._account_root(target_id)
                app = AppContext(acc_root)
                result = app.probe_safety(auto=False, auto_resume=bool(auto_resume))
            hold = result.get("hold") or {"blocked": False}
            self._sync_unblocked_status(target_id, safety=hold)
            if (result.get("resumed") or not hold.get("blocked")) and is_active and self._engine is not None:
                check_now = getattr(self._engine, "check_now", None)
                if callable(check_now):
                    check_now()
            return result

        return self._run(
            "account_safety_check" if explicit else "safety_check",
            check,
            allow_without_engine=explicit,
        )

    def clear_room_block(self, room, capability=None):
        try:
            target_room = _positive_id(room)
        except ValueError:
            return {"ok": False, "error": "直播间号必须是正整数。"}
        if capability not in (None, "", "danmaku", "like"):
            return {"ok": False, "error": "未知的互动限制类型。"}
        cap = capability or None

        def clear():
            ok, message = self._engine.clear_room_block(target_room, cap)
            return {"ok": bool(ok), "message" if ok else "error": message}

        return self._run("clear_room_block", clear)

    def open_safety_link(self, kind="live", room=None):
        try:
            if room:
                target_room = _positive_id(room)
                url = f"https://live.bilibili.com/{target_room}"
            elif kind == "security":
                url = "https://account.bilibili.com/account/home"
            else:
                url = "https://live.bilibili.com/"
            ok = sys.modules["desktop.webui.api"].webbrowser.open(url)
        except Exception:
            logging.exception("Opening safety helper URL failed")
            ok = False
        return {"ok": bool(ok), **({} if ok else {"error": "无法打开 B 站页面，请检查默认浏览器。"})}

    def _dismiss_room_notice(self, room, kind, engine_method):
        try:
            target_room = _positive_id(room)
        except ValueError:
            return {"ok": False, "error": "直播间号必须是正整数。"}

        def clear():
            ok, message = getattr(self._engine, engine_method)(target_room)
            return {"ok": bool(ok), "message" if ok else "error": message}

        return self._run(kind, clear)

    def dismiss_task_error(self, room):
        return self._dismiss_room_notice(room, "dismiss_task_error", "dismiss_task_error")

    def dismiss_watch_warning(self, room):
        return self._dismiss_room_notice(room, "dismiss_watch_warning", "dismiss_watch_warning")

    def redo(self, room, task_type="all", preview_token=None, options=None):
        if task_type not in ("all", "danmaku", "like"):
            return {"ok": False, "error": "未知任务类型，请重新选择。"}
        if not preview_token:
            return {
                "ok": False,
                "needs_preview": True,
                "error": "请先预览并确认要执行的互动，避免未授权发言或点赞。",
            }
        return self.confirm_room_tasks(preview_token, options)

    def reconnect(self, room):
        def reconnect(row):
            ok, message = self._engine.reconnect_room(row["room"])
            return {"ok": bool(ok), "message" if ok else "error": message}

        return self._room_action(room, "reconnect", reconnect)

    def wear_medal(self, room):
        def wear(row):
            result = self._engine.application.wear(row.get("uid"))
            if result == "ok":
                self._engine.check_now()
                return {"ok": True, "message": "粉丝牌已佩戴。"}
            return {"ok": False, "error": "没有可佩戴的粉丝牌，请先同步粉丝牌。" if result == "no_medal"
                    else "佩戴失败，请核对登录状态后重试。"}

        return self._room_action(room, "wear", wear)

    def remove_member(self, room, account_id=None):
        return self.remove_members([room], account_id)

    def remove_members(self, rooms, account_id=None):
        if not isinstance(rooms, (list, tuple, set)):
            return {"ok": False, "error": "请选择要移除的主播。"}
        clean = []
        for r in rooms:
            try:
                clean.append(_positive_id(r))
            except Exception:
                pass
        if not clean:
            return {"ok": False, "error": "没有有效的主播房间号。"}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}

        def remove_all():
            root = Path(target["root"])
            current_members = read_json(root / "members.json", [])
            wanted = set(clean)
            removed_items = [m for m in current_members if m.get("room") in wanted]
            if not removed_items:
                return {"ok": False, "error": "所选主播已不在此账号的关注列表中。"}
            actual_rooms = [m["room"] for m in removed_items]
            batch_remove = getattr(target["app"], "remove_members", None)
            if callable(batch_remove):
                try:
                    removed = int(batch_remove(actual_rooms))
                except Exception:
                    logging.exception("Batch removing members failed")
                    removed = 0
            else:
                removed = 0
                for room in actual_rooms:
                    try:
                        target["app"].remove_member(room)
                        removed += 1
                    except Exception:
                        logging.exception("Removing member failed: %s", room)
            self._reload_target_members(target)
            self._write_activity(root, {
                "type": "members_changed", "source": "manual",
                "summary": f"移除 {removed} 位主播：{'、'.join(m.get('name', '') for m in removed_items[:8])}",
            })
            undo_token = self._previews.issue("undo_remove", target["id"], {
                "account_id": target["id"], "members": removed_items,
            }, ttl=120) if removed else None
            return {
                "ok": True, "count": removed, "removed_members": removed_items,
                "undo_token": undo_token, "account_id": target["id"],
            }

        return self._run("remove", remove_all, allow_without_engine=True)

    def undo_remove_members(self, token, account_id=None):
        payload = self._previews.peek(token, "undo_remove")
        if not payload or (account_id and str(account_id) != str(payload["account_id"])):
            return {"ok": False, "error": "撤销已过期或不属于当前账号。"}
        target = self._account_target(payload["account_id"])
        if not target:
            return {"ok": False, "error": "原账号不存在或已被移除。"}

        def undo():
            if not self._previews.consume(token, "undo_remove"):
                return {"ok": False, "error": "撤销已使用。"}
            target["app"].add_members(payload["members"])
            self._reload_target_members(target)
            return {"ok": True, "count": len(payload["members"]), "message": f"已恢复 {len(payload['members'])} 位主播"}

        return self._run("undo_remove", undo, allow_without_engine=True)

    def open_room(self, room):
        try:
            room = _positive_id(room)
            ok = sys.modules["desktop.webui.api"].webbrowser.open(f"https://live.bilibili.com/{room}")
        except Exception:
            logging.exception("Opening live room failed")
            ok = False
        return {"ok": bool(ok), **({} if ok else {"error": "无法打开直播间，请检查默认浏览器。"})}

