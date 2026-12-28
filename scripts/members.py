"""Compatibility entry point; implementation lives in bilioshi.members."""

import sys
from pathlib import Path

if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bilioshi import members as _implementation

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="bilioshi.members 的兼容导入层，不包含独立命令行入口。查询或管理关注主播请使用 scripts/lookup.py 或桌面端。"
    )
    parser.parse_args()
    print(parser.description, file=sys.stderr)
    raise SystemExit(2)
else:
    sys.modules[__name__] = _implementation
