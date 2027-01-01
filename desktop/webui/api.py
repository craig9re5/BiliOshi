"""Deliberate JSON-only endpoints for the local WebView renderer.

pywebview recursively inspects public attributes, so every object owned by this
bridge is private. Network calls stay in AppContext and accepted IO is drained
before the host closes the Engine.
"""

import base64
from collections import OrderedDict
from contextlib import nullcontext
import copy
from datetime import datetime
from functools import lru_cache
import io
import json
import logging
import math
import os
import re
import threading
import time
import webbrowser
from pathlib import Path

from bilioshi.accounts import ALL_ACCOUNTS, AccountStoreError
from bilioshi.application import AppContext
from bilioshi.diagnostics_bundle import collect_diagnostic_preview, export_diagnostic_bundle
from bilioshi.growth import CHINA_TZ, load_history
from bilioshi.members import load_account_members, load_members
from bilioshi.operating_mode import PROFILES, profile_for
from bilioshi.redaction import _SECRET_KEYS, redact, redact_paths
from bilioshi.runtime import APP_VERSION, file_stat_signature, read_json, task_day, update_json
from bilioshi.safety import describe_hold, format_task_errors
from bilioshi.secret_store import is_envelope
from bilioshi.services.watch_diagnosis import diagnose_watch
from bilioshi.updater import load_updater_settings, save_updater_settings, updater_settings_path
from desktop.interaction import action_reason, recovery_route
from desktop.storage import load_config
from desktop.webui.api_accounts import _ApiAccountsMixin
from desktop.webui.api_daily import _ApiDailyMixin
from desktop.webui.api_plans import _ApiPlanMixin
from desktop.webui.api_helpers import (
    CLOSE_BEHAVIORS,
    _EXCEPTION_NAME,
    _SECRET_FIELDS,
    _SETTING_FLAGS,
    _classify_key,
    _png_bytes_uri,
    _png_uri,
    _positive_id,
    _public,
    _qr_data_uri,
    _signature,
    load_ui_prefs,
    ui_prefs_path,
)
from desktop.webui.api_system import _ApiSystemMixin
from desktop.webui.qr_bridge import QrBridge
from desktop.webui.previews import PreviewStore

_AUTOSTART_TTL = 30.0


_PENDING_MESSAGES = {
    "redo": "正在补齐任务", "wear": "正在佩戴粉丝牌", "reconnect": "正在请求重连",
    "remove": "正在移除主播", "settings": "正在保存并应用设置", "pause": "正在调整挂机状态",
    "check": "正在请求检查", "safety": "正在检查账号并解除保护暂停",
    "safety_check": "正在检测账号状态", "logout": "正在退出登录",
    "account_safety": "正在检查账号并解除保护暂停",
    "account_safety_check": "正在检测账号状态",
    "clear_room_block": "正在解除该直播间互动限制",
    "dismiss_task_error": "正在清除任务提醒",
    "dismiss_watch_warning": "正在清除收益提醒",
    "add": "正在添加主播", "import": "正在导入粉丝牌主播",
    "run_daily": "正在执行每日签到", "refresh_daily": "正在刷新签到进度",
    "export_diagnostic": "正在导出脱敏诊断包",
    "check_update": "正在检查版本更新",
    "apply_update": "正在重启并安装更新",
    "save_mobile_sync": "正在保存手机只读同步设置",
    "sync_mobile_now": "正在同步手机只读快照",
}
# These operations always touch the active Engine. A view of another account
# must stay read-only rather than silently mutating the running account.
_ACTIVE_VIEW_ONLY = {
    "check", "pause", "safety", "safety_check", "clear_room_block",
    "dismiss_task_error", "dismiss_watch_warning",
}


