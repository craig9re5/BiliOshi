"""Local WebView2 host, tray commands and bounded background dispatch.

The page contains no remote assets. Desktop controls use the same bridge paths
as renderer calls, and a ready handshake keeps events queued until window.LS
has installed its handlers.
"""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import logging
import math
import os
import queue
import re
import sys
import threading
import time
from pathlib import Path

from bilioshi.runtime import file_stat_signature
from desktop.storage import read_json
from .api_helpers import CLOSE_BEHAVIORS, load_ui_prefs, save_ui_prefs, ui_prefs_path
from .tray_bridge import _TrayBridgeMixin
from .win32_frame import _Win32FrameMixin

ASSETS = Path(__file__).resolve().parent / "assets"
INDEX = ASSETS / "index.html"
PUSH_INTERVAL = 1.0
HIDDEN_PUSH_INTERVAL = 5.0
SNAPSHOT_KEEPALIVE_SECONDS = 15.0


def _initial_background_color(root=None) -> str:
    """Use saved WebUI background hint first, then fall back to Windows dark mode."""
    hint = load_ui_prefs(root).get("theme_bg_hint", "")
    if hint and _HEX_COLOR_RE.match(hint):
        return hint
    if sys.platform != "win32":
        return "#fcfcfb"
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
        ) as key:
            light_theme, _ = winreg.QueryValueEx(key, "AppsUseLightTheme")
        return "#141716" if int(light_theme) == 0 else "#fcfcfb"
    except Exception:
        return "#fcfcfb"


