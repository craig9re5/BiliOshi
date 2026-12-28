"""Compatibility entry point; implementation lives in bilioshi.runtime."""

import sys
from pathlib import Path

if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bilioshi import runtime as _implementation

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="bilioshi.runtime 的兼容导入层，不包含独立命令行入口。请改用 scripts/heartbeat.py、scripts/daily_summary.py 或 tray_app.py。"
    )
    parser.parse_args()
    print(parser.description, file=sys.stderr)
    raise SystemExit(2)
else:
    sys.modules[__name__] = _implementation
