"""Contracts for preview authorization, scope narrowing, undo and explainable history."""

import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock

from bilioshi.accounts import AccountStore
from bilioshi.application import AppContext
from bilioshi.runtime import save_login, task_day, update_json
from bilioshi.services.account_plan import (
    effective_member_config, new_account_defaults, preset_settings, validate_onboarding,
)
from bilioshi.services.daily_preview import summarize_daily_plan
from desktop.engine import Engine
from desktop.host import AccountHost
from desktop.storage import initialize
from desktop.webui.api import Api
from desktop.webui.previews import PreviewStore


class SmallEngine:
    def __init__(self, root, *, job=None, account_id=""):
        self.root = Path(root)
        self.account_id = account_id
        self.job = job
        self.suspended = False
        self.paused = False
        self._started = False
        self.application = AppContext(self.root)

    def start(self):
        self._started = True

    def activate(self):
        self.suspended = False

    def suspend(self, reason="suspended"):
        self.suspended = True

    def close(self):
        self.suspended = True

    def reload_settings(self):
        return False

    def check_now(self):
        pass

    def snapshot(self, blocking=True):
        return {"rows": [], "account": "新号", "safety": {"blocked": False}}


class FakeUi:
    def push_now(self):
        pass

    def apply_settings(self):
        pass

    def emit(self, name, payload):
        pass