class Api(_ApiAccountsMixin, _ApiDailyMixin, _ApiPlanMixin, _ApiSystemMixin):
    """Exposed as window.pywebview.api; public members are endpoints only."""

    def __init__(self, engine, ui, *, updater=None, mobile_sync=None):
        self._host = engine if hasattr(engine, "active_engine") and hasattr(engine, "store") else None
        self._host_root = Path(engine.root)
        self._store = self._host.store if self._host is not None else None
        self._engine = self._host.active_engine() if self._host is not None else engine
        self._ui = ui
        self._updater = updater
        self._mobile_sync = mobile_sync
        self._root = Path(self._engine.root) if self._engine is not None else self._host_root
        self._mutations = threading.RLock()
        self._control_mutations = threading.RLock()
        self._state = threading.Condition(threading.RLock())
        self._closing = threading.Event()
        self._active = 0
        self._rev = 0
        self._room_operations, self._controls = {}, {}
        self._inactive_daily_running = set()
        self._settle_timers = {}
        self._inactive_daily_settle_delay = 15.0
        self._snapshot_lock = threading.Lock()
        self._cache_lock = threading.RLock()
        self._last_snapshot = None
        self._ui_error = ""
        self._settings_signature = object()
        self._settings_cache = {}
        self._settings_caches = {}
        self._autostart_cache = None
        self._autostart_checked_at = 0.0
        try:
            from desktop.supervisor import read_unclean_exit

            self._unclean_exit = read_unclean_exit(self._host_root)
        except Exception:
            self._unclean_exit = None
        self._credentials_signature = object()
        self._credentials_cache = (False, "")
        self._medals_cache = None
        self._growth_signature = None
        self._growth_cache = None
        self._member_uids_cache = {}
        self._avatars = OrderedDict()
        self._qr = QrBridge(self, qr_data_uri_fn=lambda url: _qr_data_uri(url), public_fn=_public)
        self._previews = PreviewStore()

    @property
    def _qr_lock(self):
        return self._qr._lock

    @property
    def _qr_generation(self):
        return self._qr._generation

    @_qr_generation.setter
    def _qr_generation(self, value):
        self._qr._generation = value

    @property
    def _qr_session(self):
        return self._qr._session

    @_qr_session.setter
    def _qr_session(self, value):
        self._qr._session = value

    @property
    def _qr_cancel_event(self):
        return self._qr._cancel_event

    @_qr_cancel_event.setter
    def _qr_cancel_event(self, value):
        self._qr._cancel_event = value

    @property
    def _qr_target(self):
        return self._qr._target

    @_qr_target.setter
    def _qr_target(self, value):
        self._qr._target = value

    def _sync_active(self):
        if self._host is None:
            return
        engine = self._host.active_engine()
        if engine is self._engine:
            return
        self._engine = engine
        self._root = Path(engine.root) if engine is not None else self._host_root
        with self._cache_lock:
            self._last_snapshot = None
            self._settings_signature = object()
            self._settings_cache = {}
            self._settings_caches.clear()
            self._credentials_signature = object()
            self._credentials_cache = (False, "")
            self._medals_cache = None
            self._growth_signature = None
            self._growth_cache = None
            for key in [k for k in self._avatars if not (isinstance(k, tuple) and k[:1] == ("anchor",))]:
                self._avatars.pop(key, None)

    def _active_account_id(self):
        if self._host is not None:
            return self._host.active_id
        return getattr(self._engine, "account_id", "") or ""

    def _view_account_id(self):
        if self._host is not None:
            return self._host.view_id
        return self._active_account_id()

    def _account_root(self, account_id=None):
        account_id = account_id or self._view_account_id()
        if self._store is not None and account_id and account_id != ALL_ACCOUNTS:
            return self._store.account_root(account_id)
        return self._root

    def _view_is_active(self):
        if self._host is None:
            return True
        return self._host.view_id in (None, self._host.active_id)

    def _view_allows_active_action(self, kind):
        """The all-accounts dashboard may check the running account."""
        if self._host is None:
            return True
        if self._host.view_id == ALL_ACCOUNTS:
            return kind == "check"
        return self._view_is_active()

    def _empty_snapshot(self):
        return {
            "version": APP_VERSION,
            "account": "",
            "account_confirmed": False,
            "account_checked_at": 0,
            "paused": False,
            "safety": {"blocked": False},
            "rows": [],
            "daily": {},
            "daily_running": False,
            "profile": {},
            "checking": False,
            "error": "",
            "active": False,
            "inactive": True,
        }

    def _update_snapshot(self):
        if self._updater is not None:
            try:
                return self._updater.snapshot()
            except Exception:
                logging.exception("Updater snapshot failed")
        cfg = load_updater_settings(self._host_root)
        return {
            "status": "idle",
            "auto_update": cfg["auto_update"],
            "current_version": APP_VERSION,
            "latest_version": "",
            "ready_version": "",
            "notes": "",
            "last_checked_at": 0.0,
            "error": "",
            "can_self_update": False,
            "self_update_reason": "",
            "waiting_reason": "",
        }

    def _mobile_sync_snapshot(self):
        if self._mobile_sync is not None:
            try:
                return self._mobile_sync.status()
            except Exception:
                logging.exception("Mobile sync snapshot failed")
        from desktop.mobile_sync import load_mobile_sync_public_settings

        try:
            cfg = load_mobile_sync_public_settings(self._host_root)
        except Exception:
            logging.exception("Mobile sync settings read failed")
            cfg = {"enabled": False, "endpoint": "", "interval_seconds": 180, "anonymous": False, "has_token": False}
        return {
            **cfg,
            "syncing": False,
            "last_sync_at": 0.0,
            "last_attempt_at": 0.0,
            "last_result": "",
            "last_error": "",
            "consecutive_failures": 0,
            "next_sync_at": 0.0,
        }

    # Snapshot construction never waits for the Engine's monitor/control lock.
    def _copy_state_locked(self):
        """Return active control/room operation state after expiring settled messages."""
        with self._state:
            now = time.time()
            expired = [
                k for k, op in self._room_operations.items()
                if not op.get("pending") and op.get("finished") and now - op["finished"] > 20
            ]
            for k in expired:
                self._room_operations.pop(k, None)
            return copy.deepcopy(self._controls), copy.deepcopy(self._room_operations), self._ui_error

    def _poll_engine_snapshot(self):
        busy, failed = True, False
        if self._engine is not None and self._snapshot_lock.acquire(blocking=False):
            try:
                try:
                    fresh = self._engine.snapshot(blocking=False)
                    if fresh is not None:
                        if not (fresh.get("safety") or {}).get("blocked"):
                            self._sync_unblocked_status()
                        with self._cache_lock:
                            self._last_snapshot = fresh
                        busy = False
                except Exception:
                    logging.exception("Web snapshot failed")
                    failed = True
            finally:
                self._snapshot_lock.release()
        return busy, failed

    def _prepare_room(self, snap, row, operation):
        row["operation"] = operation
        row["actions"] = {
            action: self._room_reason(snap, row, action, operation.get("pending", False))
            for action in ("open", "redo", "reconnect", "wear", "remove")
        }
        row["watch_diagnosis"] = diagnose_watch(snap, row)

    def _finalize_snapshot(self, snap, controls, rooms, *, row_account_id=None):
        snap["accountInfo"] = self._account_info(snap)
        snap["operations"] = {
            "controls": controls,
            "rooms": {str(key): value for key, value in rooms.items()},
        }
        for row in snap.get("rows", []):
            if row_account_id is not None:
                row["account_id"] = row_account_id
            self._prepare_room(snap, row, rooms.get(row.get("room"), {}))
        snap["recovery"] = recovery_route(snap)
        snap["notifications"] = {"available": False}
        snap["version"] = snap.get("version") or APP_VERSION
        snap["update"] = self._update_snapshot()
        snap["mobile_sync"] = self._mobile_sync_snapshot()
        with self._cache_lock:
            snap["unclean_exit"] = dict(self._unclean_exit) if isinstance(self._unclean_exit, dict) else None
        from bilioshi.services.account_plan import account_plan_summary

        settings = snap.get("settings") if isinstance(snap.get("settings"), dict) else {}
        snap["plan"] = account_plan_summary(
            settings,
            running=bool(snap.get("active") and not snap.get("inactive") and not snap.get("paused")),
            paused=bool(snap.get("paused") or snap.get("global_paused")),
        )
        from bilioshi.services.daily_preview import summarize_daily_plan

        snap["daily_plan"] = summarize_daily_plan(
            snap.get("daily"), settings, snap.get("today") or task_day()
        )
        return snap

    def snapshot(self):
        self._sync_active()
        if self._host is not None:
            return self._multi_snapshot()
        busy, failed = self._poll_engine_snapshot()
        with self._cache_lock:
            snap = copy.deepcopy(self._last_snapshot) if self._last_snapshot is not None else {
                "account": "", "account_confirmed": False, "account_checked_at": 0,
                "paused": bool(self._engine.paused), "safety": {"blocked": False},
                "rows": [], "checking": False, "error": "",
            }
        controls, rooms, ui_error = self._copy_state_locked()
        if failed:
            ui_error = "界面刷新失败，正在自动重试。"
        snap.update(engine_busy=busy, closing=self._closing.is_set(), ui_error=ui_error)
        try:
            snap["settings"] = self.settings()
        except Exception:
            logging.exception("Web settings read failed")
            snap["settings"] = dict(self._settings_cache)
            snap["ui_error"] = "设置无法读取，请检查本机配置后重试界面。"
        self._finalize_snapshot(snap, controls, rooms)
        return _public(snap)

    def _cached_autostart(self, *, force=False):
        with self._cache_lock:
            if (
                not force
                and self._autostart_cache is not None
                and (time.monotonic() - self._autostart_checked_at) < _AUTOSTART_TTL
            ):
                return self._autostart_cache
        try:
            from desktop.windows import is_autostart_enabled

            value = bool(is_autostart_enabled())
        except Exception:
            logging.exception("Cannot read Windows autostart status")
            value = False
        with self._cache_lock:
            self._autostart_cache = value
            self._autostart_checked_at = time.monotonic()
        return value

    def _read_settings(self, root):
        config, _ = load_config(root)
        value = {key: config.get(key, False) for key in _SETTING_FLAGS}
        value["coin_target"] = max(0, min(5, int(config.get("coin_target", 5))))
        value["run_mode"] = config.get("run_mode", "stable")
        value["check_minutes"] = profile_for(value["run_mode"]).check_minutes
        value["auto_update"] = load_updater_settings(self._host_root)["auto_update"]
        value["autostart"] = self._cached_autostart()
        value["close_behavior"] = load_ui_prefs(self._host_root)["close_behavior"]
        return value

    def _cached_settings(self, root):
        key = str(root)
        signature = (
            _signature(root / "settings.json"),
            _signature(root / "members.json"),
            _signature(updater_settings_path(self._host_root)),
            _signature(ui_prefs_path(self._host_root)),
        )
        with self._cache_lock:
            cached = self._settings_caches.get(key)
            if cached is not None and cached[0] == signature:
                if root == self._root:
                    self._settings_cache = cached[1]
                    self._settings_signature = signature
                return dict(cached[1])
        value = self._read_settings(root)
        with self._cache_lock:
            if len(self._settings_caches) >= 32:
                self._settings_caches.clear()
            self._settings_caches[key] = (signature, value)
            if root == self._root:
                self._settings_cache = value
                self._settings_signature = signature
        return dict(value)

    def settings(self, account_id=None):
        root = self._account_root(account_id) if account_id else self._root
        if self._store is not None and not (root / "settings.json").exists():
            from desktop.storage import initialize

            initialize(root, [])
        return self._cached_settings(root)
















    def ready(self):
        try:
            return {"ok": bool(self._ui.renderer_ready())}
        except Exception:
            logging.exception("Renderer ready handshake failed")
            return {"ok": False, "error": "界面尚未就绪，请重试界面。"}

    def refresh(self):
        with self._state:
            self._ui_error = ""
        self._ui.push_now()
        return {"ok": True}

    # Room writes and controls have separate serial lanes. Reservations happen
    # first so duplicate room actions cannot queue behind a slow network call.
    def _run(self, kind, operation, *, room=None, policy=None, mutating=True,
             allow_without_engine=False, sanitize_exceptions=True, row_account_id=None):
        self._sync_active()
        if self._engine is None and not allow_without_engine:
            return {"ok": False, "error": "当前没有正在运行的账号。"}
        if (room is not None and self._host is not None and row_account_id is None
                and not self._view_is_active()) or (
                kind in _ACTIVE_VIEW_ONLY and not self._view_allows_active_action(kind)):
            return {"ok": False, "error": "此账号当前未运行，切换到该账号后才能执行操作。"}
        with self._state:
            if self._closing.is_set():
                return {"ok": False, "error": "正在退出，当前不接受新操作。"}
            states, key = (self._room_operations, room) if room is not None else (self._controls, kind)
            if states.get(key, {}).get("pending"):
                return {"ok": False, "error": "该直播间已有操作正在执行，请等待结果。" if room is not None
                        else "该操作正在执行，请等待结果。"}
            states[key] = {"kind": kind, "pending": True,
                           "message": _PENDING_MESSAGES.get(kind, "正在处理，请稍候"), "started": time.time()}
            self._active += 1
            self._rev += 1
        self._ui.push_now()
        result = {"ok": False, "error": "操作未成功，请重试或查看日志。"}
        try:
            # Pause/reconnect/check remain usable while a room task waits on IO.
            # Engine and task services own the actual shared-data locks.
            control = kind in {
                "pause", "check", "settings", "safety", "safety_check",
                "account_safety", "account_safety_check", "clear_room_block",
                "dismiss_task_error", "dismiss_watch_warning",
                "reconnect", "remove", "logout", "check_update", "apply_update",
                "save_mobile_sync", "sync_mobile_now",
                "onboarding", "room_scope",
            }
            lock = self._control_mutations if control else self._mutations
            with lock if mutating else nullcontext():
                if self._closing.is_set():
                    result = {"ok": False, "error": "程序正在退出，尚未开始的操作已取消。"}
                else:
                    row = None
                    reason = ""
                    if room is not None:
                        snap = (self._view_snapshot(row_account_id, raw=True)
                                if row_account_id is not None and self._store is not None
                                else self.snapshot())
                        row = next((item for item in snap.get("rows", []) if item.get("room") == room), {})
                        reason = self._room_reason(snap, row, policy or kind)
                    returned = ({"ok": False, "error": reason} if reason else
                                operation(row) if room is not None else operation())
                    result = _public(returned, sanitize_exceptions=sanitize_exceptions)
        except Exception:
            logging.exception("Web action failed action=%s room=%s", kind, room)
            result = {"ok": False, "error": "操作未成功，请重试或查看日志。"}
        finally:
            with self._state:
                states[key].update(
                    pending=False,
                    ok=bool(result.get("ok")),
                    finished=time.time(),
                    message=result.get("message") or result.get("error", ""),
                )
                # Reads need no persistent operation history, and avatar queries
                # must not grow controls without bound.
                if not mutating:
                    states.pop(key, None)
                self._active -= 1
                self._rev += 1
                self._state.notify_all()
            self._ui.push_now()
        return result

    @staticmethod
    def _room_reason(snap, row, action, pending=False):
        if action != "remove":
            return action_reason(snap, row, action, pending=pending)
        if not row or not row.get("room"):
            return "请先选择主播。"
        if snap.get("closing"):
            return "正在退出，当前不接受新操作。"
        return "该直播间已有操作正在执行，请等待结果。" if pending else ""

    def _room_action(self, room, kind, operation):
        try:
            room = _positive_id(room)
        except ValueError:
            return {"ok": False, "error": "直播间编号无效，请重新选择主播。"}
        return self._run(kind, operation, room=room)









































    # QR login lifecycle delegates to QrBridge; private seams stay available for tests.
    def _cancel_qr(self):
        return self._qr.cancel()

    def qr_start(self, account_id=None):
        return self._qr.start(account_id)

    def qr_refresh(self, account_id=None):
        return self._qr.start(account_id)

    def _complete_login(self, uid, account, profile, cookies, context, target_id):
        return self._qr.complete_login(uid, account, profile, cookies, context, target_id)

    def _qr_poll(self, generation, session, cancel):
        return self._qr.poll(generation, session, cancel)

    def qr_cancel(self):
        return {"ok": True, "generation": self._cancel_qr()}

    def logout(self, account_id=None):
        self._cancel_qr()

        def logout():
            self._cancel_qr()
            if self._store is not None:
                target = account_id or self._active_account_id() or self._view_account_id()
                if not target:
                    return {"ok": False, "error": "当前没有可退出的账号。"}
                try:
                    self._store.clear_credentials(target)
                except Exception:
                    logging.exception("Account logout failed account_id=%s", target)
                    return {"ok": False, "error": "退出登录失败，请稍后重试。"}
                from desktop.avatars import clear_account_profile

                clear_account_profile(self._store.account_root(target))
                if self._host is not None:
                    self._host.reload_account(target)
                    self._sync_active()
                with self._cache_lock:
                    self._avatars.clear()
                self._ui.push_now()
                return {"ok": True}
            from bilioshi.runtime import save_login
            from desktop.avatars import clear_account_profile

            save_login("", "", self._root / "credentials.json")
            clear_account_profile(self._root)
            with self._cache_lock:
                for key in [key for key in self._avatars if isinstance(key, tuple)]:
                    self._avatars.pop(key, None)
            self._ui.apply_settings()
            return {"ok": True}

        return self._run("logout", logout, allow_without_engine=True)

    def _set_ui_error(self, message):
        with self._state:
            self._ui_error = message
            self._rev += 1

    def _io_finished(self):
        with self._state:
            self._active -= 1
            self._state.notify_all()

    def _begin_shutdown(self):
        # Match _run's admission lock so shutdown cannot overlook an accepted call.
        with self._state:
            self._closing.set()
        self._cancel_settle_timers()
        self._cancel_qr()

    def _wait_for_io(self, timeout=15.0):
        with self._state:
            finished = self._state.wait_for(lambda: self._active == 0, timeout=timeout)
            if not finished:
                logging.warning("Shutdown IO wait timed out with %s active calls remaining", self._active)
            return finished







