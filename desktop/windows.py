import ctypes
import hashlib
import os
from ctypes import wintypes


def enable_per_monitor_dpi() -> bool:
    """Best-effort opt-in to Per-Monitor DPI Awareness v2 before creating windows."""
    if os.name != "nt":
        return False
    try:
        user32 = ctypes.WinDLL("user32")
        user32.SetProcessDpiAwarenessContext.argtypes = (ctypes.c_void_p,)
        user32.SetProcessDpiAwarenessContext.restype = wintypes.BOOL
        if user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):
            return True
    except (AttributeError, OSError):
        pass
    try:
        shcore = ctypes.WinDLL("shcore")
        # PROCESS_PER_MONITOR_DPI_AWARE = 2; S_OK = 0, E_ACCESSDENIED = 0x80070005 (already set)
        if shcore.SetProcessDpiAwareness(2) == 0:
            return True
    except (AttributeError, OSError):
        pass
    try:
        return bool(ctypes.WinDLL("user32").SetProcessDPIAware())
    except (AttributeError, OSError):
        return False


def scaled_border_px(dpi: int, base: int = 6) -> int:
    """Scale a frameless resize border thickness with the window DPI."""
    safe_dpi = max(96, int(dpi or 96))
    return max(int(base), round(base * safe_dpi / 96.0))


def compute_window_geometry(
    work_rect,
    *,
    preferred_size=(1180, 760),
    min_size=(680, 480),
    dpi: int = 96,
    margin: int = 24,
):
    """Fit preferred and minimum logical window sizes into a monitor work area.

    work_rect is a (left, top, right, bottom) tuple in physical pixels.
    Returns (width, height, min_width, min_height) in logical pixels.
    """
    scale = max(0.5, float(dpi or 96) / 96.0)
    left, top, right, bottom = work_rect
    work_w_log = max(320, int((right - left) / scale))
    work_h_log = max(240, int((bottom - top) / scale))
    avail_w = max(320, work_w_log - margin)
    avail_h = max(240, work_h_log - margin)
    min_w = min(int(min_size[0]), avail_w)
    min_h = min(int(min_size[1]), avail_h)
    width = max(min_w, min(int(preferred_size[0]), avail_w))
    height = max(min_h, min(int(preferred_size[1]), avail_h))
    return width, height, min_w, min_h


def clamp_rect_to_work_area(rect, work_rect):
    """Shrink and move a physical window rect so it stays inside work_rect."""
    left, top, right, bottom = (int(v) for v in rect)
    w_left, w_top, w_right, w_bottom = (int(v) for v in work_rect)
    max_w = max(1, w_right - w_left)
    max_h = max(1, w_bottom - w_top)
    width = min(max(1, right - left), max_w)
    height = min(max(1, bottom - top), max_h)
    new_left = max(w_left, min(left, w_right - width))
    new_top = max(w_top, min(top, w_bottom - height))
    return new_left, new_top, new_left + width, new_top + height


def _monitor_info(hmonitor):
    class MONITORINFO(ctypes.Structure):
        _fields_ = [
            ("cbSize", wintypes.DWORD),
            ("rcMonitor", wintypes.RECT),
            ("rcWork", wintypes.RECT),
            ("dwFlags", wintypes.DWORD),
        ]

    user32 = ctypes.WinDLL("user32")
    user32.GetMonitorInfoW.argtypes = (wintypes.HMONITOR, ctypes.POINTER(MONITORINFO))
    user32.GetMonitorInfoW.restype = wintypes.BOOL
    info = MONITORINFO()
    info.cbSize = ctypes.sizeof(MONITORINFO)
    if not hmonitor or not user32.GetMonitorInfoW(hmonitor, ctypes.byref(info)):
        return None
    work = (info.rcWork.left, info.rcWork.top, info.rcWork.right, info.rcWork.bottom)
    mon = (info.rcMonitor.left, info.rcMonitor.top, info.rcMonitor.right, info.rcMonitor.bottom)
    dpi = 96
    try:
        shcore = ctypes.WinDLL("shcore")
        shcore.GetDpiForMonitor.argtypes = (
            wintypes.HMONITOR, ctypes.c_int,
            ctypes.POINTER(wintypes.UINT), ctypes.POINTER(wintypes.UINT),
        )
        shcore.GetDpiForMonitor.restype = ctypes.c_long
        dx, dy = wintypes.UINT(96), wintypes.UINT(96)
        if shcore.GetDpiForMonitor(hmonitor, 0, ctypes.byref(dx), ctypes.byref(dy)) == 0 and dx.value:
            dpi = int(dx.value)
    except (AttributeError, OSError):
        try:
            sys_dpi = user32.GetDpiForSystem()
            if sys_dpi:
                dpi = int(sys_dpi)
        except (AttributeError, OSError):
            pass
    return work, mon, dpi


