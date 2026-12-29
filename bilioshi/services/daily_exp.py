"""Main-site Daily EXP service (up to 65 EXP/day), backed by the server reward progress."""

import contextlib
from datetime import datetime, timedelta, timezone
from http.cookies import CookieError, SimpleCookie
import logging
import random
import time
from typing import Callable, Dict, List, Optional
import urllib.parse
import urllib.request

from ..api.medals import all_user_medals as get_all_user_medals
from ..check_auth import check_daily_profile
from ..context import runtime_path
from ..danmaku_pacing import shared_lock_path
from ..http import _PLAIN_OPENER, get_json, post_form
from .. import safety
from ..runtime import FileLock, append_event, data_dir, read_json, task_day, write_json
from ..session_headers import (
    DEFAULT_UA,
    has_device_cookies,
    persist_device_cookies,
    saved_device_cookies,
    session_headers,
)
from ..wbi import get_mixin_key, sign_wbi

REWARD_URL = "https://api.bilibili.com/x/member/web/exp/reward"
POPULAR_URL = "https://api.bilibili.com/x/web-interface/popular?ps=30&pn=1"
HEARTBEAT_URL = "https://api.bilibili.com/x/click-interface/web/heartbeat"
SHARE_URL = "https://api.bilibili.com/x/web-interface/share/add"
COIN_URL = "https://api.bilibili.com/x/web-interface/coin/add"
PAGELIST_URL = "https://api.bilibili.com/x/player/pagelist"
ARCHIVE_COINS_URL = "https://api.bilibili.com/x/web-interface/archive/coins"
VIEW_URL = "https://api.bilibili.com/x/web-interface/view"
SPI_URL = "https://api.bilibili.com/x/frontend/finger/spi"


def _main_post_headers(sessdata: str, bili_jct: str, referer: str) -> dict:
    return {
        **session_headers(sessdata, bili_jct, referer),
        "Origin": "https://www.bilibili.com",
    }


def _fetch_web_b_nut(existing_cookies: Optional[dict] = None) -> dict:
    headers = {
        "User-Agent": DEFAULT_UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    safe_cookies = {
        k: v.strip()
        for k, v in (existing_cookies or {}).items()
        if k in ("buvid3", "buvid4")
        and isinstance(v, str)
        and v.strip()
        and not any(c in v for c in ";\r\n")
    }
    if safe_cookies:
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in sorted(safe_cookies.items()))
    request = urllib.request.Request("https://www.bilibili.com/", headers=headers)
    cookies = {}
    try:
        with _PLAIN_OPENER.open(request, timeout=5) as response:
            for header in response.headers.get_all("Set-Cookie", []):
                parsed = SimpleCookie()
                parsed.load(header)
                for name in ("b_nut", "buvid3", "buvid4"):
                    if name in parsed:
                        val = str(parsed[name].value or "").strip()
                        if val and not any(c in val for c in ";\r\n"):
                            cookies[name] = val
    except (OSError, CookieError):
        return {}
    return cookies


def _ensure_device_cookies(sessdata: str, bili_jct: str) -> None:
    existing = saved_device_cookies(sessdata, bili_jct)
    has_buvid3 = bool(existing.get("buvid3"))
    has_buvid4 = bool(existing.get("buvid4"))
    need_spi = not has_device_cookies(sessdata, bili_jct, require=("buvid3", "buvid4"))
    need_bnut = not has_device_cookies(sessdata, bili_jct, require=("b_nut",))
    if not need_spi and not need_bnut:
        return
    b_3 = b_4 = b_nut = None
    if need_spi:
        try:
            resp = get_json(SPI_URL, session_headers(sessdata, bili_jct))
        except Exception:
            resp = None
        if resp and resp.get("code") == 0 and isinstance(resp.get("data"), dict):
            data = resp["data"]
            if not has_buvid3:
                b_3 = data.get("b_3")
            if not has_buvid4:
                b_4 = data.get("b_4")
    if need_bnut or (not has_buvid3 and not b_3):
        seed = {}
        eff_b3 = existing.get("buvid3") or b_3
        eff_b4 = existing.get("buvid4") or b_4
        if eff_b3:
            seed["buvid3"] = eff_b3
        if eff_b4:
            seed["buvid4"] = eff_b4
        web_cookies = _fetch_web_b_nut(existing_cookies=seed or None)
        b_nut = web_cookies.get("b_nut")
        if not has_buvid3:
            b_3 = b_3 or web_cookies.get("buvid3")
        if not has_buvid4:
            b_4 = b_4 or web_cookies.get("buvid4")
    if b_3 or b_4 or b_nut:
        persist_device_cookies(sessdata, buvid3=b_3, buvid4=b_4, b_nut=b_nut)


