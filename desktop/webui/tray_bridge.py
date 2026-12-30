"""System tray icon, menu updates, and desktop notification mixin for WebHost."""

import logging
import sys
import threading
import time

from desktop.watch_notices import watch_notice


def _system_uses_light_theme() -> bool:
    if sys.platform != "win32":
        return False
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
        ) as key:
            value, _ = winreg.QueryValueEx(key, "SystemUsesLightTheme")
        return int(value) != 0
    except Exception:
        return False


def _tray_icon_image(color: str, status: str = "idle", size: int = 64):
    from PIL import ImageDraw
    from desktop.widgets import icon_image

    if color == "#1c2624":
        base = icon_image("#ffffff", size=size).convert("RGBA")
        # Map the dark icon plate to light surface and glyph ink to #1c2624 for light taskbars.
        pixels = []
        for r, g, b, a in base.getdata():
            if a == 0:
                pixels.append((0, 0, 0, 0))
            else:
                t = max(0.0, min(1.0, (r - 10) / 245.0))
                pixels.append((
                    round(244 + (28 - 244) * t),
                    round(247 + (38 - 247) * t),
                    round(246 + (36 - 246) * t),
                    a,
                ))
        base.putdata(pixels)
        image = base
    else:
        image = icon_image(color, size=size).convert("RGBA")
    if status not in ("running", "paused", "warning"):
        return image
    draw = ImageDraw.Draw(image)
    s = size
    outline = (10, 10, 10, 235)
    if status == "running":
        draw.ellipse((s * 0.56, s * 0.56, s * 0.98, s * 0.98), fill=outline)
        draw.ellipse((s * 0.62, s * 0.62, s * 0.92, s * 0.92), fill=(52, 199, 130, 255))
    elif status == "paused":
        draw.rounded_rectangle(
            (s * 0.54, s * 0.54, s * 0.98, s * 0.98),
            radius=max(2, s // 12),
            fill=outline,
        )
        bar_color = (205, 214, 218, 255)
        draw.rectangle((s * 0.64, s * 0.63, s * 0.72, s * 0.89), fill=bar_color)
        draw.rectangle((s * 0.79, s * 0.63, s * 0.87, s * 0.89), fill=bar_color)
    elif status == "warning":
        draw.polygon([(s * 0.76, s * 0.52), (s * 0.52, s * 0.98), (s * 1.00, s * 0.98)], fill=outline)
        draw.polygon([(s * 0.76, s * 0.59), (s * 0.58, s * 0.93), (s * 0.94, s * 0.93)], fill=(242, 171, 85, 255))
    return image


class _TrayBridgeMixin:
    def _tray_summary_text(self):
        label = getattr(self, "_tray_summary", "") or "等待开播"
        return f"ビリ推し · {label}"

    def _is_multi_account(self):
        return bool(getattr(self, "_tray_multi_account", False))

    def _start_tray(self):
        try:
            import pystray
            from desktop.interaction import build_tray_menu

            light_taskbar = _system_uses_light_theme()
            init_color = "#1c2624" if light_taskbar else "#f4f7f6"
            menu = build_tray_menu(
                self._commands,
                paused=self._paused,
                safety_blocked=self._safety_blocked,
                update_ready=self._updater.is_ready,
                can_act=lambda: not self._closing.is_set(),
                summary=self._tray_summary_text,
                multi_account=self._is_multi_account,
                recovery_label="查看原因与恢复",
            )
            self._tray = pystray.Icon("BiliOshi", _tray_icon_image(init_color, "idle"), "ビリ推し", menu)
            self._last_tray_color = init_color
            self._last_tray_icon_key = (init_color, "idle", light_taskbar)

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
        light_taskbar = _system_uses_light_theme()
        color = "#f2ab55" if warnings else "#9ca9af" if all_paused else ("#1c2624" if light_taskbar else "#f4f7f6")
        icon_status = (
            "warning"
            if warnings
            else "paused"
            if all_paused
            else ("running" if (active or live_running > 0) else "idle")
        )
        safety_blocked = bool(safety.get("blocked") or bg_blocked)
        self._last_safety_blocked = safety_blocked
        self._tray_summary = title
        self._tray_multi_account = len(accounts) > 1
        updater = getattr(self, "_updater", None)
        update_ready = bool(updater.is_ready()) if updater is not None else False
        icon_key = (color, icon_status, light_taskbar)
        tray_state = (title, icon_key, safety_blocked, update_ready, len(accounts) > 1)
        if tray_state == getattr(self, "_last_tray_state", None):
            return
        self._last_tray_state = tray_state
        self._tray.title = "ビリ推し · " + title
        if icon_key != getattr(self, "_last_tray_icon_key", None):
            self._tray.icon = _tray_icon_image(color, icon_status)
            self._last_tray_color = color
            self._last_tray_icon_key = icon_key
        self._tray.update_menu()

    def _notify_watch_warnings(self, snap):
        from bilioshi.runtime import task_day

        day = task_day()
        if self._watch_notice_day != day:
            self._watch_notice_day = day
            self._watch_notices.clear()
        if snap.get("global_paused"):
            return
        primary = snap.get("active_account_id") or snap.get("account_id") or ""
        accounts = snap.get("accounts") or []
        names = {a["id"]: a.get("name", "") for a in accounts if a.get("id")}
        sources = [(primary, snap)]
        if self._host is not None:
            for account in accounts:
                aid = account.get("id")
                if not aid or aid == primary or not account.get("running"):
                    continue
                # Never wake a stopped account or use a historical snapshot as an alert.
                engine = self._host.engine_for(aid)
                if engine is not None and not engine.suspended:
                    try:
                        other = engine.snapshot(blocking=False)
                    except (OSError, ValueError, RuntimeError):
                        logging.exception("Cannot read background watch warnings")
                        continue
                    if other:
                        sources.append((aid, other))
        for aid, source in sources:
            label = names.get(aid, "") if len(names) > 1 else ""
            notice = watch_notice(source, self._watch_notices, aid, label)
            if notice and self._notify(notice["body"], notice["title"]):
                self._watch_notices.update(notice["keys"])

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
                self._notify(msg, "ビリ推し · 该直播间互动已暂停")
                self.emit("toast", {"message": msg, "tone": "warn"})
        self._notified_room_blocks.intersection_update(current)
