"""Verify pinned desktop dependencies match pyproject.toml and query OSV for advisories.

Pure stdlib. Use --check-sync-only in offline environments.
"""

import argparse
import json
from pathlib import Path
import re
import sys
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REQUIREMENTS = ROOT / "requirements-desktop.txt"
PYPROJECT = ROOT / "pyproject.toml"
OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch"

# Explicitly reviewed advisories that are not reachable in this codebase.
WAIVED_ADVISORIES = {
    "GHSA-rr9w-vmjp-9cg9": (
        "Pillow 13.0.0 ImageMath integer division-by-zero; BiliOshi never uses ImageMath"
    ),
}

_REQ_PIN_RE = re.compile(r"^\s*([A-Za-z0-9_.\-]+)\s*==\s*([A-Za-z0-9_.\-+]+)")
_EXTRA_PIN_RE = re.compile(r'"([A-Za-z0-9_.\-]+)==([A-Za-z0-9_.\-+]+)')


def _norm(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def parse_requirements(path: Path = REQUIREMENTS) -> dict:
    pins = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if not line:
            continue
        match = _REQ_PIN_RE.match(line)
        if match:
            pins[_norm(match.group(1))] = (match.group(1), match.group(2))
    return pins


def parse_pyproject_desktop_extra(path: Path = PYPROJECT) -> dict:
    text = path.read_text(encoding="utf-8")
    in_optional = False
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("["):
            in_optional = stripped == "[project.optional-dependencies]"
            continue
        if in_optional and stripped.startswith("desktop"):
            pins = {}
            for match in _EXTRA_PIN_RE.finditer(stripped):
                pins[_norm(match.group(1))] = (match.group(1), match.group(2))
            return pins
    return {}


def check_sync() -> list:
    req = parse_requirements()
    extra = parse_pyproject_desktop_extra()
    errors = []
    if not extra:
        errors.append("pyproject.toml is missing pinned [project.optional-dependencies].desktop")
        return errors
    for key, (name, version) in extra.items():
        if key not in req:
            errors.append(f"{name}=={version} in pyproject.toml is missing from requirements-desktop.txt")
        elif req[key][1] != version:
            errors.append(
                f"Version mismatch for {name}: pyproject.toml has {version}, "
                f"requirements-desktop.txt has {req[key][1]}"
            )
    return errors


def query_osv(pins: dict, *, timeout: float = 20.0) -> list:
    items = list(pins.values())
    queries = [
        {"package": {"name": name, "ecosystem": "PyPI"}, "version": version}
        for name, version in items
    ]
    payload = json.dumps({"queries": queries}).encode("utf-8")
    req = urllib.request.Request(
        OSV_BATCH_URL,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": "BiliOshi-OSV-Audit"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    results = data.get("results") or []
    findings = []
    for (name, version), entry in zip(items, results):
        for vuln in entry.get("vulns") or []:
            vid = str(vuln.get("id") or "")
            if vid in WAIVED_ADVISORIES:
                continue
            findings.append({"package": name, "version": version, "id": vid})
    return findings


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check-sync-only",
        action="store_true",
        help="only verify pyproject.toml and requirements-desktop.txt versions match (offline)",
    )
    args = parser.parse_args(argv)
    sync_errors = check_sync()
    if sync_errors:
        print(json.dumps({"ok": False, "sync_errors": sync_errors}, ensure_ascii=False, indent=2))
        return 1
    pins = parse_requirements()
    if args.check_sync_only:
        print(json.dumps({"ok": True, "checked_packages": len(pins), "mode": "sync-only"}, indent=2))
        return 0
    try:
        findings = query_osv(pins)
    except (OSError, ValueError, urllib.error.URLError) as exc:
        print(json.dumps({"ok": False, "error": f"OSV query failed: {exc}"}, indent=2))
        return 2
    output = {
        "ok": not findings,
        "checked_packages": len(pins),
        "waived": sorted(WAIVED_ADVISORIES),
        "findings": findings,
    }
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