def _root():
    return runtime_path("_LOG_DIR", data_dir() / "logs").parent


def _parse_coins_exp(raw) -> int:
    if isinstance(raw, bool):
        return 50 if raw else 0
    if isinstance(raw, (int, float)):
        return max(0, min(50, int(raw)))
    return 0


def query_reward_ledger(sessdata: str, bili_jct: str) -> dict:
    """Read today's daily EXP status from Bilibili. Never fabricate 0/False on failure."""
    headers = session_headers(sessdata, bili_jct, "https://account.bilibili.com/")
    resp = get_json(REWARD_URL, headers)
    if not resp or resp.get("code") != 0 or not isinstance(resp.get("data"), dict):
        code = (resp or {}).get("code", -1)
        msg = str((resp or {}).get("message") or "无法读取今日进度")
        return {
            "ok": False,
            "code": code,
            "error": msg,
            "error_kind": (resp or {}).get("error_kind", "api"),
        }
    data = resp["data"]
    login_done = bool(data.get("login", False))
    watch_done = bool(data.get("watch", data.get("watch_av", False)))
    share_done = bool(data.get("share", data.get("share_av", False)))
    coins_exp = _parse_coins_exp(data.get("coins", data.get("coins_av", 0)))
    earned_exp = (
        (5 if login_done else 0)
        + (5 if watch_done else 0)
        + (5 if share_done else 0)
        + coins_exp
    )
    return {
        "ok": True,
        "login": login_done,
        "watch": watch_done,
        "share": share_done,
        "coins_exp": coins_exp,
        "coins_count": coins_exp // 10,
        "earned_exp": earned_exp,
    }


def _parse_duration_seconds(raw) -> int:
    if isinstance(raw, int) and not isinstance(raw, bool) and raw > 0:
        return raw
    if isinstance(raw, str) and ":" in raw:
        parts = raw.strip().split(":")
        try:
            nums = [int(p) for p in parts]
            total = 0
            for n in nums:
                total = total * 60 + n
            return max(30, total)
        except ValueError:
            return 90
    return 90


def _fetch_member_videos(uid: int, sessdata: str, bili_jct: str, limit: int = 6) -> List[dict]:
    mixin_key = get_mixin_key(sessdata, bili_jct)
    if not mixin_key:
        return []
    params = sign_wbi(
        {"mid": str(uid), "ps": str(max(1, min(30, limit))), "pn": "1", "order": "pubdate", "tid": "0"},
        mixin_key,
    )
    url = f"https://api.bilibili.com/x/space/wbi/arc/search?{urllib.parse.urlencode(params)}"
    resp = get_json(url, session_headers(sessdata, bili_jct, f"https://space.bilibili.com/{uid}/video"))
    if not resp or resp.get("code") != 0:
        return []
    vlist = (((resp.get("data") or {}).get("list") or {}).get("vlist")) or []
    videos: List[dict] = []
    for item in vlist:
        if not isinstance(item, dict) or not item.get("aid"):
            continue
        videos.append(
            {
                "aid": int(item["aid"]),
                "bvid": str(item.get("bvid") or ""),
                "cid": int(item.get("cid") or 0),
                "title": str(item.get("title") or ""),
                "duration": _parse_duration_seconds(item.get("length", 90)),
                "source": "oshi",
                "author": str(item.get("author") or ""),
            }
        )
    return videos


def _is_uncoined(aid: int, sessdata: str, bili_jct: str) -> bool:
    url = f"{ARCHIVE_COINS_URL}?aid={aid}"
    resp = get_json(url, session_headers(sessdata, bili_jct))
    if not resp or resp.get("code") != 0 or not isinstance(resp.get("data"), dict):
        return False
    return int(resp["data"].get("multiply") or 0) == 0


