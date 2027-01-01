"""Delayed settlement and failed reads must not be confused with reward success."""

import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from bilioshi.runtime import task_day
from bilioshi.services.credit_clock import CreditClock
from bilioshi.services.watch_progress import ProgressTracker, WatchProgressMonitor, parse_watch_task
from bilioshi.services.watch import HeartbeatChain, _watch_duration, _watch_until_offline
from desktop.engine import Engine
from desktop.storage import initialize, read_json, write_json
from desktop.worker import RoomStateRecorder
from desktop.view import TrayUI


def club(current=0, limit=10, **extra):
    return {"task_info": [{"jump_type": "watchLive", "title": "观看直播满15分钟",
                           "sub_title": f"每日上限 {current}/{limit}", "is_done": current >= limit}], **extra}


class WatchProgressTests(unittest.TestCase):
    def test_stall_requires_elapsed_time_and_accepted_heartbeats(self):
        tracker = ProgressTracker()
        tracker.observe(club(), "day", 0, 0)
        self.assertEqual(tracker.observe(club(), "day", 1799, 1800)["status"], "tracking")
        self.assertEqual(tracker.observe(club(), "day", 3600, 60)["status"], "tracking")
        self.assertEqual(tracker.observe(club(), "day", 3600, 1800)["status"], "stalled")

    def test_delayed_credit_clears_alarm_and_restarts_observation(self):
        tracker = ProgressTracker()
        tracker.observe(club(), "day", 0, 0)
        self.assertTrue(tracker.observe(club(), "day", 1800, 1800)["warning"])
        self.assertFalse(tracker.observe(club(1), "day", 1900, 1900)["warning"])
        self.assertEqual(tracker.observe(club(1), "day", 3600, 3600)["status"], "tracking")
        self.assertEqual(tracker.observe(club(1), "day", 3700, 3700)["status"], "stalled")

    def test_completed_and_capped_tasks_are_not_stalled(self):
        tracker = ProgressTracker()
        tracker.observe(club(), "day", 0, 0)
        self.assertEqual(tracker.observe(club(10), "day", 3600, 3600)["status"], "complete")
        self.assertEqual(tracker.observe(club(reach_free_intimacy_limit=True), "day", 3700, 3700)["status"], "limited")
        self.assertEqual(tracker.observe(club(), "day", 3800, 3800)["status"], "tracking")

    def test_cross_day_rollbacks_and_target_changes_reset_baseline(self):
        tracker = ProgressTracker()
        tracker.observe(club(2), "yesterday", 0, 0)
        self.assertEqual(tracker.observe(club(), "today", 3600, 3600)["status"], "tracking")
        tracker.observe(club(2), "today", 3700, 3700)
        self.assertEqual(tracker.observe(club(1), "today", 6000, 6000)["status"], "tracking")
        self.assertEqual(tracker.observe(club(1, 20), "today", 9000, 9000)["status"], "tracking")

    def test_failed_reads_are_unavailable_not_zero_progress(self):
        tracker = ProgressTracker()
        tracker.observe(club(4), "day", 0, 0)
        self.assertFalse(tracker.observe({}, "day", 600, 600)["warning"])
        result = tracker.observe({}, "day", 1800, 1800)
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["progress"]["current"], 4)
        self.assertIn("无法核验", result["warning"])
        self.assertIsNone(parse_watch_task(club(11)))
        self.assertTrue(parse_watch_task({"task_info": [{"jump_type": "watchLive", "is_done": True}]})["done"])

    def test_alert_once_per_stall_and_again_after_real_recovery(self):
        gateway = Mock()
        gateway.get_fans_club_task_info.return_value = club()
        gateway.task_day.return_value = "day"
        clock = [0]
        monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", gateway)
        with patch("bilioshi.services.watch_progress.time.monotonic", side_effect=lambda: clock[0]):
            monitor.check()
            for stamp in (1800, 2400):
                clock[0] = monitor.accepted_seconds = stamp
                monitor.check()
            self.assertEqual(gateway._notify.call_count, 1)
            gateway.get_fans_club_task_info.return_value = {}
            clock[0] = 2500
            monitor.check(force=True)
            gateway.get_fans_club_task_info.return_value = club()
            clock[0] = 2600
            monitor.check(force=True)
            self.assertEqual(gateway._notify.call_count, 1)
            gateway.get_fans_club_task_info.return_value = club(1)
            clock[0] = monitor.accepted_seconds = 2700
            monitor.check(force=True)
            clock[0] = monitor.accepted_seconds = 4500
            monitor.check()
        self.assertEqual(gateway._notify.call_count, 2)
        self.assertTrue(any(e.args[0]["type"] == "watch_progress_recovered" for e in gateway._log.call_args_list))

    def test_watch_checks_run_with_all_reaction_switches_disabled(self):
        clock = [0]
        gateway = Mock(DANMAKU_RECHECK_INTERVAL=600)
        gateway.task_day.return_value = "day"
        gateway.get_fans_club_task_info.return_value = club()
        gateway._get_single_room_status.return_value = {"live_status": 1}
        chain = SimpleNamespace(last_response_at=0, heartbeat_interval=60, restart=Mock(return_value=True))
        def beat():
            clock[0] += 60
            chain.last_response_at = clock[0]
            return {"ok": True}
        chain.beat = beat
        monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", gateway)
        task = Mock()
        with patch("bilioshi.services.watch.time.monotonic", side_effect=lambda: clock[0]):
            monitor.check(force=True)
            result = _watch_duration(chain, task, "test", 1, "", 60, 32, False, False,
                                     "fake", "fake", gateway, progress_monitor=monitor)
        task.check.assert_not_called()
        self.assertEqual(result["watch_progress"]["status"], "stalled")
        self.assertEqual(gateway._notify.call_count, 1)
        self.assertGreaterEqual(gateway.get_fans_club_task_info.call_count, 4)
        chain.restart.assert_called_once()

    def test_completed_room_does_not_poll_again_until_next_day(self):
        gateway = Mock()
        gateway.task_day.return_value = "day"
        gateway.get_fans_club_task_info.return_value = club(10)
        monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", gateway)
        with patch("bilioshi.services.watch_progress.time.monotonic", return_value=0):
            monitor.check()
        with patch("bilioshi.services.watch_progress.time.monotonic", return_value=3600):
            monitor.check()
            gateway.get_fans_club_task_info.assert_called_once()
            gateway.task_day.return_value = "next-day"
            gateway.get_fans_club_task_info.return_value = club()
            monitor.check()
        self.assertEqual(gateway.get_fans_club_task_info.call_count, 2)
        self.assertFalse(monitor.result["warning"])

    def test_malformed_task_payload_is_unavailable_without_crashing_watch(self):
        for tasks in (None, {}, "invalid", [{"jump_type": "watchLive", "sub_title": 123}]):
            with self.subTest(tasks=tasks):
                self.assertIsNone(parse_watch_task({"task_info": tasks}))
        info = club()
        info["task_info"][0]["title"] = 123
        self.assertEqual(parse_watch_task(info)["threshold"], 1800)

    def test_cli_reports_pending_rewards_despite_successful_connection(self):
        from bilioshi import heartbeat
        result = heartbeat.format_output(
            [{"name": "test", "success": True, "minutes": 30, "beats_ok": 30, "beats_total": 30,
              "x25kn": True, "watch_progress": {"status": "stalled", "progress": {"current": 0, "limit": 10},
                                                 "warning": "奖励尚未确认"}}], [], {}, [])
        self.assertIn("看播任务：0/10（未完成）", result)
        self.assertIn("奖励尚未确认", result)


