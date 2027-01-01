"""Settings, diagnostics, updater, mobile sync, and window endpoints mixin for Api."""

import logging
import os
import sys

from bilioshi.accounts import ALL_ACCOUNTS
from bilioshi.diagnostics_bundle import collect_diagnostic_preview, export_diagnostic_bundle
from bilioshi.operating_mode import PROFILES, profile_for
from bilioshi.services.account_plan import coin_permission_expanded
from bilioshi.redaction import redact, redact_paths
from bilioshi.runtime import APP_VERSION, update_json
from bilioshi.updater import save_updater_settings
from desktop.storage import load_config
from desktop.webui.api_helpers import CLOSE_BEHAVIORS, _SETTING_FLAGS, load_ui_prefs, save_ui_prefs


class _ApiSystemMixin:
    def _auto_coin_ticket_error(self, token, target_id, merged):
        entry = self._previews.peek(token, "auto_coin")
        expected = {
            key: bool(merged.get(key))
            for key in ("auto_daily_exp", "do_coin", "prefer_medals", "coin_with_like")
        }
        expected["coin_target"] = int(merged.get("coin_target", 5) or 0)
        if (
            not entry
            or str(entry.get("account_id")) != str(target_id)
            or entry.get("settings") != expected
        ):
            return "开启或提高自动投币额度前，请先确认授权预览。"
        return ""

    def save_settings(self, changes, account_id=None, authorization_token=None):
        if not isinstance(changes, dict) or set(changes) - {*_SETTING_FLAGS, "coin_target", "run_mode", "check_minutes", "close_behavior"}:
            return {"ok": False, "error": "设置格式无效，请重新打开设置。"}
        for key in _SETTING_FLAGS:
            if key in changes and type(changes[key]) is not bool:
                return {"ok": False, "error": "设置开关无效，请重新切换后保存。"}
        payload = dict(changes)
        app_autostart = payload.pop("autostart", None)
        app_auto_update = payload.pop("auto_update", None)
        app_close_behavior = payload.pop("close_behavior", None)
        if app_close_behavior is not None and app_close_behavior not in CLOSE_BEHAVIORS:
            return {"ok": False, "error": "关闭窗口行为无效，请选择每次询问、隐藏到托盘或直接退出。"}
        if self._store is None and app_autostart is not None:
            # Legacy single-root settings historically stored this flag too.
            payload["autostart"] = app_autostart
        global_only = not payload
        target_id = account_id or self._view_account_id() or self._active_account_id()
        if target_id == ALL_ACCOUNTS:
            target_id = self._active_account_id()
        target_root = self._root
        has_target_account = False
        try:
            if target_id:
                if self._store is not None:
                    self._store.get(target_id)
                target_root = self._account_root(target_id)
                has_target_account = True
            elif self._store is None:
                has_target_account = True
        except Exception:
            if not global_only:
                logging.exception("Target account lookup failed for settings account_id=%s", target_id)
                return {"ok": False, "error": "账号不存在或已被移除。"}
            target_id = None
            target_root = self._root
        if "coin_target" in payload:
            val = payload["coin_target"]
            if isinstance(val, str) and val.isascii() and val.isdigit():
                val = int(val)
            if type(val) is not int or not 0 <= val <= 5:
                return {"ok": False, "error": "每日投币数需为 0 到 5 之间的整数。"}
            payload["coin_target"] = val
        if "run_mode" in payload and (
            not isinstance(payload["run_mode"], str) or payload["run_mode"] not in PROFILES
        ):
            return {"ok": False, "error": "运行模式必须为稳健或激进。"}
        if "check_minutes" in payload:
            value = payload["check_minutes"]
            if isinstance(value, str) and value.isascii() and value.isdigit():
                value = int(value)
            if type(value) is not int or not 1 <= value <= 1440:
                return {"ok": False, "error": "检查间隔需为 1 到 1440 之间的整数分钟。"}
            payload["check_minutes"] = value
        if "run_mode" in payload:
            payload["check_minutes"] = profile_for(payload["run_mode"]).check_minutes

        def save():
            if has_target_account and self._store is not None and not (target_root / "settings.json").exists():
                from desktop.storage import initialize

                initialize(target_root, [])

            def change(_):
                # Normalize legacy danmaku/live_likes before removing their keys.
                config, _members = load_config(target_root)
                if self._store is not None:
                    config.pop("autostart", None)
                return {**config, **payload}

            try:
                if has_target_account:
                    current_config, _ = load_config(target_root)
                    merged_config = {**current_config, **payload}
                    if coin_permission_expanded(current_config, merged_config):
                        ticket_error = self._auto_coin_ticket_error(
                            authorization_token, target_id, merged_config
                        )
                        if ticket_error:
                            return {
                                "ok": False,
                                "needs_authorization": True,
                                "error": ticket_error,
                            }
                        if not self._previews.consume(authorization_token, "auto_coin"):
                            return {"ok": False, "needs_authorization": True, "error": "授权预览已使用，请重新确认。"}
                    if payload or (target_root / "settings.json").exists():
                        update_json(target_root / "settings.json", change, {})
                    if {"auto_daily_exp", "do_coin", "coin_target", "auto_watch"} & set(payload):
                        self._write_activity(target_root, {
                            "type": "plan_changed",
                            "source": "manual",
                            "summary": "每日签到或直播运行设置已更新",
                        })
                if app_close_behavior is not None:
                    save_ui_prefs(self._host_root, close_behavior=app_close_behavior)
                if app_auto_update is not None:
                    if self._updater is not None:
                        self._updater.set_auto_update(app_auto_update)
                    else:
                        save_updater_settings(self._host_root, auto_update=app_auto_update)
                if app_auto_update is not None or app_close_behavior is not None:
                    with self._cache_lock:
                        self._settings_signature = object()
                        self._settings_caches.clear()
                elif payload and has_target_account:
                    with self._cache_lock:
                        self._settings_caches.pop(str(target_root), None)
            except (OSError, ValueError, RuntimeError):
                logging.exception("Saving web settings failed")
                return {"ok": False, "error": "设置未能保存，请检查本机文件权限和配置。"}
            warning = ""
            if app_autostart is not None:
                try:
                    from desktop.windows import set_autostart

                    if not set_autostart(app_autostart):
                        warning = "设置已保存并应用，但 Windows 自启动未能修改。"
                except Exception:
                    logging.exception("Autostart change failed")
                    warning = "设置已保存并应用，但 Windows 自启动未能修改。"
                with self._cache_lock:
                    self._autostart_cache = None
                    self._autostart_checked_at = 0.0
                    self._settings_signature = object()
                    self._settings_caches.clear()
            active_id = self._active_account_id()
            if has_target_account and target_id == active_id:
                try:
                    self._ui.apply_settings()
                except Exception:
                    logging.exception("Applying saved web settings failed")
                    return {"ok": False, "saved": True, "error": "设置已保存，但应用失败，请重试保存或查看日志。"}
            else:
                if has_target_account and self._host is not None and target_id:
                    bg_engine = self._host.engine_for(target_id)
                    if bg_engine is not None and not bg_engine.suspended:
                        try:
                            bg_engine.reload_settings()
                        except Exception:
                            logging.exception("Applying background account settings failed account_id=%s", target_id)
                self._ui.push_now()
            result = {"ok": True}
            if app_close_behavior is not None:
                result["close_behavior"] = app_close_behavior
            if warning:
                result["warning"] = warning
            return result

        return self._run("settings", save, allow_without_engine=True)

    def open_logs(self, account_id=None):
        try:
            if not account_id or account_id == ALL_ACCOUNTS:
                root = self._host_root if self._host is not None else self._root
            else:
                root = self._account_root(account_id)
        except Exception:
            logging.exception("Open logs lookup failed account_id=%s", account_id)
            return {"ok": False, "error": "账号不存在或已被移除。"}
        try:
            logs_dir = root / "logs"
            logs_dir.mkdir(parents=True, exist_ok=True)
            os.startfile(str(logs_dir))
        except (OSError, AttributeError):
            logging.exception("Opening log directory failed")
            return {"ok": False, "error": "无法打开日志目录。"}
        return {"ok": True}

    def open_exports(self):
        host_root = self._host_root if self._host is not None else self._root
        exports_dir = host_root / "exports"
        try:
            exports_dir.mkdir(parents=True, exist_ok=True)
            os.startfile(str(exports_dir))
        except (OSError, AttributeError):
            logging.exception("Opening diagnostic exports directory failed")
            return {"ok": False, "error": "无法打开诊断包导出目录。"}
        return {"ok": True}

    def report_client_error(self, errors=None):
        """Log scrubbed WebView2 frontend errors into desktop/errors logs."""
        items = [errors] if isinstance(errors, str) else list(errors) if isinstance(errors, (list, tuple)) else []
        logged = 0
        for raw in items[:20]:
            text = redact_paths(redact(str(raw))).strip()
            if not text:
                continue
            sys.modules["desktop.webui.api"].logging.warning("WebUI frontend error: %s", text[:500])
            logged += 1
        return {"ok": True, "count": logged}

    def _diagnostic_roots(self):
        host_root = self._host_root if self._host is not None else self._root
        if self._store is None:
            return host_root, None
        roots = {}
        try:
            for row in self._store.accounts():
                roots[row["id"]] = self._store.account_root(row["id"])
        except Exception:
            logging.exception("Collecting account roots for diagnostics failed")
        return host_root, roots

    def diagnostic_preview(self, account_id=None, anonymize=True):
        if type(anonymize) is not bool:
            return {"ok": False, "error": "脱敏选项无效，请重新勾选。"}
        target_id = account_id if account_id not in ("", ALL_ACCOUNTS) else None

        def preview():
            host_root, account_roots = self._diagnostic_roots()
            return collect_diagnostic_preview(
                host_root,
                account_id=target_id,
                account_roots=account_roots,
                anonymize=anonymize,
                ui_mode="webview2",
            )

        return self._run(
            "diagnostic_preview",
            preview,
            mutating=False,
            allow_without_engine=True,
            sanitize_exceptions=False,
        )

    def export_diagnostic(self, options=None):
        if options is None:
            options = {}
        if not isinstance(options, dict):
            return {"ok": False, "error": "诊断包参数格式无效。"}
        anonymize = options.get("anonymize", True)
        include_state = options.get("include_state", True)
        if type(anonymize) is not bool or type(include_state) is not bool:
            return {"ok": False, "error": "诊断包选项无效，请重新勾选。"}
        account_id = options.get("account_id")
        target_id = account_id if account_id not in ("", ALL_ACCOUNTS) else None

        def export():
            host_root, account_roots = self._diagnostic_roots()
            result = export_diagnostic_bundle(
                host_root,
                account_id=target_id,
                account_roots=account_roots,
                anonymize=anonymize,
                include_state=include_state,
                ui_mode="webview2",
            )
            logging.info(
                "Exported diagnostic bundle file=%s anonymized=%s include_state=%s included=%s",
                result.get("filename"),
                anonymize,
                include_state,
                len(result.get("included_files", [])),
            )
            return result

        return self._run(
            "export_diagnostic",
            export,
            mutating=False,
            allow_without_engine=True,
            sanitize_exceptions=False,
        )

    def get_ui_prefs(self):
        return {"ok": True, **load_ui_prefs(self._host_root)}

    def set_theme_hint(self, bg):
        try:
            prefs = save_ui_prefs(self._host_root, theme_bg_hint=bg)
            return {"ok": True, "theme_bg_hint": prefs["theme_bg_hint"]}
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        except (OSError, RuntimeError):
            logging.exception("Saving theme background hint failed")
            return {"ok": False, "error": "主题背景偏好保存失败，请检查文件权限。"}

    def resolve_close_choice(self, action, remember=False):
        if action not in ("tray", "exit"):
            return {"ok": False, "error": "未知关闭操作。"}
        if type(remember) is not bool:
            return {"ok": False, "error": "记住选择选项无效，请重新勾选。"}
        try:
            handler = getattr(self._ui, "resolve_close_choice", None)
            if callable(handler):
                return handler(action, remember)
            if remember:
                save_ui_prefs(self._host_root, close_behavior=action)
            if action == "tray":
                ok = self._ui.close_window() if hasattr(self._ui, "close_window") else True
                return {"ok": ok is not False, "action": "tray", "close_behavior": load_ui_prefs(self._host_root)["close_behavior"]}
            ok = self._ui.quit() if hasattr(self._ui, "quit") else True
            return {"ok": ok is not False, "action": "exit", "close_behavior": load_ui_prefs(self._host_root)["close_behavior"]}
        except Exception:
            logging.exception("Resolving close choice failed")
            return {"ok": False, "error": "窗口操作失败，请重试。"}

    def window(self, action):
        try:
            if action == "state":
                return self._ui.window_state()
            methods = {"minimize": self._ui.minimize, "maximize": self._ui.toggle_maximize,
                       "close": self._ui.close_window, "show": self._ui.show,
                       "exit": self._ui.quit, "quit": self._ui.quit}
            method = methods.get(action)
            if method is None:
                return {"ok": False, "error": "未知窗口操作。"}
            result = method()
            return {"ok": result is not False}
        except Exception:
            logging.exception("Window action failed")
            return {"ok": False, "error": "窗口操作失败，请重试。"}

    def set_caption_exclude(self, width_px):
        setter = getattr(self._ui, "set_caption_exclude", None)
        if setter is None:
            return {"ok": False}
        return {"ok": bool(setter(width_px))}

    def quit(self):
        return self.window("quit")

    def version(self):
        return {"version": APP_VERSION}

    def check_update(self):
        def check():
            updater = self._updater
            if updater is None:
                from desktop.updater import DesktopUpdater

                updater = DesktopUpdater(self._host_root, auto_start_background=False)
            return updater.check_now()

        return self._run("check_update", check, allow_without_engine=True)

    def apply_update(self):
        def apply():
            if self._updater is None:
                return {"ok": False, "error": "当前环境不支持自动更新安装。"}
            return self._updater.apply_now(manual=True)

        return self._run("apply_update", apply, allow_without_engine=True)

    def save_mobile_sync(self, payload):
        def save():
            from desktop.mobile_sync import save_mobile_sync_settings

            if not isinstance(payload, dict):
                return {"ok": False, "error": "手机只读同步配置格式无效。"}
            write_token = payload.get("write_token")
            clear_token = bool(payload.get("clear_token", False))
            config = {
                "enabled": payload.get("enabled", False),
                "endpoint": payload.get("endpoint", ""),
                "interval_seconds": payload.get("interval_seconds", 180),
                "anonymous": payload.get("anonymous", False),
            }
            try:
                saved = save_mobile_sync_settings(
                    self._host_root,
                    config,
                    write_token=write_token,
                    clear_token=clear_token,
                )
            except (ValueError, RuntimeError) as exc:
                return {"ok": False, "error": str(exc)}
            if self._mobile_sync is not None:
                self._mobile_sync.wake()
            self._ui.push_now()
            return {
                "ok": True,
                "message": "手机只读同步设置已保存",
                "mobile_sync": self._mobile_sync_snapshot(),
                "saved": saved,
            }

        return self._run("save_mobile_sync", save, allow_without_engine=True)

    def sync_mobile_now(self):
        def sync():
            syncer = self._mobile_sync
            if syncer is None:
                from desktop.mobile_sync import MobileSnapshotSyncer

                target = self._host if self._host is not None else self._engine
                syncer = MobileSnapshotSyncer(self._host_root, target, on_change=self._ui.push_now)
            result = syncer.sync_now(force=True)
            self._ui.push_now()
            return result

        return self._run("sync_mobile_now", sync, allow_without_engine=True)

    def dismiss_unclean_exit(self):
        from desktop.supervisor import clear_unclean_exit

        clear_unclean_exit(self._host_root)
        with self._cache_lock:
            self._unclean_exit = None
        self._ui.push_now()
        return {"ok": True}

