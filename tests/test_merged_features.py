"""Contract tests for merged BiliCheckin capabilities inside BiliOshi."""

from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from bilioshi import safety
from bilioshi.account_migration import import_bilicheckin_data
from bilioshi.accounts import AccountStore
from bilioshi.application import AppContext
from bilioshi.check_auth import check_daily_profile, check_login_profile, parse_nav_profile
from bilioshi.cli import daily as daily_cli
from bilioshi.context import RuntimeContext, use_context
from bilioshi.launch import watch_arguments
from bilioshi.runtime import read_json, save_login, write_json
from bilioshi.services import daily_exp, lookup
from desktop.engine import Engine, daily_window_timestamp
from desktop.storage import initialize, load_config
from desktop.webui.api import Api

SESSION = "synthetic-merged-session"
CSRF = "synthetic-merged-csrf"


class DailyProfileTests(unittest.TestCase):
    def test_parse_nav_profile_extracts_level_exp_and_lv6_cap(self):
        lv5 = parse_nav_profile(
            {
                "uname": "测试玩家",
                "mid": 10086,
                "face": "https://i0.hdslb.com/bfs/face/test.jpg",
                "money": 42.5,
                "level_info": {"current_level": 5, "current_exp": 12000, "next_exp": 28800},
                "vip_label": {"text": "大会员"},
            }
        )
        self.assertEqual(lv5["level"], 5)
        self.assertEqual(lv5["current_exp"], 12000)
        self.assertEqual(lv5["next_exp"], 28800)
        self.assertFalse(lv5["is_max_level"])
        self.assertEqual(lv5["coins"], 42.5)
        self.assertEqual(lv5["vip_label"], "大会员")

        lv6 = parse_nav_profile(
            {
                "uname": "满级玩家",
                "mid": 10087,
                "level_info": {"current_level": 6, "current_exp": 35000, "next_exp": "--"},
            }
        )
        self.assertTrue(lv6["is_max_level"])
        self.assertEqual(lv6["next_exp"], 0)

    def test_login_profile_contract_stays_minimal_while_daily_profile_is_rich(self):
        body = {
            "code": 0,
            "data": {
                "isLogin": True,
                "uname": "用户A",
                "mid": 88,
                "face": "https://example.invalid/a.jpg",
                "money": 15,
                "level_info": {"current_level": 4, "current_exp": 4500, "next_exp": 10800},
            },
        }
        with patch("bilioshi.check_auth.request_json", return_value=body):
            ok1, _, base = check_login_profile(SESSION, CSRF)
            ok2, _, rich = check_daily_profile(SESSION, CSRF)
        self.assertTrue(ok1 and ok2)
        self.assertEqual(set(base.keys()), {"name", "uid", "face"})
        self.assertEqual(rich["coins"], 15.0)
        self.assertEqual(rich["level"], 4)


