"""Account plan, room scope, onboarding and activity endpoints."""

from pathlib import Path
import time

from bilioshi.members import load_account_members
from bilioshi.runtime import read_json, update_json
from bilioshi.services.account_plan import (
    account_plan_summary,
    preset_settings,
    validate_onboarding,
)
from bilioshi.services.activity_log import load_activity
from desktop.storage import load_config
from desktop.webui.api_helpers import _SETTING_FLAGS, _positive_id, _public
from desktop.webui.api_previews import _ApiPreviewMixin


class _ApiPlanMixin(_ApiPreviewMixin):
    def preview_auto_coin(self, changes, account_id=None):
        allowed = {*_SETTING_FLAGS, "coin_target"}
        if not isinstance(changes, dict) or not changes or set(changes) - allowed:
            return {"ok": False, "error": "自动投币设置格式无效。"}
        for key, value in changes.items():
            if key != "coin_target" and type(value) is not bool:
                return {"ok": False, "error": "自动投币开关设置无效，请重新勾选后保存。"}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}
        try:
            config, _ = load_config(target["root"])
        except (OSError, ValueError) as exc:
            return {"ok": False, "error": str(exc)}
        merged = {**config, **changes}
        old_max = int(config.get("coin_target", 5) or 0) if config.get("do_coin") else 0
        new_max = int(merged.get("coin_target", 5) or 0) if merged.get("do_coin") else 0
        if not 0 <= new_max <= 5 or (new_max > 0 and "coin_target" not in merged):
            return {"ok": False, "error": "每日自动投币需为 0 到 5 枚。"}
        watched = {
            key: bool(merged.get(key))
            for key in ("auto_daily_exp", "do_coin", "prefer_medals", "coin_with_like")
        }
        watched["coin_target"] = int(merged.get("coin_target", 5) or 0)
        token = self._previews.issue("auto_coin", target["id"], {
            "account_id": target["id"], "settings": watched
        })
        return {
            "ok": True, "token": token, "account_id": target["id"], "account_name": target["name"],
            "old_max": old_max, "new_max": new_max, "prefer_medals": watched["prefer_medals"],
            "coin_with_like": watched["coin_with_like"],
        }

    def apply_account_plan(self, payload, account_id=None):
        if not isinstance(payload, dict):
            return {"ok": False, "error": "运行计划格式无效。"}
        mode = payload.get("mode")
        try:
            preset = preset_settings(mode)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        daily = payload.get("auto_daily_exp", True)
        start_now = payload.get("start_now", None)
        confirmed = payload.get("confirm_interactions", False)
        if type(daily) is not bool or (start_now is not None and type(start_now) is not bool):
            return {"ok": False, "error": "计划开关设置无效，请重新选择。"}
        if mode == "interact" and confirmed is not True:
            return {
                "ok": False, "needs_confirmation": True,
                "error": "选择观看与互动前，请确认公开弹幕和佩戴粉丝牌授权。",
            }
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}

        def save():
            updates = {**preset, "auto_daily_exp": daily}
            update_json(target["root"] / "settings.json", lambda cfg: {**(cfg or {}), **updates}, {})
            mode_label = account_plan_summary(updates)["mode_label"]
            self._write_activity(target["root"], {
                "type": "plan_changed", "source": "manual",
                "summary": f"运行计划调整为 {mode_label}；每日签到{'开启' if daily else '关闭'}",
            })
            self._reload_target_members(target)
            return {"ok": True, **updates}

        result = self._run("settings", save, allow_without_engine=True)
        if not result.get("ok"):
            return result
        started = None
        if start_now is not None and self._host is not None and target["id"]:
            try:
                self._host.set_account_running(target["id"], bool(start_now))
                started = bool(start_now)
            except Exception as exc:
                return {"ok": False, "saved": True, "error": f"计划已保存，但运行状态未改变：{_public(str(exc))}"}
            self._sync_active()
            self._ui.push_now()
        summary = account_plan_summary({**preset, "auto_daily_exp": daily}, running=bool(started), paused=False)
        return {"ok": True, "message": f"已保存「{target['name']}」的计划：{summary['scope_text']}", "summary": summary}

    def set_member_watch_mode(self, room, mode, account_id=None):
        try:
            room = _positive_id(room)
        except ValueError:
            return {"ok": False, "error": "直播间编号无效。"}
        if mode not in ("account", "notify", "watch"):
            return {"ok": False, "error": "主播运行范围无效。"}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}

        def save():
            target["app"].set_member_watch_mode(room, mode)
            self._reload_target_members(target)
            labels = {"account": "按账号计划", "notify": "只提醒", "watch": "只看播"}
            self._write_activity(target["root"], {
                "type": "room_scope_changed", "room": room, "source": "manual",
                "summary": f"房间运行范围调整为「{labels[mode]}」",
            })
            return {"ok": True, "mode": mode, "message": f"已设为「{labels[mode]}」，仅作用于当前房间。"}

        return self._run("room_scope", save, allow_without_engine=True)

    @staticmethod
    def _onboarding_path(target):
        return Path(target["root"]) / "state" / "onboarding.json"

    def onboarding_state(self, account_id=None):
        target = self._account_target(account_id)
        if not target:
            return {"ok": True, "needed": False}
        marker_path = self._onboarding_path(target)
        saved = read_json(marker_path, {})
        completed = bool(isinstance(saved, dict) and saved.get("completed"))
        signed = bool(self._store.has_credentials(target["id"])) if self._store is not None else True
        config, _ = load_config(target["root"])
        return {
            "ok": True,
            "needed": bool(signed and marker_path.is_file() and not completed),
            "account_id": target["id"], "account_name": target["name"],
            "mode": account_plan_summary(config)["mode"],
            "auto_daily_exp": bool(config.get("auto_daily_exp", False)),
            "members": load_account_members(target["root"]),
        }

    def complete_onboarding(self, payload, account_id=None):
        try:
            settings, members, start_now = validate_onboarding(payload)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "请先完成扫码登录。"}

        def save():
            update_json(target["root"] / "settings.json", lambda cfg: {**(cfg or {}), **settings}, {})
            target["app"].add_members(members)
            update_json(
                self._onboarding_path(target),
                lambda _old: {"completed": True, "skipped": False, "completed_at": time.time()},
                {},
            )
            self._write_activity(target["root"], {
                "type": "onboarding_completed", "source": "manual",
                "summary": f"完成首次配置：{account_plan_summary(settings)['mode_label']}，关注 {len(members)} 位主播",
            })
            self._reload_target_members(target)
            return {"ok": True, "settings": settings, "count": len(members), "start_now": start_now}

        result = self._run("onboarding", save, allow_without_engine=True)
        if not result.get("ok"):
            return result
        started = False
        if start_now and self._host is not None:
            try:
                self._host.set_account_running(target["id"], True)
                started = True
            except Exception as exc:
                return {"ok": False, "saved": True, "error": f"配置已保存，但启动未完成：{_public(str(exc))}"}
            self._sync_active()
            self._ui.push_now()
        return {
            **result, "started": started,
            "message": "首次配置已完成，计划已开始运行" if started else "首次配置已保存",
        }

    def skip_onboarding(self, account_id=None):
        target = self._account_target(account_id)
        if not target:
            return {"ok": True}
        update_json(
            self._onboarding_path(target),
            lambda _old: {"completed": True, "skipped": True, "completed_at": time.time()},
            {},
        )
        self._ui.push_now()
        return {"ok": True}

    def activity_log(self, filters=None, account_id=None):
        filters = filters if isinstance(filters, dict) else {}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}
        room_raw = filters.get("room")
        room = None
        if room_raw not in (None, ""):
            try:
                room = _positive_id(room_raw)
            except ValueError:
                return {"ok": False, "error": "房间号筛选无效。"}
        source = filters.get("source") if filters.get("source") in ("auto", "manual") else "all"
        status = filters.get("status") if filters.get("status") in ("attention", "waiting", "confirmed", "failed") else "all"
        day = str(filters.get("day") or "")[:10]
        result = load_activity(target["root"], room=room, day=day, source=source, status=status)
        if status == "failed":
            # Guard until activity_log._matches filters "failed" natively.
            result["events"] = [item for item in result["events"] if item.get("status") == "failed"]
        names = {m["room"]: m["name"] for m in load_account_members(target["root"])}
        for item in result["events"]:
            item["name"] = item.get("member") or names.get(item.get("room"), "")
            item["account_id"] = target["id"]
        result["account_id"] = target["id"]
        result["account_name"] = target["name"]
        return _public(result)