class AccountRotationTests(unittest.TestCase):
    """One account settles one room per turn; a queued room is not a failure."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.now = 1000.0
        self.clock = CreditClock(Path(folder.name), "uid-1", clock=lambda: self.now)

    def test_only_a_progress_increase_counts_as_a_credit(self):
        first = self.clock.observe(1, "day", 4)
        self.assertIsNone(first["seconds_since_credit"])
        self.assertEqual(first["pass_overs"], 0)
        self.now += 60
        self.assertEqual(self.clock.observe(1, "day", 4)["credits"], 0)
        self.now += 60
        credited = self.clock.observe(1, "day", 5)
        self.assertEqual((credited["credits"], credited["pass_overs"]), (1, 0))
        self.assertEqual(credited["seconds_since_credit"], 0)
        self.now += 120
        self.assertEqual(self.clock.observe(2, "day", 0)["pass_overs"], 0)

    def test_turns_credited_elsewhere_become_pass_overs(self):
        self.clock.observe(1, "day", 0)
        self.clock.observe(2, "day", 0)
        self.now += 600
        self.clock.observe(2, "day", 1)
        self.now += 600
        self.clock.observe(3, "day", 0)
        self.now += 600
        self.clock.observe(3, "day", 1)
        self.now += 600
        quiet = self.clock.observe(1, "day", 0)
        self.assertEqual(quiet["credits"], 2)
        self.assertEqual(quiet["pass_overs"], 2)
        self.assertEqual(quiet["last_credit_room"], 3)

    def test_cross_day_and_rollback_rebase_without_counting(self):
        self.clock.observe(1, "day", 7)
        self.now += 600
        self.assertEqual(self.clock.observe(1, "day", 3)["credits"], 0)
        self.now += 600
        rollback = self.clock.observe(1, "day", 1)
        self.assertEqual((rollback["credits"], rollback["pass_overs"]), (0, 0))
        self.now += 600
        self.assertEqual(self.clock.observe(1, "next-day", 2)["credits"], 0)

    def test_account_view_defers_stall_and_suppresses_reconnect_while_rotating(self):
        tracker = ProgressTracker()
        tracker.observe(club(), "day", 0, 0, {"seconds_since_credit": 0, "pass_overs": 0})
        rotating = tracker.observe(club(), "day", 1800, 1800,
                                   {"seconds_since_credit": 300, "pass_overs": 1})
        self.assertEqual(rotating["status"], "tracking")
        self.assertFalse(rotating["warning"])
        # The account clock advances while the computer sleeps, without any beats.
        sleeping = tracker.observe(club(), "day", 3700, 60, {"seconds_since_credit": 3700})
        self.assertFalse(sleeping["warning"])
        quiet = tracker.observe(club(), "day", 3700, 3700,
                                {"seconds_since_credit": 3700, "pass_overs": 4})
        self.assertEqual(quiet["status"], "stalled")
        self.assertIn("奖励仍待确认", quiet["warning"])
        gateway = Mock()
        gateway.task_day.return_value = "day"
        gateway.get_fans_club_task_info.return_value = club()
        gateway._get_single_room_status.return_value = {"live_status": 1}
        monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", gateway)
        monitor.result = {"status": "stalled", "progress": {"current": 0, "limit": 10},
                          "account": {"seconds_since_credit": 300, "pass_overs": 1}}
        chain = Mock(heartbeat_interval=60)
        chain.restart.return_value = True
        # The forced read keeps the same stalled result; only the account view changes.
        monitor.check = Mock()
        monitor.maybe_recover(chain)
        chain.restart.assert_not_called()
        monitor.result["account"]["pass_overs"] = 2
        monitor.maybe_recover(chain)
        chain.restart.assert_called_once()
        self.assertEqual(monitor.result["recovery"]["status"], "reconnected")

    def test_desktop_only_mentions_other_rooms_when_they_progressed_during_this_wait(self):
        from desktop.snapshot import watch_observation
        gateway = Mock()
        day = task_day()
        gateway.task_day.return_value = day
        gateway.get_fans_club_task_info.return_value = club(3)
        self.clock.observe(1, day, 2)
        self.clock.observe(2, day, 0)
        monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", gateway, self.clock)

        def observe():
            monitor.check(force=True)
            return watch_observation({"watch_progress": monitor.result}, {}, True, True, time.time())

        with patch("bilioshi.services.watch_progress.time.monotonic", side_effect=lambda: self.now):
            observe()
            self.now += 1900
            self.assertFalse(observe()[2])  # This room's own progress.
            self.clock.observe(2, day, 1)
            self.now += 60
            _, warning, note, _, _ = observe()
            self.assertFalse(warning)
            self.assertIn("其他直播间有进展", note)
            _, _, note, _, _ = watch_observation(
                {"watch_progress": monitor.result}, {}, True, True, time.time() + 5000)
            self.assertFalse(note)


class RewardRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.clock = 0
        self.addCleanup(patch.stopall)
        patch("bilioshi.services.watch_progress.time.monotonic", side_effect=lambda: self.clock).start()
        self.hold = patch("bilioshi.services.watch_progress.safety.status", return_value={"blocked": False}).start()
        self.gateway = Mock(HEARTBEAT_INTERVAL=60, DANMAKU_RECHECK_INTERVAL=600)
        self.gateway.task_day.return_value = "day"
        self.gateway.get_fans_club_task_info.return_value = club()
        self.gateway._get_single_room_status.return_value = {"live_status": 1}
        self.monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", self.gateway)
        self.chain = Mock(heartbeat_interval=60)
        self.chain.restart.return_value = True
        self.monitor.check(force=True)

    def observe(self, stamp, current=0, **extra):
        self.clock = self.monitor.accepted_seconds = stamp
        self.gateway.get_fans_club_task_info.return_value = club(current, **extra)
        self.monitor.check(force=True)

    def test_one_restart_and_warning_after_another_30_minutes_without_credit(self):
        self.observe(1799)
        self.monitor.maybe_recover(self.chain)
        self.chain.restart.assert_not_called()
        self.observe(1800)
        self.monitor.maybe_recover(self.chain)
        self.assertEqual(self.monitor.result["recovery"]["status"], "reconnected")
        self.assertIn("自动重建", self.monitor.result["warning"])
        for stamp in (2400, 3599, 3600, 4200):
            self.observe(stamp)
            self.monitor.maybe_recover(self.chain)
        self.chain.restart.assert_called_once()
        self.assertEqual(self.monitor.result["recovery"]["status"], "pending_rewards")
        self.assertIn("不继续重连", self.monitor.result["warning"])
        self.assertEqual(self.gateway._notify.call_count, 2)

    def test_force_read_finds_delayed_credit_so_restart_is_cancelled(self):
        self.observe(1800)
        self.gateway.get_fans_club_task_info.return_value = club(1)
        self.monitor.maybe_recover(self.chain)
        self.chain.restart.assert_not_called()
        self.assertEqual(self.monitor.result["status"], "tracking")

    def test_no_recovery_for_completed_capped_unavailable_offline_or_blocked(self):
        for payload in (club(10), club(reach_free_intimacy_limit=True), {}):
            self.monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", self.gateway)
            self.clock = 0
            self.gateway.get_fans_club_task_info.return_value = club()
            self.monitor.check(force=True)
            self.observe(1800)
            self.gateway.get_fans_club_task_info.return_value = payload
            self.monitor.maybe_recover(self.chain)
        self.monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", self.gateway)
        self.clock = 0
        self.gateway.get_fans_club_task_info.return_value = club()
        self.monitor.check(force=True)
        for live in ({"live_status": 0}, None):
            self.observe(self.clock + 1800)
            self.gateway._get_single_room_status.return_value = live
            self.monitor.maybe_recover(self.chain)
        self.observe(self.clock + 1800)
        self.hold.return_value = {"blocked": True}
        self.monitor.maybe_recover(self.chain)
        self.chain.restart.assert_not_called()

    def test_protection_triggered_by_confirmation_prevents_restart(self):
        self.observe(1800)
        self.hold.side_effect = [{"blocked": False}, {"blocked": True}]
        self.monitor.maybe_recover(self.chain)
        self.chain.restart.assert_not_called()

    def test_failed_restart_consumes_episode_and_does_not_crash(self):
        for outcome in (False, RuntimeError("fake failure")):
            with self.subTest(outcome=outcome):
                self.monitor = WatchProgressMonitor(1, 2, "test", "fake", "fake", self.gateway)
                self.clock = 0
                self.monitor.check(force=True)
                self.observe(1800)
                self.chain.restart.reset_mock()
                self.chain.restart.side_effect = [outcome]
                self.monitor.maybe_recover(self.chain)
                self.observe(2400)
                self.monitor.maybe_recover(self.chain)
                self.chain.restart.assert_called_once()
                self.assertEqual(self.monitor.result["recovery"]["status"], "failed")

    def test_real_credit_clears_warning_and_session_budget_limits_new_stalls(self):
        self.observe(1800)
        self.monitor.maybe_recover(self.chain)
        self.observe(2400, 1)
        self.assertFalse(self.monitor.result["warning"])
        self.observe(4200, 1)
        self.monitor.maybe_recover(self.chain)
        self.observe(4800, 2)
        self.observe(6600, 2)
        self.monitor.maybe_recover(self.chain)
        self.assertEqual(self.chain.restart.call_count, 2)
        self.assertIn("次数已达上限", self.monitor.result["warning"])

    def test_offline_loop_recovers_stall_without_replaying_reaction_tasks(self):
        self.observe(1740)
        self.monitor.next_check = 1800
        self.chain.beat.side_effect = lambda: self.advance_beat()
        self.gateway._get_single_room_status.side_effect = [
            {"live_status": 1}, {"live_status": 1}, {"live_status": 0}]
        task = Mock()
        result = _watch_until_offline(self.chain, task, "test", 1, "", 60, 0,
                                     False, False, "fake", "fake", self.gateway, self.monitor)
        self.chain.restart.assert_called_once()
        task.check.assert_not_called()
        self.assertEqual(result["stopped_reason"], "offline")

    def test_unknown_live_status_rechecks_at_most_every_10_minutes(self):
        self.observe(1800)
        self.gateway._get_single_room_status.side_effect = OSError("network")
        self.monitor.maybe_recover(self.chain)
        self.clock = 1860
        self.monitor.maybe_recover(self.chain)
        self.gateway._get_single_room_status.assert_called_once()
        self.chain.restart.assert_not_called()

    def test_new_day_does_not_reconnect_for_yesterdays_stall(self):
        self.observe(1800)
        self.gateway.task_day.return_value = "next-day"
        self.monitor.maybe_recover(self.chain)
        self.chain.restart.assert_not_called()
        self.assertEqual(self.monitor.result["status"], "tracking")

    def advance_beat(self):
        self.clock += 60
        return {"ok": True}

    def test_restart_updates_protocol_state_and_keeps_login_and_device(self):
        original = {"secret_key": "old", "secret_rule": [1], "timestamp": 100,
                    "heartbeat_interval": 60}
        chain = HeartbeatChain(1, 2, 3, 4, "device", "uuid", "fake", "csrf",
                               original, 60, self.gateway)
        chain.protocol_seq = 99
        self.gateway.x25kn_enter_room.return_value = {
            "secret_key": "new", "secret_rule": [2], "timestamp": 200, "heartbeat_interval": 90}
        self.assertTrue(chain.restart())
        self.assertEqual((chain.protocol_seq, chain.ets, chain.secret_key, chain.heartbeat_interval),
                         (0, 200, "new", 90))
        self.gateway.x25kn_enter_room.assert_called_once_with(1, 2, 3, 4, "device", "uuid", "fake", "csrf")

    def test_duration_end_does_not_trigger_useless_restart(self):
        self.observe(1740)
        self.monitor.next_check = 1800
        chain = SimpleNamespace(last_response_at=1740, heartbeat_interval=60,
                                beat=self.advance_beat, restart=Mock(return_value=True))
        _watch_duration(chain, Mock(), "test", 1, "", 60, 1, False, False,
                        "fake", "fake", self.gateway, self.monitor)
        chain.restart.assert_not_called()

    def test_malformed_restart_does_not_partially_replace_protocol_secrets(self):
        original = {"secret_key": "old", "secret_rule": [1], "timestamp": 100}
        chain = HeartbeatChain(1, 2, 3, 4, "device", "uuid", "fake", "csrf",
                               original, 60, self.gateway)
        self.observe(1800)
        self.gateway.x25kn_enter_room.return_value = {"secret_key": "new"}
        self.monitor.maybe_recover(chain)
        self.assertEqual((chain.secret_key, chain.secret_rule, chain.ets), ("old", [1], 100))
        self.assertEqual(self.monitor.result["recovery"]["status"], "failed")


class HeartbeatTimingTests(unittest.TestCase):
    """Daily tasks must never push the next X past the server's window."""

    def setUp(self):
        self.addCleanup(patch.stopall)
        self.clock = 1000.0
        patch("bilioshi.services.watch.time.monotonic",
              side_effect=lambda: self.clock).start()
        self.gateway = Mock(HEARTBEAT_INTERVAL=60, DANMAKU_WORK_BUDGET=90,
                            DANMAKU_RECHECK_INTERVAL=600, DANMAKU_DELAY=0)

    def chain(self, due_in):
        chain = Mock(last_response_at=self.clock - (60 - due_in), heartbeat_interval=60)
        chain.restart.return_value = True
        return chain

    def test_task_deadline_stops_before_the_next_beat(self):
        from bilioshi.services.watch import _task_deadline, HEARTBEAT_TASK_MARGIN
        # 50s until the next beat: only 50 - margin of work fits, not the 90s budget.
        self.assertEqual(_task_deadline(self.chain(50), 90), self.clock + 50 - HEARTBEAT_TASK_MARGIN)
        # 120s until the beat: the work budget is the binding limit.
        self.assertEqual(_task_deadline(self.chain(120), 90), self.clock + 90)
        # The session deadline still caps everything.
        self.assertEqual(_task_deadline(self.chain(120), 90, self.clock + 10), self.clock + 10)

    def test_work_is_skipped_when_the_due_beat_cannot_wait(self):
        from bilioshi.services.watch import _task_window_open
        self.assertTrue(_task_window_open(self.chain(60)))
        self.assertFalse(_task_window_open(self.chain(5)))

    def test_watch_loop_bounds_every_check_before_the_next_beat(self):
        from bilioshi.services.watch import _watch_until_offline, HEARTBEAT_TASK_MARGIN
        runner = Mock(day="day")
        runner.check.return_value = {"success": True}
        chain = self.chain(60)
        chain.beat.side_effect = lambda: {"ok": True}
        self.gateway._get_single_room_status.side_effect = [{"live_status": 1}, {"live_status": 0}]
        _watch_until_offline(chain, runner, "test", 1, "", 60, 0, True, False,
                             "fake", "fake", self.gateway)
        deadline = runner.check.call_args.kwargs["deadline"]
        # The only beat is due in 60s, so work must stop before it is sent.
        self.assertEqual(deadline, self.clock + 60 - HEARTBEAT_TASK_MARGIN)
        self.assertTrue(all(call.kwargs["deadline"] == deadline for call in runner.check.call_args_list))
        self.assertIsNone(runner.check.call_args.kwargs["like_batches"])

    def test_like_runs_one_batch_per_pass(self):
        from bilioshi.services.watch import _watch_until_offline
        runner = Mock(day="day")
        runner.check.return_value = {"success": True}
        chain = self.chain(60)
        chain.beat.side_effect = lambda: {"ok": True}
        self.gateway._get_single_room_status.side_effect = [{"live_status": 1}, {"live_status": 0}]
        _watch_until_offline(chain, runner, "test", 1, "", 60, 0, False, True,
                             "fake", "fake", self.gateway)
        self.assertEqual(runner.check.call_args.kwargs["like_batches"], 1)

    def test_verified_likes_continue_each_minute_in_both_watch_modes(self):
        for until_offline in (False, True):
            with self.subTest(until_offline=until_offline):
                self.clock = 1000.0
                checks, rounds = [], [0]
                chain = SimpleNamespace(last_response_at=self.clock, heartbeat_interval=60)

                def beat():
                    self.clock += 60
                    chain.last_response_at = self.clock
                    return {"ok": True}

                def check(**options):
                    checks.append((self.clock, options))
                    if rounds[0] == 10:
                        return {"success": True, "like": None}
                    rounds[0] += 1
                    return {"success": True, "like": {"success": True, "done": rounds[0] == 10}}

                chain.beat = beat
                runner = SimpleNamespace(check=check)
                self.gateway.task_day.return_value = "day"
                self.gateway._get_single_room_status.side_effect = lambda *args: {
                    "live_status": 1 if self.clock < 1720 else 0}
                loop = _watch_until_offline if until_offline else _watch_duration
                loop(chain, runner, "test", 1, "", 60, 12, True, True,
                     "fake", "fake", self.gateway)
                self.assertEqual([stamp for stamp, _ in checks[:10]], list(range(1000, 1600, 60)))
                self.assertEqual(rounds[0], 10)
                self.assertTrue(all(options.get("likes_only") for _, options in checks[1:10]))
                self.assertEqual(len(checks), 11)  # One ordinary check at minute ten.
                self.assertTrue(all(options["deadline"] == stamp + 45 for stamp, options in checks))

    def test_unconfirmed_or_rejected_likes_do_not_accelerate(self):
        for like in ({"success": False, "needs_confirmation": True, "pending_current": 0},
                     {"success": False, "deferred": True, "pending_current": 0},
                     {"success": False, "code": -352},
                     {"success": True, "done": True}):
            with self.subTest(like=like):
                self.clock = 1000.0
                chain = SimpleNamespace(last_response_at=self.clock, heartbeat_interval=60)

                def beat():
                    self.clock += 60
                    chain.last_response_at = self.clock
                    return {"ok": True}

                chain.beat = beat
                runner = Mock()
                runner.check.return_value = {"success": False, "like": like}
                self.gateway.task_day.return_value = "day"
                _watch_duration(chain, runner, "test", 1, "", 60, 4, False, True,
                                "fake", "fake", self.gateway)
                runner.check.assert_called_once()

    def test_cross_day_reenters_before_sending_x(self):
        self.gateway.task_day.return_value = "day"
        self.gateway.x25kn_enter_room.return_value = {
            "secret_key": "new", "secret_rule": [2], "timestamp": 200, "heartbeat_interval": 60}
        self.gateway.x25kn_heartbeat.return_value = {
            "secret_key": "new", "secret_rule": [2], "timestamp": 200, "heartbeat_interval": 60}
        original = {"secret_key": "old", "secret_rule": [1], "timestamp": 100}
        chain = HeartbeatChain(1, 2, 3, 4, "device", "uuid", "fake", "csrf",
                               original, 60, self.gateway)
        self.gateway.task_day.return_value = "next-day"
        chain.beat()
        self.gateway.x25kn_enter_room.assert_called_once()
        self.gateway.x25kn_heartbeat.assert_called_once()
        self.assertEqual(chain.ets, 200)
        # The same day sends X without another E.
        chain.beat()
        self.gateway.x25kn_enter_room.assert_called_once()
        self.assertEqual(self.gateway.x25kn_heartbeat.call_count, 2)


class DesktopRewardWarningTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        initialize(self.root, [{"name": "test", "room": 1, "uid": 2}])
        self.engine = Engine(self.root, job=Mock())
        self.engine.workers[1] = Mock()
        self.engine.workers[1].poll.return_value = None
        self.now = time.time()
        self.engine.statuses = {"1": {"live_status": 1}}
        self.engine.status_times = {"1": self.now}
        self.engine.tasks = {"1": {"day": task_day(), "updated": self.now - 10, "tasks": club()["task_info"]}}
        self.recorder = RoomStateRecorder(self.root / "state/1.json", {"name": "test", "room": 1})
        self.recorder({"type": "x25kn_x_success", "interval": 60})
        self.event = {"type": "watch_progress", "status": "stalled", "day": task_day(),
                      "checked_at": self.now, "verified_at": self.now, "tasks": club()["task_info"],
                      "progress": {"current": 0, "limit": 10}, "warning": "看播进度长时间未增长",
                      "warning_since": self.now}
        self.recorder(self.event)

    def test_warning_reaches_snapshot_and_notifies_once(self):
        row = self.engine.snapshot()["rows"][0]
        self.assertEqual(row["watch_warning"], self.event["warning"])
        self.assertIn("watch_progress", read_json(self.recorder.path))
        ui = SimpleNamespace(tray=Mock())
        for _ in range(3):
            TrayUI._notify_watch_warnings(ui, {"rows": [row]})
        ui.tray.notify.assert_called_once()
        row["watch_progress"]["warning_since"] += 10
        TrayUI._notify_watch_warnings(ui, {"rows": [row]})
        self.assertEqual(ui.tray.notify.call_count, 2)

    def test_fresh_probe_credit_clears_warning_without_waiting_for_worker(self):
        self.engine.tasks["1"].update(updated=self.now + 1, tasks=club(1)["task_info"])
        self.assertFalse(self.engine.snapshot()["rows"][0]["watch_warning"])
        self.engine.tasks["1"].update(tasks=club(10)["task_info"])
        self.assertFalse(self.engine.snapshot()["rows"][0]["watch_warning"])

    def test_reconnect_wait_shows_inline_and_only_prolonged_failure_interrupts(self):
        ui = SimpleNamespace(tray=Mock())
        for stamp, message, recovery_status in (
            (self.now, "已自动重建该房间心跳，正在等待服务端结算", "reconnected"),
            (self.now + 1, "重建心跳后又观察至少 30 分钟，仍未确认看播增长", "pending_rewards"),
        ):
            self.recorder({**self.event, "warning": message, "warning_since": stamp,
                           "recovery": {"status": recovery_status, "attempts": 1}})
            row = self.engine.snapshot()["rows"][0]
            self.assertEqual(row["watch_warning"], message)
            self.assertEqual(row["watch_progress"]["recovery"]["status"], recovery_status)
            for _ in range(2):
                TrayUI._notify_watch_warnings(ui, {"rows": [row]})
        self.assertEqual([call.args[0] for call in ui.tray.notify.call_args_list], [f"【test】{message}"])

    def test_background_rooms_group_by_account_and_only_repeated_failures_escalate(self):
        from desktop.webui.tray_bridge import _TrayBridgeMixin

        row = self.engine.snapshot()["rows"][0]
        other = {"rows": [row, {**row, "room": 2, "name": "另一个房间"}]}
        ui = _TrayBridgeMixin()
        ui._watch_notice_day, ui._watch_notices = None, set()
        ui._notify = Mock(return_value=True)
        ui._host = Mock()
        background = ui._host.engine_for.return_value
        background.suspended = False
        background.snapshot.return_value = other
        retry = {"attempt": 2, "since": self.now}
        snap = {"active_account_id": "a", "accounts": [
            {"id": "a", "name": "主账号", "running": True}, {"id": "b", "name": "小号", "running": True},
        ], "rows": [{"room": 1, "name": "test", "worker_retry": retry}]}
        for attempt in (2, 3, 4):
            retry["attempt"] = attempt
            ui._notify_watch_warnings(snap)
            if attempt == 2:
                self.assertEqual([call.args[0] for call in ui._notify.call_args_list],
                                 ["小号 · test、另一个房间等 2 个房间需要核对，请查看直播总览。"])
        self.assertEqual(len(ui._notify.call_args_list), 2)
        self.assertIn("主账号", ui._notify.call_args.args[0])

    def test_old_session_cross_day_and_paused_rows_do_not_warn(self):
        self.recorder({**self.event, "day": "2000-01-01"})
        self.assertFalse(self.engine.snapshot()["rows"][0]["watch_warning"])
        self.recorder(self.event)
        self.engine.paused = True
        self.assertFalse(self.engine.snapshot()["rows"][0]["watch_warning"])
        self.engine.paused = False
        self.engine.workers.clear()
        self.assertFalse(self.engine.snapshot()["rows"][0]["watch_warning"])

    def test_fresh_probe_clears_limited_unavailable_and_manual_expired_warnings(self):
        from bilioshi.application import AppContext

        app = AppContext(self.root)
        app.call = Mock(return_value={
            "task_info": club(4)["task_info"],
            "intimacy": 132,
            "next_intimacy": 163,
            "is_lighted": True,
            "reach_free_intimacy_limit": False,
            "free_intimacy": 0,
        })
        key, probed, err = app._query_one_task({"room": 1, "uid": 10}, ("s", "c"))
        self.assertEqual((key, err), ("1", None))
        self.assertFalse(probed["reach_free_intimacy_limit"])
        self.assertEqual(probed["free_intimacy"], 0)

        limited_warning = "储蓄亲密度已达上限，看播可能无法继续获得亲密度，请在 B 站核对。"
        self.recorder({
            **self.event,
            "status": "limited",
            "warning": limited_warning,
            "progress": {"current": 4, "limit": 10},
            "tasks": club(4)["task_info"],
            "is_lighted": False,
            "reach_free_intimacy_limit": True,
        })
        self.assertEqual(self.engine.snapshot()["rows"][0]["watch_warning"], limited_warning)

        # Fresh probe showing reach_free_intimacy_limit=False clears warning immediately.
        self.engine.tasks["1"] = {
            **probed,
            "tasks": club(4)["task_info"],
            "updated": self.now + 2,
        }
        self.assertEqual(self.engine.snapshot()["rows"][0]["watch_warning"], "")

        # Even before reach_free_intimacy_limit flips, medal lighting after limited clears warning.
        self.engine.tasks["1"] = {
            "day": task_day(),
            "updated": self.now + 2,
            "tasks": club(4)["task_info"],
            "is_lighted": True,
            "reach_free_intimacy_limit": True,
        }
        self.assertEqual(self.engine.snapshot()["rows"][0]["watch_warning"], "")

        # Unavailable warning clears once fresh probe reads valid watch tasks.
        self.recorder({
            **self.event,
            "status": "unavailable",
            "warning": "暂时无法核验今日看播进度",
            "checked_at": self.now,
            "verified_at": self.now,
        })
        self.engine.tasks["1"] = {
            "day": task_day(),
            "updated": self.now + 2,
            "tasks": club(4)["task_info"],
        }
        self.assertEqual(self.engine.snapshot()["rows"][0]["watch_warning"], "")

        # Expired worker watch check warns until an explicit check_now probe completes.
        old_checked = time.time() - 5000
        self.recorder({
            **self.event,
            "status": "tracking",
            "warning": "",
            "progress": {"current": 4, "limit": 10},
            "tasks": club(4)["task_info"],
            "checked_at": old_checked,
            "verified_at": old_checked,
        })
        self.engine.tasks["1"] = {
            "day": task_day(),
            "updated": time.time() - 10,
            "tasks": club(4)["task_info"],
        }
        self.assertIn("看播进度核验已过期", self.engine.snapshot()["rows"][0]["watch_warning"])
        self.engine.check_now()
        self.engine.tasks["1"]["updated"] = time.time() + 1
        self.assertEqual(self.engine.snapshot()["rows"][0]["watch_warning"], "")

    def test_worker_save_preserves_dismissals_and_probe_retires_completed_task_error(self):
        self.engine.record_task_result(1, {
            "day": task_day(),
            "success": False,
            "error": "弹幕未确认完成",
            "danmaku": {"done": False, "error": "弹幕未确认完成"},
        })
        self.assertEqual(self.engine.snapshot()["rows"][0]["task_error"], "弹幕未确认完成")
        self.assertTrue(self.engine.dismiss_task_error(1)[0])
        self.assertTrue(self.engine.dismiss_watch_warning(1)[0])

        # Subsequent worker heartbeat must not resurrect dismissed task_error or watch_warning.
        self.recorder({"type": "x25kn_x_success", "interval": 60})
        snap = self.engine.snapshot()
        self.assertEqual(snap["rows"][0]["task_error"], "")
        self.assertEqual(snap["rows"][0]["watch_warning"], "")
        self.recorder({**self.event, "warning": "看播进度约 70 分钟未增长"})
        self.assertFalse(self.engine.snapshot()["rows"][0]["watch_warning"])
        self.recorder({**self.event, "warning": "重连未成功", "recovery": {"status": "failed"}})
        self.assertEqual(self.engine.snapshot()["rows"][0]["watch_warning"], "重连未成功")

        # A newer worker task failure overwrites old dismissal cleanly.
        self.recorder({
            "type": "task_check",
            "day": task_day(),
            "success": False,
            "error": "新任务失败",
            "danmaku": {"done": False, "error": "新任务失败"},
        })
        self.assertEqual(self.engine.snapshot()["rows"][0]["task_error"], "新任务失败")

        # Fresh probe confirming sendDanmu done and badge lit clears stale task_error automatically.
        self.engine.tasks["1"] = {
            "day": task_day(),
            "updated": time.time() + 5,
            "is_lighted": True,
            "tasks": [{"jump_type": "sendDanmu", "is_done": True}, *club(0)["task_info"]],
        }
        self.assertEqual(self.engine.snapshot()["rows"][0]["task_error"], "")

    def test_manual_reconnect_message_settles_and_clears(self):
        import os

        self.engine.workers[1].pid = os.getpid()
        now = time.time()
        self.engine.manual_reconnects[1] = {
            "state": "starting",
            "requested_at": now - 20,
            "cooldown_until": now + 40,
            "skip_actions": True,
            "message": "已启动新连接，等待成功心跳。",
        }
        self.engine._watch_workers(now)
        row = self.engine.snapshot()["rows"][0]
        self.assertEqual(row["reconnect_message"], "重连成功，已收到服务端心跳。")
        self.engine._watch_workers(now + 16)
        self.assertEqual(self.engine.manual_reconnects[1]["state"], "done")
        self.assertFalse(self.engine.manual_reconnects[1]["skip_actions"])
        self.assertEqual(self.engine.snapshot()["rows"][0]["reconnect_message"], "")

        # Stale offline reconnect state clears once the room goes live again.
        self.engine.manual_reconnects[1] = {
            "state": "offline",
            "requested_at": now - 100,
            "cooldown_until": now - 40,
            "skip_actions": False,
            "message": "房间已下播，无需重连。",
        }
        self.engine._reconcile_live_member({"room": 1, "name": "test"}, {"live_status": 1}, now)
        self.assertNotIn(1, self.engine.manual_reconnects)


class DailyCompletionRetirementTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        initialize(self.root, [{"name": "test", "room": 1, "uid": 2}])
        self.addCleanup(patch.stopall)

    @staticmethod
    def _full_club(*, watch_done=True, danmaku_done=True, like_done=True, is_lighted=True):
        return {
            "is_lighted": is_lighted,
            "reach_free_intimacy_limit": False,
            "task_info": [
                {
                    "jump_type": "watchLive",
                    "title": "观看直播满15分钟",
                    "sub_title": f"每日上限 {'10/10' if watch_done else '4/10'}",
                    "is_done": watch_done,
                },
                {
                    "jump_type": "sendDanmu",
                    "title": "发送弹幕",
                    "sub_title": f"每日上限 {'5/5' if danmaku_done else '0/5'}",
                    "is_done": danmaku_done,
                },
                {
                    "jump_type": "like",
                    "title": "点赞30次",
                    "sub_title": f"每日上限 {'5/5' if like_done else '0/5'}",
                    "is_done": like_done,
                },
            ],
        }

    def test_room_daily_complete_respects_enabled_policies_and_fails_closed(self):
        from bilioshi.services.watch_progress import room_daily_complete

        self.assertFalse(room_daily_complete({}))
        self.assertFalse(room_daily_complete(self._full_club(watch_done=False)))
        self.assertFalse(room_daily_complete(self._full_club(is_lighted=False), auto_revive=True))
        self.assertFalse(room_daily_complete(self._full_club(danmaku_done=False), auto_intimacy=True))
        self.assertFalse(room_daily_complete(self._full_club(like_done=False), auto_like=True))
        self.assertTrue(room_daily_complete(self._full_club(like_done=False), auto_like=False))
        # Unlit / unsent danmaku does not block completion when both danmaku switches are off.
        self.assertTrue(
            room_daily_complete(
                self._full_club(is_lighted=False, danmaku_done=False, like_done=False),
                auto_revive=False,
                auto_intimacy=False,
                auto_like=False,
            )
        )
        # Missing is_lighted fails closed when auto_revive is enabled.
        incomplete = self._full_club()
        incomplete.pop("is_lighted")
        self.assertFalse(room_daily_complete(incomplete, auto_revive=True))

    def test_watch_until_offline_skips_entry_if_already_completed_and_retires_midstream(self):
        from bilioshi.services.watch import watch_room

        clock = [0.0]
        gateway = Mock(
            HEARTBEAT_INTERVAL=60,
            DANMAKU_RECHECK_INTERVAL=600,
            DANMAKU_WORK_BUDGET=90,
            DANMAKU_DELAY=0,
        )
        gateway.task_day.return_value = "2026-11-21"
        gateway._runtime_path.return_value = self.root / "state" / "tasks"
        # 1) Already completed at startup: exits cleanly without enter_room or x25kn_enter_room.
        gateway.get_fans_club_task_info.return_value = self._full_club(like_done=False)
        res_skip = watch_room(
            {"name": "test", "room": 1, "uid": 2},
            "fake",
            "fake",
            until_offline=True,
            send_danmaku=True,
            send_live_likes=False,
            _gateway=gateway,
        )
        self.assertTrue(res_skip["success"])
        self.assertEqual(res_skip["stopped_reason"], "completed")
        gateway.enter_room.assert_not_called()
        gateway.x25kn_enter_room.assert_not_called()

        # 2) Finishes watchLive first, waits for auto_like completion, then retires cleanly.
        gateway.enter_room.return_value = True
        gateway._get_room_info.return_value = {"area_id": 1, "parent_area_id": 2}
        gateway._ensure_live_buvid.return_value = "buvid-1"
        gateway._get_single_room_status.return_value = {"live_status": 1}
        gateway.x25kn_enter_room.return_value = {
            "secret_key": "k1",
            "secret_rule": [1],
            "timestamp": 100,
            "heartbeat_interval": 60,
        }
        gateway.x25kn_heartbeat.return_value = {
            "secret_key": "k2",
            "secret_rule": [1],
            "timestamp": 160,
            "heartbeat_interval": 60,
        }

        like_done = [False]
        watch_done = [False]

        def club_info(*_args):
            return self._full_club(watch_done=watch_done[0], like_done=like_done[0])

        class FakeRunner:
            def __init__(self, *args, **kwargs):
                self.day = "2026-11-21"
                self.auto_revive = True
                self.auto_intimacy = True
                self.danmaku_done = True
                self.like_done = False

            def check(self, **_kwargs):
                if watch_done[0]:
                    like_done[0] = True
                    self.like_done = True
                    return {"success": True, "like": {"success": True, "done": True}}
                return {"success": True, "like": {"success": True, "done": False}}

        gateway.get_fans_club_task_info.side_effect = club_info
        gateway.DailyTaskRunner = FakeRunner

        def fake_wait(last_response_at, interval):
            clock[0] += interval
            watch_done[0] = True
            return interval

        gateway._wait_for_heartbeat_window.side_effect = fake_wait
        with patch("bilioshi.services.watch.time.monotonic", side_effect=lambda: clock[0]), patch(
            "bilioshi.services.watch_progress.time.monotonic", side_effect=lambda: clock[0]
        ):
            res_mid = watch_room(
                {"name": "test", "room": 1, "uid": 2},
                "fake",
                "fake",
                until_offline=True,
                send_danmaku=True,
                send_live_likes=True,
                _gateway=gateway,
            )
        self.assertTrue(res_mid["success"])
        self.assertEqual(res_mid["stopped_reason"], "completed")
        self.assertEqual(res_mid["beats_ok"], 10)
        gateway._notify.assert_called_once()
        self.assertNotIn("下播了", gateway._notify.call_args.args[0])

    def test_engine_retires_completed_live_room_and_wakes_on_policy_change_or_new_day(self):
        engine = Engine(self.root, job=Mock())
        today = task_day()
        now = time.time()
        engine.statuses = {"1": {"live_status": 1}}
        engine.status_times = {"1": now}
        completed_club = self._full_club(like_done=False)
        engine.tasks = {
            "1": {
                "day": today,
                "updated": now,
                "tasks": completed_club["task_info"],
                "is_lighted": True,
            }
        }
        with patch.object(engine, "spawn") as spawn:
            engine._reconcile_live_member({"name": "test", "room": 1, "uid": 2}, {"live_status": 1}, now)
        spawn.assert_not_called()
        row = engine.snapshot()["rows"][0]
        self.assertTrue(row["daily_complete"])
        self.assertEqual(row["phase"], "今日已完成")
        self.assertFalse(row["reconnect_allowed"])
        self.assertFalse(engine.reconnect_room(1)[0])

        from desktop.webui.window import WebHost
        tray_host = SimpleNamespace(
            _has_tray=lambda: True,
            _tray=Mock(),
            _last_tray_color="#ffffff",
            _last_safety_blocked=False,
        )
        with patch("desktop.webui.tray_bridge._tray_icon_image", return_value=object()):
            WebHost._update_tray(tray_host, {"rows": [{**row, "live_status": 1}]})
        self.assertEqual(tray_host._tray.title, "ビリ推し · 1 个直播间今日已完成")

        # Enabling auto_like wakes the room back up because like is not done.
        write_json(self.root / "settings.json", {**engine.config, "auto_like": True})
        engine.reload_settings()
        row2 = engine.snapshot()["rows"][0]
        self.assertFalse(row2["daily_complete"])
        with patch.object(engine, "spawn", return_value=Mock(pid=555)) as spawn:
            engine._reconcile_live_member({"name": "test", "room": 1, "uid": 2}, {"live_status": 1}, now)
        spawn.assert_called_once_with("--worker", "1")
        engine.workers.clear()
        engine.worker_health.clear()

        # Worker completed exit cleans retries/manual_reconnects and persists phase.
        import os
        recorder = RoomStateRecorder(self.root / "state/1.json", {"name": "test", "room": 1})
        recorder({"type": "watch_end", "stopped_reason": "completed"})
        recorder.finish(0)
        self.assertEqual(read_json(recorder.path)["phase"], "今日已完成")
        proc = Mock(pid=os.getpid(), returncode=0)
        proc.poll.return_value = 0
        engine.workers[1] = proc
        engine.worker_retries[1] = {"attempt": 1, "until": 0}
        engine.manual_reconnects[1] = {"state": "starting"}
        engine._watch_workers(now)
        self.assertNotIn(1, engine.workers)
        self.assertNotIn(1, engine.worker_retries)
        self.assertNotIn(1, engine.manual_reconnects)

        # Midnight day rollover invalidates yesterday's completion immediately.
        engine.tasks["1"]["day"] = "2000-01-01"
        row3 = engine.snapshot()["rows"][0]
        self.assertFalse(row3["daily_complete"])
        self.assertNotEqual(row3["phase"], "今日已完成")

    def test_no_fans_medal_room_reports_no_medal_without_unavailable_warning(self):
        from bilioshi.application import AppContext
        from bilioshi.services.watch_progress import has_no_fans_medal
        from desktop.interaction import action_reason

        no_medal_payload = {
            "task_info": None,
            "intimacy": 0,
            "next_intimacy": 0,
            "task_light_days": 0,
            "is_lighted": False,
            "reach_free_intimacy_limit": False,
            "free_intimacy": 0,
        }
        self.assertTrue(has_no_fans_medal(no_medal_payload))
        self.assertFalse(has_no_fans_medal({}))

        tracker = ProgressTracker()
        first = tracker.observe(no_medal_payload, "day", 0, 0)
        later = tracker.observe(no_medal_payload, "day", 7200, 7200)
        self.assertEqual(first["status"], "no_medal")
        self.assertEqual(later["status"], "no_medal")
        self.assertEqual(later["warning"], "")

        app = AppContext(self.root)
        app.call = Mock(return_value=no_medal_payload)
        key, probed, err = app._query_one_task({"room": 1, "uid": 2}, ("s", "c"))
        self.assertEqual((key, err), ("1", None))
        self.assertEqual(probed["tasks"], [])
        self.assertFalse(probed["has_medal"])

        engine = Engine(self.root, job=Mock())
        now = time.time()
        engine.statuses = {"1": {"live_status": 1}}
        engine.status_times = {"1": now}
        engine.medals = {}
        engine.tasks = {"1": probed}
        engine.workers[1] = Mock(poll=Mock(return_value=None))
        recorder = RoomStateRecorder(self.root / "state/1.json", {"name": "test", "room": 1})
        recorder({"type": "x25kn_x_success", "interval": 60})
        recorder({
            "type": "watch_progress",
            "status": "no_medal",
            "day": task_day(),
            "checked_at": now,
            "verified_at": now,
            "has_medal": False,
            "tasks": [],
            "progress": None,
            "warning": "",
        })
        snap = engine.snapshot()
        snap["account"] = "tester"
        snap["account_confirmed"] = True
        row = snap["rows"][0]
        self.assertTrue(row["no_medal"])
        self.assertEqual(row["tasks"], [])
        self.assertFalse(row["tasks_stale"])
        self.assertEqual(row["watch_warning"], "")
        self.assertIn("粉丝牌", row["watch_note"])
        self.assertIn("粉丝牌", action_reason(snap, row, "redo"))

    def test_auto_watch_disabled_stops_workers_skips_auto_probe_and_keeps_daily_exp(self):
        from bilioshi.runtime import save_login
        from desktop.interaction import recovery_route
        from desktop.storage import load_config, resolve_auto_watch

        # Legacy config with all 5 live/notify switches explicitly False disables auto_watch.
        write_json(self.root / "settings.json", {
            "run_mode": "stable",
            "check_minutes": 5,
            "auto_revive": False,
            "auto_danmaku_intimacy": False,
            "auto_like": False,
            "auto_wear": False,
            "notify_on_live": False,
            "auto_daily_exp": True,
        })
        cfg, _ = load_config(self.root)
        self.assertFalse(cfg["auto_watch"])

        # Watch-only config (reaction switches off, notify_on_live/auto_wear omitted) keeps auto_watch True.
        self.assertTrue(resolve_auto_watch({
            "auto_revive": False,
            "auto_danmaku_intimacy": False,
            "auto_like": False,
        }))
        # Explicit auto_watch always wins.
        self.assertTrue(resolve_auto_watch({
            "auto_watch": True,
            "auto_revive": False,
            "auto_danmaku_intimacy": False,
            "auto_like": False,
            "auto_wear": False,
            "notify_on_live": False,
        }))

        save_login("sess-daily", "csrf-daily", self.root / "credentials.json")
        engine = Engine(self.root, job=Mock())
        now = time.time()
        engine.statuses = {"1": {"live_status": 1}}
        engine.status_times = {"1": now}
        proc = Mock(poll=Mock(return_value=None))
        engine.workers[1] = proc
        engine.known_live.add(1)
        engine.reload_settings()
        proc.terminate.assert_called_once()
        self.assertEqual(engine.workers, {})
        self.assertEqual(engine.known_live, set())
        self.assertFalse(engine.reconnect_room(1)[0])

        with patch.object(engine, "spawn") as spawn:
            engine._reconcile_live_member({"name": "test", "room": 1, "uid": 2}, {"live_status": 1}, now)
            spawn.assert_not_called()

        # Background periodic probe is skipped when auto_watch=False and notify_on_live=False,
        # while daily EXP automation still schedules when credentials exist.
        engine.next_check = 0
        engine.auto_daily_attempted_day = ""
        daily_calls = []
        with patch.object(engine, "spawn") as spawn, \
             patch.object(engine, "_daily_ready_at", return_value=0.0), \
             patch.object(engine.application, "run_daily", side_effect=lambda **kw: daily_calls.append(kw) or {"ok": True, "user": {"name": "二号机"}}):
            engine.tick()
            if engine.daily_thread is not None:
                engine.daily_thread.join(timeout=2)
        spawn.assert_not_called()
        self.assertEqual(len(daily_calls), 1)
        self.assertEqual(engine.account, "二号机")

        # Manual check_now still probes on demand.
        engine.check_now()
        with patch.object(engine, "spawn", return_value=Mock(poll=Mock(return_value=None), pid=321)) as spawn:
            engine.tick()
        spawn.assert_called_once()
        engine.probe = None

        snap = engine.snapshot()
        self.assertFalse(snap["auto_watch"])
        self.assertFalse(snap["live_monitoring"])
        self.assertTrue(snap["account_confirmed"])
        self.assertEqual(snap["rows"][0]["phase"], "直播中 · 已关挂机")
        self.assertEqual(recovery_route(snap), {})


class DailySchedulerResilienceTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        initialize(self.root, [{"name": "test", "room": 1, "uid": 2}])
        self.addCleanup(patch.stopall)

    def test_daily_window_timestamp_uses_daytime_staggered_slots(self):
        from datetime import datetime, timedelta, timezone
        from desktop.engine import daily_window_timestamp

        cn_tz = timezone(timedelta(hours=8))
        day_str = "2026-12-15"
        midnight = datetime(2026, 12, 15, 0, 0, 0, tzinfo=cn_tz).timestamp()

        for seed in ("uid-1", "uid-2", "uid-1005535595", "uid-3546683415726714"):
            t0 = daily_window_timestamp(day_str, seed, stagger_index=0)
            t1 = daily_window_timestamp(day_str, seed, stagger_index=1)
            t2 = daily_window_timestamp(day_str, seed, stagger_index=2)
            self.assertGreaterEqual(t0 - midnight, (9 * 60 + 10) * 60)
            self.assertLess(t0 - midnight, (9 * 60 + 40) * 60)
            self.assertGreaterEqual(t1 - midnight, (9 * 60 + 45) * 60)
            self.assertLess(t1 - midnight, (10 * 60 + 15) * 60)
            self.assertGreaterEqual(t2 - midnight, (10 * 60 + 20) * 60)
            self.assertLess(t2 - midnight, (10 * 60 + 50) * 60)
            self.assertEqual(t1 - t0, 35 * 60)
            self.assertEqual(t2 - t1, 35 * 60)

        t_next = daily_window_timestamp("2026-12-16", "uid-1", stagger_index=0)
        t_today = daily_window_timestamp(day_str, "uid-1", stagger_index=0)
        self.assertNotEqual(t_today - midnight, t_next - (midnight + 86400))

    def test_engine_retries_transient_failures_with_bounded_backoff(self):
        from bilioshi.runtime import save_login

        save_login("sess-retry", "csrf-retry", self.root / "credentials.json")
        engine = Engine(self.root, job=Mock(), account_id="uid-10")
        engine._probe_verified_for_daily = True
        today = "2026-12-15"
        base_now = 1_765_764_000.0
        outcomes = [
            {"ok": False, "error_kind": "busy", "error": "busy"},
            {"ok": False, "error_kind": "network", "error": "dns"},
            RuntimeError("unexpected blip"),
            {"ok": True, "day": today, "user": {"name": "恢复号"}, "ledger": {"login": True, "watch": True, "share": True}},
        ]
        calls = []

        def fake_run_daily(**kwargs):
            calls.append(kwargs)
            nxt = outcomes.pop(0)
            if isinstance(nxt, Exception):
                raise nxt
            return nxt

        clock = [base_now]
        with patch("desktop.engine.task_day", return_value=today), \
             patch("desktop.engine.time.time", side_effect=lambda: clock[0]), \
             patch.object(engine, "_daily_ready_at", return_value=base_now - 10), \
             patch.object(engine.application, "run_daily", side_effect=fake_run_daily):
            # Initial attempt -> busy -> retry scheduled at +120s
            engine._maybe_schedule_daily(clock[0])
            engine.daily_thread.join(timeout=2)
            self.assertEqual(len(calls), 1)
            self.assertEqual(engine.auto_daily_attempted_day, "")

            # Before +120s backoff expires -> must not re-run
            clock[0] = base_now + 119.0
            engine._maybe_schedule_daily(clock[0])
            self.assertEqual(len(calls), 1)

            # Retry #1 at +120s -> network -> retry scheduled at +600s
            clock[0] = base_now + 121.0
            engine._maybe_schedule_daily(clock[0])
            engine.daily_thread.join(timeout=2)
            self.assertEqual(len(calls), 2)
            self.assertEqual(engine.auto_daily_attempted_day, "")

            # Before +600s backoff expires -> must not re-run
            clock[0] = base_now + 121.0 + 599.0
            engine._maybe_schedule_daily(clock[0])
            self.assertEqual(len(calls), 2)

            # Retry #2 at +600s -> exception -> retry scheduled at +1800s
            clock[0] = base_now + 121.0 + 601.0
            engine._maybe_schedule_daily(clock[0])
            engine.daily_thread.join(timeout=2)
            self.assertEqual(len(calls), 3)
            self.assertEqual(engine.auto_daily_attempted_day, "")

            # Retry #3 at +1800s -> succeeds
            clock[0] = base_now + 121.0 + 601.0 + 1801.0
            engine._maybe_schedule_daily(clock[0])
            engine.daily_thread.join(timeout=2)
            self.assertEqual(len(calls), 4)
            self.assertEqual(engine.auto_daily_attempted_day, today)
            self.assertEqual(engine.account, "恢复号")

        # Verify cap: 4 consecutive transient failures exhaust retries for the day.
        engine2 = Engine(self.root, job=Mock(), account_id="uid-11")
        engine2._probe_verified_for_daily = True
        clock2 = [base_now]
        fail_calls = []
        with patch("desktop.engine.task_day", return_value=today), \
             patch("desktop.engine.time.time", side_effect=lambda: clock2[0]), \
             patch.object(engine2, "_daily_ready_at", return_value=base_now - 10), \
             patch.object(engine2.application, "run_daily", side_effect=lambda **kw: fail_calls.append(kw) or {"ok": False, "error_kind": "api"}):
            for step in (0.0, 121.0, 601.0, 1801.0, 3600.0):
                clock2[0] += step
                engine2._maybe_schedule_daily(clock2[0])
                if engine2.daily_thread is not None:
                    engine2.daily_thread.join(timeout=2)
        self.assertEqual(len(fail_calls), 4)
        self.assertEqual(engine2.auto_daily_attempted_day, today)

    def test_engine_share_cooldown_schedules_followup_capped_at_two(self):
        from bilioshi.runtime import save_login

        save_login("sess-share", "csrf-share", self.root / "credentials.json")
        engine = Engine(self.root, job=Mock(), account_id="uid-12")
        engine._probe_verified_for_daily = True
        today = "2026-12-15"
        t0 = 1_765_764_000.0
        cooldown_until = t0 + 14400.0
        clock = [t0]
        calls = []

        def fake_run_daily(**kwargs):
            calls.append(kwargs)
            return {
                "ok": True,
                "day": today,
                "updated": clock[0],
                "user": {"name": "分享测试"},
                "ledger": {"login": True, "watch": True, "share": False, "coins_count": 0},
                "tasks": [
                    {"task": "share", "success": True, "skipped": True, "limited": True, "exp": 0}
                ],
                "pending_settlement": False,
            }

        with patch("desktop.engine.task_day", return_value=today), \
             patch("desktop.engine.time.time", side_effect=lambda: clock[0]), \
             patch("desktop.engine._safety.daily_share_cooldown_until", return_value=cooldown_until, create=True), \
             patch.object(engine, "_daily_ready_at", return_value=t0 - 10), \
             patch.object(engine.application, "run_daily", side_effect=fake_run_daily):
            engine._maybe_schedule_daily(clock[0])
            engine.daily_thread.join(timeout=2)
            self.assertEqual(len(calls), 1)
            self.assertEqual(engine.auto_daily_attempted_day, "")

            # Must not loop before cooldown expires.
            clock[0] = cooldown_until - 10.0
            engine._maybe_schedule_daily(clock[0])
            self.assertEqual(len(calls), 1)

            # Runs 2nd attempt after cooldown expires, then stops (cap = 2).
            clock[0] = cooldown_until + 10.0
            engine._maybe_schedule_daily(clock[0])
            engine.daily_thread.join(timeout=2)
            self.assertEqual(len(calls), 2)
            self.assertEqual(engine.auto_daily_attempted_day, today)

            clock[0] = cooldown_until + 20000.0
            engine._maybe_schedule_daily(clock[0])
            self.assertEqual(len(calls), 2)

    def test_engine_coin_target_increase_triggers_rerun(self):
        from bilioshi.runtime import save_login

        save_login("sess-coin", "csrf-coin", self.root / "credentials.json")
        write_json(self.root / "settings.json", {
            "run_mode": "stable",
            "check_minutes": 5,
            "auto_daily_exp": True,
            "do_coin": True,
            "coin_target": 2,
        })
        engine = Engine(self.root, job=Mock(), account_id="uid-13")
        engine._probe_verified_for_daily = True
        today = "2026-12-15"
        t0 = 1_765_764_000.0
        engine.daily = {
            "ok": True,
            "day": today,
            "ledger": {"login": True, "watch": True, "share": True, "coins_count": 2},
        }
        engine.auto_daily_attempted_day = today

        with patch("desktop.engine.task_day", return_value=today), \
             patch.object(engine, "_daily_ready_at", return_value=t0 - 10), \
             patch.object(engine.application, "run_daily") as run_daily:
            engine._maybe_schedule_daily(t0)
            run_daily.assert_not_called()

            # Increasing coin_target while do_coin=True clears schedule state and triggers re-run.
            write_json(self.root / "settings.json", {
                "run_mode": "stable",
                "check_minutes": 5,
                "auto_daily_exp": True,
                "do_coin": True,
                "coin_target": 5,
            })
            engine.reload_settings()
            self.assertEqual(engine.auto_daily_attempted_day, "")

            run_daily.return_value = {
                "ok": True,
                "day": today,
                "user": {"name": "投币号"},
                "ledger": {"login": True, "watch": True, "share": True, "coins_count": 5},
            }
            engine._maybe_schedule_daily(t0)
            engine.daily_thread.join(timeout=2)
            run_daily.assert_called_once()
            self.assertEqual(run_daily.call_args.kwargs["coin_target"], 5)
            self.assertEqual(engine.auto_daily_attempted_day, today)

    def test_execute_daily_sync_updates_account_forwards_manual_and_settles_once(self):
        from bilioshi.runtime import save_login

        save_login("sess-sync", "csrf-sync", self.root / "credentials.json")
        write_json(self.root / "settings.json", {
            "run_mode": "stable",
            "check_minutes": 5,
            "auto_watch": False,
            "notify_on_live": False,
            "auto_daily_exp": True,
        })
        engine = Engine(self.root, job=Mock(), account_id="uid-14")
        today = "2026-12-15"
        t0 = 1_765_764_000.0
        clock = [t0]

        run_calls = []
        status_calls = []

        def fake_run_daily(**kwargs):
            run_calls.append(kwargs)
            return {
                "ok": True,
                "day": today,
                "updated": clock[0],
                "user": {"name": "手动确认号", "level": 5},
                "ledger": {"login": True, "watch": False, "share": False, "coins_count": 0},
                "tasks": [{"task": "watch", "success": True, "submitted": True, "exp": 5}],
                "pending_settlement": True,
            }

        def fake_daily_status(**kwargs):
            status_calls.append(kwargs)
            return {
                "ok": True,
                "day": today,
                "updated": clock[0],
                "user": {"name": "手动确认号", "level": 5},
                "ledger": {"login": True, "watch": True, "share": True, "coins_count": 0},
                "pending_settlement": False,
            }

        with patch("desktop.engine.task_day", return_value=today), \
             patch("desktop.engine.time.time", side_effect=lambda: clock[0]), \
             patch.object(engine, "_daily_ready_at", return_value=t0 - 10), \
             patch.object(engine.application, "run_daily", side_effect=fake_run_daily), \
             patch.object(engine.application, "daily_status", side_effect=fake_daily_status):
            res = engine.execute_daily_sync(manual=True)
            self.assertTrue(res["ok"])
            self.assertEqual(len(run_calls), 1)
            self.assertTrue(run_calls[0].get("manual"))
            self.assertEqual(engine.account, "手动确认号")
            self.assertEqual(engine.account_checked_at, t0)
            self.assertTrue(engine._probe_verified_for_daily)
            snap = engine.snapshot()
            self.assertTrue(snap["account_confirmed"])
            self.assertAlmostEqual(snap["daily_next_run_at"], t0 + 20.0, places=1)

            # While waiting for settlement (< 20s), do NOT re-run tasks or call daily_status yet.
            clock[0] = t0 + 10.0
            engine._maybe_schedule_daily(clock[0])
            self.assertEqual(len(run_calls), 1)
            self.assertEqual(len(status_calls), 0)

            # At +21s, run ONE lightweight read-only daily_status() refresh without re-running tasks.
            clock[0] = t0 + 21.0
            engine._maybe_schedule_daily(clock[0])
            engine.daily_thread.join(timeout=2)
            self.assertEqual(len(run_calls), 1)
            self.assertEqual(len(status_calls), 1)
            self.assertTrue(engine.daily["ledger"]["share"])

            # Further ticks do NOT repeat daily_status() or re-run tasks now that ledger is complete.
            clock[0] = t0 + 60.0
            engine._maybe_schedule_daily(clock[0])
            self.assertEqual(len(run_calls), 1)
            self.assertEqual(len(status_calls), 1)



