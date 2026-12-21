"""One paginated medal query, shared by watch, synchronization and check-in."""

from concurrent.futures import ThreadPoolExecutor
import contextvars
from types import SimpleNamespace

from ..http import get_json, require_data
from ..session_headers import session_headers


def _default_gateway():
    return SimpleNamespace(_get_json=get_json, _make_headers=session_headers)


def _yield_page_items(data, seen):
    for item in (data.get("special_list") or []) + (data.get("list") or []):
        medal = item.get("medal", item)
        identity = medal.get("medal_id") or medal.get("target_id")
        if identity and identity not in seen:
            seen.add(identity)
            yield item


def entries(sessdata, bili_jct, gateway=None):
    gw = gateway if gateway is not None else _default_gateway()
    seen = set()

    def fetch_page(page):
        url = f"https://api.live.bilibili.com/xlive/app-ucenter/v1/fansMedal/panel?page={page}&page_size=50"
        response = gw._get_json(url, gw._make_headers(sessdata, bili_jct))
        return require_data(response, "获取粉丝牌")

    first = fetch_page(1)
    yield from _yield_page_items(first, seen)
    total_page = int(first.get("page_info", {}).get("total_page", 1))
    if total_page <= 1:
        return
    if total_page > 100:
        raise RuntimeError("粉丝牌分页超过上限，无法确认完整列表")

    next_page = 2
    while next_page <= total_page:
        end_page = min(total_page, 100)
        pages = list(range(next_page, end_page + 1))
        if len(pages) == 1:
            page_results = [fetch_page(pages[0])]
        else:
            with ThreadPoolExecutor(max_workers=min(4, len(pages))) as pool:
                futures = [
                    pool.submit(contextvars.copy_context().run, fetch_page, page)
                    for page in pages
                ]
                page_results = [fut.result() for fut in futures]
        for data in page_results:
            yield from _yield_page_items(data, seen)
            reported_total = int(data.get("page_info", {}).get("total_page", 1))
            if reported_total > total_page:
                total_page = reported_total
        next_page = end_page + 1
        if total_page > 100:
            raise RuntimeError("粉丝牌分页超过上限，无法确认完整列表")


def all_user_medals(sessdata, bili_jct):
    """Fetch normalized user fan-medal rows without depending on heartbeat."""
    results = []
    for item in entries(sessdata, bili_jct):
        medal = item.get("medal", {})
        room = item.get("room_info", {})
        anchor = item.get("anchor_info", {})
        uid = medal.get("target_id") or item.get("target_id", 0)
        room_id = room.get("room_id", 0)
        name = anchor.get("nick_name") or item.get("uname", "")
        if uid and room_id and name:
            results.append(
                {
                    "uid": uid,
                    "room": room_id,
                    "name": name,
                    "medal_name": medal.get("medal_name", ""),
                    "level": medal.get("level", 0),
                    "is_lighted": medal.get("is_lighted", 0),
                }
            )
    return results
