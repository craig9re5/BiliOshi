"""Session-scoped urllib opener factory with explicit proxy policy."""

import os
import urllib.request


def build_opener(*handlers, allow_system_proxy=False):
    """Build a session-scoped opener without mutating process-global urllib/env state.

    Bilibili traffic defaults to direct connections (override with
    BILIOSHI_BILIBILI_PROXY=system). External services such as GitHub Releases,
    Cloudflare Workers, and PushPlus default to system/environment proxies
    (override with BILIOSHI_EXTERNAL_PROXY=direct).
    """
    if allow_system_proxy:
        direct = os.environ.get("BILIOSHI_EXTERNAL_PROXY", "").strip().lower() == "direct"
    else:
        direct = os.environ.get("BILIOSHI_BILIBILI_PROXY", "").strip().lower() != "system"
    opener_handlers = (urllib.request.ProxyHandler({}), *handlers) if direct else handlers
    return urllib.request.build_opener(*opener_handlers)
