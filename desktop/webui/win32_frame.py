"""Win32 window bounds, DPI scaling, and frameless resize subclassing mixin."""

import logging
import sys
import time


class _Win32FrameMixin:
    def _hwnd(self):
        native = getattr(self._window, "native", None)
        handle = getattr(native, "Handle", None)
        if handle is None:
            return 0
        try:
            value = handle.ToInt64() if hasattr(handle, "ToInt64") else handle.ToInt32()
            return value if isinstance(value, int) else 0
        except (AttributeError, TypeError, ValueError):
            return 0

    def _is_foreground_active(self):
        if self._window_hidden or self._window is None or sys.platform != "win32":
            return False
        try:
            import ctypes
            from ctypes import wintypes

            user32 = ctypes.WinDLL("user32")
            user32.IsIconic.argtypes = [wintypes.HWND]
            user32.IsIconic.restype = wintypes.BOOL
            user32.GetForegroundWindow.restype = wintypes.HWND
            hwnd = self._hwnd()
            if user32.IsIconic(hwnd):
                return False
            if user32.GetForegroundWindow() == hwnd:
                self._last_foreground_at = time.monotonic()
                return True
            return (time.monotonic() - self._last_foreground_at) < 15.0
        except Exception:
            return False

    def _zoomed(self):
        """Read the real maximize state; pywebview's attribute is never updated."""
        import ctypes
        from ctypes import wintypes

        try:
            user32 = ctypes.WinDLL("user32")
            user32.IsZoomed.argtypes = [wintypes.HWND]
            user32.IsZoomed.restype = wintypes.BOOL
            return bool(user32.IsZoomed(self._hwnd()))
        except Exception:
            return bool(getattr(self._window, "maximized", False))

    def _scaled_min_physical(self, dpi, work_rect):
        scale = max(0.5, float(dpi or 96) / 96.0)
        work_w = max(1, int(work_rect[2] - work_rect[0]))
        work_h = max(1, int(work_rect[3] - work_rect[1]))
        min_w = min(work_w, max(320, round(self._min_logical_size[0] * scale)))
        min_h = min(work_h, max(240, round(self._min_logical_size[1] * scale)))
        return min_w, min_h

    def _update_native_min_size(self, min_w, min_h):
        try:
            native = getattr(self._window, "native", None)
            if native is None:
                return
            from System.Drawing import Size

            if getattr(native, "InvokeRequired", False):
                from System import Func, Object

                native.Invoke(Func[Object](lambda: (setattr(native, "MinimumSize", Size(min_w, min_h)), None)[1]))
            else:
                native.MinimumSize = Size(min_w, min_h)
        except Exception:
            pass

    def _ensure_on_screen(self, hwnd=None, *, suggested_rect=None, dpi_override=None):
        """Keep the window inside the target monitor's work area after DPI or display changes."""
        if sys.platform != "win32" or self._window is None:
            return
        if not self._bounds_lock.acquire(blocking=False):
            return
        import ctypes
        from ctypes import wintypes
        from desktop.windows import clamp_rect_to_work_area, monitor_work_area_for_hwnd, monitor_work_area_for_point

        self._in_bounds_sync = True
        try:
            # Use a private WinDLL handle so setting argtypes/restype does not
            # mutate ctypes.windll.user32 (pywebview's move() passes None to
            # SetWindowPos's integer cx/cy parameters).
            user32 = ctypes.WinDLL("user32")
            user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
            user32.GetWindowRect.restype = wintypes.BOOL
            user32.IsZoomed.argtypes = [wintypes.HWND]
            user32.IsZoomed.restype = wintypes.BOOL
            user32.IsIconic.argtypes = [wintypes.HWND]
            user32.IsIconic.restype = wintypes.BOOL
            user32.SetWindowPos.argtypes = [
                wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                ctypes.c_int, ctypes.c_int, wintypes.UINT,
            ]
            user32.SetWindowPos.restype = wintypes.BOOL
            target_hwnd = int(hwnd) if hwnd else self._hwnd()
            if not target_hwnd or user32.IsIconic(target_hwnd):
                return
            if suggested_rect is not None:
                cx = (suggested_rect[0] + suggested_rect[2]) // 2
                cy = (suggested_rect[1] + suggested_rect[3]) // 2
                mon = monitor_work_area_for_point(cx, cy) or monitor_work_area_for_hwnd(target_hwnd)
            else:
                mon = monitor_work_area_for_hwnd(target_hwnd) or monitor_work_area_for_point()
            if mon is None:
                return
            work_rect, _mon_rect, mon_dpi = mon
            dpi = int(dpi_override or mon_dpi or 96)
            self._current_dpi = dpi
            min_w, min_h = self._scaled_min_physical(dpi, work_rect)
            self._update_native_min_size(min_w, min_h)
            if user32.IsZoomed(target_hwnd):
                if suggested_rect is None:
                    w_l, w_t, w_r, w_b = work_rect
                    user32.SetWindowPos(
                        target_hwnd, None, w_l, w_t, w_r - w_l, w_b - w_t,
                        0x0004 | 0x0010,  # SWP_NOZORDER | SWP_NOACTIVATE
                    )
                return
            if suggested_rect is not None:
                raw_rect = suggested_rect
            else:
                rect = wintypes.RECT()
                if not user32.GetWindowRect(target_hwnd, ctypes.byref(rect)):
                    return
                raw_rect = (rect.left, rect.top, rect.right, rect.bottom)
            clamped = clamp_rect_to_work_area(raw_rect, work_rect)
            if suggested_rect is not None or clamped != raw_rect:
                user32.SetWindowPos(
                    target_hwnd, None,
                    clamped[0], clamped[1], clamped[2] - clamped[0], clamped[3] - clamped[1],
                    0x0004 | 0x0010,  # SWP_NOZORDER | SWP_NOACTIVATE
                )
        except Exception:
            logging.exception("Failed to clamp window to monitor work area")
        finally:
            self._in_bounds_sync = False
            self._bounds_lock.release()

    def _install_resize_edges(self):
        """Give a frameless window resize borders, DPI-aware bounds, and display-change recovery."""
        if sys.platform != "win32" or self._window is None:
            return
        native = getattr(self._window, "native", None)
        if native is not None and getattr(native, "InvokeRequired", False) and hasattr(native, "Invoke"):
            try:
                if getattr(native, "IsDisposed", False):
                    return
                from System import Func, Object

                native.Invoke(Func[Object](lambda: (self._install_resize_edges_on_ui(), None)[1]))
                return
            except Exception:
                logging.exception("Failed to marshal resize edge installation to UI thread")
                return
        self._install_resize_edges_on_ui()

    def _apply_minmax_info(self, h, lparam, minmax_cls, monitor_work_area_for_hwnd):
        import ctypes

        mon = monitor_work_area_for_hwnd(h)
        if mon is None:
            return False
        work_rect, mon_rect, dpi = mon
        mmi = ctypes.cast(lparam, ctypes.POINTER(minmax_cls)).contents
        w_l, w_t, w_r, w_b = work_rect
        m_l, m_t, _m_r, _m_b = mon_rect
        mmi.ptMaxPosition.x = w_l - m_l
        mmi.ptMaxPosition.y = w_t - m_t
        mmi.ptMaxSize.x = w_r - w_l
        mmi.ptMaxSize.y = w_b - w_t
        min_w, min_h = self._scaled_min_physical(dpi, work_rect)
        mmi.ptMinTrackSize.x = min_w
        mmi.ptMinTrackSize.y = min_h
        return True

    def _hit_test_resize_border(self, h, lparam, user32, rect, rect_ref, borders, scaled_border_px):
        import ctypes

        x = ctypes.c_short(lparam & 0xFFFF).value
        y = ctypes.c_short((lparam >> 16) & 0xFFFF).value
        if not user32.GetWindowRect(h, rect_ref):
            return None
        border = scaled_border_px(self._current_dpi, base=8)
        left = x < rect.left + border
        right = x >= rect.right - border
        top = y < rect.top + border
        bottom = y >= rect.bottom - border
        if (top and left) or (top and right) or (bottom and left) or (bottom and right):
            return borders[(bottom, left)]
        if left:
            return 10
        if right:
            return 11
        if top:
            return 12
        if bottom:
            return 15
        return None

    def _hit_test_caption(self, lparam, rect):
        import ctypes

        x = ctypes.c_short(lparam & 0xFFFF).value
        y = ctypes.c_short((lparam >> 16) & 0xFFFF).value
        scale = max(0.5, float(self._current_dpi or 96) / 96.0)
        title_h = round(46 * scale)
        left_exclude = round(56 * scale)
        extra_logical = max(0.0, float(getattr(self, "_caption_exclude_right_logical", 0) or 0))
        extra_right = max(0, int(getattr(self, "_caption_exclude_right_px", 0) or 0))
        right_exclude = round((142 + extra_logical) * scale) + extra_right
        if rect.top <= y < rect.top + title_h and rect.left + left_exclude <= x < rect.right - right_exclude:
            return 2  # HTCAPTION
        return None

    def _install_resize_edges_on_ui(self):
        import ctypes
        from ctypes import wintypes
        from desktop.windows import monitor_work_area_for_hwnd, scaled_border_px

        try:
            hwnd = self._hwnd()
        except Exception:
            logging.exception("Cannot attach resize edges")
            return
        if not hwnd or (self._resize_proc is not None and self._resize_hwnd == hwnd):
            return
        user32 = ctypes.WinDLL("user32")
        user32.IsZoomed.restype = ctypes.c_bool
        user32.IsZoomed.argtypes = [wintypes.HWND]
        user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user32.GetWindowRect.restype = wintypes.BOOL
        user32.CallWindowProcW.restype = ctypes.c_ssize_t
        user32.CallWindowProcW.argtypes = [
            ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM
        ]
        try:
            user32.GetDpiForWindow.argtypes = [wintypes.HWND]
            user32.GetDpiForWindow.restype = wintypes.UINT
            init_dpi = int(user32.GetDpiForWindow(hwnd))
            if init_dpi:
                self._current_dpi = init_dpi
        except (AttributeError, OSError):
            pass

        class MINMAXINFO(ctypes.Structure):
            _fields_ = [
                ("ptReserved", wintypes.POINT),
                ("ptMaxSize", wintypes.POINT),
                ("ptMaxPosition", wintypes.POINT),
                ("ptMinTrackSize", wintypes.POINT),
                ("ptMaxTrackSize", wintypes.POINT),
            ]

        wndproc = ctypes.WINFUNCTYPE(
            ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM
        )
        get_wnd_long = getattr(user32, "GetWindowLongPtrW", None) or user32.GetWindowLongW
        set_wnd_long = getattr(user32, "SetWindowLongPtrW", None) or user32.SetWindowLongW
        get_wnd_long.restype = ctypes.c_ssize_t
        get_wnd_long.argtypes = [wintypes.HWND, ctypes.c_int]
        set_wnd_long.restype = ctypes.c_ssize_t
        set_wnd_long.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
        prev_proc = get_wnd_long(hwnd, -4)
        if not prev_proc:
            logging.warning("Cannot read existing WndProc; skipping resize edge subclassing")
            return
        previous = {"proc": prev_proc}
        self._last_zoomed = bool(user32.IsZoomed(hwnd))
        borders = {(True, True): 13, (False, True): 14, (True, False): 16, (False, False): 17}
        rect = wintypes.RECT()
        rect_ref = ctypes.byref(rect)

        def handle(h, msg, wparam, lparam):
            if msg == 0x0082:  # WM_NCDESTROY
                old = previous["proc"]
                set_wnd_long(h, -4, old)
                if self._resize_proc is not None:
                    self._retired_resize_procs.append(self._resize_proc)
                    self._resize_proc = None
                self._resize_hwnd = 0
                return user32.CallWindowProcW(old, h, msg, wparam, lparam)
            if msg == 0x0024 and lparam:  # WM_GETMINMAXINFO
                try:
                    if self._apply_minmax_info(h, lparam, MINMAXINFO, monitor_work_area_for_hwnd):
                        return 0
                except Exception:
                    pass
            elif msg == 0x02E0 and lparam:  # WM_DPICHANGED
                try:
                    new_dpi = int(wparam & 0xFFFF) or 96
                    suggested = ctypes.cast(lparam, ctypes.POINTER(wintypes.RECT)).contents
                    self._ensure_on_screen(
                        h,
                        suggested_rect=(suggested.left, suggested.top, suggested.right, suggested.bottom),
                        dpi_override=new_dpi,
                    )
                    self.emit("window_state", {"maximized": bool(user32.IsZoomed(h)), "dpi": new_dpi})
                    return 0
                except Exception:
                    logging.exception("WM_DPICHANGED handling failed")
            elif msg == 0x007E:  # WM_DISPLAYCHANGE
                try:
                    self._ensure_on_screen(h)
                    self.emit("window_state", {"maximized": bool(user32.IsZoomed(h))})
                except Exception:
                    pass
            elif msg == 0x0005:  # WM_SIZE
                try:
                    zoomed = bool(user32.IsZoomed(h))
                    if zoomed != self._last_zoomed:
                        self._last_zoomed = zoomed
                        self.emit("window_state", {"maximized": zoomed})
                except Exception:
                    pass
            elif msg == 0x0084 and not self._last_zoomed:  # WM_NCHITTEST
                hit = self._hit_test_resize_border(h, lparam, user32, rect, rect_ref, borders, scaled_border_px)
                if hit is not None:
                    return hit
                caption_hit = self._hit_test_caption(lparam, rect)
                if caption_hit is not None:
                    return caption_hit
            return user32.CallWindowProcW(previous["proc"], h, msg, wparam, lparam)

        callback = wndproc(handle)
        self._resize_proc = callback
        self._resize_hwnd = hwnd
        set_wnd_long(hwnd, -4, ctypes.cast(callback, ctypes.c_void_p).value)
        self._ensure_on_screen(hwnd)
