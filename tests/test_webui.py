"""Contracts at the local renderer boundary; no browser or account requests."""

import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from desktop.avatars import file_token, save_account_profile
from desktop.engine import Engine
from desktop.storage import initialize, read_json, write_json, send_command
from desktop.webui.api import Api
from desktop.webui.window import ASSETS, WebHost, _initial_background_color


class WebUiTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        initialize(self.root, [{"room": 7, "uid": 9, "name": "测试主播"}])
        self.engine = Engine(self.root, job=Mock())
        self.ui = Mock()
        self.ui.apply_settings.side_effect = self.engine.reload_settings
        self.api = Api(self.engine, self.ui)

    def confirmed_room(self):
        self.engine.account = "测试账号"
        self.engine.account_checked_at = time.time()
        self.engine.statuses["7"] = {"live_status": 1}
        self.engine.status_times["7"] = time.time()
        self.engine.application.redo = Mock(return_value={"success": True})

    def confirm_redo(self, options=None):
        preview = self.api.preview_room_tasks(7)
        self.assertTrue(preview["ok"], preview)
        opts = options or {item["key"]: True for item in preview["actions"] if item["allowed"]}
        return self.api.redo(7, preview_token=preview["token"], options=opts)

    def test_snapshot_preserves_account_and_never_exposes_owned_objects_or_credentials(self):
        self.confirmed_room()
        write_json(self.root / "credentials.json", {"SESSDATA": "synthetic-session", "bili_jct": "synthetic-csrf"})
        with patch("bilioshi.runtime.unseal", side_effect=AssertionError("UI must not decrypt")):
            snap = self.api.snapshot()
        self.assertEqual(snap["account"], "测试账号")
        self.assertTrue(snap["accountInfo"]["signed_in"])
        self.assertEqual(snap["rows"][0]["actions"]["redo"], "")
        self.assertNotIn("synthetic-session", json.dumps(snap))
        self.assertTrue(all(callable(getattr(self.api, name)) for name in dir(self.api) if not name.startswith("_")))
        with patch.object(self.engine, "snapshot", return_value=None):
            cached = self.api.snapshot()
        self.assertTrue(cached["engine_busy"])
        self.assertEqual(cached["rows"][0]["name"], "测试主播")

    def test_avatar_refresh_failure_falls_back_to_the_cached_image(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("PIL not installed")

        path = self.root / "cache/avatars/9.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (8, 8), "#2d6763").save(path)
        stale = time.time() - 2 * 86400
        os.utime(path, (stale, stale))
        with patch("desktop.avatars._read", side_effect=OSError("network down")):
            result = self.api.avatar(9)
        self.assertTrue(result["ok"])
        self.assertTrue(result["data_uri"].startswith("data:image/png;base64,"))

    def test_account_avatar_uses_only_the_server_side_public_profile(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("PIL not installed")

        write_json(self.root / "credentials.json", {"SESSDATA": "synthetic-session", "bili_jct": "synthetic-csrf"})
        save_account_profile(self.root, 123, "https://i0.hdslb.com/bfs/face/example.jpg",
                             file_token(self.root / "credentials.json"))
        image = Image.new("RGB", (8, 8), "#2d6763")
        with patch("desktop.avatars.load_avatar", return_value=image) as load:
            result = self.api.account_avatar()
        self.assertTrue(result["ok"])
        self.assertTrue(result["data_uri"].startswith("data:image/png;base64,"))
        load.assert_called_once_with(self.root, 123, "https://i0.hdslb.com/bfs/face/example.jpg")
        self.assertNotIn("synthetic-session", json.dumps(result))

    def test_settings_normalize_legacy_policy_and_apply_despite_autostart_failure(self):
        write_json(self.root / "settings.json", {"danmaku": False, "live_likes": True, "check_minutes": 15})
        with patch("desktop.windows.set_autostart", return_value=False), \
             patch("desktop.windows.is_autostart_enabled", return_value=False):
            result = self.api.save_settings({"autostart": True, "notify_on_live": True})
        self.assertTrue(result["ok"])
        self.assertTrue(result["warning"])
        saved = read_json(self.root / "settings.json")
        self.assertFalse(saved["auto_revive"])
        self.assertFalse(saved["auto_danmaku_intimacy"])
        self.assertTrue(self.engine.config["auto_like"])
        for changes in ({"auto_like": "false"}, {"check_minutes": 1.5}, {"check_minutes": True}):
            self.assertFalse(self.api.save_settings(changes)["ok"])

    def test_duplicate_room_writes_are_rejected_while_pause_remains_responsive(self):
        self.confirmed_room()
        entered, release = threading.Event(), threading.Event()
        self.addCleanup(release.set)
        def slow_redo(*_, **__):
            entered.set()
            release.wait(4)
            return {"success": True}
        self.engine.application.redo.side_effect = slow_redo
        first = self.api.preview_room_tasks(7)["token"]
        second = self.api.preview_room_tasks(7)["token"]
        worker = threading.Thread(
            target=lambda: self.api.redo(7, preview_token=first, options={"like": True})
        )
        worker.start()
        try:
            self.assertTrue(entered.wait(2))
            self.assertFalse(self.api.redo(7, preview_token=second, options={"like": True})["ok"])
            with patch.object(self.engine, "set_paused") as pause:
                self.assertTrue(self.api.set_paused(True)["ok"])
                pause.assert_called_once_with(True)
        finally:
            release.set()
            worker.join(4)
        self.assertFalse(worker.is_alive())
        self.engine.application.redo = Mock(return_value={"success": False, "error": "任务尚未完成"})
        self.assertFalse(self.confirm_redo({"like": True})["ok"])

    def test_sync_import_uses_resolved_members_and_retains_existing(self):
        self.engine.application.medals = Mock(return_value=[
            {"uid": 9, "room": 7, "name": "测试主播", "medal_name": "牌", "level": 8},
            {"uid": 10, "room": 8, "name": "新主播", "medal_name": "新牌", "level": 4},
        ])
        result = self.api.medals()
        self.assertTrue(result["ok"])
        self.assertTrue(next(row for row in result["medals"] if row["uid"] == 9)["watched"])
        self.assertEqual(self.api.import_medals([9, 10])["count"], 1)
        self.assertEqual({row["room"] for row in read_json(self.root / "members.json")}, {7, 8})
        removed = self.api.remove_members([7, 8])
        self.assertTrue(removed["ok"])
        self.assertEqual(removed["count"], 2)
        self.assertEqual(read_json(self.root / "members.json"), [])
        self.assertTrue(self.api.check_now()["ok"])
        self.assertTrue(self.api.snapshot()["checking"])

    def test_cancelled_qr_cannot_save_after_validation_returns(self):
        from bilioshi.qr_login import PollResult
        session = Mock()
        cancel = threading.Event()
        with self.api._qr_lock:
            generation = self.api._qr_generation
            self.api._qr_session, self.api._qr_cancel_event = session, cancel
        with self.api._state:
            self.api._active += 1
        session.poll.return_value = PollResult("confirmed", credentials={"SESSDATA": "test", "bili_jct": "test"})
        entered, release = threading.Event(), threading.Event()
        self.addCleanup(release.set)
        def validate(*_):
            entered.set()
            release.wait(3)
            return True, "测试账号", {"name": "测试账号", "uid": 123, "face": ""}
        self.engine.application.validate_credentials_profile = validate
        with patch("bilioshi.qr_login.POLL_INTERVAL", 0.001), \
             patch("bilioshi.runtime.save_login") as save:
            worker = threading.Thread(target=self.api._qr_poll, args=(generation, session, cancel))
            worker.start()
            try:
                self.assertTrue(entered.wait(2))
                self.api.qr_cancel()
            finally:
                release.set()
                worker.join(4)
            save.assert_not_called()
        self.assertFalse(worker.is_alive())
        self.assertEqual(self.api._active, 0)

    def test_shutdown_waits_for_accepted_io_and_processes_ipc(self):
        host = WebHost(self.engine)
        host._window = Mock()
        send_command(self.root, "show")
        send_command(self.root, "login")
        host._read_commands()
        host._window.show.assert_called()
        self.assertEqual(host._queue.get_nowait(), ("open_login", {}))
        self.assertFalse(list((self.root / "commands").glob("*.json")))
        drained = threading.Event()
        def wait_io():
            drained.wait(3)
        host._api._wait_for_io = wait_io
        self.engine.close = Mock()
        host.quit()
        self.assertFalse(host._closed.wait(0.05))
        self.assertFalse(host._api.save_settings({"auto_like": False})["ok"])
        drained.set()
        self.assertTrue(host._closed.wait(3))
        host._shutdown_thread.join(3)
        self.engine.close.assert_called_once()
        host._window.destroy.assert_called_once()

    def test_diagnostic_bundle_and_client_error_endpoints(self):
        with patch("desktop.webui.api.logging.warning") as warn:
            res = self.api.report_client_error(["TypeError at app.js:12 SESSDATA=secret-1234567890"])
        self.assertEqual(res, {"ok": True, "count": 1})
        logged_text = str(warn.call_args.args)
        self.assertNotIn("secret-1234567890", logged_text)
        self.assertIn("[REDACTED]", logged_text)

        preview = self.api.diagnostic_preview()
        self.assertTrue(preview["ok"])
        self.assertIn("summary_markdown", preview)

        exported = self.api.export_diagnostic({"anonymize": True, "include_state": True})
        self.assertTrue(exported["ok"])
        self.assertTrue(Path(exported["zip_path"]).is_file())

    def test_initial_background_color_follows_windows_theme(self):
        with patch("desktop.webui.window.sys.platform", "linux"):
            self.assertEqual(_initial_background_color(), "#fcfcfb")

        fake_key = Mock()
        fake_key.__enter__ = Mock(return_value=fake_key)
        fake_key.__exit__ = Mock(return_value=False)
        fake_winreg = SimpleNamespace(
            HKEY_CURRENT_USER=object(),
            OpenKey=Mock(return_value=fake_key),
            QueryValueEx=Mock(return_value=(0, 4)),
        )
        with patch("desktop.webui.window.sys.platform", "win32"), \
             patch.dict("sys.modules", {"winreg": fake_winreg}):
            self.assertEqual(_initial_background_color(), "#141716")
            fake_winreg.QueryValueEx.return_value = (1, 4)
            self.assertEqual(_initial_background_color(), "#fcfcfb")

    def test_dark_and_system_theme_assets(self):
        html = (ASSETS / "index.html").read_text(encoding="utf-8")
        css = (ASSETS / "style.css").read_text(encoding="utf-8")
        theme_js = (ASSETS / "js/theme.js").read_text(encoding="utf-8")
        settings_jsx = (ASSETS / "js/settings.jsx").read_text(encoding="utf-8")
        dialogs_jsx = (ASSETS / "js/dialogs.jsx").read_text(encoding="utf-8")
        self.assertIn('<meta name="color-scheme" content="light dark">', html)
        self.assertIn("@media (prefers-color-scheme: dark)", css)
        self.assertIn('html[data-theme="dark"]', css)
        self.assertIn('html[data-theme="system"][data-day-theme="mist"]', css)
        self.assertIn("dialog.modal", css)
        self.assertNotIn("color-scheme: light;", css[css.index(".diag-form"):css.index(".diag-fieldset")])
        self.assertIn("function useModalDialog(", dialogs_jsx)
        self.assertIn("enabled: false", settings_jsx)
        self.assertIn('name="白天默认主题"', settings_jsx)
        for key in ("system", "white", "paper", "mist", "dark"):
            self.assertIn(key, theme_js)
        self.assertIn("bilioshi.dayTheme", theme_js)

    def test_safety_check_syncs_blocked_account_status_and_notifications(self):
        from bilioshi.accounts import AccountStore
        from bilioshi import safety
        from bilioshi.runtime import save_login

        store = AccountStore(self.root)
        created, _ = store.upsert(uid=99, name="风控测试账号", status="blocked")
        acc_root = store.account_root(created["id"])
        initialize(acc_root, [{"room": 7, "uid": 9, "name": "测试主播"}])
        save_login("synthetic-session-99", "synthetic-csrf-99", acc_root / "credentials.json")
        safety.bind_account("synthetic-session-99", 99, root=acc_root)
        safety.hold_account(
            "synthetic-session-99",
            "review",
            "请先完成平台安全验证后恢复",
            code=-352,
            operation={"room": "7", "kind": "danmaku"},
            root=acc_root,
        )

        engine = Engine(acc_root, job=Mock())
        host = SimpleNamespace(
            root=self.root,
            store=store,
            active_id=created["id"],
            view_id=created["id"],
            global_paused=False,
            active_engine=lambda: engine,
        )
        api = Api(host, self.ui)
        with patch.object(engine.application, "validate_credentials_profile", return_value=(True, "风控测试账号", {"uid": 99})), \
             patch("bilioshi.http._once", return_value={"code": 0, "data": {}}):
            result = api.check_safety(True)
        self.assertTrue(result["ok"])
        self.assertTrue(result["passed"])
        self.assertTrue(result["resumed"])
        self.assertEqual(store.get(created["id"])["status"], "ok")

        with patch("desktop.webui.api.webbrowser.open", return_value=True) as open_url:
            link_res = api.open_safety_link("security", None)
        self.assertTrue(link_res["ok"])
        open_url.assert_called_once_with("https://account.bilibili.com/account/home")

        web_host = WebHost(self.engine)
        web_host._notify = Mock(return_value=True)
        web_host.emit = Mock()
        blocked_snap = {
            "active_account_id": created["id"],
            "account": "风控测试账号",
            "safety": {"blocked": True, "kind": "review", "code": -352, "since": 1000, "reason": "触发风控"},
        }
        web_host._notify_safety_events(blocked_snap)
        web_host._notify_safety_events(blocked_snap)
        self.assertEqual(web_host._notify.call_count, 1)
        self.assertEqual(web_host.emit.call_count, 1)
        self.assertEqual(web_host.emit.call_args.args[0], "toast")

        recovered_snap = {"active_account_id": created["id"], "account": "风控测试账号", "safety": {"blocked": False}}
        web_host._notify_safety_events(recovered_snap)
        self.assertEqual(web_host._notify.call_count, 2)
        self.assertEqual(web_host.emit.call_count, 2)

    def test_inactive_account_safety_recovery_and_room_block_clear(self):
        from bilioshi.accounts import AccountStore
        from bilioshi import safety
        from bilioshi.runtime import read_json, save_login

        store = AccountStore(self.root)
        active_acc, _ = store.upsert(uid=101, name="活跃账号", status="ok")
        inactive_acc, _ = store.upsert(uid=202, name="暂停账号", status="blocked")

        active_root = store.account_root(active_acc["id"])
        inactive_root = store.account_root(inactive_acc["id"])
        initialize(active_root, [{"room": 11, "uid": 501, "name": "主播甲"}])
        initialize(inactive_root, [{"room": 22, "uid": 502, "name": "主播乙"}])
        save_login("synthetic-session-active", "synthetic-csrf-active", active_root / "credentials.json")
        save_login("synthetic-session-inactive", "synthetic-csrf-inactive", inactive_root / "credentials.json")
        safety.bind_account("synthetic-session-active", 101, root=active_root)
        safety.bind_account("synthetic-session-inactive", 202, root=inactive_root)
        safety.hold_account(
            "synthetic-session-inactive",
            "review",
            "请先完成平台安全验证后恢复",
            code=-352,
            operation={"room": "22", "kind": "danmaku"},
            root=inactive_root,
        )

        engine = Engine(active_root, job=Mock())
        host = SimpleNamespace(
            root=self.root,
            store=store,
            active_id=active_acc["id"],
            view_id=active_acc["id"],
            global_paused=False,
            active_engine=lambda: engine,
            engine_for=lambda aid: engine if aid == active_acc["id"] else None,
            summaries=lambda: [],
        )
        api = Api(host, self.ui)

        # Inactive blocked account probe + auto-resume without switching away from active_acc.
        with patch("bilioshi.application.AppContext.validate_credentials_profile", return_value=(True, "暂停账号", {"uid": 202})), \
             patch("bilioshi.http._once", return_value={"code": 0, "data": {}}):
            check_res = api.check_safety(True, inactive_acc["id"])
        self.assertTrue(check_res["ok"])
        self.assertTrue(check_res["resumed"])
        self.assertEqual(store.get(inactive_acc["id"])["status"], "ok")
        self.assertFalse(read_json(inactive_root / "status.json", {}).get("safety", {}).get("blocked"))

        # Inactive manual resume_safety also restores AccountStore status.
        store.update(inactive_acc["id"], status="blocked")
        safety.hold_account("synthetic-session-inactive", "review", "再次触发风控", code=-352, root=inactive_root)
        with patch("bilioshi.application.AppContext.validate_credentials_profile", return_value=(True, "暂停账号", {"uid": 202})):
            resume_res = api.resume_safety(inactive_acc["id"])
        self.assertTrue(resume_res["ok"])
        self.assertFalse(resume_res["hold"]["blocked"])
        self.assertEqual(store.get(inactive_acc["id"])["status"], "ok")

        # Room-level block surfaces in snapshot, notifies once per block, and clears via Api.clear_room_block.
        safety.block_room_capability(
            "synthetic-session-active",
            11,
            "danmaku",
            "该直播间发言受限",
            code=403,
            root=active_root,
        )
        engine.room_blocks = engine.application.room_safety_blocks()
        snap = api.snapshot()
        row_11 = next(r for r in snap["rows"] if r["room"] == 11)
        self.assertEqual(len(row_11["room_blocks"]), 1)
        self.assertEqual(row_11["room_blocks"][0]["kind"], "danmaku")

        web_host = WebHost(self.engine)
        web_host._notify = Mock(return_value=True)
        web_host.emit = Mock()
        web_host._notify_room_blocks(snap)
        web_host._notify_room_blocks(snap)
        self.assertEqual(web_host._notify.call_count, 1)
        self.assertEqual(web_host.emit.call_count, 1)
        self.assertEqual(web_host.emit.call_args.args[1]["tone"], "warn")

        cleared = api.clear_room_block(11, "danmaku")
        self.assertTrue(cleared["ok"])
        snap_after = api.snapshot()
        row_11_after = next(r for r in snap_after["rows"] if r["room"] == 11)
        self.assertEqual(row_11_after["room_blocks"], [])

    def test_stale_task_error_deduplicated_retired_and_dismissible(self):
        from bilioshi.runtime import task_day

        uncertain_msg = "操作结果未知，已停止重复发送；请核对服务端进度"
        write_json(
            self.root / "state/7.json",
            {
                "room": 7,
                "task_result": {
                    "day": task_day(),
                    "success": False,
                    "error": uncertain_msg,
                    "like": {
                        "success": False,
                        "error": uncertain_msg,
                        "safety": {"blocked": True, "kind": "uncertain", "reason": uncertain_msg},
                    },
                    "safety": {"blocked": True, "kind": "uncertain", "reason": uncertain_msg},
                },
            },
        )
        # Once the safety hold has cleared, stale uncertain errors must not persist on offline rooms.
        self.engine.safety = {"blocked": False}
        snap = self.api.snapshot()
        self.assertEqual(snap["rows"][0]["task_error"], "")

        # Non-safety duplicate errors are deduplicated and can be dismissed even when the room is offline.
        write_json(
            self.root / "state/7.json",
            {
                "room": 7,
                "task_result": {
                    "day": task_day(),
                    "success": False,
                    "error": "网络请求超时",
                    "danmaku": {"done": False, "error": "网络请求超时"},
                    "like": {"success": False, "error": "点赞未确认"},
                },
            },
        )
        snap = self.api.snapshot()
        self.assertEqual(snap["rows"][0]["task_error"], "网络请求超时；点赞未确认")

        dismissed = self.api.dismiss_task_error(7)
        self.assertTrue(dismissed["ok"])
        self.assertEqual(self.api.snapshot()["rows"][0]["task_error"], "")

        # Successful manual redo records latest task_result and clears prior room task errors.
        self.confirmed_room()
        self.engine.application.redo = Mock(return_value={"success": True, "day": task_day()})
        write_json(
            self.root / "state/7.json",
            {
                "room": 7,
                "task_result": {"day": task_day(), "success": False, "error": "旧失败"},
            },
        )
        res = self.confirm_redo({"like": True})
        self.assertTrue(res["ok"])
        self.assertEqual(self.api.snapshot()["rows"][0]["task_error"], "")

    def test_dismiss_watch_warning_partial_redo_and_operation_expiry(self):
        from bilioshi.runtime import read_json, task_day

        self.confirmed_room()
        proc = Mock()
        proc.poll.return_value = None
        proc.pid = 777
        self.engine.workers[7] = proc
        now = time.time()
        write_json(
            self.root / "state/7.json",
            {
                "room": 7,
                "pid": 777,
                "started": now - 120,
                "last_heartbeat": now - 5,
                "watch_progress": {
                    "day": task_day(),
                    "status": "limited",
                    "checked_at": now - 5,
                    "verified_at": now - 5,
                    "warning_since": now - 60,
                    "warning": "储蓄亲密度已达上限，看播可能无法继续获得亲密度，请在 B 站核对。",
                    "progress": {"current": 4, "limit": 10},
                    "tasks": [],
                },
            },
        )
        self.assertIn("储蓄亲密度已达上限", self.api.snapshot()["rows"][0]["watch_warning"])
        dismissed = self.api.dismiss_watch_warning(7)
        self.assertTrue(dismissed["ok"])
        self.assertEqual(self.api.snapshot()["rows"][0]["watch_warning"], "")

        # A brand-new episode warning still notifies after dismissing the earlier episode.
        write_json(
            self.root / "state/7.json",
            {
                **read_json(self.root / "state/7.json"),
                "watch_progress": {
                    "day": task_day(),
                    "status": "stalled",
                    "checked_at": now,
                    "verified_at": now,
                    "warning_since": now + 10,
                    "warning": "看播进度长时间未增长",
                    "progress": {"current": 4, "limit": 10},
                    "tasks": [],
                },
            },
        )
        self.assertEqual(self.api.snapshot()["rows"][0]["watch_warning"], "看播进度长时间未增长")

        # Partial redo still triggers check_now so completed sub-tasks refresh immediately.
        self.engine.check_now = Mock()
        self.engine.application.redo = Mock(return_value={
            "success": False,
            "day": task_day(),
            "like": {"ok": True},
            "danmaku": {"done": False, "error": "发言过于频繁"},
        })
        partial = self.confirm_redo({"danmaku": True})
        self.assertFalse(partial["ok"])
        self.engine.check_now.assert_called_once()

        # Settled room operation messages expire cleanly instead of lingering forever.
        self.api._room_operations[7]["finished"] = time.time() - 30
        self.assertEqual(self.api.snapshot()["rows"][0]["operation"], {})

    def test_autostart_cached_clear_room_block_safe_and_hidden_window_skips_eval(self):
        from bilioshi.accounts import AccountStore

        # Invalid room ID returns a clean error instead of raising ValueError.
        bad = self.api.clear_room_block("not-a-room")
        self.assertFalse(bad["ok"])

        # Repeated settings/view snapshots cache autostart checks instead of shelling out.
        store = AccountStore(self.root)
        a1, _ = store.upsert(1, "主号")
        a2, _ = store.upsert(2, "副号")
        store.ensure_root(a1["id"], 1)
        store.ensure_root(a2["id"], 2)
        initialize(store.account_root(a1["id"]), [])
        initialize(store.account_root(a2["id"]), [])
        host = SimpleNamespace(
            root=self.root,
            store=store,
            active_id=a1["id"],
            view_id=a2["id"],
            global_paused=False,
            active_engine=lambda: self.engine,
            engine_for=lambda aid: self.engine if aid == a1["id"] else None,
            summaries=lambda: [],
            account_summary=lambda aid: {"id": aid, "name": "副号", "signed_in": False, "state": "needs_login"},
        )
        api = Api(host, self.ui)
        with patch("desktop.windows.is_autostart_enabled", return_value=True) as probe_autostart:
            api.snapshot()
            api.snapshot()
            self.assertEqual(probe_autostart.call_count, 1)

        # Hidden window skips WebView2 evaluate_js while still observing tray/notifications.
        web_host = WebHost(self.engine)
        web_host._window = Mock()
        web_host._window_hidden = True
        web_host._eval = Mock(return_value=True)
        web_host._observe_snapshot = Mock()
        snap = self.api.snapshot()
        self.assertFalse(web_host._push_snapshot(snap, now=10.0))
        web_host._eval.assert_not_called()
        web_host._observe_snapshot.assert_called_once()
        # Showing the window resets the digest and requests an immediate push.
        web_host.show()
        self.assertFalse(web_host._window_hidden)
        self.assertTrue(web_host._snapshot_requested.is_set())

    def test_window_geometry_clamps_for_low_res_and_negative_monitors(self):
        from desktop.windows import clamp_rect_to_work_area, compute_window_geometry, scaled_border_px

        # 1280x720 physical @ 150% DPI -> ~853x480 logical work area
        w, h, min_w, min_h = compute_window_geometry((0, 0, 1280, 680), dpi=144, margin=24)
        self.assertLessEqual(w, int(1280 / 1.5) - 24)
        self.assertLessEqual(h, int(680 / 1.5) - 24)
        self.assertLessEqual(min_w, w)
        self.assertLessEqual(min_h, h)

        # Secondary monitor placed to the left (negative coordinates) must keep window on that monitor.
        clamped = clamp_rect_to_work_area((-2600, -100, -600, 1500), (-1920, 0, 0, 1040))
        self.assertEqual(clamped, (-1920, 0, 0, 1040))
        self.assertEqual(scaled_border_px(96), 6)
        self.assertGreater(scaled_border_px(192), 6)

    @unittest.skipUnless(sys.platform == "win32", "Windows-only ctypes check")
    def test_ensure_on_screen_does_not_pollute_global_windll(self):
        import ctypes
        from desktop.windows import enable_per_monitor_dpi, monitor_work_area_for_point

        orig_set_pos = ctypes.windll.user32.SetWindowPos.argtypes
        orig_get_rect = ctypes.windll.user32.GetWindowRect.argtypes
        orig_is_zoomed = ctypes.windll.user32.IsZoomed.argtypes
        enable_per_monitor_dpi()
        monitor_work_area_for_point()
        web_host = WebHost(self.engine)
        web_host._window = object()
        web_host._ensure_on_screen(hwnd=1)
        # pywebview passes None for cx/cy in windll.user32.SetWindowPos; setting
        # integer argtypes on the shared windll singleton breaks window dragging.
        self.assertEqual(ctypes.windll.user32.SetWindowPos.argtypes, orig_set_pos)
        self.assertEqual(ctypes.windll.user32.GetWindowRect.argtypes, orig_get_rect)
        self.assertEqual(ctypes.windll.user32.IsZoomed.argtypes, orig_is_zoomed)

    def test_caption_hit_test_excludes_dynamic_chrome_actions(self):
        from types import SimpleNamespace

        web_host = WebHost(self.engine)
        web_host._current_dpi = 96
        rect = SimpleNamespace(left=100, top=100, right=1100, bottom=800)
        make_lp = lambda x, y: ((y & 0xFFFF) << 16) | (x & 0xFFFF)

        # Middle of empty title bar drags.
        self.assertEqual(web_host._hit_test_caption(make_lp(500, 120), rect), 2)
        # Dynamic right exclusion (e.g. 200px chrome-actions beside 142px window controls).
        self.assertTrue(web_host.set_caption_exclude(200))
        self.assertIsNone(web_host._hit_test_caption(make_lp(1100 - 200, 120), rect))
        self.assertEqual(web_host._hit_test_caption(make_lp(1100 - 360, 120), rect), 2)
        # At 192 DPI (2x), the exclusion scales cleanly with DPI.
        web_host._current_dpi = 192
        self.assertIsNone(web_host._hit_test_caption(make_lp(1100 - 600, 120), rect))

    def test_wait_for_io_times_out_and_qr_poll_clears_expired_session(self):
        with self.api._state:
            self.api._active = 1
        try:
            self.assertFalse(self.api._wait_for_io(timeout=0.02))
        finally:
            with self.api._state:
                self.api._active = 0

        fake_session = Mock()
        fake_session.poll.return_value = SimpleNamespace(state="expired")
        cancel = threading.Event()
        with self.api._qr._lock:
            self.api._qr._generation = 1
            self.api._qr._session = fake_session
            self.api._qr._cancel_event = cancel
        with self.api._state:
            self.api._active += 1
        self.api._qr.poll(1, fake_session, cancel)
        self.assertIsNone(self.api._qr_session)


if __name__ == "__main__":
    unittest.main()
