"""Shared application entry for CLI adapters, desktop workers and manual actions."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import threading
import time
import urllib.parse
from . import heartbeat as live
from . import http
from . import runtime as _runtime
from .check_auth import check_login_profile
from .context import RuntimeContext, use_context
from .runtime import (
    EVENT_CONTEXT,
    append_event,
    data_dir,
    file_stat_signature,
    read_json,
    task_day,
    update_json,
)
from .members import load_account_members, load_members, validate_members, set_member_watch_mode
from .session_headers import session_headers
from .launch import watch_arguments
from .services.account_plan import effective_member_config, member_watch_mode
from .services.watch_progress import has_no_fans_medal
from . import safety

_DEFAULT_READ_JSON = read_json
OFFLINE_TASK_TTL = 1800


class AppContext:

    def __init__(self, root=None, *, observer=None, notify=None, gateway=live):
        self.root = Path(root) if root is not None else data_dir()
        self.runtime = RuntimeContext(self.root, observer, notify)
        self.gateway = gateway
        self._cred_lock = threading.Lock()
        self._cred_cache_key = None
        self._cred_cache_value = None

    def _read_credentials(self):
        path = self.root / "credentials.json"
        if read_json is not _DEFAULT_READ_JSON:
            return read_json(path, {})
        sig = file_stat_signature(path)
        if sig is None:
            with self._cred_lock:
                self._cred_cache_key = None
                self._cred_cache_value = None
            return {}
        key = (sig, id(_runtime.unseal))
        with self._cred_lock:
            if self._cred_cache_key == key and self._cred_cache_value is not None:
                return dict(self._cred_cache_value)
        saved = read_json(path, {})
        new_sig = file_stat_signature(path)
        if new_sig is not None and isinstance(saved, dict):
            with self._cred_lock:
                self._cred_cache_key = (new_sig, id(_runtime.unseal))
                self._cred_cache_value = dict(saved)
        return dict(saved) if isinstance(saved, dict) else saved

    def call(self, method, *args, **kwargs):
        with use_context(self.runtime):
            return getattr(self.gateway, method)(*args, **kwargs)

    def credentials(self):
        saved = self._read_credentials()
        if not saved.get("SESSDATA") or not saved.get("bili_jct"):
            raise ValueError("尚未配置登录凭证，请打开登录设置")
        return (saved["SESSDATA"], saved["bili_jct"])

    def run_watch(self, member, policy):
        effective = effective_member_config(policy, member)
        return self.call("main", watch_arguments(member, effective)) or 0

    def redo(
        self,
        room,
        uid,
        task_type="all",
        *,
        auto_wear=None,
        auto_revive=None,
        auto_danmaku_intimacy=None,
        auto_like=None,
    ):
        flags = {}
        for key, value in (
            ("auto_revive", auto_revive),
            ("auto_intimacy", auto_danmaku_intimacy),
            ("auto_like", auto_like),
        ):
            if value is not None:
                flags[key] = bool(value)
        if task_type == "custom":
            members = load_account_members(self.root) or load_members(self.root)
            member = next(
                (m for m in members if m["room"] == room or (uid and m["uid"] == uid)),
                None,
            )
            if member_watch_mode(member) in ("notify", "watch"):
                return {"success": False, "error": "此主播当前设为只提醒或只看播，已阻止公开互动。"}
            flags.setdefault("auto_revive", False)
            flags.setdefault("auto_intimacy", False)
            flags.setdefault("auto_like", False)
            needs_danmaku = flags["auto_revive"] or flags["auto_intimacy"]
        else:
            needs_danmaku = task_type != "like"
        if needs_danmaku and auto_wear is not False:
            should_wear = auto_wear
            if should_wear is None:
                try:
                    settings = read_json(self.root / "settings.json", {})
                    should_wear = settings.get("auto_wear", True) if isinstance(settings, dict) else True
                except (OSError, ValueError):
                    should_wear = True
            if should_wear and uid:
                try:
                    self.wear(uid)
                except Exception:
                    pass
        token = EVENT_CONTEXT.set({"source": "manual", "room_id": room})
        try:
            result = self.call(
                "redo_member_tasks", room, uid, *self.credentials(), task_type, **flags
            )
        finally:
            EVENT_CONTEXT.reset(token)
        append_event(
            self.root / "logs" / "activity.jsonl",
            {
                "type": "manual_room_action",
                "room": room,
                "ok": bool(result.get("success")),
                "summary": (
                    f"手动补做已确认：{task_type}"
                    if result.get("success")
                    else f"手动补做未确认：{str(result.get('error') or '部分任务未完成')[:100]}"
                ),
            },
        )
        return result

    def set_member_watch_mode(self, room, mode):
        return set_member_watch_mode(self.root, room, mode)

    def resolve(self, query):
        saved = self._read_credentials()
        return self.call(
            "resolve_anchor_info", query, saved.get("SESSDATA", ""), saved.get("bili_jct", "")
        )

    def resolve_candidates(self, query, *, limit=5):
        saved = self._read_credentials()
        return self.call(
            "resolve_anchor_candidates",
            query,
            saved.get("SESSDATA", ""),
            saved.get("bili_jct", ""),
            limit=limit,
        )

    def daily_status(self, *, do_coin=False, coin_target=5):
        from .services.daily_exp import check_daily_status

        credentials = self.credentials()
        with use_context(self.runtime):
            return check_daily_status(*credentials, do_coin=do_coin, coin_target=coin_target)

    def run_daily(
        self,
        *,
        do_coin=False,
        coin_target=5,
        prefer_medals=True,
        coin_with_like=False,
        only_task=None,
        members=None,
        manual=False,
        candidate_videos=None,
        coin_quota=None,
    ):
        from .services.daily_exp import run_daily_tasks

        credentials = self.credentials()
        with use_context(self.runtime):
            if members is None:
                members = load_members(self.root)
            return run_daily_tasks(
                *credentials,
                do_coin=do_coin,
                coin_target=coin_target,
                prefer_medals=prefer_medals,
                coin_with_like=coin_with_like,
                only_task=only_task,
                members=members,
                manual=manual,
                candidate_videos=candidate_videos,
                coin_quota=coin_quota,
            )

    def preview_daily(self, *, only_task=None, members=None):
        from .services.daily_preview import build_daily_preview

        credentials = self.credentials()
        if members is None:
            members = load_members(self.root)
        config = read_json(self.root / "settings.json", {}) or {}
        with use_context(self.runtime):
            return build_daily_preview(
                self.root, credentials, config, members, only_task=only_task
            )

    def preview_coin(self, *, quantity=1, with_like=False, members=None):
        from .services.daily_preview import build_coin_preview

        credentials = self.credentials()
        if members is None:
            members = load_members(self.root)
        config = read_json(self.root / "settings.json", {}) or {}
        with use_context(self.runtime):
            return build_coin_preview(
                self.root,
                credentials,
                config,
                members,
                quantity=quantity,
                with_like=with_like,
            )

    def validate_credentials_profile(self, sessdata, bili_jct):
        from .credentials import parse_login_import
        import json

        try:
            parse_login_import(json.dumps({"SESSDATA": sessdata, "bili_jct": bili_jct}))
        except ValueError:
            return False, "凭证格式不正确，请重新扫码或检查输入", {}
        with use_context(self.runtime):
            return check_login_profile(sessdata, bili_jct)

    def validate_credentials(self, sessdata, bili_jct):
        valid, message, _profile = self.validate_credentials_profile(sessdata, bili_jct)
        return valid, message

    def account_profile(self):
        """Resolve the public profile of the saved login without exposing credentials."""
        try:
            valid, _message, profile = self.validate_credentials_profile(*self.credentials())
        except (OSError, ValueError, RuntimeError):
            return {}
        return profile if valid else {}

    def safety_status(self):
        try:
            saved = self._read_credentials()
        except RuntimeError:
            return {
                "blocked": True,
                "kind": "credentials",
                "reason": "凭证无法解密，请重新扫码登录",
            }
        sessdata = saved.get("SESSDATA")
        hold = safety.status(sessdata, self.root)
        mult = safety.pace_multiplier(sessdata, self.root)
        if mult > 1.0:
            hold["pace_multiplier"] = mult
        prob = safety.probation_until(sessdata, self.root)
        if prob > 0:
            hold["probation_until"] = prob
        return hold

    def room_safety_blocks(self):
        try:
            saved = self._read_credentials()
        except RuntimeError:
            return {}
        return safety.room_blocks(saved.get("SESSDATA"), self.root)

    def clear_room_safety_block(self, room, capability=None):
        credentials = self.credentials()
        cleared = safety.clear_room_block(credentials[0], room, capability, root=self.root)
        if cleared:
            return True, "已解除该直播间的互动限制"
        return False, "该直播间当前没有生效中的互动限制"

    def resume_safety(self, confirmed=False):
        credentials = self.credentials()
        hold = self.safety_status()
        if hold.get("until") or hold.get("kind") == "auth":
            return safety.resume(credentials[0], confirmed=confirmed, root=self.root)
        if not confirmed:
            return False, "请先在平台处理异常并确认"
        ok, message = self.validate_credentials(*credentials)
        if not ok:
            return False, "登录或平台验证未通过，保护暂停保留"
        return safety.resume(credentials[0], confirmed=True, root=self.root)

    def _probe_live_endpoints(self, sessdata, bili_jct, hold):
        """Query read-only live endpoints with safety_probe=True to test current risk state."""
        checks = []
        summary = "账号状态检测通过：登录状态与平台查询均返回正常"
        with use_context(self.runtime):
            members = load_members(self.root)
            op_room = str((hold.get("operation") or {}).get("room") or "")
            target = next((m for m in members if str(m.get("room")) == op_room), None) or (
                members[0] if members else None
            )
            if not target:
                return checks, True, False, summary
            room = str(target["room"])
            uid = str(target["uid"])
            status_resp = http.request_json(
                "https://api.live.bilibili.com/room/v1/Room/get_status_info_by_uids",
                {
                    **session_headers(sessdata, bili_jct, f"https://live.bilibili.com/{room}"),
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                data=urllib.parse.urlencode([("uids[]", uid)]).encode("utf-8"),
                safety_probe=True,
            )
            status_ok = status_resp.get("code") == 0
            status_code = status_resp.get("code")
            status_msg = str(status_resp.get("message") or "").strip()
            checks.append(
                {
                    "name": "直播状态查询",
                    "ok": status_ok,
                    "code": status_code,
                    "detail": (
                        f"正常（{target.get('name', room)}）"
                        if status_ok
                        else f"{status_msg or '请求异常'}"
                    ),
                }
            )
            params = {
                "csrf": bili_jct,
                "platform": "pc",
                "room_id": room,
                "scene": "club",
                "target_id": uid,
                "web_location": "444.260",
            }
            club_url = (
                "https://api.live.bilibili.com/xlive/app-ucenter/v1/fansMedal/GetActivatedMedalInfo?"
                + urllib.parse.urlencode(params)
            )
            club_resp = http.request_json(
                club_url,
                session_headers(sessdata, bili_jct, f"https://live.bilibili.com/{room}"),
                safety_probe=True,
            )
            club_ok = club_resp.get("code") == 0
            club_code = club_resp.get("code")
            club_msg = str(club_resp.get("message") or "").strip()
            checks.append(
                {
                    "name": "粉丝团状态查询",
                    "ok": club_ok,
                    "code": club_code,
                    "detail": "返回正常" if club_ok else f"{club_msg or '请求异常'}",
                }
            )
            for resp in (status_resp, club_resp):
                if resp.get("code") in (-101, -111) or resp.get("error_kind") == "auth":
                    safety.hold_account(
                        sessdata,
                        "auth",
                        "登录已失效，请重新扫码登录",
                        code=resp.get("code"),
                        operation=hold.get("operation"),
                        raw_message=str(resp.get("message") or ""),
                        root=self.root,
                    )
                    return checks, False, True, "登录会话已失效，请重新扫码登录"
            if status_ok and club_ok:
                return checks, True, False, summary
            if {status_code, club_code} & {-352, -412, 412}:
                return checks, False, False, "账号状态检测仍受平台验证限制，请先在网页端完成验证后重试"
            failed = next((item for item in checks if not item["ok"]), None)
            return (
                checks,
                False,
                False,
                f"{failed['name']}未通过：{failed['detail']}" if failed else "账号状态检测未通过",
            )

    def _probe_daily_endpoints(self, sessdata, bili_jct, hold):
        """Query read-only main-site daily reward endpoint with safety_probe=True."""
        checks = []
        with use_context(self.runtime):
            resp = http.request_json(
                "https://api.bilibili.com/x/member/web/exp/reward",
                session_headers(sessdata, bili_jct, "https://account.bilibili.com/"),
                safety_probe=True,
            )
            code = resp.get("code")
            ok = code == 0
            msg = str(resp.get("message") or "").strip()
            checks.append(
                {
                    "name": "每日任务进度查询",
                    "ok": ok,
                    "code": code,
                    "detail": "返回正常" if ok else f"{msg or '请求异常'}",
                }
            )
            if code in (-101, -111) or resp.get("error_kind") == "auth":
                safety.hold_account(
                    sessdata,
                    "auth",
                    "登录已失效，请重新扫码登录",
                    code=code,
                    operation=hold.get("operation"),
                    raw_message=msg,
                    root=self.root,
                )
                return checks, False, True, "登录会话已失效，请重新扫码登录"
            if ok:
                return checks, True, False, "账号状态检测通过：登录状态与主站日常接口均返回正常"
            if code in (-352, -412, 412, -403, 403):
                return checks, False, False, "主站接口仍受平台限制，请稍后重试或在网页端确认账号状态"
            return checks, False, False, f"每日任务进度查询未通过：{msg or '请求异常'}"

    def probe_safety(self, *, auto=False, auto_resume=False):
        """Run read-only live checks against the active safety hold and optionally recover."""
        hold = self.safety_status()
        if not hold.get("blocked"):
            return {
                "ok": True, "passed": True, "resumed": False,
                "hold": hold, "summary": "当前没有保护暂停", "checks": [],
            }
        if hold.get("kind") == "credentials":
            return {
                "ok": False, "passed": False, "resumed": False, "hold": hold,
                "summary": "凭证无法解密，请重新扫码登录",
                "checks": [{"name": "凭证解密", "ok": False, "detail": "需要重新扫码登录"}],
            }
        try:
            sessdata, bili_jct = self.credentials()
        except ValueError as exc:
            return {"ok": False, "passed": False, "resumed": False, "hold": hold, "summary": str(exc), "checks": []}

        valid, msg, profile = self.validate_credentials_profile(sessdata, bili_jct)
        checks = [{"name": "账号会话", "ok": bool(valid), "detail": msg or ("登录有效" if valid else "会话验证失败")}]
        if not valid:
            err_kind = profile.get("error_kind") if isinstance(profile, dict) else None
            is_auth_invalid = (
                err_kind == "auth"
                if err_kind is not None
                else not str(msg).startswith("认证接口请求失败")
            )
            if is_auth_invalid:
                safety.hold_account(
                    sessdata, "auth", "登录已失效，请重新扫码登录",
                    code=-101, operation=hold.get("operation"), raw_message=str(msg or ""), root=self.root,
                )
                return {
                    "ok": False, "passed": False, "resumed": False,
                    "hold": self.safety_status(), "summary": f"会话验证失败：{msg}", "checks": checks,
                }
            updated = safety.record_probe(
                sessdata, checks, passed=False, summary=str(msg or "网络请求失败"), auto=auto, root=self.root
            )
            return {
                "ok": True, "passed": False, "resumed": False,
                "hold": updated, "summary": str(msg or "网络请求失败"), "checks": checks,
            }

        op_kind = (hold.get("operation") or {}).get("kind")
        if op_kind in safety.DAILY_EXP_OPS:
            live_checks, all_passed, auth_failed, summary = self._probe_daily_endpoints(sessdata, bili_jct, hold)
        else:
            live_checks, all_passed, auth_failed, summary = self._probe_live_endpoints(sessdata, bili_jct, hold)
        checks.extend(live_checks)
        if auth_failed:
            return {
                "ok": False, "passed": False, "resumed": False,
                "hold": self.safety_status(), "summary": summary, "checks": checks,
            }

        safety.record_probe(sessdata, checks, passed=all_passed, summary=summary, auto=auto, root=self.root)
        resumed = False
        if all_passed:
            if auto and hold.get("kind") in safety.AUTO_PROBE_DELAYS and not hold.get("until"):
                ok_resume, resume_msg = safety.auto_resume(sessdata, checks, summary=summary, root=self.root)
                resumed = bool(ok_resume)
                summary = resume_msg
            elif auto_resume and not hold.get("until") and hold.get("kind") != "auth":
                ok_resume, resume_msg = self.resume_safety(confirmed=True)
                resumed = bool(ok_resume)
                if ok_resume:
                    summary = resume_msg

        return {
            "ok": True, "passed": all_passed, "resumed": resumed,
            "hold": self.safety_status(), "summary": summary, "checks": checks,
        }

    def add_members(self, additions):
        cleaned = []
        for member in additions:
            item = {key: member[key] for key in ("name", "uid", "room")}
            if member_watch_mode(member) != "account":
                item["watch_mode"] = member_watch_mode(member)
            cleaned.append(item)
        additions = cleaned

        def change(saved):
            members = list(saved or [])
            existing = {m["room"] for m in members}
            for member in additions:
                if member["room"] not in existing:
                    members.append(member)
                    existing.add(member["room"])
            return validate_members(members)

        return update_json(self.root / "members.json", change, [])

    def remove_member(self, room):
        return update_json(
            self.root / "members.json",
            lambda members: [m for m in members if m["room"] != room],
            [],
        )

    def remove_members(self, rooms):
        targets = set(rooms)
        removed = [0]

        def change(members):
            before = len(members)
            kept = [m for m in members if m["room"] not in targets]
            removed[0] = before - len(kept)
            return kept

        update_json(self.root / "members.json", change, [])
        return removed[0]

    def medals(self):
        return self.call("get_all_user_medals", *self.credentials())

    def wear(self, uid):
        credentials = self.credentials()
        medals = self.call("get_my_medals", *credentials)
        info = medals.get(uid) or medals.get(str(uid))
        if not info or not info.get("medal_id"):
            return "no_medal"
        return "ok" if self.call("wear_medal", info["medal_id"], *credentials) else "fail"

    def probe(self, members, *, previous_tasks=None, previous_statuses=None, force_all_tasks=False):
        credentials = self.credentials()
        hold = self.safety_status()
        if safety.blocks_watch(hold):
            return {"error": hold["reason"], "safety": hold}
        valid, message, profile = self.validate_credentials_profile(*credentials)
        if not valid:
            err_kind = profile.get("error_kind") if isinstance(profile, dict) else None
            auth_invalid = (
                err_kind == "auth"
                if err_kind is not None
                else not str(message).startswith("认证接口请求失败")
            )
            return {
                "error": f"登录验证失败：{message}",
                "auth_invalid": auth_invalid,
            }
        def _fetch_medals():
            fetched = self.call("get_my_medals", *credentials)
            return fetched, time.time()

        # Fan-medal counters are fetched in parallel with live statuses and task
        # queries; growth samples use the timestamp recorded right after medals
        # return rather than the end of the whole probe.
        with ThreadPoolExecutor(max_workers=2) as pool:
            medals_fut = pool.submit(_fetch_medals)
            statuses = self.call("check_live_status", [m["room"] for m in members], *credentials)
            tasks, errors = self._query_tasks(
                members,
                credentials,
                statuses=statuses,
                previous_tasks=previous_tasks,
                previous_statuses=previous_statuses,
                force_all_tasks=force_all_tasks,
            )
            medals, medals_at = medals_fut.result()
        missing = [m["name"] for m in members if m["room"] not in statuses]
        result = {
            "statuses": statuses,
            "account": message,
            "medals": medals,
            "medals_at": medals_at,
            "tasks": tasks,
            "task_errors": errors,
            "observed": time.time(),
            "warning": "无法查询：" + "、".join(missing) if missing else "",
        }
        self.call(
            "_log",
            {
                "type": "check",
                "source": "desktop",
                "live": [
                    {"name": m["name"], "title": statuses[m["room"]].get("title", "")}
                    for m in members
                    if statuses.get(m["room"], {}).get("live_status") == 1
                ],
                "offline": [
                    m["name"]
                    for m in members
                    if statuses.get(m["room"], {}).get("live_status") in (0, 2)
                ],
                "unknown": missing,
            },
        )
        return result

    def _query_one_task(self, member, credentials):
        club = self.call("get_fans_club_task_info", member["room"], member["uid"], *credentials)
        key = str(member["room"])
        if not club:
            return key, None, "任务进度查询失败"
        entry = {
            "tasks": club.get("task_info") or [],
            "has_medal": not has_no_fans_medal(club),
            "intimacy": club.get("intimacy", 0),
            "next_intimacy": club.get("next_intimacy", 0),
            "task_light_days": club.get("task_light_days", 0),
            "is_lighted": club.get("is_lighted", False),
            "reach_free_intimacy_limit": bool(club.get("reach_free_intimacy_limit", False)),
            "updated": time.time(),
            "day": task_day(),
        }
        free_intimacy = club.get("free_intimacy")
        if isinstance(free_intimacy, int) and not isinstance(free_intimacy, bool):
            entry["free_intimacy"] = free_intimacy
        return key, entry, None

    def _query_tasks(
        self,
        members,
        credentials,
        *,
        statuses=None,
        previous_tasks=None,
        previous_statuses=None,
        force_all_tasks=False,
    ):
        tasks, errors = ({}, {})
        to_query = []
        now = time.time()
        today = task_day()
        use_cache = isinstance(previous_tasks, dict) and not force_all_tasks
        for member in members:
            key = str(member["room"])
            if use_cache:
                cur_live = (statuses or {}).get(member["room"], {}).get("live_status")
                prev_live = (previous_statuses or {}).get(key, {}).get("live_status")
                prev_entry = previous_tasks.get(key)
                if (
                    cur_live in (0, 2)
                    and prev_live in (0, 2)
                    and isinstance(prev_entry, dict)
                    and prev_entry.get("day") == today
                    and (now - float(prev_entry.get("updated") or 0)) < OFFLINE_TASK_TTL
                    and isinstance(prev_entry.get("tasks"), list)
                ):
                    tasks[key] = prev_entry
                    continue
            to_query.append(member)
        if len(to_query) <= 1:
            results = [self._query_one_task(member, credentials) for member in to_query]
        else:
            with ThreadPoolExecutor(max_workers=min(6, len(to_query))) as pool:
                results = list(
                    pool.map(lambda member: self._query_one_task(member, credentials), to_query)
                )
        for key, task_entry, error in results:
            if error:
                errors[key] = error
            else:
                tasks[key] = task_entry
        return (tasks, errors)