class Phase12Contracts(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        initialize(self.root, [{"name": "甲", "uid": 11, "room": 101}])
        self.engine = Engine(self.root, job=Mock(), account_id="uid-main")
        self.engine.account = "主账号"
        self.engine.account_checked_at = time.time()
        self.engine.statuses["101"] = {"live_status": 1, "title": "歌回"}
        self.engine.status_times["101"] = time.time()
        self.engine.medals[11] = {"medal_name": "观众", "level": 8, "is_lighted": 0}
        self.engine.tasks["101"] = {
            "day": task_day(), "updated": time.time(), "has_medal": True, "is_lighted": False,
            "tasks": [
                {"jump_type": "watchLive", "title": "观看直播", "sub_title": "5 / 30", "is_done": False},
                {"title": "发送弹幕", "sub_title": "1 / 5", "is_done": False},
                {"title": "直播点赞", "sub_title": "0 / 10", "is_done": False},
            ],
        }
        self.ui = Mock()
        self.ui.apply_settings.side_effect = self.engine.reload_settings
        self.api = Api(self.engine, self.ui)

    def test_coin_preview_binds_candidates_account_and_single_use(self):
        candidates = [
            {"aid": 1001, "bvid": "BV1", "title": "视频一", "author": "甲", "source": "oshi"},
            {"aid": 1002, "bvid": "BV2", "title": "视频二", "author": "甲", "source": "oshi"},
        ]
        self.engine.application.preview_coin = Mock(return_value={
            "ok": True, "quantity": 1, "requested_quantity": 1, "with_like": False,
            "balance": 12, "coins_count": 0, "remaining_platform": 5,
            "candidates": candidates, "summary": {},
        })
        self.engine.application.daily_status = Mock(return_value={
            "ok": True, "pending_settlement": False,
            "ledger": {"coins_count": 0, "earned_exp": 0}, "user": {"coins": 12},
        })
        self.engine.execute_daily_sync = Mock(return_value={
            "ok": True, "pending_settlement": True,
            "tasks": [{"task": "coin", "count": 1, "submitted": True}],
        })
        preview = self.api.preview_coin(1, False)
        self.assertTrue(preview["ok"])
        self.assertFalse(self.api.run_daily("coin")["ok"])
        self.assertFalse(self.api.confirm_coin_preview(preview["token"], [9999], 1)["ok"])
        self.engine.execute_daily_sync.assert_not_called()

        done = self.api.confirm_coin_preview(preview["token"], [1001], 1)
        self.assertTrue(done["ok"])
        self.assertIn("等待平台核对", done["message"])
        kwargs = self.engine.execute_daily_sync.call_args.kwargs
        self.assertEqual([v["aid"] for v in kwargs["candidate_videos"]], [1001])
        self.assertEqual(kwargs["coin_quota"], 1)
        self.assertFalse(self.api.confirm_coin_preview(preview["token"], [1001], 1)["ok"])
        self.assertEqual(self.engine.execute_daily_sync.call_count, 1)

        stale_preview = self.api.preview_coin(1, False)
        self.engine.application.daily_status = Mock(return_value={
            "ok": True, "pending_settlement": False,
            "ledger": {"coins_count": 1, "earned_exp": 10}, "user": {"coins": 11},
        })
        changed = self.api.confirm_coin_preview(stale_preview["token"], [1001], 1)
        self.assertFalse(changed["ok"])
        self.assertTrue(changed["needs_preview"])
        self.assertEqual(self.engine.execute_daily_sync.call_count, 1)

    def test_manual_daily_preview_never_coins_even_when_auto_coin_enabled(self):
        update_json(
            self.root / "settings.json",
            lambda cfg: {**(cfg or {}), "do_coin": True, "coin_target": 3},
            {},
        )
        self.engine.reload_settings()
        candidates = [{"aid": 5001, "bvid": "BV1", "title": "基础任务视频", "author": "甲", "source": "popular"}]
        self.engine.application.preview_daily = Mock(return_value={
            "ok": True, "only_task": None, "summary": {}, "candidates": candidates,
            "will_login": True, "will_watch": True, "will_share": False, "do_coin": False,
        })
        self.engine.application.run_daily = Mock(return_value={"ok": True, "submitted_gain": 15, "tasks": []})
        preview = self.api.preview_daily(None, "uid-main")
        self.assertTrue(preview["ok"], preview)
        confirmed = self.api.confirm_daily_preview(preview["token"], "uid-main")
        self.assertTrue(confirmed["ok"], confirmed)
        kwargs = self.engine.application.run_daily.call_args.kwargs
        self.assertFalse(kwargs["do_coin"])
        self.assertEqual(kwargs["coin_target"], 0)

    def test_room_redo_only_runs_checked_public_actions_and_respects_room_override(self):
        self.engine.application.redo = Mock(return_value={"success": True})
        self.assertFalse(self.api.redo(101)["ok"])
        self.engine.application.redo.assert_not_called()

        preview = self.api.preview_room_tasks(101)
        self.assertTrue(preview["ok"])
        self.assertTrue(preview["message_preview"])
        only_like = self.api.redo(
            101, preview_token=preview["token"],
            options={"revive": False, "danmaku": False, "like": True},
        )
        self.assertTrue(only_like["ok"])
        call = self.engine.application.redo.call_args
        self.assertEqual(call.args[:3], (101, 11, "custom"))
        self.assertFalse(call.kwargs["auto_revive"])
        self.assertFalse(call.kwargs["auto_danmaku_intimacy"])
        self.assertTrue(call.kwargs["auto_like"])

        self.assertTrue(self.api.set_member_watch_mode(101, "watch")["ok"])
        narrowed = self.api.preview_room_tasks(101)
        self.assertTrue(all(not item["allowed"] for item in narrowed["actions"]))
        before = self.engine.application.redo.call_count
        self.assertFalse(self.api.confirm_room_tasks(narrowed["token"], {"like": True})["ok"])
        self.assertEqual(self.engine.application.redo.call_count, before)

    def test_room_override_never_expands_account_capability(self):
        account = {
            "auto_watch": False, "auto_like": False,
            "auto_revive": False, "auto_danmaku_intimacy": False,
        }
        self.assertFalse(effective_member_config(account, {"watch_mode": "watch"})["auto_watch"])
        self.assertFalse(preset_settings("interact")["auto_like"])
        watch_only = effective_member_config(
            {"auto_watch": True, "auto_like": True, "auto_revive": True, "auto_danmaku_intimacy": True},
            {"watch_mode": "watch"},
        )
        self.assertTrue(watch_only["auto_watch"])
        self.assertFalse(watch_only["auto_like"])
        self.assertFalse(watch_only["auto_revive"])

    def test_batch_undo_keeps_new_additions_and_summary_separates_platform_cap(self):
        removed = self.api.remove_members([101])
        self.assertTrue(removed["ok"])
        self.assertEqual(len(removed["removed_members"]), 1)
        self.engine.application.add_members([{"name": "乙", "uid": 12, "room": 102}])
        restored = self.api.undo_remove_members(removed["undo_token"])
        self.assertTrue(restored["ok"])
        rooms = {m["room"] for m in json.loads((self.root / "members.json").read_text(encoding="utf-8"))}
        self.assertEqual(rooms, {101, 102})

        summary = summarize_daily_plan(
            {
                "day": task_day(),
                "ledger": {"login": True, "watch": True, "share": True, "coins_count": 2, "coins_exp": 20},
            },
            {"do_coin": True, "coin_target": 2}, task_day(),
        )
        self.assertTrue(summary["plan_done"])
        self.assertEqual(summary["plan_progress"], 35)
        self.assertEqual(summary["earned_exp"], 35)
        self.assertEqual(summary["platform_limit"], 65)
        unknown = summarize_daily_plan({}, {"do_coin": True, "coin_target": 2}, task_day())
        self.assertIsNone(unknown["earned_exp"])
        self.assertIsNone(unknown["coins_count"])

    def test_auto_coin_and_interact_plan_require_matching_authorization(self):
        ticket = self.api.preview_auto_coin({"do_coin": True, "coin_target": 1})
        self.assertTrue(ticket["ok"])
        rejected = self.api.save_settings({"do_coin": True, "coin_target": 3}, authorization_token=ticket["token"])
        self.assertFalse(rejected["ok"])
        cfg = json.loads((self.root / "settings.json").read_text(encoding="utf-8"))
        self.assertFalse(cfg.get("do_coin", False))

        self.assertFalse(self.api.apply_account_plan({"mode": "interact", "auto_daily_exp": True})["ok"])
        accepted = self.api.apply_account_plan({
            "mode": "interact", "auto_daily_exp": True, "confirm_interactions": True, "start_now": False,
        })
        self.assertTrue(accepted["ok"])
        cfg = json.loads((self.root / "settings.json").read_text(encoding="utf-8"))
        self.assertTrue(cfg["auto_watch"])
        self.assertFalse(cfg["auto_like"])

    def test_new_qr_account_defaults_and_onboarding_completion(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        store = AccountStore(root)
        host = AccountHost(root, store, engine_factory=SmallEngine, job_factory=lambda: object())
        self.addCleanup(host.close)
        ui = FakeUi()
        api = Api(host, ui)
        self.addCleanup(api._begin_shutdown)
        account_id = api._complete_login(
            99, "新号", {"uid": 99, "face": ""},
            {"SESSDATA": "sess-99", "bili_jct": "csrf-99"}, None, None,
        )
        target_root = store.account_root(account_id)
        cfg = json.loads((target_root / "settings.json").read_text(encoding="utf-8"))
        for key, value in new_account_defaults().items():
            self.assertEqual(cfg[key], value)
        self.assertTrue(api.onboarding_state(account_id)["needed"])
        with self.assertRaises(ValueError):
            validate_onboarding({"mode": "interact", "auto_daily_exp": False, "start_now": False, "members": []})
        done = api.complete_onboarding({
            "mode": "notify", "auto_daily_exp": False, "start_now": False,
            "members": [{"name": "主播", "uid": 88, "room": 889}],
        }, account_id)
        self.assertTrue(done["ok"], done)
        self.assertFalse(done["started"])
        self.assertFalse(api.onboarding_state(account_id)["needed"])
        cfg = json.loads((target_root / "settings.json").read_text(encoding="utf-8"))
        self.assertFalse(cfg["auto_watch"])
        self.assertFalse(cfg["do_coin"])

        # Legacy signed-in accounts without a first-run marker must not auto-prompt.
        marker = target_root / "state" / "onboarding.json"
        marker.unlink()
        legacy = api.onboarding_state(account_id)
        self.assertFalse(legacy["needed"])
        self.assertFalse(legacy["auto_daily_exp"])

    def test_cross_account_ticket_and_undo_rejected(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        store = AccountStore(root)
        for uid in (1, 2):
            row, _ = store.upsert(uid, f"账号{uid}")
            store.ensure_root(row["id"], uid)
            save_login(f"sess-{uid}", f"csrf-{uid}", store.credential_path(row["id"]))
        store.set_active("uid-1")
        store.set_view("uid-1")
        host = AccountHost(root, store, engine_factory=SmallEngine, job_factory=lambda: object())
        self.addCleanup(host.close)
        host.active_id = host.view_id = "uid-1"
        api = Api(host, FakeUi())
        self.addCleanup(api._begin_shutdown)
        api._engine = host._ensure_engine("uid-1")
        api._previews = PreviewStore()
        token = api._previews.issue("daily", "uid-2", {
            "account_id": "uid-2", "only_task": None, "candidates": [],
        })
        rejected = api.confirm_daily_preview(token, "uid-1")
        self.assertFalse(rejected["ok"])
        self.assertIn("账号已切换", rejected["error"])

    def test_watch_check_tracks_real_progress_independently_of_heartbeat_and_medal(self):
        from desktop.worker import RoomStateRecorder

        engine = self.engine
        engine.workers[101] = Mock()
        engine.workers[101].poll.return_value = None
        recorder = RoomStateRecorder(self.root / "state/101.json", engine.members[0])
        recorder({"type": "x25kn_x_success", "interval": 60})
        now = time.time()
        event = {"type": "watch_progress", "status": "stalled", "day": task_day(),
                 "checked_at": now, "verified_at": now, "tasks": engine.tasks["101"]["tasks"],
                 "progress": {"current": 5, "limit": 30}, "warning": "等待平台更新",
                 "unchanged_minutes": 65, "recovery": {"status": "reconnected", "attempts": 1,
                                                        "max_attempts": 2, "attempted_at": now}}
        recorder(event)

        def check():
            return self.api.snapshot()["rows"][0]["watch_diagnosis"]

        result = check()
        self.assertEqual(result["code"], "reconnected")
        self.assertEqual([f["value"] for f in result["facts"][:3]], ["已收到心跳", "5 / 30", "待更新"])
        recorder({**event, "recovery": {"status": "pending_rewards"}})
        self.assertEqual(check()["tone"], "attention")
        engine.medals[11]["today_intimacy"] = 0
        engine.medals_at = time.time()
        engine.tasks["101"].update(updated=time.time(), tasks=[
            {"jump_type": "watchLive", "title": "观看直播", "sub_title": "6 / 30"}])
        result = check()
        self.assertEqual(result["code"], "tracking")
        self.assertEqual([f["value"] for f in result["facts"]], ["已收到心跳", "6 / 30", "+0"])
        engine.safety = {"blocked": True, "scope": "interaction", "kind": "review"}
        self.assertEqual(check()["code"], "tracking")
        engine.safety["scope"] = "account"
        self.assertEqual(check()["code"], "protected")

    def test_support_summary_never_adds_pending_experience_or_invents_medal_gains(self):
        from bilioshi.growth import record_samples

        self.engine.daily = {"day": task_day(), "ledger": {"ok": True, "earned_exp": 5},
                             "submitted_gain": 10, "pending_settlement": True}
        self.engine.worker_retries[101] = {"attempt": 1, "until": time.monotonic() + 60}
        report = self.api.support_summary()
        self.assertTrue(report["ok"])
        self.assertIsNone(report["growth"]["gain"])
        self.assertEqual((report["earned_exp"], report["pending_exp"]), (5, True))
        self.assertEqual((report["watch_done"], report["watch_known"]), (0, 1))
        self.assertEqual((report["attention"], report["waiting"]), ([], 1))

        now = time.time()
        record_samples(self.root, self.engine.account_id, self.engine.members, {11: {"today_intimacy": 0}}, now, now=now)
        self.engine.daily["day"] = "2000-01-01"
        self.engine.worker_retries[101]["attempt"] = 3
        report = self.api.support_summary()
        self.assertEqual(report["growth"]["gain"], 0)
        self.assertIsNone(report["earned_exp"])
        self.assertEqual([r["room"] for r in report["attention"]], [101])
        self.assertEqual(report["waiting"], 0)

    def test_level_estimate_uses_same_owner_day_end_observations_including_zero(self):
        from datetime import datetime, timedelta
        from bilioshi.growth import CHINA_TZ, record_samples

        today = datetime.now(CHINA_TZ)
        self.engine.tasks["101"].update(intimacy=1799, next_intimacy=3000)
        self.engine.medals_at = time.time()
        self.engine.medals[11]["today_intimacy"] = 1234

        def sample(ago, value, minute=55, uid=11):
            when = (today - timedelta(days=ago)).replace(hour=23, minute=minute, second=0).timestamp()
            if not ago:
                when = today.timestamp()
            record_samples(self.root, self.engine.account_id, [{"room": 101, "uid": uid}],
                           {uid: {"today_intimacy": value}}, when, now=when)

        def level():
            return self.api.support_summary()["levels"]["101"]

        sample(8, 900)
        sample(7, 0)
        sample(6, 700, uid=99)
        sample(5, 100)
        sample(4, 500, minute=54)
        self.assertIsNone(level()["days"])
        sample(1, 200)
        sample(0, 1234)
        estimate = level()
        self.assertEqual((estimate["sample_days"], estimate["average"]), (3, 100))
        self.assertEqual((estimate["remaining"], estimate["days"]), (1201, 13))
        self.engine.tasks["101"]["reach_free_intimacy_limit"] = True
        self.assertIsNone(level()["days"])
        self.engine.tasks["101"]["reach_free_intimacy_limit"] = False
        self.engine.medals_at -= 86400
        self.assertIsNone(level()["remaining"])

    def test_activity_history_separates_submitted_waiting_and_human_attention(self):
        logs = self.root / "logs"
        logs.mkdir(exist_ok=True)
        now = time.time()
        records = [
            {"ts": now - 30, "type": "daily_exp_run", "source": "auto", "ok": True, "submitted_gain": 10, "pending_settlement": True},
            {"ts": now - 20, "type": "room_capability_blocked", "room_id": 101, "reason": "弹幕权限受限"},
            {"ts": now - 10, "type": "manual_room_action", "source": "manual", "room": 101, "ok": True, "summary": "手动点赞已确认"},
        ]
        (logs / "activity.jsonl").write_text(
            "\n".join(json.dumps(item, ensure_ascii=False) for item in records) + "\n",
            encoding="utf-8",
        )
        result = self.api.activity_log({"room": 101}, "")
        self.assertTrue(result["ok"])
        statuses = {item["group"]: item["status"] for item in result["events"]}
        self.assertEqual(statuses["safety"], "failed")
        manual = next(item for item in result["events"] if item["source"] == "manual")
        self.assertEqual(manual["status"], "confirmed")
        waiting = self.api.activity_log({"status": "waiting"}, "")
        self.assertTrue(any("等待到账确认" in item["title"] for item in waiting["events"]))
        attention = self.api.activity_log({"status": "attention"}, "")
        self.assertTrue(attention["events"] and all(item["attention"] for item in attention["events"]))

    def test_activity_explains_recovery_across_log_rotation_without_claiming_payout(self):
        logs = self.root / "logs"
        logs.mkdir(exist_ok=True)
        now = time.time()
        retry = [
            {"ts": now - 81, "room": 101, "type": "watch_interrupted", "stopped_reason": "worker_timeout"},
            {"ts": now - 80, "room": 101, "type": "worker_recovery", "reason": "progress_timeout",
             "attempt": 1, "delay": 60},
        ]
        (logs / "activity-20261201-100000.jsonl").write_text("\n".join(json.dumps(e) for e in retry), encoding="utf-8")
        events = [
            {"type": "worker_recovered", "ts": now - 10},
            {"type": "watch_progress_warning", "ts": "invalid"},
            {"type": "watch_reward_reconnect", "success": True, "ts": now - 5},
            {"type": "watch_progress_recovered", "status": "tracking", "ts": now},
        ]
        (logs / "activity.jsonl").write_text("\n".join(json.dumps({**e, "room_id": 101}) for e in events),
                                              encoding="utf-8")
        history = self.api.activity_log({"room": 101}, "")["events"]
        self.assertEqual([e["status"] for e in history], ["confirmed", "waiting", "confirmed", "waiting"])
        self.assertIn("提醒已解除", history[0]["title"])
        self.assertIn("心跳超时", history[-1]["title"])
        self.assertNotIn("到账", "".join(e["title"] for e in history))
        (logs / "activity-20200102-100000.jsonl").write_text(json.dumps({
            "ts": 1577894400, "room": 101, "type": "manual_reconnect",
        }), encoding="utf-8")
        archived = self.api.activity_log({"day": "2020-01-02", "source": "manual"}, "")["events"]
        self.assertEqual([e["room"] for e in archived], [101])
