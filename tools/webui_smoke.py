"""Real WebView2 geometry and regression smoke check for the compiled Web UI.

Runs against desktop/webui/assets/preview.html with demo.js (never touches live
credentials or network). Verifies no JS errors, no horizontal overflow across
core views/modals, narrow-screen window close button visibility, overflow menu
anchoring, scope badge sizing, and SafetyModal initial keyboard focus.
"""

import argparse
import json
import pathlib
import sys
import time

REPO = pathlib.Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

ASSETS = REPO / "desktop" / "webui" / "assets"


def _assert(failures, cond, message):
    if not cond:
        failures.append(message)
        print(f"FAIL: {message}", flush=True)


def run_smoke(*, screenshots_dir=None, capture_readme=False):
    if sys.platform != "win32":
        print("WebView2 smoke check skipped: Windows only.")
        return 0
    try:
        import webview
    except Exception as exc:
        print(f"WebView2 smoke check skipped: pywebview unavailable ({exc})")
        return 0

    demo_js = (ASSETS / "js" / "demo.js").read_text(encoding="utf-8")
    failures = []
    out_dir = pathlib.Path(screenshots_dir) if screenshots_dir else None
    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)
    readme_dir = REPO / "assets" / "screenshots"

    def capture(window, path):
        from desktop.webui.diagnostics import _capture

        _capture(window, path)

    def ev_json(ev, expr):
        raw = ev(f"JSON.stringify({expr})")
        return json.loads(raw) if isinstance(raw, str) else raw

    def check_no_overflow(ev, label):
        data = ev_json(
            ev,
            "(() => { const b = document.querySelector('button[aria-label=\"关闭\"]'); "
            "const r = b ? b.getBoundingClientRect() : null; "
            "return {dw: document.documentElement.scrollWidth, vw: window.innerWidth, "
            "close: r ? {r: r.right, l: r.left} : null}; })()",
        )
        _assert(failures, data is not None, f"{label}: failed to read viewport metrics")
        if data is None:
            return
        _assert(failures, data["dw"] <= data["vw"] + 1, f"{label}: horizontal overflow ({data['dw']} > {data['vw']})")
        if data["close"] is not None:
            _assert(failures, data["close"]["r"] <= data["vw"] + 1, f"{label}: close button clipped ({data['close']['r']} > {data['vw']})")

    def run_checks(window):
        try:
            time.sleep(0.8)
            ev = window.evaluate_js
            ev(demo_js)
            time.sleep(0.5)

            if capture_readme:
                # Official README screenshots (light & dark themes)
                pick_theme = (
                    "Array.from(document.querySelectorAll('.theme-opt, button'))"
                    ".find(b => b.textContent.trim() === '%s')?.click()"
                )
                ev('document.querySelector(\'button[aria-label="设置"]\')?.click()')
                time.sleep(0.35)
                ev('document.querySelector(\'.settings-tabs button[role="tab"]:nth-child(2)\')?.click()')
                time.sleep(0.35)
                ev(pick_theme % "纸白")
                time.sleep(0.35)
                ev('document.querySelector(\'button[aria-label="直播总览"]\')?.click()')
                time.sleep(0.45)
                capture(window, readme_dir / "overview-light.png")

                ev('document.querySelector(\'button[aria-label="成长记录"]\')?.click()')
                time.sleep(0.45)
                capture(window, readme_dir / "growth-light.png")

                ev('document.querySelector(\'button[aria-label="设置"]\')?.click()')
                time.sleep(0.35)
                ev('document.querySelector(\'.settings-tabs button[role="tab"]:nth-child(2)\')?.click()')
                time.sleep(0.35)
                ev(pick_theme % "墨青暗")
                time.sleep(0.35)
                ev('document.querySelector(\'button[aria-label="直播总览"]\')?.click()')
                time.sleep(0.45)
                capture(window, readme_dir / "overview-dark.png")

                ev('document.querySelector(\'button[aria-label="成长记录"]\')?.click()')
                time.sleep(0.45)
                capture(window, readme_dir / "growth-dark.png")

                # Reset back to light for standard assertions
                ev('document.querySelector(\'button[aria-label="设置"]\')?.click()')
                time.sleep(0.3)
                ev('document.querySelector(\'.settings-tabs button[role="tab"]:nth-child(2)\')?.click()')
                time.sleep(0.3)
                ev(pick_theme % "纸白")
                time.sleep(0.3)
                ev('document.querySelector(\'button[aria-label="直播总览"]\')?.click()')
                time.sleep(0.4)

            # 1. Overview baseline + overflow menu anchoring
            check_no_overflow(ev, "overview-1280")
            btn_rect = ev_json(ev, "(() => { const el = document.querySelector('button[aria-label=\"更多操作\"]'); if (!el) return null; const r = el.getBoundingClientRect(); return {l:r.left,r:r.right,t:r.top,b:r.bottom}; })()")
            _assert(failures, btn_rect is not None, "overview: more button not found")
            ev('document.querySelector(\'button[aria-label="更多操作"]\')?.click()')
            time.sleep(0.3)
            menu_rect = ev_json(ev, "(() => { const m = document.querySelector('.room-menu'); if (!m) return null; const r = m.getBoundingClientRect(); return {l:r.left,r:r.right,t:r.top,b:r.bottom}; })()")
            _assert(failures, menu_rect is not None, "overview: overflow menu did not open")
            if menu_rect is not None and btn_rect is not None:
                _assert(
                    failures,
                    abs(menu_rect["r"] - btn_rect["r"]) <= 24 and 0 <= menu_rect["t"] - btn_rect["b"] <= 20,
                    f"overview: overflow menu mis-anchored (menu={menu_rect}, btn={btn_rect})",
                )
            if out_dir:
                capture(window, out_dir / "overview-menu.png")

            # 2. Scope pill sizing (must stay compact inline, not full-width)
            ev('Array.from(document.querySelectorAll(".room-menu-scope-seg button")).find(b => b.textContent.trim() === "仅观看")?.click()')
            time.sleep(0.35)
            ev('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))')
            time.sleep(0.2)
            tag_info = ev_json(ev, "(() => { const t = document.querySelector('.detail-name-row .room-scope-tag'); if (!t) return null; const r = t.getBoundingClientRect(); return {w:r.width,h:r.height}; })()")
            _assert(failures, tag_info is not None and tag_info["w"] < 140 and tag_info["h"] < 32, f"overview: detail scope badge malformed ({tag_info})")

            # 3. Core pages overflow check
            for label, selector in [
                ("daily-1280", 'button[aria-label="每日签到"]'),
                ("growth-1280", 'button[aria-label="成长记录"]'),
                ("activity-1280", 'button[aria-label="运行记录"]'),
                ("settings-1280", 'button[aria-label="设置"]'),
            ]:
                ev(f"document.querySelector('{selector}')?.click()")
                time.sleep(0.35)
                check_no_overflow(ev, label)
                if label == "growth-1280":
                    ev('Array.from(document.querySelectorAll(".growth-range-switch button")).find(b => b.textContent.includes("90"))?.click()')
                    time.sleep(0.3)
                    check_no_overflow(ev, "growth-90d-1280")
                if label == "activity-1280":
                    rf = ev_json(ev, "(() => { const b = Array.from(document.querySelectorAll('.workflow-activity-panel button')).find(x => x.textContent.includes('刷新')); if (!b) return null; const r = b.getBoundingClientRect(); return {r:r.right,vw:window.innerWidth}; })()")
                    if rf is not None:
                        _assert(failures, rf["r"] <= rf["vw"] + 1, f"activity: refresh button clipped ({rf})")

            # 4. Modals horizontal overflow + SafetyModal initial focus
            ev('document.querySelector(\'button[aria-label="直播总览"]\')?.click()')
            time.sleep(0.45)
            ev('document.querySelector(".plan-entry-btn")?.click()')
            time.sleep(0.45)
            dlg = ev_json(ev, "(() => { const d = document.querySelector('dialog[open], [role=\"dialog\"]'); return d ? {sw:d.scrollWidth,cw:d.clientWidth} : null; })()")
            _assert(failures, dlg is not None and dlg["sw"] <= dlg["cw"] + 1, f"plan-modal: horizontal scroll ({dlg})")
            ev('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))')
            time.sleep(0.2)

            ev('window.__demo.triggerSafety("interaction")')
            time.sleep(0.4)
            ev('document.querySelector(".view-status-bar.warn button")?.click()')
            time.sleep(0.4)
            safety_info = ev_json(
                ev,
                "(() => { const d = document.querySelector('dialog.safety-dialog[open]'); "
                "if (!d) return null; const a = document.activeElement; "
                "return {sw:d.scrollWidth,cw:d.clientWidth,tag:a?a.tagName:'',cls:a?a.className:''}; })()",
            )
            _assert(failures, safety_info is not None, "safety-modal: did not open")
            if safety_info is not None:
                _assert(failures, safety_info["sw"] <= safety_info["cw"] + 1, f"safety-modal: horizontal scroll ({safety_info})")
                _assert(failures, safety_info["tag"] == "BUTTON" and "primary" in safety_info["cls"], f"safety-modal: expected primary button focus, got {safety_info}")
            ev('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))')
            time.sleep(0.2)

            # 5. Narrow screen check (720x540)
            window.resize(720, 540)
            time.sleep(0.45)
            check_no_overflow(ev, "overview-720x540")
            if out_dir:
                capture(window, out_dir / "overview-720x540.png")

            errs = ev("window.__errs || []") or []
            _assert(failures, len(errs) == 0, f"window.__errs non-empty: {errs}")
        except Exception as exc:
            import traceback
            failures.append(f"unexpected exception: {exc}\n{traceback.format_exc()}")
        finally:
            try:
                window.destroy()
            except Exception:
                pass

    win = webview.create_window(
        "BiliOshi WebUI Smoke",
        url=(ASSETS / "preview.html").as_uri(),
        width=1280,
        height=820,
        frameless=True,
        hidden=False,
    )
    webview.start(run_checks, win, gui="edgechromium")
    if failures:
        print(f"WebUI smoke FAILED ({len(failures)} issue(s)):", flush=True)
        for item in failures:
            print(f"  - {item}", flush=True)
        return 1
    print("WebUI smoke PASSED", flush=True)
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots", default="", help="Optional directory to save smoke screenshots")
    parser.add_argument("--capture-readme", action="store_true", help="Refresh official assets/screenshots/*.png")
    args = parser.parse_args()
    return run_smoke(screenshots_dir=args.screenshots or None, capture_readme=args.capture_readme)


if __name__ == "__main__":
    raise SystemExit(main())