def monitor_work_area_for_point(x=None, y=None):
    """Return (work_rect, monitor_rect, dpi) for the monitor containing (x, y) or cursor."""
    if os.name != "nt":
        return None
    try:
        user32 = ctypes.WinDLL("user32")
        point = wintypes.POINT()
        if x is None or y is None:
            if not user32.GetCursorPos(ctypes.byref(point)):
                point.x = 0
                point.y = 0
        else:
            point.x = int(x)
            point.y = int(y)
        user32.MonitorFromPoint.argtypes = (wintypes.POINT, wintypes.DWORD)
        user32.MonitorFromPoint.restype = wintypes.HMONITOR
        hmon = user32.MonitorFromPoint(point, 2)  # MONITOR_DEFAULTTONEAREST
        return _monitor_info(hmon)
    except (AttributeError, OSError):
        return None


def monitor_work_area_for_hwnd(hwnd):
    """Return (work_rect, monitor_rect, dpi) for the monitor containing hwnd."""
    if os.name != "nt" or not hwnd:
        return None
    try:
        user32 = ctypes.WinDLL("user32")
        user32.MonitorFromWindow.argtypes = (wintypes.HWND, wintypes.DWORD)
        user32.MonitorFromWindow.restype = wintypes.HMONITOR
        hmon = user32.MonitorFromWindow(wintypes.HWND(int(hwnd)), 2)  # MONITOR_DEFAULTTONEAREST
        result = _monitor_info(hmon)
        if result is None:
            return None
        work, mon, dpi = result
        try:
            user32.GetDpiForWindow.argtypes = (wintypes.HWND,)
            user32.GetDpiForWindow.restype = wintypes.UINT
            win_dpi = user32.GetDpiForWindow(wintypes.HWND(int(hwnd)))
            if win_dpi:
                dpi = int(win_dpi)
        except (AttributeError, OSError):
            pass
        return work, mon, dpi
    except (AttributeError, OSError):
        return None


class Mutex:

    def __init__(self, name):
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.kernel.CreateMutexW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)
        self.kernel.CreateMutexW.restype = wintypes.HANDLE
        self.kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
        self.handle = self.kernel.CreateMutexW(None, False, "Local\\BiliOshi-" + name)
        self.acquired = bool(self.handle) and ctypes.get_last_error() != 183
        if not self.handle:
            raise ctypes.WinError(ctypes.get_last_error())

    def close(self):
        if self.handle:
            self.kernel.CloseHandle(self.handle)
            self.handle = None


def instance_name(root):
    return hashlib.sha256(str(root.resolve()).lower().encode()).hexdigest()[:20]


class Job:
    """Kill all owned workers if the tray process exits or crashes."""

    def __init__(self):

        class Basic(ctypes.Structure):
            _fields_ = [
                ("process_time", ctypes.c_int64),
                ("job_time", ctypes.c_int64),
                ("flags", wintypes.DWORD),
                ("min_ws", ctypes.c_size_t),
                ("max_ws", ctypes.c_size_t),
                ("active", wintypes.DWORD),
                ("affinity", ctypes.c_size_t),
                ("priority", wintypes.DWORD),
                ("scheduling", wintypes.DWORD),
            ]

        class IO(ctypes.Structure):
            _fields_ = [(f"v{i}", ctypes.c_uint64) for i in range(6)]

        class Extended(ctypes.Structure):
            _fields_ = [
                ("basic", Basic),
                ("io", IO),
                ("process_mem", ctypes.c_size_t),
                ("job_mem", ctypes.c_size_t),
                ("peak_process", ctypes.c_size_t),
                ("peak_job", ctypes.c_size_t),
            ]

        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.kernel.CreateJobObjectW.argtypes = (ctypes.c_void_p, wintypes.LPCWSTR)
        self.kernel.CreateJobObjectW.restype = wintypes.HANDLE
        self.kernel.SetInformationJobObject.argtypes = (
            wintypes.HANDLE,
            ctypes.c_int,
            ctypes.c_void_p,
            wintypes.DWORD,
        )
        self.kernel.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
        self.kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
        self.handle = self.kernel.CreateJobObjectW(None, None)
        info = Extended()
        info.basic.flags = 8192
        if not self.handle or not self.kernel.SetInformationJobObject(
            self.handle, 9, ctypes.byref(info), ctypes.sizeof(info)
        ):
            raise ctypes.WinError(ctypes.get_last_error())

    def add(self, process):
        if not self.kernel.AssignProcessToJobObject(self.handle, int(process._handle)):
            process.kill()
            process.wait()
            raise ctypes.WinError(ctypes.get_last_error())

    def close(self):
        if self.handle:
            self.kernel.CloseHandle(self.handle)
            self.handle = None


def _process_kernel():
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel.QueryFullProcessImageNameW.argtypes = (
        wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD),
    )
    kernel.GetProcessTimes.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
    kernel.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
    kernel.TerminateProcess.argtypes = (wintypes.HANDLE, wintypes.UINT)
    return kernel


def _identity_from_handle(kernel, handle, pid):
    exit_code = wintypes.DWORD()
    if not kernel.GetExitCodeProcess(handle, ctypes.byref(exit_code)) or exit_code.value != 259:
        return None
    size = wintypes.DWORD(32768)
    image = ctypes.create_unicode_buffer(size.value)
    created, exited, system, user = (wintypes.FILETIME() for _ in range(4))
    if not kernel.QueryFullProcessImageNameW(handle, 0, image, ctypes.byref(size)):
        return None
    if not kernel.GetProcessTimes(handle, *(ctypes.byref(t) for t in (created, exited, system, user))):
        return None
    return {
        "pid": pid, "executable": os.path.normcase(os.path.realpath(image.value)),
        "created": (created.dwHighDateTime << 32) | created.dwLowDateTime,
    }


