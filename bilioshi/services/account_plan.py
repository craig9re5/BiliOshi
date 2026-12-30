"""Account and room execution scopes shared by desktop, scheduler and workers."""

ROOM_WATCH_MODES = ("account", "notify", "watch")
ACCOUNT_MODES = ("notify", "watch", "interact")

MODE_LABELS = {
    "notify": "仅开播提醒",
    "watch": "自动观看",
    "interact": "观看与互动",
}

MODE_DESCRIPTIONS = {
    "notify": "检测开播并提醒，不进入直播间、不发送互动。",
    "watch": "开播后进入直播间看播，不发送弹幕、不佩戴牌子或点赞。",
    "interact": "观看并按需发送弹幕点亮粉丝牌、完成弹幕任务。点赞仍需手动确认。",
}


def member_watch_mode(member):
    value = member.get("watch_mode") if isinstance(member, dict) else "account"
    return value if value in ROOM_WATCH_MODES else "account"


def preset_settings(mode):
    if mode not in ACCOUNT_MODES:
        raise ValueError("未知的直播运行范围")
    return {
        "auto_watch": mode in ("watch", "interact"),
        "notify_on_live": True,
        "auto_revive": mode == "interact",
        "auto_danmaku_intimacy": mode == "interact",
        "auto_wear": mode == "interact",
        "auto_like": False,
    }


def new_account_defaults():
    return {
        **preset_settings("notify"),
        "auto_daily_exp": False,
        "do_coin": False,
        "coin_target": 0,
        "coin_with_like": False,
    }


def plan_mode(config):
    cfg = config if isinstance(config, dict) else {}
    if cfg.get("auto_watch"):
        return (
            "interact"
            if (cfg.get("auto_revive") or cfg.get("auto_danmaku_intimacy") or cfg.get("auto_like"))
            else "watch"
        )
    return "notify" if cfg.get("notify_on_live", True) else "off"


def coin_permission_expanded(old_config, new_config):
    old = old_config if isinstance(old_config, dict) else {}
    new = new_config if isinstance(new_config, dict) else {}
    old_target = int(old.get("coin_target", 5) or 0) if old.get("do_coin") else 0
    new_target = int(new.get("coin_target", 5) or 0) if new.get("do_coin") else 0
    return new_target > old_target


def effective_member_config(config, member):
    """Narrow account capabilities for one room; never expand them."""
    cfg = dict(config or {})
    override = member_watch_mode(member)
    account_watch = bool(cfg.get("auto_watch", True))
    if override == "notify":
        cfg.update(
            auto_watch=False,
            auto_revive=False,
            auto_danmaku_intimacy=False,
            auto_like=False,
            auto_wear=False,
            notify_on_live=True,
        )
    elif override == "watch":
        cfg.update(
            auto_watch=account_watch,
            auto_revive=False,
            auto_danmaku_intimacy=False,
            auto_like=False,
            auto_wear=False,
        )
    cfg["room_watch_mode"] = override
    return cfg


def account_plan_summary(config, *, running=False, paused=False):
    cfg = config if isinstance(config, dict) else {}
    mode = plan_mode(cfg)
    mode_label = MODE_LABELS.get(mode, "未开启直播监控")
    daily_on = bool(cfg.get("auto_daily_exp", True)) and not paused
    coin_target = max(0, min(5, int(cfg.get("coin_target", 5) or 0)))
    coin_on = daily_on and bool(cfg.get("do_coin", False)) and coin_target > 0
    daily_label = "每日签到已开启" if daily_on else "自动签到已关闭"
    coin_label = f"每日最多投 {coin_target} 枚" if coin_on else "自动投币已关闭"
    if paused:
        scope_text = "本账号全部自动任务已暂停"
    elif not running:
        scope_text = f"{mode_label}（当前未运行） · {daily_label} · {coin_label}"
    else:
        scope_text = f"{mode_label} · {daily_label} · {coin_label}"
    return {
        "mode": mode if mode in ACCOUNT_MODES else "notify",
        "raw_mode": mode,
        "mode_label": mode_label,
        "mode_description": MODE_DESCRIPTIONS.get(mode, "不自动检测或进入直播间。"),
        "auto_daily_exp": bool(cfg.get("auto_daily_exp", True)),
        "do_coin": bool(cfg.get("do_coin", False)),
        "coin_target": coin_target,
        "notify_on_live": bool(cfg.get("notify_on_live", True)),
        "running": bool(running),
        "paused": bool(paused),
        "scope_text": scope_text,
        "message_preview": "随机日常短句（如「晚上好」「加油」「打卡」），不使用动态敏感内容。",
    }


def validate_onboarding(payload):
    if not isinstance(payload, dict):
        raise ValueError("首次配置格式无效")
    mode = payload.get("mode", "notify")
    if mode == "interact" and payload.get("confirm_interactions") is not True:
        raise ValueError("选择观看与互动前，请确认公开弹幕和佩戴粉丝牌授权")
    settings = preset_settings(mode)
    settings["auto_daily_exp"] = bool(payload.get("auto_daily_exp", False))
    settings["do_coin"] = False
    settings["coin_target"] = 0
    settings["coin_with_like"] = False
    members = payload.get("members") or []
    if not isinstance(members, list) or len(members) > 500:
        raise ValueError("关注主播列表格式无效")
    clean_members, seen_rooms, seen_names = [], set(), set()
    for item in members:
        if not isinstance(item, dict):
            raise ValueError("关注主播条目无效")
        room, uid, name = item.get("room"), item.get("uid"), str(item.get("name") or "").strip()
        if (
            type(room) is not int
            or room <= 0
            or type(uid) is not int
            or uid <= 0
            or not name
            or "," in name
            or room in seen_rooms
            or name in seen_names
        ):
            raise ValueError("关注主播信息无效或重复")
        seen_rooms.add(room)
        seen_names.add(name)
        clean_members.append({"name": name, "uid": uid, "room": room})
    start_now = payload.get("start_now", True)
    if type(start_now) is not bool:
        raise ValueError("启动选项无效，请重新选择。")
    return settings, clean_members, start_now
