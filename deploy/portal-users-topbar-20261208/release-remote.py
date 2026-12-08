#!/usr/bin/env python3
"""Safe static-only remote release helper for portal-users-topbar-20261208."""

import base64
import fcntl
import gzip
import hashlib
import json
import os
import pathlib
import stat
import sys
import urllib.request
from datetime import datetime, timezone

SCOPE = "portal-users-topbar-20261208"
OWNER = "vQW8InuRMRD5aqRN6NeCmB"
OPS_DIR = pathlib.Path(f"/opt/ops/{SCOPE}")
STAGE_DIR = OPS_DIR / "stage"
BACKUP_DIR = OPS_DIR / "backup"
ROLLBACK_SCRIPT = OPS_DIR / "rollback.sh"
RECEIPT_FILE = OPS_DIR / "receipt.json"

ADMIN_PUBLIC = pathlib.Path("/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public")
HTML_TARGET = ADMIN_PUBLIC / "index.html"

COORD_FILE = pathlib.Path("/opt/ops/51-project-release-coordination-20261027.json")
LOCKS = [
    pathlib.Path("/var/lock/51-project-release-coordination-20261027.lock"),
    pathlib.Path("/opt/ops/51-project-release.lock"),
]


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: pathlib.Path) -> str:
    return sha256_bytes(path.read_bytes())


