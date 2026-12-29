"""Contracts for read-only mobile snapshot projection, sealed sync credentials, and Worker push."""

import base64
import json
from pathlib import Path
import tempfile
import time
import unittest
import urllib.error
from unittest.mock import Mock, patch

from bilioshi.accounts import AccountStore
from bilioshi.growth import record_samples
from bilioshi.redaction import redact
from bilioshi.runtime import save_login, task_day, write_json
from bilioshi.secret_store import FORMAT
from desktop.host import AccountHost
from desktop.mobile_sync import (
    KEEPALIVE_INTERVAL,
    MobileSnapshotSyncer,
    build_readonly_snapshot,
    load_mobile_sync_public_settings,
    normalize_endpoint,
    push_snapshot,
    save_mobile_sync_settings,
)
from desktop.webui.api import Api


def _fake_seal(value):
    if not value:
        return {}
    return {
        "format": FORMAT,
        "version": 1,
        "backend": "offline-test",
        "payload": base64.b64encode(json.dumps(value).encode()).decode(),
    }


def _fake_unseal(value):
    return json.loads(base64.b64decode(value["payload"]))


class _FakeEngine:
    def __init__(self, root, *, job=None, account_id=""):
        self.root = Path(root)
        self.account_id = account_id
        self.job = job
        self.suspended = False
        self.paused = False
        self.last_tick = time.time()
        self.last_status_publish = time.time()
        self._started = True

    def start(self):
        self._started = True

    def activate(self):
        self.suspended = False

    def suspend(self, reason="suspended"):
        self.suspended = True

    def close(self):
        pass

    def snapshot(self, blocking=True):
        return {
            "account": "测试昵称",
            "account_confirmed": True,
            "account_checked_at": time.time(),
            "paused": self.paused,
            "safety": {"blocked": False},
            "profile": {"level": 5, "current_exp": 1200, "next_exp": 10800, "coins": 42},
            "daily": {
                "day": task_day(),
                "ok": True,
                "ledger": {"login": True, "watch": True, "share": False, "coins_count": 2, "coins_exp": 20},
            },
            "rows": [{
                "room": 777,
                "uid": 888,
                "name": "主播甲",
                "live_status": 1,
                "phase": "挂机中",
                "active": True,
                "heartbeat_healthy": True,
                "medal_name": "小牌子",
                "medal_level": 12,
                "is_lighted": 1,
                "intimacy_gain": 35,
                "tasks_stale": False,
                "status_stale": False,
                "tasks": [{"title": "弹幕互动", "sub_title": "5 / 5", "is_done": True}],
                "SESSDATA": "secret-leak-inside-row",
            }],
            "updated": time.time(),
            "stale": False,
        }


class _FakeUi:
    def __init__(self):
        self.pushes = 0

    def push_now(self):
        self.pushes += 1

    def apply_settings(self):
        pass

    def emit(self, name, payload):
        pass

    def renderer_ready(self):
        return True


class MobileSyncTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        patch("bilioshi.runtime.seal", side_effect=_fake_seal).start()
        patch("bilioshi.runtime.unseal", side_effect=_fake_unseal).start()
        patch("desktop.mobile_sync.seal", side_effect=_fake_seal).start()
        patch("desktop.mobile_sync.unseal", side_effect=_fake_unseal).start()
        self.addCleanup(patch.stopall)

    def test_settings_seal_token_register_redaction_and_validate_https_endpoint(self):
        with self.assertRaises(ValueError):
            normalize_endpoint("http://insecure.workers.dev")
        self.assertEqual(
            normalize_endpoint("https://demo.workers.dev/"),
            "https://demo.workers.dev/api/snapshot",
        )

        token = "synthetic-mobile-write-token-123456"
        saved = save_mobile_sync_settings(
            self.root,
            {"enabled": True, "endpoint": "https://demo.workers.dev", "interval_seconds": 180, "anonymous": True},
            write_token=token,
        )
        self.assertTrue(saved["has_token"])
        self.assertEqual(saved["endpoint"], "https://demo.workers.dev/api/snapshot")
        raw_cred = (self.root / "state" / "mobile-sync.credentials.json").read_text(encoding="utf-8")
        self.assertNotIn(token, raw_cred)
        self.assertNotIn(token, redact(f"Authorization: Bearer {token}"))

        cleared = save_mobile_sync_settings(
            self.root,
            {"enabled": True, "endpoint": "https://demo.workers.dev", "interval_seconds": 180, "anonymous": False},
            clear_token=True,
        )
        self.assertFalse(cleared["enabled"])
        self.assertFalse(cleared["has_token"])
        self.assertFalse(load_mobile_sync_public_settings(self.root)["has_token"])

    def test_snapshot_projection_strips_secrets_includes_growth_and_supports_anonymous_mode(self):
        store = AccountStore(self.root)
        row, _ = store.upsert(888, "测试昵称")
        acc_root = store.ensure_root(row["id"], 888)
        save_login("synthetic-sessdata-secret", "synthetic-csrf-secret", store.credential_path(row["id"]))
        write_json(acc_root / "members.json", [{"room": 777, "uid": 888, "name": "主播甲"}])
        now = time.time()
        record_samples(
            acc_root,
            row["id"],
            [{"room": 777, "uid": 888, "name": "主播甲"}],
            {888: {"today_intimacy": 35, "medal_name": "小牌子", "level": 12, "is_lighted": 1}},
            observed_at=now,
        )
        host = AccountHost(self.root, store, engine_factory=_FakeEngine, job_factory=lambda: object())
        host.start()
        self.addCleanup(host.close)

        snap = build_readonly_snapshot(host, anonymous=False, now=now)
        serialized = json.dumps(snap, ensure_ascii=False)
        self.assertNotIn("synthetic-sessdata-secret", serialized)
        self.assertNotIn("secret-leak-inside-row", serialized)
        self.assertEqual(snap["schema"], 1)
        acct = snap["accounts"][0]
        self.assertEqual(acct["profile"]["coins"], 42)
        self.assertTrue(acct["daily"]["login"])
        self.assertEqual(acct["daily"]["coins_count"], 2)
        self.assertEqual(acct["rooms"][0]["medal_name"], "小牌子")
        self.assertTrue(acct["growth_7d"]["available"])
        self.assertEqual(acct["growth_7d"]["totals"][-1]["total"], 35)
        self.assertIsNone(acct["growth_7d"]["totals"][0]["total"])

        anon = build_readonly_snapshot(host, anonymous=True, now=now)
        anon_acct = anon["accounts"][0]
        self.assertEqual(anon_acct["name"], "账号 1")
        self.assertIsNone(anon_acct["uid"])
        self.assertEqual(anon_acct["rooms"][0]["name"], "主播 1")
        self.assertEqual(anon_acct["rooms"][0]["medal_name"], "")

        write_json(acc_root / "status.json", host.engine_for(row["id"]).snapshot())
        host.set_account_running(row["id"], False)
        stopped = build_readonly_snapshot(host, now=now)["accounts"][0]
        self.assertEqual(stopped["live_room_count"], 0)
        self.assertIsNone(stopped["today_gain"])
        self.assertTrue(stopped["rooms"][0]["inactive"])
        self.assertFalse(stopped["rooms"][0]["heartbeat_healthy"])
        self.assertEqual(stopped["rooms"][0]["tasks"], [])

    def test_syncer_deduplicates_unchanged_snapshots_and_masks_auth_errors(self):
        token = "synthetic-mobile-write-token-abcdef"
        save_mobile_sync_settings(
            self.root,
            {"enabled": True, "endpoint": "https://demo.workers.dev", "interval_seconds": 120, "anonymous": False},
            write_token=token,
        )
        target = _FakeEngine(self.root)
        clock_now = [1000.0]
        sent = []

        def fake_sender(endpoint, tok, snap):
            sent.append((endpoint, tok, snap))
            return {"ok": True, "received_at": clock_now[0]}

        syncer = MobileSnapshotSyncer(self.root, target, sender=fake_sender, clock=lambda: clock_now[0])
        first = syncer.sync_now(force=False)
        self.assertTrue(first["ok"])
        self.assertEqual(len(sent), 1)

        clock_now[0] += 120.0
        unchanged = syncer.sync_now(force=False)
        self.assertTrue(unchanged.get("skipped"))
        self.assertEqual(len(sent), 1)

        clock_now[0] += KEEPALIVE_INTERVAL + 5.0
        keepalive = syncer.sync_now(force=False)
        self.assertTrue(keepalive["ok"])
        self.assertEqual(len(sent), 2)

        def fail_401(url, timeout=12):
            raise urllib.error.HTTPError(url, 401, "Unauthorized", {}, None)

        res = push_snapshot("https://demo.workers.dev/api/snapshot", token, {"schema": 1, "accounts": []}, opener=Mock(open=fail_401))
        self.assertFalse(res["ok"])
        self.assertTrue(res["auth_error"])
        self.assertNotIn(token, res["error"])

    def test_webui_api_exposes_mobile_sync_without_leaking_write_token(self):
        store = AccountStore(self.root)
        host = AccountHost(self.root, store, engine_factory=_FakeEngine, job_factory=lambda: object())
        ui = _FakeUi()
        sent = []
        syncer = MobileSnapshotSyncer(
            self.root,
            host,
            on_change=ui.push_now,
            sender=lambda ep, tok, snap: sent.append(ep) or {"ok": True},
        )
        api = Api(host, ui, mobile_sync=syncer)
        token = "synthetic-mobile-write-token-xyz123"

        save_res = api.save_mobile_sync({
            "enabled": True,
            "endpoint": "https://demo.workers.dev",
            "interval_seconds": 300,
            "anonymous": False,
            "write_token": token,
        })
        self.assertTrue(save_res["ok"])
        self.assertNotIn(token, json.dumps(save_res, ensure_ascii=False))

        sync_res = api.sync_mobile_now()
        self.assertTrue(sync_res["ok"])
        self.assertEqual(sent, ["https://demo.workers.dev/api/snapshot"])

        snap = api.snapshot()
        self.assertTrue(snap["mobile_sync"]["enabled"])
        self.assertTrue(snap["mobile_sync"]["has_token"])
        self.assertNotIn(token, json.dumps(snap, ensure_ascii=False))

    def test_syncer_persists_last_hash_across_restarts(self):
        token = "synthetic-mobile-write-token-persist"
        save_mobile_sync_settings(
            self.root,
            {"enabled": True, "endpoint": "https://demo.workers.dev", "interval_seconds": 120, "anonymous": False},
            write_token=token,
        )
        target = _FakeEngine(self.root)
        clock_now = [2000.0]
        sent = []
        sender = lambda ep, tok, snap: sent.append(ep) or {"ok": True, "received_at": clock_now[0]}

        first_syncer = MobileSnapshotSyncer(self.root, target, sender=sender, clock=lambda: clock_now[0])
        self.assertTrue(first_syncer.sync_now(force=False)["ok"])
        self.assertEqual(len(sent), 1)

        clock_now[0] += 180.0
        restarted_syncer = MobileSnapshotSyncer(self.root, target, sender=sender, clock=lambda: clock_now[0])
        skipped = restarted_syncer.sync_now(force=False)
        self.assertTrue(skipped.get("skipped"))
        self.assertEqual(len(sent), 1)

    def test_token_rotation_is_atomic_on_validation_and_seal_failures(self):
        old_token = "synthetic-old-mobile-token-123456"
        new_token = "synthetic-new-mobile-token-654321"
        save_mobile_sync_settings(
            self.root,
            {"enabled": True, "endpoint": "https://demo.workers.dev", "interval_seconds": 180, "anonymous": False},
            write_token=old_token,
        )
        cred_path = self.root / "state" / "mobile-sync.credentials.json"
        original_cred = cred_path.read_text(encoding="utf-8")

        with patch("desktop.mobile_sync.discard") as discard_mock:
            with self.assertRaises(ValueError):
                save_mobile_sync_settings(
                    self.root,
                    {"enabled": True, "endpoint": "", "interval_seconds": 180, "anonymous": False},
                    write_token=new_token,
                )
            discard_mock.assert_not_called()
            self.assertEqual(cred_path.read_text(encoding="utf-8"), original_cred)

            with patch("desktop.mobile_sync.seal", side_effect=RuntimeError("keyring down")):
                with self.assertRaises(RuntimeError):
                    save_mobile_sync_settings(
                        self.root,
                        {"enabled": True, "endpoint": "https://demo.workers.dev", "interval_seconds": 180, "anonymous": False},
                        write_token=new_token,
                    )
            discard_mock.assert_not_called()
            self.assertEqual(cred_path.read_text(encoding="utf-8"), original_cred)
