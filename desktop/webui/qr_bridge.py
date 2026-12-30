"""QR login session lifecycle collaborator for the WebView2 API bridge.

Owns generation tracking, cancellation, background polling, and account binding
after a confirmed scan. ``Api`` keeps thin public endpoints and private seam
properties so existing tests continue to work unchanged.
"""

import logging
import threading
import time


class QrBridge:
    """Thread-safe QR login state machine delegated to by ``desktop.webui.api.Api``."""

    def __init__(self, api, *, qr_data_uri_fn, public_fn):
        self._api = api
        self._qr_data_uri = qr_data_uri_fn
        self._public = public_fn
        self._lock = threading.RLock()
        self._generation = 0
        self._session = None
        self._cancel_event = None
        self._target = None

    def cancel(self):
        with self._lock:
            self._generation += 1
            cancel, session = self._cancel_event, self._session
            if cancel is not None:
                cancel.set()
            self._session = self._cancel_event = None
            self._target = None
            generation = self._generation
        if session is not None:
            self._dispose(session)
        return generation

    @staticmethod
    def _dispose(session):
        try:
            session.cancel()
        except Exception:
            logging.exception("QR session cleanup failed")

    def _current(self, generation, session, cancel):
        return (
            not self._api._closing.is_set()
            and not cancel.is_set()
            and generation == self._generation
            and session is self._session
        )

    def start(self, account_id=None):
        api = self._api
        account_id = account_id or None
        if account_id is not None:
            try:
                if api._store is not None:
                    api._store.get(account_id)
                elif account_id != getattr(api._engine, "account_id", ""):
                    raise ValueError("unknown account")
            except Exception:
                return {"ok": False, "error": "账号不存在或已被移除。"}
        with api._state:
            if api._closing.is_set():
                return {"ok": False, "error": "正在退出，当前不接受新操作。"}
            api._active += 1
        generation = self.cancel()
        session = None
        started = False
        cancel = threading.Event()
        try:
            from bilioshi.qr_login import QrLoginSession

            session = QrLoginSession()
            with self._lock:
                if api._closing.is_set() or generation != self._generation:
                    return {"ok": False, "cancelled": True, "generation": generation}
                self._session, self._cancel_event = session, cancel
                self._target = account_id
            data_uri = self._qr_data_uri(session.generate())
            with self._lock:
                if not self._current(generation, session, cancel):
                    return {"ok": False, "cancelled": True, "generation": generation}
                with api._state:
                    api._active += 1
                try:
                    threading.Thread(
                        target=self.poll,
                        args=(generation, session, cancel),
                        name="web-qr",
                        daemon=True,
                    ).start()
                    started = True
                except Exception:
                    api._io_finished()
                    raise
            return {
                "ok": True,
                "data_uri": data_uri,
                "generation": generation,
                "account_id": account_id,
            }
        except Exception:
            logging.exception("QR session creation failed")
            return {
                "ok": False,
                "generation": generation,
                "error": "无法连接 B 站登录服务，请检查网络后刷新二维码。",
            }
        finally:
            if session is not None and not started:
                with self._lock:
                    if session is self._session:
                        self._session = self._cancel_event = None
                self._dispose(session)
            api._io_finished()

    def _emit(self, generation, session, cancel, payload):
        with self._lock:
            if self._current(generation, session, cancel):
                self._api._ui.emit(
                    "qr_state",
                    self._public({
                        "generation": generation,
                        "account_id": self._target,
                        **payload,
                    }),
                )

    def complete_login(self, uid, account, profile, cookies, context, target_id):
        api = self._api
        target_id = target_id or None
        sessdata, bili_jct = cookies["SESSDATA"], cookies["bili_jct"]
        face = profile.get("face", "")
        if api._store is None:
            from bilioshi.runtime import save_login
            from desktop.avatars import file_token, save_account_profile

            options = {"context": context} if context else {}
            save_login(sessdata, bili_jct, api._root / "credentials.json", **options)
            save_account_profile(
                api._root, uid, face,
                file_token(api._root / "credentials.json"),
            )
            api._ui.apply_settings()
            api._ui.push_now()
            return getattr(api._engine, "account_id", "")

        from bilioshi import safety
        from bilioshi.accounts import UnknownAccount
        from desktop.avatars import file_token, save_account_profile
        from desktop.storage import initialize

        try:
            existing = api._store.by_uid(uid)
        except UnknownAccount:
            existing = None
        if target_id is not None:
            target = api._store.get(target_id)
            if target["uid"] != uid:
                raise ValueError("扫码账号与目标账号不一致")
            account_id = target_id
            existing = target
        elif existing is not None:
            account_id = existing["id"]
        else:
            account_id = f"uid-{uid}"
            settings_existed = api._store.path_for_id(account_id).joinpath("settings.json").exists()
            api._store.ensure_root(account_id, uid)
            api._store.restore_retained(account_id)
            initialize(api._store.path_for_id(account_id), [])
            if not settings_existed:
                from bilioshi.runtime import update_json
                from bilioshi.services.account_plan import new_account_defaults

                new_root = api._store.path_for_id(account_id)
                update_json(
                    new_root / "settings.json",
                    lambda cfg: {**(cfg or {}), **new_account_defaults()},
                    {},
                )
                update_json(
                    new_root / "state" / "onboarding.json",
                    lambda _old: {"completed": False, "created_at": time.time()},
                    {},
                )
        root = api._store.path_for_id(account_id)
        options = {"context": context} if context else {}
        api._store.save_credentials(account_id, sessdata, bili_jct, **options)
        safety.bind_account(sessdata, uid, root)
        save_account_profile(root, uid, face, file_token(root / "credentials.json"))
        if existing is None:
            api._store.upsert(uid, account, face)
        else:
            api._store.update(account_id, name=account or existing.get("name", ""), face=face)
        # A QR refresh must not clear a platform protection hold that was
        # retained across logout or remove/re-add.
        if safety.status(sessdata, root).get("blocked"):
            api._store.update(account_id, status="blocked")
        if api._host is not None:
            if api._host.active_id is None:
                api._store.set_active_view(account_id)
                api._host.active_id = account_id
                api._host.view_id = account_id
                api._host.reload_account(account_id)
                api._sync_active()
            elif account_id == api._active_account_id():
                api._host.reload_account(account_id)
                api._host.view(account_id)
                api._sync_active()
            else:
                api._host.view(account_id)
        else:
            api._ui.apply_settings()
        api._ui.push_now()
        return account_id

    def poll(self, generation, session, cancel):
        from bilioshi.qr_login import POLL_INTERVAL

        api = self._api
        try:
            while not cancel.wait(POLL_INTERVAL):
                result = session.poll()
                with self._lock:
                    if not self._current(generation, session, cancel):
                        return
                if result.state == "confirmed":
                    cookies = result.credentials
                    if api._store is None and api._engine is not None:
                        # Legacy single-root mode keeps the historical validation
                        # seam; account mode validates in a throwaway root below.
                        valid, account, profile = (
                            api._engine.application.validate_credentials_profile(
                                cookies["SESSDATA"], cookies["bili_jct"]
                            )
                        )
                    else:
                        from bilioshi.account_migration import validate_credentials_readonly

                        valid, account, profile = validate_credentials_readonly(
                            cookies["SESSDATA"], cookies["bili_jct"]
                        )
                    if not valid or not isinstance(profile, dict) or not profile.get("uid"):
                        self._emit(
                            generation, session, cancel,
                            {"state": "error", "message": "扫码已确认，但登录验证未通过，请重新扫码。"},
                        )
                        return
                    uid = int(profile["uid"])
                    with api._mutations:
                        with self._lock:
                            if not self._current(generation, session, cancel):
                                return
                            target_id = self._target
                        try:
                            account_id = api._complete_login(
                                uid, account, profile, cookies, result.context, target_id
                            )
                        except ValueError as exc:
                            if "不一致" in str(exc):
                                logging.info("QR login rejected due to account mismatch")
                                self._emit(
                                    generation, session, cancel,
                                    {
                                        "state": "error",
                                        "message": "当前扫码账号与目标账号不一致，请切换手机账号后重扫。",
                                    },
                                )
                                return
                            logging.exception("Saving QR login failed")
                            self._emit(
                                generation, session, cancel,
                                {
                                    "state": "error",
                                    "message": "扫码成功，但账号保存失败，请检查本机权限后重试。",
                                },
                            )
                            return
                        except Exception:
                            logging.exception("Saving QR login failed")
                            self._emit(
                                generation, session, cancel,
                                {
                                    "state": "error",
                                    "message": "扫码成功，但账号保存失败，请检查本机权限后重试。",
                                },
                            )
                            return
                        safety_blocked = False
                        try:
                            from bilioshi import safety

                            acct_root = (
                                api._store.path_for_id(account_id)
                                if api._store is not None and account_id
                                else api._root
                            )
                            safety_blocked = bool(
                                safety.status(cookies["SESSDATA"], acct_root).get("blocked")
                            )
                        except Exception:
                            logging.debug("Unable to read safety state after QR confirmation")
                        api._sync_active()
                        if api._engine is not None and account_id == api._active_account_id():
                            api._engine.confirm_account(account)
                        self._emit(
                            generation, session, cancel,
                            {
                                "state": "confirmed",
                                "account": account,
                                "account_id": account_id,
                                "safety_blocked": safety_blocked,
                            },
                        )
                    return
                if result.state not in ("waiting", "scanned", "expired"):
                    raise ValueError("Unexpected QR state")
                self._emit(generation, session, cancel, {"state": result.state})
                if result.state == "expired":
                    return
        except Exception:
            logging.exception("QR polling failed")
            self._emit(
                generation, session, cancel,
                {"state": "error", "message": "扫码登录失败，请刷新二维码重试。"},
            )
        finally:
            with self._lock:
                if session is self._session:
                    self._session = None
                    self._cancel_event = None
                    self._target = None
            self._dispose(session)
            api._io_finished()