class DailyExpServiceTests(unittest.TestCase):
    def test_run_daily_fails_closed_when_ledger_unreadable(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with use_context(RuntimeContext(root)):
                safety.bind_account(SESSION, 123, root=root)
                with patch(
                    "bilioshi.services.daily_exp.check_daily_profile",
                    return_value=(True, "测试", {"uid": 123, "name": "测试", "level": 4, "coins": 20.0}),
                ), patch(
                    "bilioshi.services.daily_exp.query_reward_ledger",
                    return_value={"ok": False, "code": -1, "error": "网络超时", "error_kind": "network"},
                ), patch("bilioshi.services.daily_exp.post_form") as post:
                    res = daily_exp.run_daily_tasks(SESSION, CSRF, do_coin=True, coin_target=5)
                self.assertFalse(res["ok"])
                post.assert_not_called()

    def test_run_daily_executes_watch_share_and_oshi_coin_and_persists_state(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with use_context(RuntimeContext(root)):
                safety.bind_account(SESSION, 123, root=root)
                ledgers = iter(
                    [
                        {"ok": True, "login": True, "watch": False, "share": False, "coins_exp": 0, "coins_count": 0, "earned_exp": 5},
                        {"ok": True, "login": True, "watch": True, "share": True, "coins_exp": 20, "coins_count": 2, "earned_exp": 35},
                    ]
                )
                with patch(
                    "bilioshi.services.daily_exp.check_daily_profile",
                    return_value=(
                        True,
                        "测试",
                        {"uid": 123, "name": "测试", "level": 4, "current_exp": 4500, "next_exp": 10800, "is_max_level": False, "coins": 10.0},
                    ),
                ), patch("bilioshi.services.daily_exp.query_reward_ledger", side_effect=lambda *_: next(ledgers)), \
                     patch(
                         "bilioshi.services.daily_exp.collect_candidate_videos",
                         return_value=[
                             {"aid": 11, "bvid": "BV1", "cid": 101, "title": "视频1", "duration": 90, "source": "oshi"},
                             {"aid": 22, "bvid": "BV2", "cid": 202, "title": "视频2", "duration": 120, "source": "popular"},
                         ],
                     ), \
                     patch("bilioshi.services.daily_exp.get_json", return_value={"code": 0, "data": {"b_3": "test-b3", "b_4": "test-b4", "cid": 101, "duration": 90}}) as get_mock, \
                     patch("bilioshi.services.daily_exp._fetch_web_b_nut", return_value={"b_nut": "1796489000"}), \
                     patch("bilioshi.services.daily_exp.post_form", return_value={"code": 0}) as post:
                    sleeps = []
                    res = daily_exp.run_daily_tasks(
                        SESSION, CSRF, do_coin=True, coin_target=2, coin_with_like=True, sleep_fn=sleeps.append
                    )
                self.assertTrue(res["ok"])
                self.assertIn(3.0, sleeps)
                self.assertEqual(res["confirmed_exp_today"], 35)
                self.assertEqual(post.call_count, 4)  # watch + share + 2 coins
                for call in post.call_args_list:
                    hdrs = call.args[2]
                    self.assertEqual(hdrs.get("Origin"), "https://www.bilibili.com")
                    self.assertEqual(hdrs.get("Accept"), "application/json, text/plain, */*")
                    self.assertEqual(hdrs.get("Accept-Encoding"), "gzip, deflate")
                    self.assertEqual(hdrs.get("Sec-Fetch-Site"), "same-site")
                    self.assertIn("(KHTML, like Gecko)", hdrs.get("User-Agent", ""))
                    self.assertIn("b_nut=1796489000", hdrs.get("Cookie", ""))
                    self.assertTrue(hdrs.get("Referer", "").endswith("/"))
                share_call = next(c for c in post.call_args_list if c.args[0] == daily_exp.SHARE_URL)
                self.assertEqual(share_call.args[1].get("source"), "web_normal")
                self.assertEqual(share_call.args[1].get("eab_x"), "2")
                self.assertEqual(share_call.args[1].get("ramval"), "0")
                self.assertEqual(share_call.args[1].get("ga"), "1")
                self.assertEqual(share_call.args[1].get("aid"), "11")
                coin_calls = [c for c in post.call_args_list if c.args[0] == daily_exp.COIN_URL]
                self.assertEqual(len(coin_calls), 2)
                for coin_call in coin_calls:
                    self.assertEqual(coin_call.args[1].get("source"), "web_normal")
                    self.assertEqual(coin_call.args[1].get("eab_x"), "2")
                    self.assertEqual(coin_call.args[1].get("ramval"), "0")
                    self.assertEqual(coin_call.args[1].get("ga"), "1")
                    self.assertEqual(coin_call.args[1].get("cross_domain"), "true")
                view_urls = [c.args[0] for c in get_mock.call_args_list if c.args[0].startswith(daily_exp.VIEW_URL)]
                self.assertEqual(view_urls.count(f"{daily_exp.VIEW_URL}?aid=11"), 1)
                self.assertEqual(view_urls.count(f"{daily_exp.VIEW_URL}?aid=22"), 1)
                device_path = root / "state" / "device-session.json"
                raw_device_text = device_path.read_text(encoding="utf-8")
                self.assertNotIn("test-b3", raw_device_text)
                self.assertNotIn("[REDACTED]", raw_device_text)
                device_cache = read_json(device_path)
                self.assertEqual(device_cache.get("buvid3"), "test-b3")
                self.assertEqual(device_cache.get("buvid4"), "test-b4")
                self.assertEqual(device_cache.get("b_nut"), "1796489000")
                from bilioshi.runtime import session_fingerprint
                from bilioshi.session_headers import load_device_cookies

                device_path.write_text(
                    json.dumps({"fingerprint": session_fingerprint(SESSION), "buvid3": "[REDACTED]"}),
                    encoding="utf-8",
                )
                self.assertEqual(load_device_cookies(SESSION, root / "credentials.json"), {})
                saved = read_json(root / "state" / "daily-exp.json")
                self.assertEqual(saved["ledger"]["coins_count"], 2)

    def test_run_daily_gracefully_skips_share_403_without_blocking_coin_and_decodes_gzip(self):
        import gzip
        from bilioshi import http
        from bilioshi.session_headers import normalize_user_agent

        self.assertEqual(
            normalize_user_agent(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
            ),
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        self.assertEqual(normalize_user_agent("QR UA"), "QR UA")

        fake_resp = Mock()
        fake_resp.read.side_effect = [
            gzip.compress(json.dumps({"code": 0, "data": {"ok": 1}}).encode("utf-8")),
            b"",
        ]
        fake_resp.headers = {"Content-Encoding": "gzip"}
        fake_resp.__enter__ = Mock(return_value=fake_resp)
        fake_resp.__exit__ = Mock(return_value=False)
        with patch.object(http._PLAIN_OPENER, "open", return_value=fake_resp):
            decoded = http._once("https://api.bilibili.com/test", {"Accept-Encoding": "gzip, deflate"})
        self.assertEqual(decoded, {"code": 0, "data": {"ok": 1}})

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with use_context(RuntimeContext(root)):
                safety.bind_account(SESSION, 123, root=root)
                ledgers = iter(
                    [
                        {"ok": True, "login": True, "watch": False, "share": False, "coins_exp": 0, "coins_count": 0, "earned_exp": 5},
                        {"ok": True, "login": True, "watch": True, "share": False, "coins_exp": 10, "coins_count": 1, "earned_exp": 20},
                        {"ok": True, "login": True, "watch": True, "share": False, "coins_exp": 10, "coins_count": 1, "earned_exp": 20},
                        {"ok": True, "login": True, "watch": True, "share": False, "coins_exp": 10, "coins_count": 1, "earned_exp": 20},
                        {"ok": True, "login": True, "watch": True, "share": False, "coins_exp": 10, "coins_count": 1, "earned_exp": 20},
                        {"ok": True, "login": True, "watch": True, "share": False, "coins_exp": 10, "coins_count": 1, "earned_exp": 20},
                    ]
                )

                def fake_post(url, data, headers, timeout=10):
                    op = safety.operation(url, data, "POST")
                    if url == daily_exp.SHARE_URL:
                        resp = {"code": -403, "message": "账号异常,操作失败"}
                        safety.observe(SESSION, url, resp, mutation=True, op=op)
                        return resp
                    return {"code": 0}

                with patch(
                    "bilioshi.services.daily_exp.check_daily_profile",
                    return_value=(True, "测试", {"uid": 123, "name": "测试", "level": 2, "current_exp": 1175, "next_exp": 1500, "is_max_level": False, "coins": 10.0}),
                ), patch("bilioshi.services.daily_exp.query_reward_ledger", side_effect=lambda *_: next(ledgers)), \
                     patch(
                         "bilioshi.services.daily_exp.collect_candidate_videos",
                         return_value=[{"aid": 11, "bvid": "BV1", "cid": 101, "title": "视频1", "duration": 90, "source": "popular"}],
                     ), \
                     patch("bilioshi.services.daily_exp.get_json", return_value={"code": 0, "data": {"b_3": "b3", "b_4": "b4", "cid": 101, "duration": 90}}), \
                     patch("bilioshi.services.daily_exp._fetch_web_b_nut", return_value={"b_nut": "179"}), \
                     patch("bilioshi.services.daily_exp.post_form", side_effect=fake_post) as post:
                    res = daily_exp.run_daily_tasks(
                        SESSION, CSRF, do_coin=True, coin_target=1, sleep_fn=lambda *_: None
                    )
                    self.assertTrue(res["ok"])
                    self.assertFalse(safety.status(SESSION, root)["blocked"])
                    self.assertTrue(safety.daily_share_blocked(SESSION, root))
                    self.assertEqual(safety.pace_multiplier(SESSION, root), 1.0)
                    share_task = next(t for t in res["tasks"] if t["task"] == "share")
                    coin_task = next(t for t in res["tasks"] if t["task"] == "coin")
                    self.assertTrue(share_task["skipped"])
                    self.assertTrue(share_task["limited"])
                    self.assertTrue(coin_task["success"])
                    self.assertEqual(coin_task["count"], 1)

                    calls_before = post.call_count
                    res2 = daily_exp.run_daily_tasks(
                        SESSION, CSRF, do_coin=False, sleep_fn=lambda *_: None
                    )
                    self.assertTrue(res2["ok"])
                    self.assertEqual(post.call_count, calls_before)
                    self.assertTrue(next(t for t in res2["tasks"] if t["task"] == "share")["skipped"])

                    # Manual run retries share even during cooldown, still degrading gracefully on -403.
                    res3 = daily_exp.run_daily_tasks(
                        SESSION, CSRF, do_coin=False, manual=True, sleep_fn=lambda *_: None
                    )
                    self.assertTrue(res3["ok"])
                    self.assertEqual(post.call_count, calls_before + 1)
                    share3 = next(t for t in res3["tasks"] if t["task"] == "share")
                    self.assertTrue(share3["skipped"])
                    self.assertTrue(share3["limited"])

    def test_do_watch_video_clamps_start_ts_to_current_china_day_and_coin_stops_on_403(self):
        with tempfile.TemporaryDirectory() as folder, use_context(RuntimeContext(Path(folder))):
            root = Path(folder)
            safety.bind_account(SESSION, 123, root=root)
            cn_tz = timezone(timedelta(hours=8))
            midnight_plus_12 = datetime(2026, 12, 6, 0, 0, 12, tzinfo=cn_tz).timestamp()
            with patch("bilioshi.services.daily_exp.time.time", return_value=midnight_plus_12), \
                 patch("bilioshi.services.daily_exp.post_form", return_value={"code": 0}) as post:
                res = daily_exp.do_watch_video(
                    {"aid": 11, "bvid": "BV1", "cid": 101, "title": "测试视频", "duration": 180},
                    123,
                    SESSION,
                    CSRF,
                )
            self.assertTrue(res["success"])
            form = post.call_args.args[1]
            self.assertEqual(form["realtime"], form["played_time"])
            self.assertEqual(post.call_args.args[2]["Referer"], "https://www.bilibili.com/video/BV1/")
            start_day = datetime.fromtimestamp(int(form["start_ts"]), cn_tz).date().isoformat()
            self.assertEqual(start_day, "2026-12-06")
            self.assertLessEqual(int(form["played_time"]), 7)

            sleeps = []
            candidates = [
                {"aid": 1, "bvid": "BV1", "title": "V1"},
                {"aid": 2, "bvid": "BV2", "title": "V2"},
                {"aid": 3, "bvid": "BV3", "title": "V3"},
            ]
            with patch("bilioshi.services.daily_exp.get_json", return_value={"code": 0, "data": {"cid": 101}}) as coin_get, \
                 patch("bilioshi.services.daily_exp.post_form", side_effect=[{"code": 0}, {"code": -403, "message": "账号异常"}]):
                coin_res = daily_exp.do_coin_videos(
                    candidates, 3, 10.0, SESSION, CSRF, root=root, pace=2.0, warmed_aids={1}, sleep_fn=sleeps.append
                )
            self.assertEqual(coin_res["count"], 1)
            self.assertTrue(coin_res["partial"])
            self.assertEqual(len(coin_res["details"]), 2)
            # sleeps[0]: inter-coin cooldown >= 16.0 (8.0 * 2.0), sleeps[1]: warm view delay for aid=2 >= 4.0
            self.assertEqual(len(sleeps), 2)
            self.assertGreaterEqual(sleeps[0], 16.0)
            self.assertGreaterEqual(sleeps[1], 4.0)
            self.assertEqual(
                [c.args[0] for c in coin_get.call_args_list],
                [f"{daily_exp.VIEW_URL}?aid=2"],
            )

    def test_daily_window_timestamp_and_engine_scheduling_deferral(self):
        cn_tz = timezone(timedelta(hours=8))
        day_midnight = datetime(2026, 12, 6, 0, 0, 0, tzinfo=cn_tz).timestamp()
        t0 = daily_window_timestamp("2026-12-06", "uid-1", stagger_index=0)
        t1 = daily_window_timestamp("2026-12-06", "uid-2", stagger_index=1)
        t2 = daily_window_timestamp("2026-12-06", "uid-3", stagger_index=2)
        t0_next_day = daily_window_timestamp("2026-12-07", "uid-1", stagger_index=0)
        self.assertGreaterEqual(t0 - day_midnight, (9 * 60 + 10) * 60)
        self.assertLess(t0 - day_midnight, (9 * 60 + 40) * 60)
        self.assertGreaterEqual(t1 - day_midnight, (9 * 60 + 45) * 60)
        self.assertLess(t1 - day_midnight, (10 * 60 + 15) * 60)
        self.assertGreaterEqual(t2 - day_midnight, (10 * 60 + 20) * 60)
        self.assertLess(t2 - day_midnight, (10 * 60 + 50) * 60)
        self.assertGreaterEqual(t1 - t0, 5 * 60)
        self.assertGreaterEqual(t2 - t1, 5 * 60)
        self.assertNotEqual((t0 - day_midnight), (t0_next_day - (day_midnight + 86400)))

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            initialize(root, [{"room": 1, "uid": 2, "name": "主播"}])
            save_login(SESSION, CSRF, root / "credentials.json")
            with use_context(RuntimeContext(root)):
                safety.bind_account(SESSION, 123, root=root)
                engine = Engine(root, job=Mock(), account_id="uid-123")
                engine._probe_verified_for_daily = True
                today = "2026-12-06"
                ready_at = engine._daily_ready_at(today)

                with patch("desktop.engine.task_day", return_value=today), \
                     patch.object(engine.application, "run_daily") as run_daily:
                    engine._maybe_schedule_daily(ready_at - 30)
                    run_daily.assert_not_called()
                    self.assertEqual(engine.auto_daily_attempted_day, "")

                    # Interaction hold prevents daily EXP run even after ready_at.
                    engine.safety = {"blocked": True, "scope": "interaction", "kind": "review", "reason": "paused"}
                    engine._maybe_schedule_daily(ready_at + 10)
                    run_daily.assert_not_called()
                    self.assertEqual(engine.auto_daily_attempted_day, "")

                    # Clearing hold schedules immediately once ready_at has passed.
                    engine.safety = {"blocked": False}
                    run_daily.return_value = {"ok": True, "user": {"name": "主播粉"}}
                    engine._maybe_schedule_daily(ready_at + 10)
                    if engine.daily_thread is not None:
                        engine.daily_thread.join(timeout=2)
                    run_daily.assert_called_once()
                    self.assertEqual(engine.auto_daily_attempted_day, today)

    def test_coin_daily_budget_reservation_and_rate_classification(self):
        with tempfile.TemporaryDirectory() as folder, use_context(RuntimeContext(Path(folder))):
            root = Path(folder)
            safety.bind_account(SESSION, 123, root=root)
            self.assertEqual(safety.classify({"code": -509, "message": "msg in 1s"})[0], "rate")
            op = safety.operation("https://api.bilibili.com/x/web-interface/coin/add", {"aid": "1"}, "POST")
            self.assertEqual(op["kind"], "coin")
            for _ in range(8):
                self.assertIsNone(safety.reserve(SESSION, op))
            blocked = safety.reserve(SESSION, op)
            self.assertIsNotNone(blocked)
            self.assertEqual(blocked["safety"]["kind"], "budget")

    def test_daily_cli_status_and_run_text_formatting(self):
        out = daily_cli.format_run_result(
            {
                "ok": True,
                "user": {"name": "主播粉", "level": 5, "current_exp": 12000, "next_exp": 28800, "is_max_level": False, "coins": 8},
                "tasks": [
                    {"task": "login", "success": True, "already_done": True, "exp": 0, "message": "今日已登录"},
                    {"task": "watch", "success": True, "submitted": True, "exp": 5, "video": "晚安回放"},
                ],
                "confirmed_exp_today": 10,
                "submitted_gain": 5,
                "pending_settlement": False,
                "days_to_next_level": 10,
            }
        )
        self.assertIn("主播粉", out)
        self.assertIn("10/65", out)


class LookupResolverTests(unittest.TestCase):
    def test_four_stage_resolution_covers_short_url_uid_medal_and_multi_search(self):
        def fake_get(url, headers):
            if "Room/get_info?room_id=777" in url:
                return {"code": 0, "data": {"room_id": 22625025, "short_id": 777, "uid": 672328094, "title": "开播", "live_status": 1}}
            if "Master/info?uid=672328094" in url:
                return {"code": 0, "data": {"room_id": 22625025, "medal_name": "嘉心糖", "info": {"uname": "嘉然今天吃什么"}}}
            if "Room/get_info?room_id=99999" in url:
                return {"code": 1, "message": "not found"}
            if "Master/info?uid=99999" in url:
                return {"code": 0, "data": {"room_id": 0, "info": {"uname": "无房间用户"}}}
            if "wbi/search/type" in url:
                return {
                    "code": 0,
                    "data": {
                        "result": [
                            {"mid": 11, "uname": "<em>星瞳</em>Official", "fans": 500000, "room_id": 21672023},
                            {"mid": 22, "uname": "普通用户", "fans": 120, "room_id": 0},
                        ]
                    },
                }
            return {"code": -1, "message": "unexpected"}

        with patch("bilioshi.services.lookup.get_json", side_effect=fake_get), \
             patch("bilioshi.services.lookup._public_cookies", return_value="buvid3=test"), \
             patch("bilioshi.services.lookup.get_mixin_key", return_value="a" * 32), \
             patch(
                 "bilioshi.services.lookup.request_json",
                 return_value={"code": 0, "data": {"11": {"room_id": 21672023, "title": "歌回", "live_status": 1}}},
             ):
            live_url = lookup.resolve_anchor("https://live.bilibili.com/777")
            self.assertEqual(live_url["type"], "found")
            self.assertEqual(live_url["data"]["room"], 22625025)

            no_room = lookup.resolve_anchor("https://space.bilibili.com/99999")
            self.assertEqual(no_room["type"], "error")
            self.assertEqual(no_room["error_kind"], "no_room")

            multi = lookup.resolve_anchor("星瞳")
            self.assertEqual(multi["type"], "multiple")
            self.assertEqual(multi["data"][0]["room"], 21672023)
            self.assertEqual(multi["data"][0]["live_status"], "直播中")
            self.assertIsNone(multi["data"][1]["room"])

        with patch(
            "bilioshi.services.lookup.all_user_medals",
            return_value=[{"uid": 42, "room": 4200, "name": "牌主", "medal_name": "专属牌", "level": 9}],
        ), patch(
            "bilioshi.services.lookup.resolve_room_meta",
            return_value={"ok": True, "room": 4200, "uid": 42, "name": "牌主", "medal_name": "专属牌", "title": "聊天", "live_status": 0},
        ):
            medal_hit = lookup.resolve_anchor("专属牌", SESSION, CSRF)
            self.assertEqual(medal_hit["type"], "found")
            self.assertEqual(medal_hit["data"]["uid"], 42)


class DesktopMergeIntegrationTests(unittest.TestCase):
    def test_settings_engine_and_api_daily_and_candidate_endpoints(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            initialize(root, [{"room": 7, "uid": 9, "name": "测试主播"}])
            cfg, _ = load_config(root)
            self.assertTrue(cfg["auto_daily_exp"])
            self.assertTrue(cfg["auto_wear"])
            self.assertFalse(cfg["do_coin"])
            self.assertEqual(cfg["coin_target"], 5)

            self.assertIn("--no-wear", watch_arguments({"name": "测试主播"}, {"auto_wear": False}))
            self.assertEqual(
                watch_arguments({"name": "测试主播"}, {"auto_revive": True, "auto_danmaku_intimacy": True, "auto_wear": True}),
                ["--until-offline", "--members", "测试主播"],
            )

            engine = Engine(root, job=Mock())
            ui = Mock()
            api = Api(engine, ui)

            auth = api.preview_auto_coin({"auto_daily_exp": False, "do_coin": True, "coin_target": 3})
            saved = api.save_settings(
                {"auto_daily_exp": False, "do_coin": True, "coin_target": 3, "auto_wear": False},
                authorization_token=auth["token"],
            )
            self.assertTrue(saved["ok"])
            self.assertEqual(api.snapshot()["settings"]["coin_target"], 3)
            self.assertFalse(api.save_settings({"coin_target": 9})["ok"])

            with patch.object(
                engine.application,
                "run_daily",
                return_value={
                    "ok": True,
                    "day": "2026-11-19",
                    "updated": 1000.0,
                    "user": {"name": "账号甲", "uid": 1, "level": 5, "current_exp": 100, "next_exp": 200, "is_max_level": False, "coins": 5.0},
                    "ledger": {"ok": True, "login": True, "watch": True, "share": True, "coins_exp": 30, "coins_count": 3, "earned_exp": 45},
                    "tasks": [],
                    "submitted_gain": 10,
                },
            ) as mocked_run_daily:
                engine.application.preview_daily = Mock(return_value={
                    "ok": True, "only_task": None, "summary": {},
                    "candidates": [{"aid": 1, "bvid": "BV1", "title": "候选"}],
                })
                preview = api.preview_daily()
                daily_res = api.confirm_daily_preview(preview["token"])
            self.assertTrue(daily_res["ok"])
            self.assertTrue(mocked_run_daily.call_args.kwargs.get("manual"))
            snap = api.snapshot()
            self.assertEqual(snap["daily"]["ledger"]["earned_exp"], 45)
            self.assertEqual(snap["profile"]["level"], 5)

            with patch.object(
                engine.application,
                "run_daily",
                return_value={
                    "ok": True,
                    "day": "2026-11-19",
                    "updated": 1001.0,
                    "user": {"name": "账号甲", "uid": 1, "level": 5, "current_exp": 100, "next_exp": 200, "is_max_level": False, "coins": 5.0},
                    "ledger": {"ok": True, "login": True, "watch": True, "share": False, "coins_exp": 0, "coins_count": 0, "earned_exp": 10},
                    "tasks": [
                        {"task": "watch", "success": True, "already_done": True},
                        {"task": "share", "success": True, "limited": True, "skipped": True},
                    ],
                    "submitted_gain": 0,
                },
            ):
                limited_res = api.confirm_daily_preview(api.preview_daily()["token"])
            self.assertTrue(limited_res["ok"])
            self.assertEqual(limited_res["message"], "其余任务已完成，分享接口暂受限已跳过（可稍后重试）")

            with patch.object(
                engine.application,
                "resolve_candidates",
                return_value={
                    "type": "multiple",
                    "data": [{"uid": 55, "name": "候选主播", "room": 5500, "room_id": 5500, "fans": "1.2万", "live_status": "未开播"}],
                },
            ):
                resolved = api.resolve_member("候选")
            self.assertTrue(resolved["ok"])
            self.assertEqual(len(resolved["candidates"]), 1)

            added = api.add_member({"uid": 55, "room": 5500, "name": "候选主播"})
            self.assertTrue(added["ok"])
            rooms = {m["room"] for m in read_json(root / "members.json")}
            self.assertEqual(rooms, {7, 5500})

    def test_bilicheckin_migration_imports_non_destructively_once(self):
        with tempfile.TemporaryDirectory() as src_dir, tempfile.TemporaryDirectory() as dst_dir:
            src = Path(src_dir)
            dst = Path(dst_dir)
            src_store = AccountStore(src)
            src_store.upsert(999, "迁移账号")
            acc_root = src_store.ensure_root("uid-999", 999)
            write_json(acc_root / "members.json", [{"name": "收藏主播", "room": 8080, "uid": 1080}])
            write_json(acc_root / "settings.json", {"do_coin": True, "coin_target": 2})
            (acc_root / "credentials.json").write_text(
                json.dumps({"SESSDATA": "synthetic-bilicheckin", "bili_jct": "synthetic-jct"}),
                encoding="utf-8",
            )
            # Rewrite with bilicheckin envelope marker on Windows DPAPI
            if os.name == "nt":
                from bilioshi.secret_store import seal

                sealed = seal({"SESSDATA": "synthetic-bilicheckin", "bili_jct": "synthetic-jct"})
                sealed["format"] = "bilicheckin-protected-credentials"
                (acc_root / "credentials.json").write_text(json.dumps(sealed), encoding="utf-8")

            dst_store = AccountStore(dst)
            dst_store.save(dst_store._empty())
            count = import_bilicheckin_data(dst, dst_store, source_root=src)
            self.assertEqual(count, 1)
            self.assertTrue(dst_store.has("uid-999"))
            self.assertTrue(dst_store.has_credentials("uid-999"))
            self.assertEqual(read_json(dst_store.account_root("uid-999") / "settings.json")["coin_target"], 2)
            # Source untouched & marker prevents re-running
            self.assertTrue((acc_root / "credentials.json").is_file())
            self.assertEqual(import_bilicheckin_data(dst, dst_store, source_root=src), 0)


if __name__ == "__main__":
    unittest.main()
