"""System tray icon, menu updates, and desktop notification mixin for WebHost."""

import logging
import threading
import time


class _TrayBridgeMixin:
    def _start_tray(self):
        try:
            import pystray
            from desktop.interaction import build_tray_menu
            # The existing icon is the only dependency on Tk presentation code.
            from desktop.widgets import icon_image

            menu = build_tray_menu(
                self._commands,
                paused=self._paused,
                safety_blocked=self._safety_blocked,
                update_ready=self._updater.is_ready,
                can_act=lambda: not self._closing.is_set(),
            )
            self._tray = pystray.Icon("BiliOshi", icon_image(), "ビリ推し", menu)

            def setup(icon):
                icon.visible = True
                self._tray_ready.set()

            def run():
                try:
                    self._tray.run(setup=setup)
                except Exception:
                    logging.exception("Tray start failed")
                finally:
                    self._tray_ready.clear()
                    if not self._closing.is_set():
                        self._commands.put("show")
                        self._wake.set()

            self._tray_thread = threading.Thread(target=run, name="tray", daemon=True)
            self._tray_thread.start()
        except Exception:
            logging.exception("Tray unavailable")
            self._tray = None
            self._commands.put("show")

    def _stop_tray(self):
        if self._tray_thread is not None and self._tray_thread.is_alive() and not self._tray_ready.is_set():
            self._tray_ready.wait(timeout=1.0)
        self._tray_ready.clear()
        if self._tray is not None:
            try:
                self._tray.stop()
            except Exception:
                logging.exception("Tray shutdown failed")
        if self._tray_thread is not None and self._tray_thread is not threading.current_thread():
            self._tray_thread.join(timeout=5)

    def _notify(self, message, title):
        if not self._has_tray():
            return False
        from .api import _public

        try:
            self._tray.notify(_public(message), title=title)
            return True
        except Exception:
            logging.exception("Desktop notification failed")
            return False

    def _update_tray(self, snap):
        if not self._has_tray():
            return
        rows = snap.get("rows", [])
        safety = snap.get("safety") or {}
        active = sum(bool(row.get("heartbeat_healthy")) for row in rows)
        done_live = sum(
            bool(row.get("live_status") == 1 and row.get("daily_complete") and not row.get("active"))
            for row in rows
        )
        warnings = bool(snap.get("error") or snap.get("ui_error") or safety.get("blocked") or any(
            row.get("connection_warning") or row.get("watch_warning") for row in rows))
        accounts = snap.get("accounts") or []
        running_accounts = [row for row in accounts if row.get("running")]
        live_accounts = [row for row in running_accounts if row.get("live_watching", row.get("auto_watch", True))]
        running = len(running_accounts)
        live_running = len(live_accounts)
        total_live = sum(int(row.get("live_room_count") or 0) for row in live_accounts)
        bg_blocked = any(
            row.get("state") == "protection" or (row.get("safety") or {}).get("blocked")
            for row in accounts
            if row.get("engine_active") or row.get("watch_enabled")
        )
        warnings = warnings or bg_blocked
        all_paused = bool(snap.get("global_paused") or (snap.get("paused") and running == 0))
        if snap.get("global_paused"):
            title = "全部暂停"
        elif safety.get("blocked"):
            if safety.get("scope") == "interaction":
                prefix = "互动冷却中" if safety.get("until") else "互动待核验"
                title = f"{prefix} · {active} 房挂机" if active else prefix
            else:
                title = "冷却中" if safety.get("until") else "保护暂停"
        elif warnings:
            title = "需要处理"
        elif live_running > 1:
            title = f"{live_running} 个账号挂机中 · {total_live} 房开播" if total_live else f"{live_running} 个账号等待开播"
        elif snap.get("paused"):
            title = "已暂停"
        elif snap.get("auto_watch") is False and not active:
            title = "仅每日签到"
        elif active:
            title = f"{active} 个直播间挂机中"
        elif done_live:
            title = f"{done_live} 个直播间今日已完成"
        else:
            title = "等待开播"
        color = "#f2ab55" if warnings else "#9ca9af" if all_paused else "#ffffff"
        safety_blocked = bool(safety.get("blocked") or bg_blocked)
        self._last_safety_blocked = safety_blocked
        updater = getattr(self, "_updater", None)
        update_ready = bool(updater.is_ready()) if updater is not None else False
        tray_state = (title, color, safety_blocked, update_ready)
        if tray_state == getattr(self, "_last_tray_state", None):
            return
        self._last_tray_state = tray_state
        self._tray.title = "ビリ推し · " + title
        if color != self._last_tray_color:
            from desktop.widgets import icon_image

            self._tray.icon = icon_image(color)
            self._last_tray_color = color
        self._tray.update_menu()

    def _notify_watch_warnings(self, snap):
        from bilioshi.runtime import task_day

        day = task_day()
        if self._watch_notice_day != day:
            self._watch_notice_day = day
            self._watch_notices.clear()
        # Match TrayUI: a neutral watch_note (rotation) is never a warning.
        account_id = snap.get("active_account_id") or ""
        for row in snap.get("rows", []):
            connection = row.get("connection_warning")
            warning = connection or row.get("watch_warning")
            if not warning:
                continue
            watch = row.get("watch_progress", {})
            key = (account_id, row["room"], row.get("session_id") or row.get("started"),
                   ("connection", row.get("last_heartbeat")) if connection else
                   (watch.get("status"), watch.get("warning_since")))
            if key in self._watch_notices:
                continue
            if self._notify(f"【{row['name']}】{warning}",
                            "ビリ推し · 连接提醒" if connection else "ビリ推し · 看播收益提醒"):
                self._watch_notices.add(key)

    def _notify_one_safety_state(self, account_id, acct_name, safety):
        prev = self._notified_safety_holds.get(account_id)
        if not safety.get("blocked"):
            if prev is not None:
                self._notified_safety_holds.pop(account_id, None)
                if prev[0] not in ("auth", "credentials"):
                    prefix = f"【{acct_name}】" if acct_name else ""
                    prev_interaction = len(prev) >= 4 and prev[3] == "interaction"
                    if prev_interaction:
                        msg = f"{prefix}互动保护冷却已解除，互动任务已恢复。"
                        title = "ビリ推し · 互动保护已解除"
                    else:
                        msg = f"{prefix}账号保护状态已解除，挂机监控已恢复。"
                        title = "ビリ推し · 保护暂停已解除"
                    self._notify(msg, title)
                    self.emit("toast", {"message": msg, "tone": "info"})
            return
        kind = safety.get("kind") or "review"
        if kind == "network":
            return
        scope = safety.get("scope", "account")
        key = (kind, safety.get("since"), safety.get("code"), scope)
        if prev == key:
            return
        self._notified_safety_holds[account_id] = key
        prefix = f"【{acct_name}】" if acct_name else ""
        interaction_only = safety.get("scope") == "interaction"
        title = (
            "ビリ推し · 互动保护冷却（看播继续）"
            if interaction_only
            else (
                "ビリ推し · 风控保护暂停"
                if kind in ("review", "permission")
                else "ビリ推し · 账号异常提醒"
            )
        )
        msg = f"{prefix}{safety.get('reason', '触发账号保护暂停')}"
        if safety.get("next_probe_at"):
            msg += f"（将在 {time.strftime('%H:%M:%S', time.localtime(safety['next_probe_at']))} 自动复检）"
        elif safety.get("until"):
            msg += f"（预计 {time.strftime('%H:%M:%S', time.localtime(safety['until']))} 恢复）"
        self._notify(msg, title)
        self.emit("toast", {"message": msg, "tone": "warn" if interaction_only else "error"})

    def _notify_safety_events(self, snap):
        accounts = snap.get("accounts") or []
        if accounts:
            for item in accounts:
                aid = item.get("id") or ""
                if not aid:
                    continue
                is_active = aid == (snap.get("active_account_id") or "")
                hold = (snap.get("safety") if is_active else item.get("safety")) or {}
                self._notify_one_safety_state(aid, item.get("name") or item.get("account") or "", hold)
            return
        self._notify_one_safety_state(
            snap.get("active_account_id") or "",
            snap.get("account") or "",
            snap.get("safety") or {},
        )

    def _notify_room_blocks(self, snap):
        account_id = snap.get("active_account_id") or ""
        current = set()
        for row in snap.get("rows", []):
            for block in row.get("room_blocks") or []:
                if not isinstance(block, dict):
                    continue
                key = (account_id, str(block.get("room")), block.get("kind"), block.get("since"))
                current.add(key)
                if key in self._notified_room_blocks:
                    continue
                self._notified_room_blocks.add(key)
                name = row.get("name") or block.get("room")
                msg = f"【{name}】{block.get('reason', '该直播间互动权限受限，不影响看播')}"
                self._notify(msg, "ビリ推し · 单房间权限降级")
                self.emit("toast", {"message": msg, "tone": "warn"})
        self._notified_room_blocks.intersection_update(current)
