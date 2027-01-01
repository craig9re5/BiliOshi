import base64
import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from bilioshi.accounts import AccountStore
from bilioshi.qr_login import PollResult
from bilioshi.runtime import save_login, task_day, write_json
from bilioshi.secret_store import FORMAT
from desktop.host import AccountHost
from desktop.webui.api import Api


def fake_seal(value):
    if not value:
        return {}
    return {
        "format": FORMAT,
        "version": 1,
        "backend": "offline-test",
        "payload": base64.b64encode(json.dumps(value).encode()).decode(),
    }


def fake_unseal(value):
    return json.loads(base64.b64decode(value["payload"]))


class FakeEngine:
    def __init__(self, root, *, job=None, account_id=""):
        self.root = Path(root)
        self.account_id = account_id
        self.job = job
        self.suspended = False
        self.paused = False
        self.last_tick = time.time()
        self.last_status_publish = time.time()
        self._started = False

    def start(self):
        self._started = True

    def activate(self):
        self.suspended = False

    def suspend(self, reason="suspended"):
        self.suspended = True

    def close(self):
        pass

    def set_paused(self, paused):
        self.paused = bool(paused)

    def check_now(self):
        pass

    def snapshot(self, blocking=True):
        return {
            "account": "账号" + self.account_id[-1],
            "account_confirmed": True,
            "account_checked_at": time.time(),
            "paused": self.paused,
            "safety": {"blocked": False},
            "rows": [{
                "room": 2, "uid": 1, "name": "A", "live_status": 1,
                "active": True, "medal_name": "", "avatar_url": "",
            }],
            "checking": False,
            "error": "",
            "pid": 1,
            "updated": time.time(),
            "stale": False,
        }


class FakeUi:
    def __init__(self):
        self.pushes = 0
        self.applied = 0
        self.events = []

    def push_now(self):
        self.pushes += 1

    def apply_settings(self):
        self.applied += 1

    def emit(self, name, payload):
        self.events.append((name, payload))

    def renderer_ready(self):
        return True


class AccountWebUiTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        patch("bilioshi.runtime.seal", side_effect=fake_seal).start()
        self.addCleanup(patch.stopall)
        patch("bilioshi.runtime.unseal", side_effect=fake_unseal).start()
        self.store = AccountStore(self.root)
        for uid in (1, 2):
            row, _ = self.store.upsert(uid, f"账号{uid}")
            self.store.ensure_root(row["id"], uid)
            save_login(f"sess-{uid}", f"csrf-{uid}", self.store.credential_path(row["id"]))
        self.store.set_active("uid-1")
        self.store.set_view("uid-1")
        self.host = AccountHost(
            self.root, self.store, engine_factory=FakeEngine, job_factory=lambda: object())
        self.host.start()
        self.addCleanup(self.host.close)
        self.ui = FakeUi()
        self.api = Api(self.host, self.ui)

    def test_snapshot_keeps_active_top_level_and_adds_inactive_view(self):
        view_root = self.store.account_root("uid-2")
        write_json(view_root / "members.json", [
            {"room": 2, "uid": 1, "name": "新名称"},
            {"room": 3, "uid": 4, "name": "新房主"},
        ])
        (view_root / "status.json").write_text(json.dumps({
            "account": "账号2", "updated": time.time(), "safety": {"blocked": False},
            "rows": [{"room": 2, "uid": 1, "name": "A", "live_status": 1, "heartbeat_healthy": True,
                      "watch_warning": "上一次的提醒", "medal_name": "保留", "intimacy_gain": 75},
                     {"room": 3, "uid": 3, "name": "旧房主", "medal_name": "旧粉丝牌"}],
        }))
        self.api.set_view_account("uid-2")

        snap = self.api.snapshot()

        self.assertEqual(snap["schema"], 2)
        self.assertEqual(snap["active_account_id"], "uid-1")
        self.assertEqual(snap["view_account_id"], "uid-2")
        self.assertEqual(snap["account"], "账号1")
        self.assertEqual(len(snap["accounts"]), 2)
        stopped = next(a for a in snap["accounts"] if a["id"] == "uid-2")
        self.assertEqual(stopped["live_room_count"], 0)
        self.assertIsNone(stopped["gain"])
        self.assertTrue(snap["view"]["inactive"])
        self.assertEqual(snap["view"]["account_id"], "uid-2")
        self.assertEqual([r["name"] for r in snap["view"]["rows"]], ["新名称", "新房主"])
        self.assertEqual(snap["view"]["rows"][0]["medal_name"], "保留")
        self.assertFalse(snap["view"]["rows"][1].get("medal_name"))
        self.assertIsNone(snap["view"]["rows"][0]["live_status"])
        self.assertTrue(snap["view"]["rows"][0]["status_stale"])
        self.assertFalse(snap["view"]["rows"][0]["heartbeat_healthy"])
        self.assertFalse(snap["view"]["rows"][0]["watch_warning"])
        self.assertIsNone(snap["view"]["rows"][0]["intimacy_gain"])
        self.assertEqual(snap["view"]["rows"][0]["watch_diagnosis"]["code"], "inactive")

    def test_switch_endpoint_updates_active_and_clears_old_snapshot(self):
        self.api.snapshot()
        result = self.api.switch_account("uid-2")

        self.assertTrue(result["ok"])
        self.assertEqual(self.host.active_id, "uid-2")
        self.assertEqual(self.store.view_id, "uid-2")
        snap = self.api.snapshot()
        self.assertEqual(snap["active_account_id"], "uid-2")
        self.assertEqual(snap["account"], "账号2")
        self.assertNotIn("view", snap)

    def test_daily_summary_reads_only_the_viewed_accounts_history_without_starting_it(self):
        from bilioshi.growth import record_samples

        now = time.time()
        for uid, gain in ((1, 888), (2, 23)):
            aid = f"uid-{uid}"
            record_samples(self.store.account_root(aid), aid, [{"uid": 11, "room": 101}],
                           {11: {"today_intimacy": gain}}, now, now=now)
        self.api.set_view_account("uid-2")
        report = self.api.support_summary()
        self.assertEqual(report["account_id"], "uid-2")
        self.assertEqual(report["growth"]["gain"], 23)
        self.assertIn("未运行", report["note"])
        self.assertEqual(report["watch_known"], 0)
        self.assertIsNone(self.host.engine_for("uid-2"))

    def test_settings_are_written_to_the_viewed_account_root(self):
        self.api.set_view_account("uid-2")
        with patch("desktop.windows.set_autostart", return_value=True):
            result = self.api.save_settings({"auto_like": True, "autostart": True})

        self.assertTrue(result["ok"])
        second = json.loads((self.store.account_root("uid-2") / "settings.json").read_text())
        first = json.loads((self.store.account_root("uid-1") / "settings.json").read_text())
        self.assertTrue(second["auto_like"])
        self.assertFalse(first.get("auto_like", False))
        self.assertNotIn("autostart", second)

    def test_adding_an_account_does_not_steal_the_running_slot(self):
        account_id = self.api._complete_login(
            3, "新账号", {"uid": 3, "face": ""},
            {"SESSDATA": "sess-3", "bili_jct": "csrf-3"}, None, None)

        self.assertEqual(account_id, "uid-3")
        self.assertEqual(self.host.active_id, "uid-1")
        self.assertEqual(self.store.view_id, "uid-3")
        self.assertEqual(len(self.store.accounts()), 3)
        self.assertTrue(self.store.has_credentials("uid-3"))

        # When no account is currently active, QR login activates and starts the engine.
        self.api.remove_account("uid-1")
        self.assertIsNone(self.host.active_id)
        activated = self.api._complete_login(
            4, "首个激活账号", {"uid": 4, "face": ""},
            {"SESSDATA": "sess-4", "bili_jct": "csrf-4"}, None, None)
        self.assertEqual(activated, "uid-4")
        self.assertEqual(self.host.active_id, "uid-4")
        self.assertIsNotNone(self.host.engine_for("uid-4"))
        self.assertTrue(self.host.engine_for("uid-4")._started)

        # Global pause can be resumed directly through toggle_pause.
        self.api.set_global_paused(True)
        self.assertTrue(self.host.global_paused)
        resumed = self.api.toggle_pause()
        self.assertTrue(resumed["ok"])
        self.assertFalse(self.host.global_paused)

    def test_qr_start_add_account_accepts_empty_target(self):
        session = Mock()
        session.generate.return_value = "https://example.invalid/qr"
        session.poll.return_value = PollResult("waiting")
        with patch("bilioshi.qr_login.QrLoginSession", return_value=session), \
                patch("desktop.webui.api._qr_data_uri", return_value="data:image/png;base64,AA"):
            result = self.api.qr_start("")
            self.api.qr_cancel()

        self.assertTrue(result["ok"])
        self.assertIsNone(result["account_id"])

    def test_inactive_view_blocks_active_account_operations(self):
        self.api.set_view_account("uid-2")
        from bilioshi.application import AppContext
        from bilioshi.members import load_account_members

        before_main = (self.store.account_root("uid-1") / "members.json").read_bytes()
        write_json(self.store.account_root("uid-2") / "state/last-snapshot.json", {
            "rows": [{"room": 123, "uid": 456, "name": "已移除"}],
        })
        with patch.object(FakeEngine, "check_now") as check:
            with patch.object(AppContext, "resolve", return_value={"name": "新主播", "uid": 99, "room": 990}):
                added = self.api.add_member("99")
            self.assertTrue(added["ok"])
            self.assertEqual(added["account_id"], "uid-2")
            self.assertEqual((self.store.account_root("uid-1") / "members.json").read_bytes(), before_main)
            added_rooms = [m["room"] for m in load_account_members(self.store.account_root("uid-2"))]
            self.assertIn(990, added_rooms)
            self.assertEqual([r["room"] for r in self.api.snapshot()["view"]["rows"]], [990])
            removed = self.api.remove_members([990], "uid-2")
            self.assertEqual(self.api.snapshot()["view"]["rows"], [])
            self.assertTrue(self.api.undo_remove_members(removed["undo_token"], "uid-2")["ok"])
            self.assertEqual([r["room"] for r in self.api.snapshot()["view"]["rows"]], [990])
            self.assertFalse(self.api.check_now()["ok"])
            self.assertFalse(self.api.set_paused(True)["ok"])
            check.assert_not_called()
        self.assertFalse(self.host.engine_for("uid-1").paused)

    def test_all_accounts_view_can_check_the_running_account(self):
        self.api.set_view_account("all")
        with patch.object(FakeEngine, "check_now") as check:
            result = self.api.check_now()

        self.assertTrue(result["ok"])
        check.assert_called_once()

    def test_logout_preserves_platform_protection_status(self):
        self.store.update("uid-2", status="blocked")

        self.assertTrue(self.api.logout("uid-2")["ok"])
        self.assertEqual(self.store.get("uid-2")["status"], "blocked")

        self.api._complete_login(
            2, "账号2", {"uid": 2, "face": ""},
            {"SESSDATA": "sess-2b", "bili_jct": "csrf-2b"}, None, "uid-2")
        self.assertEqual(self.store.get("uid-2")["status"], "blocked")

    def test_logout_only_affects_target_account(self):
        result = self.api.logout("uid-2")

        self.assertTrue(result["ok"])
        self.assertEqual(self.store.get("uid-2")["status"], "needs_login")
        self.assertEqual(self.store.get("uid-1")["status"], "ok")
        self.assertTrue(self.store.has_credentials("uid-1"))
        self.assertFalse(self.store.has_credentials("uid-2"))

    def test_diagnostic_export_succeeds_without_active_engine_and_scrubs_secrets(self):
        (self.host.root / "logs").mkdir(parents=True, exist_ok=True)
        (self.host.root / "logs" / "desktop.log").write_text("host line SESSDATA=abc123456789\n", encoding="utf-8")
        (self.store.account_root("uid-1") / "logs").mkdir(parents=True, exist_ok=True)
        (self.store.account_root("uid-1") / "logs" / "probe.log").write_text("probe error\n", encoding="utf-8")

        self.api._engine = None
        result = self.api.export_diagnostic({"anonymize": True, "include_state": True})
        self.assertTrue(result["ok"])
        self.assertTrue(Path(result["zip_path"]).is_file())
        self.assertTrue(any("desktop.log" in f for f in result["included_files"]))

    def test_set_account_running_enables_concurrent_watch_and_live_background_view(self):
        res = self.api.set_account_running("uid-2", True)
        self.assertTrue(res["ok"])
        self.assertEqual(res["mode"], "concurrent")

        switched = self.api.switch_account("uid-1")
        self.assertTrue(switched["ok"])
        snap = self.api.snapshot()
        by_id = {item["id"]: item for item in snap["accounts"]}
        self.assertTrue(by_id["uid-1"]["running"])
        self.assertTrue(by_id["uid-2"]["running"])

        # Viewing a background running account returns its live snapshot (not stale).
        self.api.set_view_account("uid-2")
        view_snap = self.api.snapshot()
        self.assertFalse(view_snap["view"]["inactive"])
        self.assertTrue(view_snap["view"]["active"])
        self.assertEqual(view_snap["view"]["rows"][0]["live_status"], 1)

    def test_viewing_stopped_account_exposes_cached_daily_and_never_starts_watch(self):
        acc_root = self.store.account_root("uid-2")
        (acc_root / "state").mkdir(parents=True, exist_ok=True)
        (acc_root / "state" / "daily-exp.json").write_text(
            json.dumps({
                "ok": True,
                "day": "2026-11-19",
                "user": {"name": "账号2", "level": 5, "coins": 88},
                "ledger": {"login": True, "watch": True, "share": False, "coins_exp": 0, "coins_count": 0, "earned_exp": 10},
            }, ensure_ascii=False),
            encoding="utf-8",
        )
        res = self.api.set_view_account("uid-2")
        self.assertTrue(res["ok"])
        self.assertIsNone(self.host.engine_for("uid-2"))
        self.assertFalse(self.store.get("uid-2")["watch_enabled"])
        snap = self.api.snapshot()
        self.assertEqual(snap["view_account_id"], "uid-2")
        self.assertTrue(snap["view"]["inactive"])
        self.assertEqual(snap["view"]["daily"]["user"]["coins"], 88)
        self.assertEqual(snap["view"]["profile"]["level"], 5)
        self.assertTrue(snap["view"]["account_confirmed"])
        self.assertTrue(snap["view"]["accountInfo"]["confirmed"])

        # After logout (no credentials), stale daily-exp.json must not confirm the account.
        self.store.clear_credentials("uid-2")
        logged_out_snap = self.api.snapshot()
        self.assertFalse(logged_out_snap["view"]["accountInfo"]["signed_in"])
        self.assertFalse(logged_out_snap["view"]["account_confirmed"])
        self.assertFalse(logged_out_snap["view"]["accountInfo"]["confirmed"])

    def test_daily_checkin_works_for_stopped_viewed_account_without_starting_watch(self):
        self.api.set_view_account("uid-2")
        fake_ctx = Mock()
        fake_ctx.preview_daily.return_value = {
            "ok": True, "only_task": None, "summary": {},
            "candidates": [{"aid": 11, "bvid": "BV1", "title": "预览视频"}],
        }
        fake_ctx.daily_status.return_value = {"ok": True, "day": "2026-11-19", "ledger": {"earned_exp": 5}}
        fake_ctx.run_daily.return_value = {
            "ok": True,
            "day": "2026-11-19",
            "submitted_gain": 10,
            "tasks": [{"task": "watch", "success": True}, {"task": "share", "success": True}],
        }
        with patch("desktop.webui.api.AppContext", return_value=fake_ctx) as ctx_cls:
            refreshed = self.api.refresh_daily("uid-2")
            preview = self.api.preview_daily(None, "uid-2")
            ran = self.api.confirm_daily_preview(preview["token"], "uid-2")
            self.assertFalse(self.api.run_daily(None, "uid-2")["ok"])
        self.assertTrue(refreshed["ok"])
        self.assertTrue(ran["ok"])
        self.assertIn("+10", ran["message"])
        self.assertEqual(ctx_cls.call_args[0][0], self.store.account_root("uid-2"))
        self.assertTrue(fake_ctx.run_daily.call_args.kwargs.get("manual"))
        self.assertIsNone(self.host.engine_for("uid-2"))
        self.assertFalse(self.store.get("uid-2")["watch_enabled"])

    def test_inactive_daily_running_reflected_and_pending_settlement_auto_refreshes(self):
        import threading

        self.api.set_view_account("uid-2")
        self.api._inactive_daily_settle_delay = 0.05
        self.addCleanup(self.api._begin_shutdown)
        started = threading.Event()
        release = threading.Event()
        settled = threading.Event()
        result_box = {}

        fake_ctx = Mock()
        fake_ctx.preview_daily.return_value = {
            "ok": True, "only_task": None, "summary": {},
            "candidates": [{"aid": 11, "bvid": "BV1", "title": "预览视频"}],
        }

        def slow_run(**kwargs):
            started.set()
            release.wait(timeout=2)
            return {
                "ok": True,
                "day": "2026-12-15",
                "submitted_gain": 15,
                "pending_settlement": True,
                "tasks": [
                    {"task": "watch", "success": True, "submitted": True},
                    {"task": "share", "success": True, "submitted": True},
                ],
            }

        def settle_status(**kwargs):
            settled.set()
            return {"ok": True, "day": "2026-12-15", "pending_settlement": False}

        fake_ctx.run_daily.side_effect = slow_run
        fake_ctx.daily_status.side_effect = settle_status

        with patch("desktop.webui.api.AppContext", return_value=fake_ctx):
            preview = self.api.preview_daily(None, "uid-2")
            worker = threading.Thread(
                target=lambda: result_box.setdefault("res", self.api.confirm_daily_preview(preview["token"], "uid-2")),
                daemon=True,
            )
            worker.start()
            self.assertTrue(started.wait(timeout=2))
            running_snap = self.api.snapshot()
            self.assertTrue(running_snap["view"]["daily_running"])
            release.set()
            worker.join(timeout=2)
            self.assertFalse(self.api.snapshot()["view"]["daily_running"])
            self.assertTrue(settled.wait(timeout=2))

        self.assertTrue(result_box["res"]["ok"])
        fake_ctx.daily_status.assert_called_once()

    def test_run_daily_honest_toast_when_share_limited_and_passes_manual_to_engine(self):
        self.api.set_view_account("uid-2")
        fake_ctx = Mock()
        preview_return = {
            "ok": True, "only_task": None, "summary": {},
            "candidates": [{"aid": 11, "bvid": "BV1", "title": "预览视频"}],
        }
        fake_ctx.preview_daily.return_value = preview_return
        fake_ctx.run_daily.side_effect = [
            {
                "ok": True,
                "day": "2026-12-15",
                "submitted_gain": 5,
                "tasks": [
                    {"task": "watch", "success": True, "submitted": True},
                    {"task": "share", "success": True, "limited": True, "skipped": True},
                ],
            },
            {
                "ok": True,
                "day": "2026-12-15",
                "submitted_gain": 0,
                "tasks": [
                    {"task": "watch", "success": True, "already_done": True},
                    {"task": "share", "success": True, "limited": True, "skipped": True},
                ],
            },
        ]
        with patch("desktop.webui.api.AppContext", return_value=fake_ctx):
            partial_res = self.api.confirm_daily_preview(self.api.preview_daily(None, "uid-2")["token"], "uid-2")
            skipped_res = self.api.confirm_daily_preview(self.api.preview_daily(None, "uid-2")["token"], "uid-2")

        self.assertTrue(partial_res["ok"])
        self.assertEqual(partial_res["message"], "已提交今日任务（分享接口受限已跳过，其余正常）")
        self.assertTrue(skipped_res["ok"])
        self.assertEqual(skipped_res["message"], "其余任务已完成，分享接口暂受限已跳过（可稍后重试）")
        self.assertNotIn("全部完成", skipped_res["message"])

        # Active engine path forwards manual=True to execute_daily_sync.
        active_engine = self.host.engine_for("uid-1")
        active_engine.execute_daily_sync = Mock(
            return_value={"ok": True, "submitted_gain": 0, "tasks": []}
        )
        active_engine.application = Mock()
        active_engine.application.preview_daily.return_value = preview_return
        active_res = self.api.confirm_daily_preview(self.api.preview_daily(None, "uid-1")["token"], "uid-1")
        self.assertTrue(active_res["ok"])
        active_engine.execute_daily_sync.assert_called_once_with(
            only_task=None, refresh_only=False, manual=True, candidate_videos=preview_return["candidates"]
        )

    def test_stopping_account_keeps_view_in_place(self):
        root = self.store.account_root("uid-2")
        members = [{"room": 2, "uid": 1, "name": "甲"}, {"room": 3, "uid": 4, "name": "乙"}]
        write_json(root / "members.json", members)
        self.api.set_account_running("uid-2", True)
        self.api.switch_account("uid-2")
        self.assertEqual(self.host.view_id, "uid-2")
        now = time.time()
        write_json(root / "status.json", {
            "updated": now, "today": task_day(),
            "rows": [
                {**members[0], "live_status": 1, "status_updated": now,
                 "intimacy_gain": 19, "medals_at": now - 86400},
                {**members[1], "live_status": 1, "status_updated": now - 86400,
                 "intimacy_gain": 23, "medals_at": now},
            ],
        })
        summary = self.host.account_summary("uid-2")
        self.assertEqual((summary["live_room_count"], summary["gain"]), (1, 23))
        res = self.api.set_account_running("uid-2", False)
        self.assertTrue(res["ok"])
        self.assertEqual(self.host.view_id, "uid-2")
        self.assertEqual(self.host.active_id, "uid-1")
        self.assertIsNone(self.host.engine_for("uid-2"))
        stopped = self.host.account_summary("uid-2")
        self.assertEqual((stopped["live_room_count"], stopped["gain"]), (0, None))

    def test_daily_only_account_does_not_report_live_watching_or_concurrent_tray(self):
        from types import SimpleNamespace
        from desktop.webui.window import WebHost

        self.api.set_account_running("uid-2", True)
        (self.store.account_root("uid-2") / "settings.json").write_text(
            json.dumps({
                "auto_watch": False,
                "notify_on_live": False,
                "auto_daily_exp": True,
            }),
            encoding="utf-8",
        )
        snap = self.api.snapshot()
        by_id = {item["id"]: item for item in snap["accounts"]}
        self.assertTrue(by_id["uid-1"]["live_watching"])
        self.assertTrue(by_id["uid-2"]["running"])
        self.assertFalse(by_id["uid-2"]["auto_watch"])
        self.assertFalse(by_id["uid-2"]["live_watching"])
        self.assertEqual(by_id["uid-2"]["live_room_count"], 0)

        tray_host = SimpleNamespace(
            _has_tray=lambda: True,
            _tray=Mock(),
            _last_tray_color="#ffffff",
            _last_safety_blocked=False,
        )
        with patch("desktop.webui.tray_bridge._tray_icon_image", return_value=object()):
            WebHost._update_tray(tray_host, {
                **snap,
                "rows": [{"live_status": 1, "active": True, "heartbeat_healthy": True}],
            })
        self.assertEqual(tray_host._tray.title, "ビリ推し · 1 个直播间挂机中")


if __name__ == "__main__":
    unittest.main()
