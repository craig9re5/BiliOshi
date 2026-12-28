"""Run contracts with internet calls blocked, even if local credentials exist."""

import sys
from pathlib import Path
import unittest
import urllib.request
import os
import tempfile
from unittest.mock import patch
from contextlib import ExitStack
import base64
import json
import socket

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

_LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost", ""}


def _is_loopback_address(family, address):
    if hasattr(socket, "AF_UNIX") and family == socket.AF_UNIX:
        return True
    if not isinstance(address, tuple) or not address:
        return False
    host = str(address[0]).strip().lower()
    if host in _LOOPBACK_HOSTS:
        return True
    return host.startswith("127.")


def forbidden(*args, **kwargs):
    raise AssertionError("Offline tests attempted an internet request")


def main():
    urllib.request.urlopen = forbidden
    urllib.request.OpenerDirector.open = forbidden
    orig_connect = socket.socket.connect
    orig_connect_ex = socket.socket.connect_ex
    orig_create_connection = socket.create_connection

    def guarded_connect(self, address):
        if not _is_loopback_address(self.family, address):
            raise AssertionError("Offline tests attempted a non-loopback socket connection")
        return orig_connect(self, address)

    def guarded_connect_ex(self, address):
        if not _is_loopback_address(self.family, address):
            raise AssertionError("Offline tests attempted a non-loopback socket connection")
        return orig_connect_ex(self, address)

    def guarded_create_connection(address, *args, **kwargs):
        host = str(address[0]).strip().lower() if isinstance(address, tuple) and address else ""
        if host not in _LOOPBACK_HOSTS and not host.startswith("127."):
            raise AssertionError("Offline tests attempted a non-loopback socket connection")
        return orig_create_connection(address, *args, **kwargs)

    with tempfile.TemporaryDirectory() as folder, ExitStack() as stack:
        stack.enter_context(patch.object(socket.socket, "connect", guarded_connect))
        stack.enter_context(patch.object(socket.socket, "connect_ex", guarded_connect_ex))
        stack.enter_context(patch.object(socket, "create_connection", guarded_create_connection))
        stack.enter_context(patch.dict(os.environ, {"BILIOSHI_APP_DATA": folder}))
        if os.name != "nt":
            # CI-only injected vault; production never recognizes this backend.
            from bilioshi import runtime
            from bilioshi.secret_store import FORMAT

            stack.enter_context(
                patch.object(
                    runtime,
                    "seal",
                    side_effect=lambda value: (
                        {
                            "format": FORMAT,
                            "version": 1,
                            "backend": "offline-test",
                            "payload": base64.b64encode(json.dumps(value).encode()).decode(),
                        }
                        if value
                        else {}
                    ),
                )
            )
            stack.enter_context(
                patch.object(
                    runtime,
                    "unseal",
                    side_effect=lambda value: json.loads(base64.b64decode(value["payload"])),
                )
            )
        suite = unittest.defaultTestLoader.discover(str(ROOT / "tests"))
        result = unittest.TextTestRunner(verbosity=1).run(suite)
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    raise SystemExit(main())