def _fetch_popular_videos(sessdata: str, bili_jct: str) -> List[dict]:
    resp = get_json(POPULAR_URL, session_headers(sessdata, bili_jct))
    if not resp or resp.get("code") != 0:
        return []
    items = ((resp.get("data") or {}).get("list")) or []
    videos: List[dict] = []
    for v in items:
        if not isinstance(v, dict) or not v.get("aid"):
            continue
        owner = v.get("owner") if isinstance(v.get("owner"), dict) else {}
        videos.append(
            {
                "aid": int(v["aid"]),
                "bvid": str(v.get("bvid") or ""),
                "cid": int(v.get("cid") or 0),
                "title": str(v.get("title") or ""),
                "duration": _parse_duration_seconds(v.get("duration", 90)),
                "source": "popular",
                "author": str(owner.get("name") or ""),
            }
        )
    random.shuffle(videos)
    return videos


def collect_candidate_videos(
    sessdata: str,
    bili_jct: str,
    *,
    prefer_medals: bool = True,
    for_coin: bool = False,
    members: Optional[List[dict]] = None,
    needed: int = 5,
    pace: float = 1.0,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> List[dict]:
    """Build a deduplicated candidate list: followed/medal streamers first, popular fallback."""
    seen_aids = set()
    chosen: List[dict] = []

    if prefer_medals and for_coin:
        streamer_uids: List[int] = []
        for m in members or []:
            if isinstance(m, dict) and isinstance(m.get("uid"), int) and m["uid"] > 0:
                if m["uid"] not in streamer_uids:
                    streamer_uids.append(m["uid"])
        if len(streamer_uids) < 5:
            try:
                for medal in get_all_user_medals(sessdata, bili_jct):
                    if medal["uid"] not in streamer_uids:
                        streamer_uids.append(medal["uid"])
                    if len(streamer_uids) >= 6:
                        break
            except Exception as exc:
                logging.info("Skipping medal video lookup: %s", type(exc).__name__)

        uncoined_checks = 0
        for uid_idx, uid in enumerate(streamer_uids[:6]):
            if uid_idx > 0:
                sleep_fn(random.uniform(0.3, 0.8) * pace)
            for v in _fetch_member_videos(uid, sessdata, bili_jct, limit=5):
                if v["aid"] in seen_aids:
                    continue
                if uncoined_checks > 0:
                    sleep_fn(random.uniform(0.3, 0.8) * pace)
                uncoined_checks += 1
                if _is_uncoined(v["aid"], sessdata, bili_jct):
                    seen_aids.add(v["aid"])
                    chosen.append(v)
                    if len(chosen) >= needed + 2:
                        return chosen

    for v in _fetch_popular_videos(sessdata, bili_jct):
        if v["aid"] not in seen_aids:
            seen_aids.add(v["aid"])
            chosen.append(v)
    return chosen


def _warm_video_view(video: dict, sessdata: str, bili_jct: str) -> bool:
    bvid = str(video.get("bvid") or "")
    referer = f"https://www.bilibili.com/video/{bvid}/" if bvid else "https://www.bilibili.com/"
    resp = get_json(f"{VIEW_URL}?aid={video['aid']}", session_headers(sessdata, bili_jct, referer))
    data = (resp or {}).get("data")
    if resp and resp.get("code") == 0 and isinstance(data, dict):
        if not video.get("cid") and data.get("cid"):
            video["cid"] = int(data["cid"])
        if not video.get("duration") and data.get("duration"):
            video["duration"] = _parse_duration_seconds(data["duration"])
        return True
    return False


def _ensure_cid(video: dict, sessdata: str, bili_jct: str) -> int:
    if video.get("cid") and int(video["cid"]) > 0:
        return int(video["cid"])
    resp = get_json(f"{PAGELIST_URL}?aid={video['aid']}", session_headers(sessdata, bili_jct))
    pages = (resp or {}).get("data")
    if resp and resp.get("code") == 0 and isinstance(pages, list) and pages:
        cid = int((pages[0] or {}).get("cid") or 0)
        video["cid"] = cid
        return cid
    return 0


def do_watch_video(video: dict, uid: int, sessdata: str, bili_jct: str) -> dict:
    cid = _ensure_cid(video, sessdata, bili_jct)
    if cid <= 0:
        return {"task": "watch", "success": False, "exp": 0, "error": "无法读取视频信息"}
    duration = max(20, int(video.get("duration") or 90))
    now_ts = int(time.time())
    cn_now = datetime.fromtimestamp(now_ts, timezone(timedelta(hours=8)))
    secs_today = cn_now.hour * 3600 + cn_now.minute * 60 + cn_now.second
    max_played = min(duration, 180)
    if secs_today > 5:
        max_played = min(max_played, max(5, secs_today - 5))
    min_played = min(15, max_played)
    played = random.randint(min_played, max_played)
    bvid = str(video.get("bvid") or "")
    form = {
        "aid": str(video["aid"]),
        "cid": str(cid),
        "bvid": bvid,
        "mid": str(uid),
        "csrf": bili_jct,
        "played_time": str(played),
        "real_played_time": str(played),
        "realtime": str(played),
        "start_ts": str(now_ts - played),
        "type": "3",
        "dt": "2",
        "play_type": "1",
    }
    referer = f"https://www.bilibili.com/video/{bvid}/" if bvid else "https://www.bilibili.com/"
    resp = post_form(HEARTBEAT_URL, form, _main_post_headers(sessdata, bili_jct, referer))
    if resp and resp.get("code") == 0:
        return {
            "task": "watch",
            "success": True,
            "submitted": True,
            "exp": 5,
            "video": video["title"],
            "bvid": bvid,
        }
    return {
        "task": "watch",
        "success": False,
        "exp": 0,
        "error": str((resp or {}).get("message") or "观看任务未完成"),
        "error_kind": (resp or {}).get("error_kind", "api"),
    }


def do_share_video(video: dict, sessdata: str, bili_jct: str, *, root=None) -> dict:
    bvid = str(video.get("bvid") or "")
    form = {
        "aid": str(video["aid"]),
        "bvid": bvid,
        "eab_x": "2",
        "ramval": "0",
        "source": "web_normal",
        "ga": "1",
        "csrf": bili_jct,
    }
    referer = f"https://www.bilibili.com/video/{bvid}/" if bvid else "https://www.bilibili.com/"
    resp = post_form(SHARE_URL, form, _main_post_headers(sessdata, bili_jct, referer))
    if resp and resp.get("code") == 0:
        return {
            "task": "share",
            "success": True,
            "submitted": True,
            "exp": 5,
            "video": video["title"],
            "bvid": bvid,
        }
    if resp and resp.get("code") == 71000:
        return {
            "task": "share",
            "success": True,
            "already_done": True,
            "exp": 0,
            "message": "今日已完成",
        }
    if resp and resp.get("code") in (-403, 403) and not safety.status(sessdata, root)["blocked"]:
        return {
            "task": "share",
            "success": False,
            "limited": True,
            "code": resp.get("code"),
            "exp": 0,
            "error": str(resp.get("message") or "分享接口触发平台限制"),
            "error_kind": "share_limit",
        }
    return {
        "task": "share",
        "success": False,
        "exp": 0,
        "error": str((resp or {}).get("message") or "分享任务未完成"),
        "error_kind": (resp or {}).get("error_kind", "api"),
    }


def do_coin_videos(
    candidates: List[dict],
    needed_coins: int,
    available_coins: float,
    sessdata: str,
    bili_jct: str,
    *,
    select_like: bool = False,
    root=None,
    pace: float = 1.0,
    warmed_aids: Optional[set] = None,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> dict:
    """Coin distinct videos up to needed_coins, respecting coin balance and safety holds."""
    usable_balance = int(max(0.0, available_coins))
    if usable_balance < 1:
        return {
            "task": "coin",
            "success": False,
            "exp": 0,
            "count": 0,
            "target": needed_coins,
            "error": "硬币余额不足 1 枚，已跳过投币",
            "error_kind": "balance",
            "details": [],
        }
    target = min(needed_coins, usable_balance)
    details: List[dict] = []
    coined = 0
    seen_warmed = set(warmed_aids or ())

    for video in candidates:
        if coined >= target or safety.status(sessdata, root)["blocked"]:
            break
        aid = video["aid"]
        if aid not in seen_warmed:
            _warm_video_view(video, sessdata, bili_jct)
            seen_warmed.add(aid)
            sleep_fn(random.uniform(2.0, 4.5) * pace)
        bvid = str(video.get("bvid") or "")
        referer = f"https://www.bilibili.com/video/{bvid}/" if bvid else "https://www.bilibili.com/"
        form = {
            "aid": str(aid),
            "bvid": bvid,
            "multiply": "1",
            "select_like": "1" if select_like else "0",
            "cross_domain": "true",
            "eab_x": "2",
            "ramval": "0",
            "source": "web_normal",
            "ga": "1",
            "csrf": bili_jct,
        }
        resp = post_form(COIN_URL, form, _main_post_headers(sessdata, bili_jct, referer))
        code = (resp or {}).get("code", -1)
        if code == 0:
            coined += 1
            details.append(
                {
                    "success": True,
                    "aid": aid,
                    "bvid": bvid,
                    "video": video["title"],
                    "author": video.get("author", ""),
                    "source": video.get("source", "popular"),
                }
            )
            if coined < target:
                sleep_fn(random.uniform(8.0, 18.0) * pace)
        elif code == 34005:
            continue
        else:
            err_msg = str((resp or {}).get("message") or "投币失败")
            details.append({"success": False, "video": video["title"], "error": err_msg, "code": code})
            if code in (-104, -101, -111, -352, -403, 403, -412, 412, 429, -509) or safety.status(sessdata, root)["blocked"]:
                break

    return {
        "task": "coin",
        "success": coined >= target,
        "partial": 0 < coined < target,
        "submitted": coined > 0,
        "exp": coined * 10,
        "count": coined,
        "target": target,
        "requested": needed_coins,
        "details": details,
        "error": (
            None
            if coined >= target
            else (
                details[-1].get("error")
                if details and not details[-1].get("success")
                else f"仅完成 {coined}/{target} 枚投币"
            )
        ),
    }


def estimate_days_to_next_level(
    user: dict,
    earned_today_exp: int,
    *,
    do_coin: bool = False,
    coin_target: int = 5,
) -> Optional[int]:
    if user.get("is_max_level") or not user.get("next_exp"):
        return None
    daily_cap = 15 + (min(5, max(0, coin_target)) * 10 if do_coin else 0)
    if daily_cap <= 0:
        return None
    remaining_today_potential = max(0, daily_cap - earned_today_exp)
    exp_gap = max(0, int(user["next_exp"]) - int(user.get("current_exp") or 0) - remaining_today_potential)
    if exp_gap <= 0:
        return 0
    return (exp_gap + daily_cap - 1) // daily_cap


def _reconcile_same_day_tasks(prev_tasks, ledger):
    reconciled = []
    share_done = bool(ledger.get("share"))
    for item in prev_tasks:
        if not isinstance(item, dict):
            continue
        entry = dict(item)
        if entry.get("task") == "share" and share_done:
            was_limited_or_skipped = bool(entry.get("limited") or entry.get("skipped") or not entry.get("success"))
            entry.pop("limited", None)
            entry.pop("skipped", None)
            entry.pop("error", None)
            entry["success"] = True
            if was_limited_or_skipped and not entry.get("submitted"):
                entry["already_done"] = True
                entry["message"] = "今日已完成"
        reconciled.append(entry)
    return reconciled


def _tasks_still_pending(tasks, ledger):
    for item in tasks:
        if not isinstance(item, dict):
            continue
        kind = item.get("task")
        if kind == "login" and not item.get("already_done") and not ledger.get("login"):
            return True
        if not item.get("submitted"):
            continue
        if kind == "watch" and not ledger.get("watch"):
            return True
        if kind == "share" and not ledger.get("share"):
            return True
        if kind == "coin" and int(ledger.get("coins_count") or 0) < int(item.get("count") or 0):
            return True
    return False


def check_daily_status(
    sessdata: str,
    bili_jct: str,
    *,
    do_coin: bool = False,
    coin_target: int = 5,
) -> dict:
    valid, msg, user = check_daily_profile(sessdata, bili_jct)
    if not valid:
        return {"ok": False, "error": f"登录验证失败：{msg}", "error_kind": user.get("error_kind", "auth")}
    ledger = query_reward_ledger(sessdata, bili_jct)
    if not ledger["ok"]:
        return {
            "ok": False,
            "user": user,
            "error": f"无法读取今日进度：{ledger['error']}",
            "error_kind": ledger.get("error_kind", "api"),
        }
    root = _root()
    today = task_day()
    if ledger.get("share"):
        safety.clear_daily_share_limit(sessdata, root)
    days_left = estimate_days_to_next_level(
        user, ledger["earned_exp"], do_coin=do_coin, coin_target=coin_target
    )
    snapshot = {
        "ok": True,
        "day": today,
        "updated": time.time(),
        "user": user,
        "ledger": ledger,
        "confirmed_exp_today": ledger["earned_exp"],
        "days_to_next_level": days_left,
    }
    state_path = root / "state" / "daily-exp.json"
    previous = read_json(state_path, {})
    if isinstance(previous, dict) and previous.get("day") == today:
        prev_tasks = previous.get("tasks")
        reconciled_tasks = (
            _reconcile_same_day_tasks(prev_tasks, ledger)
            if isinstance(prev_tasks, list)
            else None
        )
        if reconciled_tasks is not None:
            snapshot["tasks"] = reconciled_tasks
        prev_ledger_before = previous.get("ledger_before")
        has_ledger_before = isinstance(prev_ledger_before, dict) and "earned_exp" in prev_ledger_before
        if has_ledger_before:
            snapshot["ledger_before"] = prev_ledger_before
            snapshot["ledger_after"] = ledger
        if "submitted_gain" in previous or has_ledger_before:
            submitted_gain = int(previous.get("submitted_gain") or 0)
            snapshot["submitted_gain"] = submitted_gain
            if has_ledger_before:
                confirmed_gain = max(
                    0, int(ledger.get("earned_exp") or 0) - int(prev_ledger_before.get("earned_exp") or 0)
                )
                snapshot["confirmed_gain"] = confirmed_gain
                snapshot["pending_settlement"] = submitted_gain > confirmed_gain
            elif reconciled_tasks is not None:
                snapshot["pending_settlement"] = _tasks_still_pending(reconciled_tasks, ledger)
            else:
                snapshot["pending_settlement"] = False
    write_json(state_path, snapshot)
    return snapshot


def _execute_coin_step(
    candidates,
    coins_done_count,
    coin_target,
    effective_do_coin,
    user,
    sessdata,
    bili_jct,
    *,
    root,
    coin_with_like,
    pace=1.0,
    warmed_aids=None,
    sleep_fn,
):
    if not effective_do_coin:
        return (
            {
                "task": "coin",
                "success": True,
                "skipped": True,
                "exp": 0,
                "count": coins_done_count,
                "target": coin_target,
                "message": "未开启自动投币",
            },
            user,
        )
    remaining_coins = max(0, coin_target - coins_done_count)
    if remaining_coins == 0:
        return (
            {
                "task": "coin",
                "success": True,
                "already_done": True,
                "exp": 0,
                "count": coins_done_count,
                "target": coin_target,
                "message": "今日投币已完成",
            },
            user,
        )
    if safety.status(sessdata, root)["blocked"]:
        return ({"task": "coin", "success": False, "exp": 0, "error": "触发账号保护暂停，已中止"}, user)
    if not candidates:
        return ({"task": "coin", "success": False, "exp": 0, "error": "无法获取可投币视频"}, user)
    res_c = do_coin_videos(
        candidates,
        remaining_coins,
        user["coins"],
        sessdata,
        bili_jct,
        select_like=coin_with_like,
        root=root,
        pace=pace,
        warmed_aids=warmed_aids,
        sleep_fn=sleep_fn,
    )
    if res_c.get("count", 0) > 0:
        user = {**user, "coins": max(0.0, user["coins"] - res_c["count"])}
    return (res_c, user)


def _daily_candidate_plan(
    sessdata,
    bili_jct,
    *,
    prefer_medals,
    members,
    pace,
    sleep_fn,
    needs_video_action,
    remaining_coins,
    candidate_videos,
):
    if not needs_video_action:
        return []
    if candidate_videos is not None:
        return [
            dict(item)
            for item in candidate_videos
            if isinstance(item, dict) and type(item.get("aid")) is int and item["aid"] > 0
        ]
    _ensure_device_cookies(sessdata, bili_jct)
    return collect_candidate_videos(
        sessdata,
        bili_jct,
        prefer_medals=prefer_medals,
        for_coin=remaining_coins > 0,
        members=members,
        needed=max(2, remaining_coins),
        pace=pace,
        sleep_fn=sleep_fn,
    )


def _effective_coin_budget(coin_target, coins_done, user_coins, effective_do_coin, coin_quota):
    coin_target = max(0, min(5, int(coin_target)))
    if coin_quota is not None:
        if type(coin_quota) is not int or not 1 <= coin_quota <= 5:
            raise ValueError("本次投币额度必须为 1–5 枚")
        available = int(max(0.0, float(user_coins or 0)))
        remaining = min(coin_quota, max(0, 5 - coins_done), available)
        return remaining, coins_done + remaining
    remaining = max(0, coin_target - coins_done) if effective_do_coin else 0
    return remaining, coin_target


def _run_share_step(candidates, warmed_aid, sessdata, bili_jct, *, root, will_run_share, only_task, pace, remaining_coins, sleep_fn):
    if not will_run_share:
        return {
            "task": "share", "success": True, "skipped": True, "limited": True, "exp": 0,
            "message": "分享接口冷却中，已自动跳过（不影响观看与投币）",
        }, warmed_aid
    if safety.status(sessdata, root)["blocked"]:
        return {"task": "share", "success": False, "exp": 0, "error": "触发账号保护暂停，已中止"}, warmed_aid
    if not candidates:
        return {"task": "share", "success": False, "exp": 0, "error": "无法获取可用视频"}, warmed_aid
    share_video = candidates[0]
    if share_video["aid"] != warmed_aid:
        _warm_video_view(share_video, sessdata, bili_jct)
        warmed_aid = share_video["aid"]
        sleep_fn(random.uniform(2.0, 5.0) * pace)
    res_s = do_share_video(share_video, sessdata, bili_jct, root=root)
    if res_s.get("success"):
        safety.clear_daily_share_limit(sessdata, root)
    if only_task is None and res_s.get("limited") and not safety.status(sessdata, root)["blocked"]:
        res_s = {
            "task": "share",
            "success": True,
            "skipped": True,
            "limited": True,
            "exp": 0,
            "message": "分享接口触发平台限制（-403），已暂时跳过，不影响观看与投币",
            "error": res_s.get("error"),
        }
    if remaining_coins > 0:
        sleep_fn(random.uniform(3.0, 7.0) * pace)
    return res_s, warmed_aid


def run_daily_tasks(
    sessdata: str,
    bili_jct: str,
    *,
    do_coin: bool = False,
    coin_target: int = 5,
    prefer_medals: bool = True,
    coin_with_like: bool = False,
    only_task: Optional[str] = None,
    members: Optional[List[dict]] = None,
    manual: bool = False,
    candidate_videos: Optional[List[dict]] = None,
    coin_quota: Optional[int] = None,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> dict:
    """Execute daily EXP tasks using the server progress as source of truth."""
    root = _root()
    hold = safety.status(sessdata, root)
    if hold["blocked"]:
        return {"ok": False, "error": hold["reason"], "error_kind": "safety", "safety": hold}

    global_lock_path = shared_lock_path(root / "locks", "global-daily-exp.lock")
    with contextlib.ExitStack() as stack:
        if global_lock_path is not None:
            glock = stack.enter_context(FileLock(global_lock_path, timeout=60))
            if not glock.acquired:
                return {"ok": False, "error": "其他账号正在执行每日签到，稍后自动重试", "error_kind": "busy"}
        lock = stack.enter_context(FileLock(root / "locks" / "daily-exp.lock", timeout=10))
        if not lock.acquired:
            return {"ok": False, "error": "今日签到任务正在执行中，请稍候", "error_kind": "busy"}

        valid, msg, user = check_daily_profile(sessdata, bili_jct)
        if not valid:
            return {"ok": False, "error": f"登录验证失败：{msg}", "error_kind": user.get("error_kind", "auth")}

        ledger_before = query_reward_ledger(sessdata, bili_jct)
        if not ledger_before["ok"]:
            return {
                "ok": False,
                "user": user,
                "error": f"无法读取今日进度（{ledger_before['error']}），已暂缓执行",
                "error_kind": ledger_before.get("error_kind", "api"),
            }
        if ledger_before.get("share"):
            safety.clear_daily_share_limit(sessdata, root)

        tasks_out: List[dict] = []
        want = {only_task} if only_task in {"watch", "share", "coin"} else {"login", "watch", "share", "coin"}

        if "login" in want:
            tasks_out.append({
                "task": "login", "success": True, "already_done": ledger_before["login"],
                "exp": 0 if ledger_before["login"] else 5,
                "message": "今日已登录" if ledger_before["login"] else "登录已激活",
            })

        need_watch = "watch" in want and not ledger_before["watch"]
        need_share = "share" in want and not ledger_before["share"]
        will_run_share = need_share and (
            manual or only_task == "share" or not safety.daily_share_blocked(sessdata, root)
        )
        effective_do_coin = (do_coin or only_task == "coin") and "coin" in want
        remaining_coins, coin_target = _effective_coin_budget(
            coin_target,
            ledger_before["coins_count"],
            user.get("coins"),
            effective_do_coin,
            coin_quota,
        )
        pace = safety.pace_multiplier(sessdata, root)
        needs_video_action = need_watch or will_run_share or remaining_coins > 0
        candidates = _daily_candidate_plan(
            sessdata,
            bili_jct,
            prefer_medals=prefer_medals,
            members=members,
            pace=pace,
            sleep_fn=sleep_fn,
            needs_video_action=needs_video_action,
            remaining_coins=remaining_coins,
            candidate_videos=candidate_videos,
        )

        warmed_aid = None

        if "watch" in want:
            if ledger_before["watch"]:
                tasks_out.append({"task": "watch", "success": True, "already_done": True, "exp": 0, "message": "今日已完成"})
            elif not candidates:
                tasks_out.append({"task": "watch", "success": False, "exp": 0, "error": "无法获取可用视频"})
            else:
                watch_video = candidates[0]
                _warm_video_view(watch_video, sessdata, bili_jct)
                warmed_aid = watch_video["aid"]
                sleep_fn(random.uniform(1.5, 3.5) * pace)
                tasks_out.append(do_watch_video(watch_video, user["uid"], sessdata, bili_jct))
                if will_run_share:
                    sleep_fn(random.uniform(6.0, 14.0) * pace)
                elif remaining_coins > 0:
                    sleep_fn(random.uniform(3.0, 7.0) * pace)

        if "share" in want:
            if ledger_before["share"]:
                tasks_out.append({"task": "share", "success": True, "already_done": True, "exp": 0, "message": "今日已完成"})
            else:
                res_s, warmed_aid = _run_share_step(
                    candidates, warmed_aid, sessdata, bili_jct, root=root,
                    will_run_share=will_run_share, only_task=only_task, pace=pace,
                    remaining_coins=remaining_coins, sleep_fn=sleep_fn,
                )
                tasks_out.append(res_s)

        if "coin" in want:
            coin_res, user = _execute_coin_step(
                candidates, ledger_before["coins_count"], coin_target, effective_do_coin,
                user, sessdata, bili_jct, root=root, coin_with_like=coin_with_like, pace=pace,
                warmed_aids={warmed_aid} if warmed_aid is not None else None, sleep_fn=sleep_fn,
            )
            tasks_out.append(coin_res)

        did_submit = any(
            t.get("submitted") or (t.get("task") == "login" and not t.get("already_done"))
            for t in tasks_out
        )
        submitted_gain = sum(
            int(t.get("exp") or 0)
            for t in tasks_out
            if t.get("submitted") or (t.get("task") == "login" and not t.get("already_done"))
        )
        if did_submit:
            sleep_fn(3.0)
        ledger_after = query_reward_ledger(sessdata, bili_jct)
        effective_ledger = ledger_after if ledger_after["ok"] else ledger_before
        confirmed_gain = max(0, effective_ledger["earned_exp"] - ledger_before["earned_exp"])
        pending_settlement = submitted_gain > confirmed_gain
        if did_submit and pending_settlement and ledger_after["ok"]:
            sleep_fn(4.0)
            retry_ledger = query_reward_ledger(sessdata, bili_jct)
            if retry_ledger["ok"]:
                ledger_after = retry_ledger
                effective_ledger = ledger_after
                confirmed_gain = max(0, effective_ledger["earned_exp"] - ledger_before["earned_exp"])
                pending_settlement = submitted_gain > confirmed_gain
        if effective_ledger.get("share"):
            safety.clear_daily_share_limit(sessdata, root)
        days_left = estimate_days_to_next_level(
            user, max(effective_ledger["earned_exp"], ledger_before["earned_exp"] + submitted_gain),
            do_coin=effective_do_coin, coin_target=coin_target if effective_do_coin else 0,
        )
        all_ok = all(t.get("success") for t in tasks_out)
        output = {
            "ok": all_ok, "day": task_day(), "updated": time.time(), "user": user, "tasks": tasks_out,
            "ledger_before": ledger_before, "ledger_after": effective_ledger, "ledger": effective_ledger,
            "confirmed_exp_today": effective_ledger["earned_exp"], "confirmed_gain": confirmed_gain,
            "submitted_gain": submitted_gain, "pending_settlement": pending_settlement,
            "days_to_next_level": days_left, "safety": safety.status(sessdata, root),
        }
        write_json(root / "state" / "daily-exp.json", output)
        append_event(
            root / "logs" / "activity.jsonl",
            {
                "type": "daily_exp_run", "day": output["day"], "ok": all_ok,
                "confirmed_exp_today": output["confirmed_exp_today"],
                "submitted_gain": submitted_gain, "pending_settlement": pending_settlement,
            },
        )
        return output
