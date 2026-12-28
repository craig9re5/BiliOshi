"""Compatibility entry point; implementation lives in bilioshi.credentials."""

import sys
from pathlib import Path

if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bilioshi import credentials as _implementation

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="bilioshi.credentials 的兼容导入层，不包含独立命令行入口。录入或校验登录态请使用 setup_local_cookie.py 或 scripts/check_auth.py。"
    )
    parser.parse_args()
    print(parser.description, file=sys.stderr)
    raise SystemExit(2)
else:
    sys.modules[__name__] = _implementation