def process_identity(pid):
    """Snapshot a live process generation (PID, full image path, creation FILETIME)."""
    if type(pid) is not int or pid <= 0:
        return None
    kernel = _process_kernel()
    handle = kernel.OpenProcess(0x1000, False, pid)  # QUERY_LIMITED_INFORMATION
    if not handle:
        error = ctypes.get_last_error()
        if error == 87:  # No such PID; access errors are not evidence of absence.
            return None
        raise ctypes.WinError(error)
    try:
        return _identity_from_handle(kernel, handle, pid)
    finally:
        kernel.CloseHandle(handle)


def terminate_verified(identity):
    """Never terminate by PID alone, or reopen after verifying the generation."""
    pid = identity.get("pid")
    if type(pid) is not int or pid <= 0:
        return False
    kernel = _process_kernel()
    handle = kernel.OpenProcess(0x1001, False, pid)  # QUERY_LIMITED_INFORMATION | TERMINATE
    if not handle:
        return False
    try:
        return (_identity_from_handle(kernel, handle, pid) == identity
                and bool(kernel.TerminateProcess(handle, 1)))
    finally:
        kernel.CloseHandle(handle)


def is_autostart_enabled(app_name: str = "BiliOshi") -> bool:
    """Read the login task and recognize the legacy Run entry during migration."""
    if os.name != "nt":
        return False
    import subprocess
    import winreg
    from xml.etree import ElementTree

    try:
        result = subprocess.run(
            ["schtasks.exe", "/Query", "/TN", app_name + "-Desktop", "/XML"],
            capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW, timeout=15,
        )
        if result.returncode == 0:
            # schtasks declares UTF-16 but emits UTF-8 text; parse what it actually sent.
            xml = result.stdout.decode("utf-8-sig", errors="replace")
            task = ElementTree.fromstring(xml)
            settings = task.find("{*}Settings")
            enabled = settings.find("{*}Enabled") if settings is not None else None
            if enabled is None or enabled.text != "false":
                return True
    except (OSError, ValueError, ElementTree.ParseError, subprocess.TimeoutExpired):
        pass
    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER, "Software\\Microsoft\\Windows\\CurrentVersion\\Run",
            0, winreg.KEY_READ,
        ) as key:
            winreg.QueryValueEx(key, app_name)
            return True
    except OSError:
        return False


def set_autostart(enabled: bool, app_name: str = "BiliOshi") -> bool:
    """Use the same guardian login task as the installer; remove legacy Run entry."""
    if os.name != "nt":
        return False
    import base64
    import subprocess
    import sys
    import winreg
    from pathlib import Path

    def literal(value):
        return "'" + str(value).replace("'", "''") + "'"

    name = literal(app_name + "-Desktop")
    script = "$ErrorActionPreference='Stop'; "
    if enabled:
        arguments = "--supervisor --start"
        if not getattr(sys, "frozen", False):
            entry = Path(__file__).resolve().parents[1] / "tray_app.py"
            arguments = subprocess.list2cmdline([str(entry), "--supervisor", "--start"])
        script += (
            "$account=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name; "
            f"$action=New-ScheduledTaskAction -Execute {literal(sys.executable)} "
            f"-Argument {literal(arguments)} -WorkingDirectory {literal(Path(sys.executable).parent)}; "
            "$trigger=New-ScheduledTaskTrigger -AtLogOn -User $account; $trigger.Delay='PT20S'; "
            "$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited; "
            "$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew "
            "-ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 3 "
            "-RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries; "
            f"Register-ScheduledTask -TaskName {name} -Action $action -Trigger $trigger "
            "-Principal $principal -Settings $settings -Description 'BiliOshi guardian; starts after Windows login.' -Force | Out-Null; "
            f"Get-ScheduledTask -TaskName 'LiveSupport-Desktop' -ErrorAction SilentlyContinue | "
            "Unregister-ScheduledTask -Confirm:$false -ErrorAction SilentlyContinue"
        )
    else:
        script += (f"$task=Get-ScheduledTask -TaskName {name} -ErrorAction SilentlyContinue; "
                   "if ($task) { $task | Disable-ScheduledTask | Out-Null }")
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand",
             base64.b64encode(script.encode("utf-16le")).decode("ascii")],
            capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW, timeout=30,
        )
        if result.returncode:
            return False
        with winreg.CreateKeyEx(
            winreg.HKEY_CURRENT_USER, "Software\\Microsoft\\Windows\\CurrentVersion\\Run",
            0, winreg.KEY_SET_VALUE,
        ) as key:
            try:
                winreg.DeleteValue(key, app_name)
            except FileNotFoundError:
                pass
        return True
    except (OSError, subprocess.TimeoutExpired):
        return False
