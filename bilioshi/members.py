"""Local list of livestream accounts to monitor and support.

Use the streamer's UID (mid) and real live room ID, which are often different.
New installations start with an empty list (DEFAULT_MEMBERS = []); callers read
the shared members.json using load_members().
"""

RECOMMENDED_MEMBERS = [
    {"name": "小松绿Viridis", "uid": 1891335475, "room": 1727071052},
    {"name": "泽音Melody", "uid": 1203217682, "room": 1947277414},
    {"name": "凛光暗切", "uid": 20572289, "room": 5233147},
    {"name": "四时小路Komichi", "uid": 1512246445, "room": 1700301235},
    {"name": "灰泽满Hazel", "uid": 1298779265, "room": 1713546334},
]

DEFAULT_MEMBERS = []


def load_members(root=None):
    from .runtime import data_dir, read_json

    members = read_json((root or data_dir()) / "members.json", DEFAULT_MEMBERS)
    return validate_members(members)


def load_account_members(root):
    """Account roots fail closed: a missing/corrupt list never seeds defaults."""
    import logging
    from pathlib import Path
    from .runtime import read_json

    path = Path(root) / "members.json"
    if not path.exists():
        return []
    try:
        members = read_json(path, [])
        return validate_members(members)
    except (OSError, ValueError, TypeError):
        logging.warning("Account members file is unreadable; refusing to seed defaults")
        return []


def validate_members(members):
    if not isinstance(members, list):
        raise ValueError("成员配置必须是 JSON 列表")
    rooms, names = (set(), set())
    for member in members:
        if (
            not isinstance(member, dict)
            or not isinstance(member.get("name"), str)
            or (not member["name"].strip())
            or ("," in member["name"])
            or any((type(member.get(k)) is not int or member[k] <= 0 for k in ("uid", "room")))
        ):
            raise ValueError("成员需要名称、正整数 UID 和房间号，名称不能包含逗号")
        if member["room"] in rooms or member["name"] in names:
            raise ValueError("成员名称和直播间号不能重复")
        if "watch_mode" in member and member["watch_mode"] not in ("account", "notify", "watch"):
            raise ValueError("主播运行范围必须为 account、notify 或 watch")
        rooms.add(member["room"])
        names.add(member["name"])
    return members


def set_member_watch_mode(root, room, mode):
    from .runtime import update_json

    if mode not in ("account", "notify", "watch"):
        raise ValueError("未知的主播运行范围")
    changed = [False]

    def update(saved):
        members = [dict(item) for item in (saved or [])]
        for item in members:
            if item.get("room") == room:
                changed[0] = True
                if mode == "account":
                    item.pop("watch_mode", None)
                else:
                    item["watch_mode"] = mode
        return validate_members(members)

    result = update_json(root / "members.json", update, [])
    if not changed[0]:
        raise ValueError("该主播已不在关注列表中")
    return result


MEMBERS = DEFAULT_MEMBERS
