"""Preview and one-time authorization ticket endpoints for room and daily writes."""

from pathlib import Path
import logging

from bilioshi.accounts import ALL_ACCOUNTS
from bilioshi.members import load_account_members
from bilioshi.runtime import append_event
from bilioshi.services.account_plan import member_watch_mode
from bilioshi.services.room_actions import room_action_preview
from bilioshi.services.daily_preview import format_daily_receipt
from desktop.storage import load_config
from desktop.webui.api_helpers import _positive_id


class _ApiPreviewMixin:
    def _account_target(self, account_id=None):
        import sys

        target_id = account_id or self._view_account_id() or self._active_account_id()
        if target_id == ALL_ACCOUNTS:
            target_id = self._active_account_id()
        if self._store is not None:
            if not target_id:
                return None
            try:
                self._store.get(target_id)
            except Exception:
                return None
            root = self._store.account_root(target_id)
            engine = self._host.engine_for(target_id) if self._host is not None else None
            if engine is not None and engine.suspended:
                engine = None
        else:
            engine = self._engine
            root = Path(engine.root) if engine is not None else self._root
            target_id = target_id or getattr(engine, "account_id", "") or ""
        module = sys.modules["desktop.webui.api"]
        app = (
            (getattr(engine, "application", None) if engine is not None else None)
            or module.AppContext(root)
        )
        summary = self._host.account_summary(target_id) if self._host is not None and target_id else {}
        name = str(summary.get("account") or summary.get("name") or root.name or "当前账号")
        return {"id": str(target_id), "root": Path(root), "engine": engine, "app": app, "name": name}

    def _write_activity(self, root, payload):
        try:
            append_event(Path(root) / "logs" / "activity.jsonl", payload)
        except OSError:
            logging.warning("Unable to write local activity receipt")

    def _reload_target_members(self, target):
        engine = target["engine"]
        if engine is not None and not engine.suspended:
            try:
                engine.reload_settings()
                engine.check_now()
            except (OSError, ValueError):
                logging.exception("Reloading target members failed")
        self._ui.push_now()

    def _consume_for_target(self, token, kind, account_id):
        payload = self._previews.peek(token, kind)
        if not payload:
            return None, {"ok": False, "needs_preview": True, "error": "预览已过期或已使用，请重新预览。"}
        target = self._account_target(payload.get("account_id") or account_id)
        if (
            not target
            or (account_id and str(account_id) != str(payload.get("account_id")))
            or str(target["id"]) != str(payload.get("account_id"))
        ):
            return None, {"ok": False, "needs_preview": True, "error": "账号已切换，本次授权不会执行，请重新预览。"}
        return (token, payload, target), None

    def preview_daily(self, only_task=None, account_id=None):
        if only_task in ("", None):
            only_task = None
        if only_task == "coin":
            return {
                "ok": False,
                "use_coin_preview": True,
                "error": "投币会消耗硬币，请点击“选择投币对象…”单独预览授权。",
            }
        if only_task not in (None, "watch", "share"):
            return {"ok": False, "error": "未知签到任务类型。"}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "请先选择或登录 B 站账号。"}

        def run():
            try:
                res = target["app"].preview_daily(
                    only_task=only_task, members=load_account_members(target["root"])
                )
            except ValueError as exc:
                return {"ok": False, "error": str(exc)}
            if not isinstance(res, dict) or not res.get("ok"):
                return res if isinstance(res, dict) else {"ok": False, "error": "签到预览失败"}
            out = {**res, "account_id": target["id"], "account_name": target["name"]}
            if not res.get("blocked_reason") and not res.get("nothing_to_do"):
                token = self._previews.issue("daily", target["id"], {
                    "account_id": target["id"],
                    "only_task": res.get("only_task"),
                    "candidates": res.get("candidates") or [],
                })
                out["token"] = token
            return out

        return self._run("preview_daily", run, mutating=False, allow_without_engine=True)

    def confirm_daily_preview(self, token, account_id=None):
        found, error = self._consume_for_target(token, "daily", account_id)
        if error:
            return error
        _key, payload, target = found

        def execute():
            fresh_payload = self._previews.consume(token, "daily")
            if not fresh_payload:
                return {"ok": False, "error": "该预览已被使用，未重复提交。"}
            res, err = self._execute_daily_for_target(
                target["id"], only_task=payload.get("only_task"), refresh_only=False,
                manual=True, candidate_videos=payload.get("candidates"),
            )
            if err:
                return {"ok": False, "error": err}
            self._write_activity(target["root"], {
                "type": "manual_daily_result",
                "source": "manual",
                "ok": bool(isinstance(res, dict) and res.get("ok")),
                "submitted_gain": int((res or {}).get("submitted_gain") or 0),
                "pending_settlement": bool((res or {}).get("pending_settlement")),
            })
            ok, message = format_daily_receipt(res)
            return {"ok": ok, "daily": res, "message" if ok else "error": message}

        return self._run("run_daily", execute, allow_without_engine=True)

    def preview_coin(self, quantity=1, with_like=False, account_id=None):
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "请先选择或登录 B 站账号。"}

        def run():
            try:
                res = target["app"].preview_coin(
                    quantity=quantity, with_like=with_like,
                    members=load_account_members(target["root"]),
                )
            except ValueError as exc:
                return {"ok": False, "error": str(exc)}
            if not isinstance(res, dict) or not res.get("ok"):
                return res if isinstance(res, dict) else {"ok": False, "error": "投币预览失败"}
            token = self._previews.issue("coin", target["id"], {
                "account_id": target["id"],
                "coins_count": res["coins_count"],
                "balance": res["balance"],
                "quantity": res["quantity"],
                "candidates": res["candidates"],
                "with_like": res["with_like"],
            })
            return {**res, "token": token, "account_id": target["id"], "account_name": target["name"]}

        return self._run("preview_coin", run, mutating=False, allow_without_engine=True)

    def _verify_coin_fresh(self, target, entry, quantity, videos):
        if not videos:
            return "请至少选择要投币的视频。"
        try:
            fresh = target["app"].daily_status(do_coin=False, coin_target=0)
        except ValueError as exc:
            return str(exc)
        if not isinstance(fresh, dict) or not fresh.get("ok") or not isinstance(fresh.get("ledger"), dict):
            return "暂时无法核对最新投币进度，未执行任何操作。"
        ledger = fresh["ledger"]
        user = fresh.get("user") if isinstance(fresh.get("user"), dict) else {}
        balance = int(max(0.0, float(user.get("coins") or 0)))
        coins_count = int(ledger.get("coins_count") or 0)
        if fresh.get("pending_settlement"):
            return "有已提交任务仍在等待确认，请先核对到账后再投币。"
        if coins_count != entry["coins_count"] or int(balance) != int(entry["balance"]):
            return "投币进度或硬币余额已变化，请重新预览并确认。"
        if coins_count + quantity > 5 or balance < quantity:
            return "最新进度下本次额度已超出平台上限或余额，请调整数量。"
        return ""

    def confirm_coin_preview(self, token, candidate_aids=None, quantity=None, account_id=None):
        found, error = self._consume_for_target(token, "coin", account_id)
        if error:
            return error
        _key, entry, target = found
        amount = entry["quantity"] if quantity is None else quantity
        if type(amount) is not int or not 1 <= amount <= entry["quantity"]:
            return {"ok": False, "error": "本次投币数量与预览不一致，请重新预览。"}
        allowed_map = {int(item["aid"]): item for item in entry["candidates"]}
        requested_aids = (
            [int(item["aid"]) for item in entry["candidates"][:amount]]
            if candidate_aids is None else candidate_aids
        )
        if not isinstance(requested_aids, list):
            return {"ok": False, "error": "候选视频列表格式无效。"}
        try:
            clean_aids = [_positive_id(aid) for aid in requested_aids]
        except ValueError:
            return {"ok": False, "error": "候选视频编号无效。"}
        if (
            len(clean_aids) != amount
            or len(set(clean_aids)) != amount
            or any(aid not in allowed_map for aid in clean_aids)
        ):
            return {"ok": False, "error": "投币候选不在已预览范围内，或数量未凑齐；不会替换候选。"}
        videos = [allowed_map[aid] for aid in clean_aids]

        def execute():
            reason = self._verify_coin_fresh(target, entry, amount, videos)
            if reason:
                return {"ok": False, "needs_preview": True, "error": reason}
            if not self._previews.consume(token, "coin"):
                return {"ok": False, "error": "该投币预览已被使用，未重复扣币。"}
            res, err = self._execute_daily_for_target(
                target["id"], only_task="coin", refresh_only=False, manual=True,
                candidate_videos=videos, coin_quota=amount,
                coin_with_like=bool(entry.get("with_like")),
            )
            if err:
                return {"ok": False, "error": err}
            res = res if isinstance(res, dict) else {}
            coin_task = next((t for t in (res.get("tasks") or []) if t.get("task") == "coin"), {})
            count = int(coin_task.get("count") or 0)
            self._write_activity(target["root"], {
                "type": "manual_coin_result",
                "source": "manual",
                "ok": bool(res.get("ok")),
                "count": count,
                "pending_settlement": True,
            })
            if count > 0:
                message = f"已向确认的候选提交 {count} 枚投币，等待平台核对到账；刷新后确认余额"
                return {"ok": True, "submitted_count": count, "daily": res, "message": message}
            return {"ok": False, "error": coin_task.get("error") or res.get("error") or "投币未成功，请核对平台记录。"}

        return self._run("run_daily", execute, allow_without_engine=True)

    def _previewed_row(self, target, room):
        snap = self._view_snapshot(target["id"], raw=True) if self._host is not None else self.snapshot()
        row = next((item for item in snap.get("rows", []) if item.get("room") == room), None)
        return snap, row

    def preview_room_tasks(self, room, task_type="all", account_id=None):
        try:
            room = _positive_id(room)
        except ValueError:
            return {"ok": False, "error": "直播间编号无效。"}
        if task_type not in ("all", "danmaku", "like"):
            return {"ok": False, "error": "未知任务类型。"}
        target = self._account_target(account_id)
        if not target:
            return {"ok": False, "error": "账号不存在。"}

        def run():
            snap, row = self._previewed_row(target, room)
            if not row:
                return {"ok": False, "error": "该直播间已不在当前账号的关注列表中。"}
            config, members = load_config(target["root"])
            member = next((m for m in members if m.get("room") == room), {})
            preview = room_action_preview(row, config, member, task_type=task_type)
            blocked_reason = self._room_reason(snap, row, "redo")
            if blocked_reason:
                for item in preview["actions"]:
                    item["allowed"] = False
                    item["checked"] = False
                    item["reason"] = blocked_reason
            preview.update(
                ok=True, account_id=target["id"], account_name=target["name"],
                blocked_reason=blocked_reason or "",
                blocked_kind=(
                    "safety" if (snap.get("safety") or {}).get("blocked")
                    else "inactive" if snap.get("inactive")
                    else "paused" if (snap.get("paused") or snap.get("global_paused"))
                    else "offline" if row.get("live_status") != 1
                    else "other" if blocked_reason
                    else ""
                ),
            )
            allowed_keys = [item["key"] for item in preview["actions"] if item["allowed"]]
            token = self._previews.issue("room_task", str(room), {
                "account_id": target["id"], "room": room, "uid": row.get("uid"),
                "allowed": allowed_keys, "auto_wear": preview["auto_wear"],
                "watch_mode": member_watch_mode(member),
            })
            preview["token"] = token
            return preview

        return self._run(f"preview_room:{room}", run, mutating=False, allow_without_engine=True)

    def confirm_room_tasks(self, token, options=None, account_id=None):
        if options is None:
            options = {}
        if not isinstance(options, dict) or set(options) - {"revive", "danmaku", "like"}:
            return {"ok": False, "error": "互动选项格式无效。"}
        if any(type(value) is not bool for value in options.values()):
            return {"ok": False, "error": "互动选项必须为 true 或 false。"}
        found, error = self._consume_for_target(token, "room_task", account_id)
        if error:
            return error
        _key, entry, target = found
        chosen = {
            key: bool(options.get(key, key in entry["allowed"]))
            for key in ("revive", "danmaku", "like")
        }
        if any(chosen[key] and key not in entry["allowed"] for key in chosen):
            return {"ok": False, "needs_preview": True, "error": "所选互动超出已预览授权范围。"}
        if not any(chosen.values()):
            return {"ok": False, "error": "请至少勾选一项要执行的互动。"}

        def run(row):
            config, members = load_config(target["root"])
            member = next((m for m in members if m.get("room") == entry["room"]), {})
            if member_watch_mode(member) != entry["watch_mode"]:
                return {"ok": False, "error": "此主播的运行范围已变化，请重新预览。"}
            fresh_preview = room_action_preview(row, config, member)
            allowed_now = {item["key"] for item in fresh_preview["actions"] if item["allowed"]}
            if any(chosen[key] and key not in allowed_now for key in chosen):
                return {"ok": False, "error": "任务进度已变化，部分项目已无需补做，请重新预览。"}
            if not self._previews.consume(token, "room_task"):
                return {"ok": False, "error": "该任务预览已被使用。"}
            result = target["app"].redo(
                row["room"], row.get("uid") or entry.get("uid"), "custom",
                auto_wear=entry["auto_wear"], auto_revive=chosen["revive"],
                auto_danmaku_intimacy=chosen["danmaku"], auto_like=chosen["like"],
            ) or {}
            engine = target.get("engine")
            if callable(getattr(engine, "record_task_result", None)):
                engine.record_task_result(row["room"], result)
            ok = bool(result.get("success"))
            if engine is not None and (ok or any(key in result for key in ("danmaku", "like"))):
                engine.check_now()
            labels = [
                label for key, label in (("revive", "点亮粉丝牌"), ("danmaku", "弹幕"), ("like", "点赞"))
                if chosen[key]
            ]
            detail = f"（{'、'.join(labels)}）"
            return {
                "ok": ok,
                "message" if ok else "error": (
                    f"【{row.get('name', '')}】所选互动已确认完成{detail}" if ok
                    else f"【{row.get('name', '')}】部分任务未确认{detail}，请查看运行记录"
                ),
            }

        return self._run("redo", run, room=entry["room"], row_account_id=entry["account_id"])
