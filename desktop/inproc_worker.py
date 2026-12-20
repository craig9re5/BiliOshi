"""Optional in-process thread worker handle implementing a Popen-compatible surface.

Enabled when ``BILIOSHI_INPROC_WORKERS=1``. Runs ``desktop.worker.probe`` and
``desktop.worker.watch`` on daemon threads using ContextVar-isolated AppContext
instead of spawning extra PyInstaller executables.
"""

import itertools
import logging
import subprocess
import threading
from pathlib import Path

_PID_SEQ = itertools.count(100001)


class InProcHandle:
    """Minimal Popen-compatible wrapper for cooperative daemon-thread workers."""

    def __init__(self, target, *, name="inproc-worker"):
        self.pid = next(_PID_SEQ)
        self.returncode = None
        self.stop_event = threading.Event()
        self._done = threading.Event()
        self._killed = False
        self._thread = threading.Thread(target=self._run, args=(target,), name=name, daemon=True)
        self._thread.start()

    def _run(self, target):
        code = 1
        try:
            try:
                result = target(self.stop_event, self.pid)
            except TypeError:
                result = target(self.stop_event)
            code = int(result) if isinstance(result, int) else 0
        except Exception:
            logging.exception("In-process worker failed name=%s pid=%s", self._thread.name, self.pid)
            code = 1
        finally:
            self.returncode = code
            self._done.set()

    def poll(self):
        return self.returncode

    def terminate(self):
        self.stop_event.set()

    def kill(self):
        self._killed = True
        self.stop_event.set()

    def wait(self, timeout=None):
        if not self._done.wait(timeout=timeout):
            if self._killed:
                return -1
            raise subprocess.TimeoutExpired(self._thread.name, timeout)
        return self.returncode


def spawn_inproc(root, args):
    """Launch ``--probe`` or ``--worker`` in-process, or return None if unsupported."""
    if not args:
        return None
    root = Path(root)
    mode = args[0]
    if mode == "--probe" and len(args) >= 2:
        output = Path(args[1])
        force_tasks = "--force-tasks" in args[2:]

        def run_probe(_stop, _worker_pid=None):
            from desktop.worker import probe

            return probe(root, output, force_tasks=force_tasks)

        return InProcHandle(run_probe, name="inproc-probe")

    if mode == "--worker" and len(args) >= 2:
        room = int(args[1])
        skip_actions = "--skip-actions" in args[2:]
        watch_only = "--watch-only" in args[2:]

        def run_watch(stop_event, worker_pid=None):
            from desktop.worker import watch

            return watch(
                root,
                room,
                skip_actions=skip_actions,
                watch_only=watch_only,
                stop_event=stop_event,
                worker_pid=worker_pid,
            )

        return InProcHandle(run_watch, name=f"inproc-worker-{room}")

    return None