class WebHost(_Win32FrameMixin, _TrayBridgeMixin):
    """Own the native window, tray and Engine lifecycle."""

    def __init__(self, engine, *, show=True):
        from .api import Api
        from desktop.mobile_sync import MobileSnapshotSyncer
        from desktop.updater import DesktopUpdater

        # The host owns the install root; an Engine may still be passed directly
        # for the legacy single-root entry point.
        self._host = (
            engine if hasattr(engine, "active_engine") and hasattr(engine, "store") else None
        )
        self._engine = self._host.active_engine() if self._host is not None else engine
        self._host_root = Path(engine.root) if self._host is not None else Path(engine.root)
        self._window = None
        self._tray = None
        self._show = show
        self._window_hidden = not show
        self._last_foreground_at = 0.0
        self._stop = threading.Event()
        self._closing = threading.Event()
        self._closed = threading.Event()
        self._ready = threading.Event()
        self._wake = threading.Event()
        self._tray_ready = threading.Event()
        self._ui_launch = threading.Event()
        self._lifecycle_lock = threading.RLock()
        self._suspend_lock = threading.Lock()
        self._suspend_gen = 0
        self._bounds_lock = threading.Lock()
        self._queue = queue.Queue(maxsize=256)
        self._pending_event = None
        self._commands = queue.Queue()
        self._updater = DesktopUpdater(
            self._host_root,
            idle_blocker=self._update_idle_blocker,
            request_exit=lambda: self.quit(explicit=False),
            on_change=self.push_now,
        )
        self._mobile_sync = MobileSnapshotSyncer(
            self._host_root,
            engine,
            on_change=self.push_now,
        )
        self._api = Api(engine, self, updater=self._updater, mobile_sync=self._mobile_sync)
        self._control = ThreadPoolExecutor(max_workers=1, thread_name_prefix="web-control")
        self._pending_controls = set()
        self._pump_thread = None
        self._tray_thread = None
        self._shutdown_thread = None
        self._watch_notice_day = None
        self._watch_notices = set()
        self._notified_safety_holds = {}
        self._notified_room_blocks = set()
        self._live_notice_dedupe = {}
        self._bound_engines = set()
        self._last_tray_color = None
        self._last_tray_state = None
        self._last_safety_blocked = False
        self._last_zoomed = False
        self._min_logical_size = (680, 480)
        self._current_dpi = 96
        self._caption_exclude_right_logical = 0
        self._in_bounds_sync = False
        self._resize_proc = None
        self._resize_hwnd = 0
        self._retired_resize_procs = []
        self._webview_suspended = False
        self._snapshot_requested = threading.Event()
        self._last_push_digest = None
        self._last_observed_digest = None
        self._last_pump_rev = None
        self._last_pump_at = 0.0
        self._last_pushed_at = 0.0

    def set_caption_exclude(self, width_px):
        try:
            value = float(width_px or 0)
        except (TypeError, ValueError):
            return False
        self._caption_exclude_right_logical = max(0.0, min(1200.0, value))
        return True

    def _create_and_start_window(self):
        import webview
        from desktop.windows import compute_window_geometry, enable_per_monitor_dpi, monitor_work_area_for_point

        enable_per_monitor_dpi()
        preferred = (1180, 760)
        min_logical = (680, 480)
        width, height = preferred
        min_size = min_logical
        mon = monitor_work_area_for_point()
        if mon is not None:
            work_rect, _mon_rect, dpi = mon
            self._current_dpi = dpi
            width, height, min_w, min_h = compute_window_geometry(
                work_rect, preferred_size=preferred, min_size=min_logical, dpi=dpi, margin=32
            )
            min_size = (min_w, min_h)
        self._min_logical_size = min_logical

        # The page draws its own title bar (brand, page title, window
        # buttons). Frameless drops the second copy of the name; native
        # hit-testing restores edge resizing and the drag region moves it.
        window = webview.create_window(
            "ビリ推し", url=INDEX.as_uri(), js_api=self._api,
            width=width, height=height, min_size=min_size, background_color=_initial_background_color(self._host_root),
            text_select=True, hidden=False, zoomable=True,
            frameless=True, easy_drag=False, shadow=True,
        )
        self._window = window
        self._window_hidden = False
        window.events.closing += self._on_closing
        window.events.closed += self._on_closed
        window.events.loaded += self._on_loaded
        if self._closing.is_set() or self._closed.is_set():
            return
        webview.start(gui="edgechromium", debug=False, private_mode=False)

    def run(self, show=True, login=False):
        try:
            self._window_hidden = not (show or login)
            self._start_tray()
            self._bind_notify()
            if self._engine is not None:
                self._engine.start()
            elif self._host is not None:
                self._host.start()
            self._updater.start()
            self._mobile_sync.start()
            self._pump_thread = threading.Thread(target=self._pump, name="web-push", daemon=True)
            self._pump_thread.start()
            if login:
                self.emit("open_login", {})
            if show or login:
                self._create_and_start_window()
            else:
                # Tray-first lazy UI: stay pure Python (~25 MB) with no .NET CLR
                # or WebView2 processes until the user actually opens the window.
                while not self._closing.is_set() and not self._stop.is_set():
                    if self._ui_launch.wait(timeout=1.0):
                        break
                if not self._closing.is_set() and not self._stop.is_set():
                    self._create_and_start_window()
        finally:
            self.quit(explicit=False)
            self._closed.wait()
            if self._pump_thread is not None and self._pump_thread is not threading.current_thread():
                self._pump_thread.join(timeout=5)

    def _bind_notify(self):
        """Route live notifications from all active account Engines."""
        if self._host is not None:
            current_engines = {
                aid: eng
                for aid, eng in list(self._host.engines.items())
                if eng is not None and not eng.suspended
            }
            for eng in list(self._bound_engines):
                if eng not in current_engines.values():
                    eng.notify_callback = None
                    if getattr(eng, "change_callback", None) == self.push_now:
                        eng.change_callback = None
                    self._bound_engines.discard(eng)
            for aid, eng in current_engines.items():
                if eng not in self._bound_engines:
                    eng.notify_callback = (
                        lambda name, title, _aid=aid: self._commands.put(("notify_account", _aid, name, title))
                    )
                    eng.change_callback = self.push_now
                    self._bound_engines.add(eng)
            return
        engine = self._engine
        if engine is None:
            return
        engine.notify_callback = lambda name, title: self._commands.put(("notify", name, title))
        engine.change_callback = self.push_now

    def _sync_engine(self):
        """Follow the host's active Engine and keep all running Engines bound."""
        if self._host is None:
            return
        engine = self._host.active_engine()
        if engine is not self._engine:
            self._engine = engine
        self._bind_notify()

    def _on_loaded(self):
        if self._closing.is_set() or self._closed.is_set():
            try:
                if self._window is not None:
                    self._window.destroy()
            except Exception:
                pass
            return
        # loaded/shown can fire before React has created window.LS. The pump
        # checks the actual handlers; ready() also verifies them before pushing.
        self._install_resize_edges()
        self._ready.clear()
        self._wake.set()
        hook = getattr(self, "window_loaded_hook", None)
        if callable(hook):
            try:
                hook()
            except Exception:
                logging.exception("Window loaded hook failed")
                self._api._set_ui_error("界面初始化失败，请重试界面。")

    def renderer_ready(self):
        if self._closing.is_set() or self._window is None:
            return False
        ready = bool(self._eval("Boolean(window.LS && typeof window.LS.onSnapshot === 'function' "
                                "&& typeof window.LS.onEvent === 'function')"))
        if ready:
            self._ready.set()
            self._wake.set()
        return ready

    def _on_closing(self):
        # pywebview cancels a close when this handler returns False. Allow the
        # final destroy only after Engine.close and accepted IO have finished.
        if self._closed.is_set():
            return True
        self.close_window()
        return False

    def _on_closed(self):
        self.quit(explicit=False)

    def _has_tray(self):
        return (self._tray is not None and self._tray_ready.is_set()
                and self._tray_thread is not None and self._tray_thread.is_alive()
                and bool(self._tray.visible))

    def _is_monitoring_active(self):
        if self._host is not None:
            try:
                return any(
                    eng is not None and not getattr(eng, "suspended", False) and not getattr(eng, "paused", False)
                    for eng in list(self._host.engines.values())
                )
            except Exception:
                return False
        eng = self._engine
        return bool(eng is not None and not getattr(eng, "suspended", False) and not getattr(eng, "paused", False))

    def close_window(self):
        if self._closing.is_set():
            return True
        behavior = load_ui_prefs(self._host_root).get("close_behavior", "ask")
        if behavior == "exit":
            return self.quit()
        if behavior == "tray":
            if self._has_tray():
                return self.hide()
            if self._is_monitoring_active():
                self.emit("toast", {"message": "系统托盘暂不可用，已最小化窗口以保持挂机运行。", "tone": "warn"})
                return self.minimize()
            return self.quit()
        # behavior == "ask"
        if not self._window_hidden and self._ready.is_set():
            running_count = 0
            if self._host is not None and hasattr(self._host, "engines"):
                try:
                    running_count = sum(
                        1
                        for eng in list(self._host.engines.values())
                        if not getattr(eng, "suspended", False) and not getattr(eng, "paused", False)
                    )
                except Exception:
                    running_count = 0
            elif self._is_monitoring_active():
                running_count = 1
            self.emit("close_prompt", {
                "has_tray": self._has_tray(),
                "tray_available": self._has_tray(),
                "monitoring": running_count > 0,
                "running_count": running_count,
            })
            return True
        if self._has_tray():
            return self.hide()
        if self._is_monitoring_active():
            return self.minimize()
        return self.quit()

    def resolve_close_choice(self, action, remember=False):
        if action not in ("tray", "exit"):
            return {"ok": False, "error": "未知关闭操作。"}
        if remember:
            save_ui_prefs(self._host_root, close_behavior=action)
        current_pref = load_ui_prefs(self._host_root)["close_behavior"]
        if action == "tray":
            if self._has_tray():
                ok = self.hide()
            elif self._is_monitoring_active():
                self.emit("toast", {"message": "系统托盘暂不可用，已最小化窗口以保持挂机运行。", "tone": "warn"})
                ok = self.minimize()
            else:
                ok = self.minimize()
            return {"ok": bool(ok), "action": "tray", "close_behavior": current_pref}
        self.quit()
        return {"ok": True, "action": "exit", "close_behavior": current_pref}

    def _suspend_webview(self):
        """Ask hidden Edge WebView2 to suspend JS timers and trim renderer memory."""
        if sys.platform != "win32" or self._window is None:
            return
        try:
            native = getattr(self._window, "native", None)
            browser = getattr(native, "browser", None)
            wv = getattr(browser, "webview", None)
            if native is None or wv is None or not hasattr(native, "Invoke"):
                return
            if getattr(native, "IsDisposed", False) or getattr(wv, "IsDisposed", False):
                return
            from System import Action, Func, Object
            from System.Threading.Tasks import Task

            with self._suspend_lock:
                self._suspend_gen += 1
                gen = self._suspend_gen

            def _on_suspend_done(task):
                ok = False
                try:
                    if not task.IsFaulted and not task.IsCanceled:
                        ok = bool(task.Result)
                except Exception:
                    ok = False
                with self._suspend_lock:
                    if gen != self._suspend_gen or not self._window_hidden:
                        if ok:
                            try:
                                core = getattr(wv, "CoreWebView2", None)
                                if core is not None and hasattr(core, "Resume"):
                                    core.Resume()
                            except Exception:
                                pass
                        self._webview_suspended = False
                    else:
                        self._webview_suspended = ok

            def _do_suspend():
                try:
                    core = getattr(wv, "CoreWebView2", None)
                    if core is not None and hasattr(core, "TrySuspendAsync") and not getattr(core, "IsSuspended", False):
                        task = core.TrySuspendAsync()
                        if task is not None and hasattr(task, "ContinueWith"):
                            task.ContinueWith(Action[Task](_on_suspend_done))
                        else:
                            with self._suspend_lock:
                                if gen == self._suspend_gen and self._window_hidden:
                                    self._webview_suspended = True
                except Exception:
                    pass
                return None

            native.Invoke(Func[Object](_do_suspend))
        except Exception:
            pass

    def _resume_webview(self):
        with self._suspend_lock:
            self._suspend_gen += 1
            was_suspended = self._webview_suspended
            self._webview_suspended = False
        if sys.platform != "win32" or self._window is None or not was_suspended:
            return
        try:
            native = getattr(self._window, "native", None)
            browser = getattr(native, "browser", None)
            wv = getattr(browser, "webview", None)
            if native is None or wv is None or not hasattr(native, "Invoke"):
                return
            if getattr(native, "IsDisposed", False) or getattr(wv, "IsDisposed", False):
                return
            from System import Func, Object

            def _do_resume():
                try:
                    core = getattr(wv, "CoreWebView2", None)
                    if core is not None and hasattr(core, "Resume"):
                        core.Resume()
                except Exception:
                    pass
                return None

            native.Invoke(Func[Object](_do_resume))
        except Exception:
            pass

    def hide(self):
        try:
            if self._window is not None:
                self._window.hide()
            self._window_hidden = True
            self._suspend_webview()
            self._updater.wake()
            self._notify_tray_hint()
            return True
        except Exception:
            logging.exception("Hiding window failed")
            return False

    def _notify_tray_hint(self):
        """Say once that closing the window keeps the app running in the tray.

        Without this the window simply vanishes and the app looks quit while
        the account keeps idling in the background.
        """
        marker = self._host_root / "state" / "tray-hint-shown"
        try:
            if marker.exists():
                return
            marker.parent.mkdir(parents=True, exist_ok=True)
            marker.write_text("1", encoding="ascii")
        except OSError:
            return
        self._notify("已隐藏到系统托盘，挂机继续运行。单击或双击托盘图标可重新打开。",
                     "ビリ推し · 仍在运行")

    def show(self):
        try:
            if self._window is None:
                if self._closing.is_set() or self._stop.is_set():
                    return False
                self._window_hidden = False
                self._last_push_digest = None
                self._ui_launch.set()
                self.push_now()
                return True
            self._window_hidden = False
            self._resume_webview()
            self._window.show()
            if sys.platform == "win32":
                try:
                    import ctypes
                    from ctypes import wintypes

                    user32 = ctypes.WinDLL("user32")
                    user32.IsIconic.argtypes = [wintypes.HWND]
                    user32.IsIconic.restype = wintypes.BOOL
                    hwnd = self._hwnd()
                    if hwnd and user32.IsIconic(hwnd):
                        self._window.restore()
                except Exception:
                    self._window.restore()
            else:
                self._window.restore()
            self._ensure_on_screen()
            self._last_push_digest = None
            self.push_now()
            return True
        except Exception:
            logging.exception("Showing window failed")
            return False

    def minimize(self):
        try:
            self._window.minimize()
            self._updater.wake()
            return True
        except Exception:
            logging.exception("Minimizing window failed")
            return False

    def _update_idle_blocker(self):
        from desktop.updater import evaluate_idle_blocker

        qr_active = self._api._qr_session is not None
        with self._api._state:
            io_active = any(
                op.get("pending") for op in self._api._room_operations.values()
            ) or any(
                key not in ("check_update", "apply_update") and op.get("pending")
                for key, op in self._api._controls.items()
            )
        target = self._host if self._host is not None else self._engine
        return evaluate_idle_blocker(
            target,
            qr_active=qr_active,
            io_active=io_active,
            foreground_active=self._is_foreground_active(),
        )

    def window_state(self):
        return {"ok": True, "maximized": self._zoomed()}

    def toggle_maximize(self):
        try:
            if self._zoomed():
                self._window.restore()
            else:
                self._window.maximize()
            return True
        except Exception:
            logging.exception("Maximizing window failed")
            return False

    def quit(self, *, explicit=True):
        with self._lifecycle_lock:
            if explicit:
                from desktop.supervisor import request_stop

                request_stop(self._host_root)
            if self._shutdown_thread is not None:
                return True
            self._closing.set()
            self._api._begin_shutdown()
            self._ui_launch.set()
            self._wake.set()
            self._shutdown_thread = threading.Thread(target=self._shutdown, name="web-exit", daemon=True)
            self._shutdown_thread.start()
        return True

    def _shutdown(self):
        try:
            self._mobile_sync.close()
            self._updater.close()
            # Stop Engine/Job before waiting for potentially long manual IO.
            # The bridge already cancelled QR generations and rejects new work.
            try:
                if self._host is not None:
                    self._host.close()
                elif self._engine is not None:
                    self._engine.close()
            except Exception:
                logging.exception("Engine shutdown failed")
                if self._engine is not None:
                    try:
                        self._engine.job.close()
                    except Exception:
                        logging.exception("Worker job cleanup failed")
            self._api._wait_for_io()
            self._control.shutdown(wait=True, cancel_futures=True)
        finally:
            self._stop.set()
            self._wake.set()
            self._stop_tray()
            self._closed.set()
            if self._window is not None:
                try:
                    self._window.destroy()
                except Exception:
                    logging.exception("Window destruction failed")

    def emit(self, event, payload):
        """Queue a safe JSON event until the renderer has installed handlers."""
        if not self._stop.is_set():
            try:
                self._queue.put_nowait((event, payload))
            except queue.Full:
                try:
                    self._queue.get_nowait()
                except queue.Empty:
                    pass
                try:
                    self._queue.put_nowait((event, payload))
                except queue.Full:
                    pass
            self._wake.set()

    def push_now(self):
        self._snapshot_requested.set()
        self._wake.set()

    @staticmethod
    def _snapshot_digest(snapshot):
        stable = {k: v for k, v in snapshot.items() if k != "updated"}
        raw = json.dumps(stable, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def _observe_snapshot(self, snapshot):
        self._update_tray(snapshot)
        self._notify_watch_warnings(snapshot)
        self._notify_safety_events(snapshot)
        self._notify_room_blocks(snapshot)
        if self._updater.is_ready() and not any(
            row.get("live_status") == 1 or row.get("active")
            for row in snapshot.get("rows", [])
        ) and not any(
            (acc.get("live_room_count") or 0) > 0
            for acc in snapshot.get("accounts") or []
            if acc.get("running")
        ):
            self._updater.wake()

    def _push_snapshot(self, snapshot, *, force=False, now=None):
        moment = time.monotonic() if now is None else now
        digest = self._snapshot_digest(snapshot)
        if self._window_hidden:
            if force or digest != self._last_observed_digest:
                self._observe_snapshot(snapshot)
                self._last_observed_digest = digest
            return False
        if (
            not force
            and digest == self._last_push_digest
            and moment - self._last_pushed_at < SNAPSHOT_KEEPALIVE_SECONDS
        ):
            return False
        pushed = self._eval(
            "(function(){if(!window.LS || typeof window.LS.onSnapshot !== 'function') "
            "return false; window.LS.onSnapshot(" + _js(snapshot, already_public=True) + "); return true;})()"
        )
        if pushed:
            self._last_push_digest = digest
            self._last_pushed_at = moment
            if force or digest != self._last_observed_digest:
                self._observe_snapshot(snapshot)
                self._last_observed_digest = digest
            return True
        self._last_push_digest = None
        self._ready.clear()
        return False

    def _snapshot_revision(self, hidden):
        """Lightweight version token to skip full snapshot assembly when idle."""
        api_rev = getattr(self._api, "_rev", 0)
        if self._host is not None:
            engines = list(self._host.engines.items())
            engines_rev = tuple(
                (
                    aid,
                    getattr(eng, "_rev", 0),
                    bool(getattr(eng, "suspended", False)),
                    bool(getattr(eng, "paused", False)),
                    getattr(eng, "probe", None) is not None,
                    bool(getattr(eng, "daily_running", False)),
                )
                for aid, eng in engines
            )
            host_rev = (
                self._host.active_id,
                self._host.view_id,
                self._host.global_paused,
                getattr(self._host, "_rev", 0),
                engines_rev,
            )
            active_engines = [eng for _, eng in engines if eng is not None and not eng.suspended]
        else:
            eng = self._engine
            host_rev = (
                getattr(eng, "_rev", 0),
                bool(getattr(eng, "suspended", False)),
                bool(getattr(eng, "paused", False)),
                getattr(eng, "probe", None) is not None,
                bool(getattr(eng, "daily_running", False)),
            ) if eng is not None else None
            active_engines = [eng] if eng is not None and not eng.suspended else []
        worker_sigs = []
        for eng in active_engines:
            for room in list(getattr(eng, "workers", ())):
                worker_sigs.append(
                    (eng.account_id, room, file_stat_signature(eng.root / "state" / f"{room}.json"))
                )
        upd_rev = getattr(self._updater, "_status", "") if self._updater is not None else ""
        ms_rev = getattr(self._mobile_sync, "_last_attempt_at", 0.0) if self._mobile_sync is not None else 0.0
        return (hidden, host_rev, api_rev, upd_rev, ms_rev, tuple(worker_sigs))

    def _pump(self):
        next_snapshot = 0.0
        failures = 0
        while not self._stop.is_set():
            hidden = self._window_hidden or self._window is None
            try:
                self._sync_engine()
                self._read_commands()
                if not hidden:
                    if not self._ready.is_set():
                        self.renderer_ready()
                    if self._ready.is_set():
                        self._drain()
                if hidden or self._ready.is_set():
                    now = time.monotonic()
                    forced = self._snapshot_requested.is_set()
                    if forced:
                        self._snapshot_requested.clear()
                    if forced or now >= next_snapshot:
                        rev = self._snapshot_revision(hidden)
                        if (
                            forced
                            or rev != self._last_pump_rev
                            or now - self._last_pump_at >= SNAPSHOT_KEEPALIVE_SECONDS
                        ):
                            snapshot = self._api.snapshot()
                            self._push_snapshot(snapshot, force=forced, now=now)
                            self._last_pump_rev = rev
                            self._last_pump_at = now
                        next_snapshot = now + (HIDDEN_PUSH_INTERVAL if hidden else PUSH_INTERVAL)
                failures = 0
            except Exception:
                failures += 1
                logging.exception("Web push failed attempt=%s", failures)
                self._last_push_digest = None
                self._last_pump_rev = None
                self._ready.clear()
                self._api._set_ui_error("界面刷新失败，正在自动重试；可重试界面或查看日志。")
            backoff = min(5.0, 0.25 * (2 ** min(failures, 5))) if failures else (1.0 if hidden else 0.25)
            self._wake.wait(timeout=backoff)
            self._wake.clear()

    def _drain(self):
        while not self._stop.is_set():
            if self._pending_event is not None:
                event, payload = self._pending_event
                self._pending_event = None
            else:
                try:
                    event, payload = self._queue.get_nowait()
                except queue.Empty:
                    return
            pushed = self._eval("(function(){if(!window.LS || typeof window.LS.onEvent !== 'function') return false; "
                                "window.LS.onEvent(" + _js({"type": event, "payload": payload}) + "); return true;})()")
            if not pushed:
                self._pending_event = (event, payload)
                self._ready.clear()
                return

    def _eval(self, script, *, timeout=5.0):
        if self._window is None:
            return None
        native = getattr(self._window, "native", None)
        browser = getattr(native, "browser", None)
        wv = getattr(browser, "webview", None)
        if (
            sys.platform == "win32"
            and native is not None
            and wv is not None
            and hasattr(native, "Invoke")
            and hasattr(wv, "ExecuteScriptAsync")
        ):
            if getattr(native, "IsDisposed", False) or getattr(wv, "IsDisposed", False):
                return None
            try:
                from System import Action, Func, Object, String
                from System.Threading.Tasks import Task, TaskScheduler

                done = threading.Event()
                holder = {"result": None, "error": None}
                scheduler = getattr(browser, "syncContextTaskScheduler", None)

                def _callback(task):
                    try:
                        if task.IsCanceled or task.IsFaulted:
                            holder["error"] = "script-failed"
                        else:
                            raw = task.Result
                            holder["result"] = json.loads(raw) if raw is not None else None
                    except Exception as exc:
                        holder["error"] = exc
                    finally:
                        done.set()

                def _dispatch():
                    try:
                        if getattr(wv, "IsDisposed", False) or getattr(wv, "CoreWebView2", None) is None:
                            done.set()
                            return None
                        task = wv.ExecuteScriptAsync(script)
                        if scheduler is not None:
                            task.ContinueWith(Action[Task[String]](_callback), scheduler)
                        else:
                            task.ContinueWith(Action[Task[String]](_callback))
                    except Exception as exc:
                        holder["error"] = exc
                        done.set()
                    return None

                native.Invoke(Func[Object](_dispatch))
                if not done.wait(timeout=timeout):
                    logging.warning("WebView2 script evaluation timed out after %.1fs", timeout)
                    return None
                if holder["error"] is not None:
                    return None
                return holder["result"]
            except Exception:
                logging.exception("Bounded WebView2 evaluate_js failed")
                return None
        return self._window.evaluate_js(script)

    def apply_settings(self):
        engine = self._engine
        if engine is not None:
            engine.reload_settings()
        self.emit("settings_changed", self._api.settings())
        self.push_now()

    def _read_commands(self):
        for path in sorted((self._host_root / "commands").glob("*.json")):
            try:
                request = read_json(path, {})
                if not isinstance(request, dict):
                    raise ValueError("Command must be an object")
                created = request.get("created")
                if type(created) not in (int, float) or not math.isfinite(created):
                    raise ValueError("Invalid command time")
                if 0 <= time.time() - created < 60:
                    from desktop.supervisor import command_for_request

                    command = command_for_request(request)
                    if command in {"show", "login", "pause", "resume", "check", "exit", "supervisor_exit", "export_diagnostic", "apply_update", "check_update"}:
                        self._commands.put(command)
            except (OSError, ValueError, TypeError):
                logging.warning("Ignoring unreadable desktop command")
            finally:
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    logging.exception("Cannot remove processed desktop command")
        while not self._commands.empty():
            try:
                command = self._commands.get_nowait()
            except queue.Empty:
                return
            if isinstance(command, tuple) and command[0] in ("notify", "notify_account"):
                if command[0] == "notify":
                    _, name, title = command
                    account_prefix = ""
                    account_key = str(getattr(self._engine, "account_id", "") or getattr(self._engine, "account", "") or "")
                else:
                    _, aid, name, title = command
                    account_prefix = ""
                    account_key = str(aid or "")
                    if self._host is not None and len(self._host.active_engine_ids()) > 1:
                        try:
                            acct_name = self._host.store.get(aid).get("name", "")
                            account_prefix = f"[{acct_name}] " if acct_name else ""
                        except Exception:
                            account_prefix = ""
                now_m = time.monotonic()
                stale_keys = [k for k, ts in self._live_notice_dedupe.items() if now_m - ts > 300.0]
                for k in stale_keys:
                    self._live_notice_dedupe.pop(k, None)
                dedupe_key = (account_key, str(name), str(title))
                if dedupe_key in self._live_notice_dedupe:
                    continue
                self._live_notice_dedupe[dedupe_key] = now_m
                self._notify(f"{account_prefix}【{name}】开播了：{title}", "ビリ推し · 开播提醒")
                continue
            if self._closing.is_set() and command not in {"show", "logs", "exit", "supervisor_exit"}:
                continue
            if command in {"exit", "supervisor_exit"}:
                self.quit(explicit=command == "exit")
            elif command == "show":
                self.show()
            elif command in {"login", "settings", "add_member", "sync_medals", "safety"}:
                self.show()
                event, payload = {
                    "login": ("open_login", {}), "settings": ("show_page", {"page": "automation"}),
                    "add_member": ("add_member", {}), "sync_medals": ("sync_medals", {}),
                    "safety": ("show_page", {"page": "account"}),
                }[command]
                self.emit(event, payload)
            elif command in {"pause", "resume", "toggle", "check", "logs", "export_diagnostic", "apply_update", "check_update"}:
                def export_and_open():
                    res = self._api.export_diagnostic({"anonymize": True, "include_state": True})
                    if res.get("ok"):
                        self._api.open_exports()
                        name = res.get("filename", "")
                        self._notify(f"已导出脱敏诊断包：{name}", "ビリ推し · 诊断包")
                        self.emit("toast", {"message": f"已导出诊断包：{name}", "tone": "info"})
                    return res

                operation = {
                    "pause": lambda: self._api.set_paused(True), "resume": lambda: self._api.set_paused(False),
                    "toggle": self._api.toggle_pause, "check": self._api.check_now,
                    "logs": lambda: self._api.open_logs(),
                    "export_diagnostic": export_and_open,
                    "apply_update": self._api.apply_update,
                    "check_update": self._api.check_update,
                }[command]
                self._submit_control(command, operation)

    def _submit_control(self, key, operation):
        with self._lifecycle_lock:
            if self._closing.is_set() or key in self._pending_controls:
                return
            self._pending_controls.add(key)

            def run():
                try:
                    result = operation()
                    if not result.get("ok"):
                        self.emit("action_result", result)
                except Exception:
                    logging.exception("Desktop command failed command=%s", key)
                    self.emit("action_result", {"ok": False, "error": "操作失败，请重试或查看日志。"})
                finally:
                    with self._lifecycle_lock:
                        self._pending_controls.discard(key)
                    self.push_now()

            try:
                self._control.submit(run)
            except RuntimeError:
                self._pending_controls.discard(key)
                logging.exception("Desktop command was not submitted")

    def _paused(self):
        if self._host is not None and self._host.global_paused:
            return True
        engine = self._engine
        if engine is None:
            return False
        return bool(engine.paused)

    def _safety_blocked(self):
        return bool(self._last_safety_blocked)


def _js(value, *, already_public=False):
    if not already_public:
        from .api import _public

        value = _public(value)
    text = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    if "\u2028" in text or "\u2029" in text:
        text = text.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    return text


def available():
    """Detect installed user/machine runtimes without initializing WinForms."""
    if os.name != "nt" or not INDEX.is_file():
        return False
    try:
        import webview
        import winreg

        # pywebview falls back to MSHTML without .NET Framework >= 4.6.2.
        try:
            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full",
            ) as net_key:
                release, _ = winreg.QueryValueEx(net_key, "Release")
            if int(release) < 394802:
                return False
        except (OSError, ValueError):
            return False

        if webview.settings.get("WEBVIEW2_RUNTIME_PATH"):
            return Path(webview.settings["WEBVIEW2_RUNTIME_PATH"]).is_dir()
        clients = ("{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
                   "{2CD8A007-E189-409D-A2C8-9AF4EF3C72AA}",
                   "{0D50BFEC-CD6A-4F9A-964C-C7416E3ACB10}",
                   "{65C35B14-6C1D-4122-AC46-7148CC9D6497}")
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            for view in (winreg.KEY_WOW64_32KEY, winreg.KEY_WOW64_64KEY):
                for client in clients:
                    try:
                        with winreg.OpenKey(hive, rf"SOFTWARE\Microsoft\EdgeUpdate\Clients\{client}",
                                            0, winreg.KEY_READ | view) as key:
                            version, _ = winreg.QueryValueEx(key, "pv")
                        parts = [int(p) for p in str(version).split(".")[:3]]
                        while len(parts) < 3:
                            parts.append(0)
                        if tuple(parts) >= (86, 0, 622):
                            return True
                    except (OSError, ValueError):
                        continue
        candidates = [Path(base) / "Microsoft/EdgeWebView/Application" for base in (
            os.environ.get("ProgramFiles(x86)", ""), os.environ.get("ProgramFiles", ""),
            os.environ.get("LOCALAPPDATA", "")) if base]
        for base in candidates:
            if not base.is_dir():
                continue
            try:
                if any((child / "msedgewebview2.exe").is_file() for child in base.iterdir() if child.is_dir()):
                    return True
            except OSError:
                continue
        return False
    except ImportError:
        return False
    except Exception:
        logging.exception("WebView2 runtime detection failed")
        return False