def atomic_write(path: pathlib.Path, data: bytes, mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp.{os.getpid()}")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def check_coordination_window() -> None:
    if COORD_FILE.exists():
        data = json.loads(COORD_FILE.read_text("utf-8"))
        if data.get("shared_release_active") or data.get("needsOperatorRecovery"):
            raise RuntimeError(f"Release coordination window busy or needs recovery: {data}")


def local_http_check(host: str, req_path: str) -> dict:
    req = urllib.request.Request(
        f"http://127.0.0.1{req_path}",
        headers={"Host": host, "Cache-Control": "no-cache"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        body = resp.read()
        return {"status": resp.status, "sha256": sha256_bytes(body), "bytes": len(body)}


def cmd_stage() -> None:
    raw = gzip.decompress(sys.stdin.buffer.read())
    bundle = json.loads(raw.decode("utf-8"))
    manifest = bundle["manifest"]
    files = bundle["files"]
    if manifest.get("scope") != SCOPE:
        raise RuntimeError(f"Unexpected scope: {manifest.get('scope')}")

    OPS_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(OPS_DIR, 0o700)
    STAGE_DIR.mkdir(parents=True, exist_ok=True)

    html_bytes = base64.b64decode(files["after-admin.html"])
    if sha256_bytes(html_bytes) != manifest["htmlAfter"]:
        raise RuntimeError("Staged index.html hash mismatch")
    atomic_write(STAGE_DIR / "after-admin.html", html_bytes, 0o644)

    for a in manifest["assets"]:
        rel = a["relative"]
        data = base64.b64decode(files[rel])
        if sha256_bytes(data) != a["sha256"]:
            raise RuntimeError(f"Staged asset hash mismatch: {rel}")
        atomic_write(STAGE_DIR / rel, data, 0o644)

    manifest_bytes = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")
    atomic_write(STAGE_DIR / "manifest.json", manifest_bytes, 0o644)
    print(json.dumps({"status": "STAGED_NOT_APPLIED", "manifestSha256": sha256_bytes(manifest_bytes)}))


def acquire_locks():
    fds = []
    for lp in LOCKS:
        lp.parent.mkdir(parents=True, exist_ok=True)
        fd = open(lp, "a+")
        fcntl.flock(fd.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        fds.append(fd)
    return fds


def release_locks(fds) -> None:
    for fd in reversed(fds):
        try:
            fcntl.flock(fd.fileno(), fcntl.LOCK_UN)
        finally:
            fd.close()


def cmd_apply() -> None:
    fds = acquire_locks()
    try:
        check_coordination_window()
        manifest = json.loads((STAGE_DIR / "manifest.json").read_text("utf-8"))
        manifest_sha = sha256_file(STAGE_DIR / "manifest.json")

        cur_html_sha = sha256_file(HTML_TARGET)
        if cur_html_sha != manifest["htmlBefore"]:
            raise RuntimeError(
                f"CAS mismatch on {HTML_TARGET}: live={cur_html_sha}, expected={manifest['htmlBefore']}"
            )

        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        backup_html = BACKUP_DIR / "index.html.before"
        atomic_write(backup_html, HTML_TARGET.read_bytes(), 0o644)

        # Write immutable assets first (never touch old assets)
        for a in manifest["assets"]:
            rel = a["relative"]
            staged = STAGE_DIR / rel
            data = staged.read_bytes()
            if sha256_bytes(data) != a["sha256"]:
                raise RuntimeError(f"Asset verification failed before deploy: {rel}")
            atomic_write(ADMIN_PUBLIC / rel, data, 0o644)

        # Atomically swap index.html
        after_html = (STAGE_DIR / "after-admin.html").read_bytes()
        if sha256_bytes(after_html) != manifest["htmlAfter"]:
            raise RuntimeError("after-admin.html hash mismatch before swap")
        atomic_write(HTML_TARGET, after_html, 0o644)

        # Write rollback script
        rollback_body = f"""#!/usr/bin/env bash
set -euo pipefail
cp -f "{backup_html}" "{HTML_TARGET}.rollback.tmp"
chmod 644 "{HTML_TARGET}.rollback.tmp"
mv -f "{HTML_TARGET}.rollback.tmp" "{HTML_TARGET}"
echo "ROLLED_BACK {HTML_TARGET} to $(sha256sum "{HTML_TARGET}" | awk '{{print $1}}')"
"""
        atomic_write(ROLLBACK_SCRIPT, rollback_body.encode("utf-8"), 0o700)

        # Verify locally over HTTP
        health = {
            "51dianzi.com": local_http_check("51dianzi.com", "/"),
            "admin.51dianzi.com": local_http_check("admin.51dianzi.com", "/"),
        }
        assert health["admin.51dianzi.com"]["status"] == 200
        assert health["admin.51dianzi.com"]["sha256"] == manifest["htmlAfter"]
        assert health["51dianzi.com"]["status"] == 200

        for a in manifest["assets"]:
            rel = a["relative"]
            res = local_http_check("admin.51dianzi.com", "/" + rel)
            assert res["status"] == 200
            assert res["sha256"] == a["sha256"]
            health[rel] = res

        receipt = {
            "status": "VERIFIED",
            "scope": SCOPE,
            "appliedAtUtc": datetime.now(timezone.utc).isoformat(),
            "owner": OWNER,
            "manifestSha256": manifest_sha,
            "htmlBefore": manifest["htmlBefore"],
            "htmlAfter": manifest["htmlAfter"],
            "assets": manifest["assets"],
            "health": health,
            "rollbackScript": str(ROLLBACK_SCRIPT),
        }
        atomic_write(RECEIPT_FILE, (json.dumps(receipt, indent=2) + "\n").encode("utf-8"), 0o644)
        print(json.dumps(receipt))
    finally:
        release_locks(fds)


def cmd_verify() -> None:
    manifest = json.loads((STAGE_DIR / "manifest.json").read_text("utf-8"))
    live_html = sha256_file(HTML_TARGET)
    assert live_html == manifest["htmlAfter"], f"live html {live_html} != {manifest['htmlAfter']}"
    assets_ok = {}
    health = {
        "51dianzi.com": local_http_check("51dianzi.com", "/"),
        "admin.51dianzi.com": local_http_check("admin.51dianzi.com", "/"),
    }
    assert health["admin.51dianzi.com"]["sha256"] == manifest["htmlAfter"]
    for a in manifest["assets"]:
        rel = a["relative"]
        sha = sha256_file(ADMIN_PUBLIC / rel)
        assert sha == a["sha256"], f"asset {rel}: {sha} != {a['sha256']}"
        assets_ok[rel] = sha
        res = local_http_check("admin.51dianzi.com", "/" + rel)
        assert res["status"] == 200 and res["sha256"] == a["sha256"]
        health[rel] = res
    print(json.dumps({"status": "VERIFIED_READ_ONLY", "html": live_html, "assets": assets_ok, "health": health}))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "stage":
        cmd_stage()
    elif cmd == "apply":
        cmd_apply()
    elif cmd == "verify":
        cmd_verify()
    else:
        raise SystemExit("Usage: release-remote.py <stage|apply|verify>")
