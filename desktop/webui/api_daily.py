"""Daily EXP, fan-medal sync, member resolution, and avatar endpoints mixin for Api."""

import logging
from pathlib import Path
import sys
import threading
import time

from bilioshi.accounts import ALL_ACCOUNTS
from bilioshi.application import AppContext
from bilioshi.runtime import read_json
from desktop.storage import load_config
from desktop.webui.api_helpers import _png_bytes_uri, _png_uri, _positive_id, _signature


class _ApiDailyMixin:
    def resolve_member(self, query, account_id=None):
        if not isinstance(query, str) or not query.strip():
            return {"ok": False, "error": "请输入房间号、UID、主播昵称或链接。"}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在或已被移除。"}

        def resolve():
            app = target["app"]
            res = app.resolve_candidates(query.strip())
            if isinstance(res, dict) and "type" in res:
                if res["type"] == "found":
                    return {"ok": True, "member": res["data"]}
                if res["type"] == "multiple":
                    return {"ok": True, "candidates": res["data"]}
                return {"ok": False, "error": res.get("message") or "没有找到对应主播。"}
            info = res if isinstance(res, dict) else app.resolve(query.strip())
            return {"ok": True, "member": info} if info else {
                "ok": False, "error": "没有找到对应主播，请核对房间号、昵称或链接。"}

        return self._run("resolve", resolve, mutating=False, allow_without_engine=True)

    def add_member(self, query, account_id=None):
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在或已被移除。"}
        if isinstance(query, dict):
            try:
                uid = _positive_id(query.get("uid"))
                room = _positive_id(query.get("room") or query.get("room_id"))
            except ValueError:
                return {"ok": False, "error": "所选主播尚未开通直播间，无法添加到直播总览。"}
            name = str(query.get("name") or f"主播_{uid}").strip()
            candidate = {"uid": uid, "room": room, "name": name}

            def add_selected():
                target["app"].add_members([candidate])
                self._reload_target_members(target)
                self._write_activity(target["root"], {
                    "type": "members_changed", "source": "manual",
                    "summary": f"添加主播 {candidate['name']}（房间 {candidate['room']}）",
                })
                return {"ok": True, "member": candidate, "account_id": target["id"]}

            return self._run("add", add_selected, allow_without_engine=True)

        if not isinstance(query, str) or not query.strip():
            return {"ok": False, "error": "请输入房间号、UID、主播昵称或链接。"}

        def add():
            info = target["app"].resolve(query.strip())
            if not info:
                return {"ok": False, "error": "没有找到对应主播，请核对房间号、昵称或链接。"}
            target["app"].add_members([info])
            self._reload_target_members(target)
            self._write_activity(target["root"], {
                "type": "members_changed", "source": "manual",
                "summary": f"添加主播 {info.get('name', '')}（房间 {info.get('room', '')}）",
            })
            return {"ok": True, "member": info, "account_id": target["id"]}

        return self._run("add", add, allow_without_engine=True)

    def _cancel_settle_timers(self):
        with self._state:
            timers = list(self._settle_timers.values())
            self._settle_timers.clear()
        for timer in timers:
            try:
                timer.cancel()
            except Exception:
                pass

    def _schedule_inactive_daily_settle(self, account_id, account_root, do_coin, coin_target):
        if self._closing.is_set():
            return
        timer_key = account_id or str(account_root)
        delay = max(0.0, float(self._inactive_daily_settle_delay))

        def settle():
            with self._state:
                if self._settle_timers.get(timer_key) is timer:
                    self._settle_timers.pop(timer_key, None)
            if self._closing.is_set():
                return
            if self._host is not None and account_id:
                live_engine = self._host.engine_for(account_id)
                if live_engine is not None and not live_engine.suspended:
                    return
            if self._store is not None and account_id:
                try:
                    if not self._store.has(account_id) or not self._store.has_credentials(account_id):
                        return
                except Exception:
                    return
            try:
                sys.modules["desktop.webui.api"].AppContext(account_root).daily_status(do_coin=do_coin, coin_target=coin_target)
            except Exception:
                logging.exception("Inactive daily settlement refresh failed account_id=%s", account_id)
                return
            try:
                self._ui.push_now()
            except Exception:
                pass

        timer = threading.Timer(delay, settle)
        timer.daemon = True
        timer.name = f"daily-settle-{account_id or 'default'}"
        with self._state:
            if self._closing.is_set():
                return
            previous = self._settle_timers.pop(timer_key, None)
            self._settle_timers[timer_key] = timer
        if previous is not None:
            previous.cancel()
        timer.start()

    def _execute_daily_for_target(
        self, account_id=None, *, only_task=None, refresh_only=False, manual=True,
        candidate_videos=None, coin_quota=None, coin_with_like=None,
    ):
        target_id = account_id or self._view_account_id() or self._active_account_id()
        if target_id == ALL_ACCOUNTS:
            target_id = self._active_account_id()
        engine = None
        if self._host is not None and target_id:
            if not self._store.has(target_id):
                return None, "账号不存在或已被移除。"
            candidate = self._host.engine_for(target_id)
            if candidate is not None and not candidate.suspended:
                engine = candidate
        elif self._engine is not None:
            engine = self._engine
        if engine is not None:
            if candidate_videos is None and coin_quota is None:
                return engine.execute_daily_sync(
                    only_task=only_task, refresh_only=refresh_only, manual=manual,
                ), ""
            extra = {}
            if candidate_videos is not None:
                extra["candidate_videos"] = candidate_videos
            if coin_quota is not None:
                extra["coin_quota"] = coin_quota
            if coin_with_like is not None:
                extra["coin_with_like"] = bool(coin_with_like)
            return engine.execute_daily_sync(
                only_task=only_task, refresh_only=refresh_only, manual=manual, **extra,
            ), ""
        if self._store is not None:
            if not target_id or not self._store.has(target_id):
                return None, "请先选择或登录 B 站账号。"
            if not self._store.has_credentials(target_id):
                return None, "此账号尚未登录或登录已失效，请先扫码登录。"
            target_root = self._store.account_root(target_id)
        else:
            target_root = self._root
        if not (target_root / "settings.json").exists():
            from desktop.storage import initialize

            initialize(target_root, [])
        running_key = target_id or ""
        if running_key:
            with self._state:
                self._inactive_daily_running.add(running_key)
            self._ui.push_now()
        do_coin = False
        coin_target = 5
        try:
            config, members = load_config(target_root)
            app = sys.modules["desktop.webui.api"].AppContext(target_root)
            do_coin = bool(config.get("do_coin", False))
            coin_target = max(0, min(5, int(config.get("coin_target", 5) or 0)))
            if refresh_only:
                res = app.daily_status(do_coin=do_coin, coin_target=coin_target)
            else:
                extra = {}
                if candidate_videos is not None and coin_quota is None:
                    do_coin = False
                    coin_target = 0
                    extra["candidate_videos"] = candidate_videos
                elif coin_quota is not None:
                    do_coin = True
                    extra["candidate_videos"] = candidate_videos or []
                    extra["coin_quota"] = coin_quota
                run_kwargs = {
                    "do_coin": do_coin, "coin_target": coin_target,
                    "prefer_medals": bool(config.get("prefer_medals", True)),
                    "coin_with_like": (
                        bool(coin_with_like) if coin_with_like is not None
                        else bool(config.get("coin_with_like", False))
                    ),
                    "only_task": only_task, "members": members, "manual": manual,
                }
                res = app.run_daily(**run_kwargs, **extra)
        finally:
            if running_key:
                with self._state:
                    self._inactive_daily_running.discard(running_key)
        if not refresh_only and isinstance(res, dict) and res.get("pending_settlement"):
            self._schedule_inactive_daily_settle(running_key, target_root, do_coin, coin_target)
        return res, ""

    def refresh_daily(self, account_id=None):
        def refresh():
            res, err = self._execute_daily_for_target(account_id, refresh_only=True)
            if err:
                return {"ok": False, "error": err}
            if not isinstance(res, dict):
                return {"ok": False, "error": "无法读取今日签到进度，稍后重试。"}
            ok = bool(res.get("ok"))
            return {
                "ok": ok,
                "daily": res,
                **({"message": "今日进度已更新"} if ok else {"error": res.get("error") or "读取今日进度失败"}),
            }

        return self._run("refresh_daily", refresh, mutating=False, allow_without_engine=True)

    def run_daily(self, only_task=None, account_id=None, preview_token=None):
        if not preview_token:
            return {
                "ok": False,
                "needs_preview": True,
                "error": "请先预览并确认本次签到内容；投币请使用投币预览。",
            }
        return self.confirm_daily_preview(preview_token, account_id)

    def _fetch_medals(self, account_id=None):
        target = self._account_target(account_id)
        if not target:
            raise ValueError("账号不存在")
        root = Path(target["root"])
        signature = _signature(root / "credentials.json")
        medals = target["app"].medals()
        if signature != _signature(root / "credentials.json"):
            raise ValueError("Login changed while fetching medals")
        members = read_json(root / "members.json", [])
        watched = {member["room"] for member in members}
        rows = [{**member, "watched": member["room"] in watched} for member in medals]
        rows.sort(key=lambda row: (row["watched"], -int(row.get("level") or 0), row["room"]))
        with self._cache_lock:
            caches = getattr(self, "_medals_caches", None)
            if caches is None:
                caches = self._medals_caches = {}
            caches[(str(root), signature)] = rows
        return rows

    def medals(self, account_id=None):
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}

        def fetch():
            try:
                return {"ok": True, "medals": self._fetch_medals(target["id"])}
            except (ValueError, RuntimeError):
                logging.exception("Fetching medal list failed")
                return {"ok": False, "need_login": True, "error": "粉丝牌读取失败，请检查登录和网络后重试。"}

        return self._run(f"medals:{target['id']}", fetch, mutating=False, allow_without_engine=True)

    def import_medals(self, uids, account_id=None):
        try:
            if not isinstance(uids, list) or not uids:
                raise ValueError("No selection")
            selected = {_positive_id(uid) for uid in uids}
        except ValueError:
            return {"ok": False, "error": "请选择有效的粉丝牌主播。"}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}

        def import_selected():
            root = Path(target["root"])
            signature = _signature(root / "credentials.json")
            with self._cache_lock:
                rows = getattr(self, "_medals_caches", {}).get((str(root), signature))
            if rows is None:
                rows = self._fetch_medals(target["id"])
            members = read_json(root / "members.json", [])
            watched = {member["room"] for member in members}
            additions = [member for member in rows if member["uid"] in selected and member["room"] not in watched]
            if not additions:
                return {"ok": False, "error": "没有可导入的新主播。"}
            target["app"].add_members(additions)
            self._reload_target_members(target)
            self._write_activity(root, {
                "type": "members_changed", "source": "manual",
                "summary": f"从粉丝牌同步导入 {len(additions)} 位主播",
            })
            return {"ok": True, "count": len(additions), "account_id": target["id"]}

        return self._run("import", import_selected, allow_without_engine=True)

    def _member_uids(self, root):
        key = str(root)
        members_path = Path(root) / "members.json"
        sig = _signature(members_path)
        if sig is not None:
            with self._cache_lock:
                cached = self._member_uids_cache.get(key)
                if cached is not None and cached[0] == sig:
                    return cached[1]
        _config, members = load_config(root)
        uids = frozenset(member.get("uid") for member in members if member.get("uid"))
        new_sig = _signature(members_path)
        if new_sig is not None:
            with self._cache_lock:
                if len(self._member_uids_cache) >= 32:
                    self._member_uids_cache.clear()
                self._member_uids_cache[key] = (new_sig, uids)
        return uids

    @staticmethod
    def _avatar_data_uri(root, uid, url=""):
        from desktop import avatars as avatars_mod

        if avatars_mod.load_avatar is avatars_mod._DEFAULT_LOAD_AVATAR:
            return _png_bytes_uri(avatars_mod.load_avatar_png_bytes(root, uid, url))
        image = avatars_mod.load_avatar(root, uid, url)
        try:
            return _png_uri(image)
        finally:
            image.close()

    def avatar(self, uid, url="", account_id=None):
        try:
            uid = _positive_id(uid)
        except ValueError:
            return {"ok": False, "error": "主播编号无效。"}
        target_id = account_id or self._view_account_id()
        try:
            root = self._account_root(target_id)
        except Exception:
            return {"ok": False, "error": "账号不存在或已被移除。"}

        def fetch():
            # The renderer cannot turn this endpoint into arbitrary URL/UID IO.
            try:
                uids = self._member_uids(root)
            except (OSError, ValueError):
                return {"ok": False, "error": "账号设置无法读取。"}
            if uid not in uids:
                return {"ok": False, "error": "该主播已不在关注列表中。"}
            key = ("anchor", uid)
            with self._cache_lock:
                cached = self._avatars.get(key)
                snap = self._last_snapshot or {}
                public_url = next((row.get("avatar_url", "") for row in snap.get("rows", [])
                                   if row.get("uid") == uid), "")
                if cached and time.monotonic() - cached[0] < 86400:
                    self._avatars.move_to_end(key)
                    return {"ok": True, "data_uri": cached[1]}
            data_uri = self._avatar_data_uri(root, uid, public_url or url)
            with self._cache_lock:
                self._avatars[key] = time.monotonic(), data_uri
                while len(self._avatars) > 128:
                    self._avatars.popitem(last=False)
            return {"ok": True, "data_uri": data_uri}

        return self._run(f"avatar:{target_id}:{uid}", fetch, mutating=False, allow_without_engine=True)

    def account_avatar(self, account_id=None):
        """The requested account's public avatar; the renderer never supplies a UID."""
        target_id = account_id or self._view_account_id() or self._active_account_id()
        if target_id == ALL_ACCOUNTS:
            target_id = self._active_account_id()
        try:
            root = self._account_root(target_id)
        except Exception:
            return {"ok": False, "error": "账号不存在或已被移除。"}

        def fetch():
            try:
                if self._store is not None and target_id:
                    present = self._store.has_credentials(target_id)
                else:
                    present, _error = self._credentials_present()
            except (OSError, ValueError, RuntimeError):
                return {"ok": False}
            if not present:
                return {"ok": False}
            from desktop.avatars import file_token, read_account_profile, save_account_profile

            binding = file_token(root / "credentials.json")
            profile = read_account_profile(root, binding)
            if not profile and self._engine is not None and target_id == self._active_account_id():
                approved = self._engine.application.account_profile()
                if approved and approved.get("uid"):
                    profile = {"uid": approved["uid"], "face": approved.get("face", "")}
                    save_account_profile(root, profile["uid"], profile["face"], binding)
            if not profile:
                return {"ok": False}
            uid = profile["uid"]
            key = (target_id, "account", uid)
            with self._cache_lock:
                cached = self._avatars.get(key)
                if cached and time.monotonic() - cached[0] < 86400:
                    self._avatars.move_to_end(key)
                    return {"ok": True, "data_uri": cached[1]}
            data_uri = self._avatar_data_uri(root, uid, profile["face"])
            with self._cache_lock:
                self._avatars[key] = (time.monotonic(), data_uri)
                while len(self._avatars) > 128:
                    self._avatars.popitem(last=False)
            return {"ok": True, "data_uri": data_uri}

        return self._run(f"account_avatar:{target_id}", fetch, mutating=False, allow_without_engine=True)

