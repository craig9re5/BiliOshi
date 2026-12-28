"""Compatibility entry point; implementation lives in bilioshi.danmaku_pacing."""

import sys
from pathlib import Path

if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bilioshi import danmaku_pacing as _implementation

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="bilioshi.danmaku_pacing 的兼容导入层，不包含独立命令行入口。弹幕签到请使用 scripts/checkin.py。"
    )
    parser.parse_args()
    print(parser.description, file=sys.stderr)
    raise SystemExit(2)
else:
    sys.modules[__name__] = _implementation
