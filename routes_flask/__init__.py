"""
Backup Logic
=============
Rolling backups (up to MAX_BACKUPS) created on app launch.
"""

import shutil
import json
from datetime import datetime
from pathlib import Path

from config import LOCAL_DATA_DIR, SERVER_DATA_DIR, MAX_BACKUPS, user_dir


def create_backup(username: str):
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    results = []

    for base in [LOCAL_DATA_DIR, SERVER_DATA_DIR]:
        if base is None:
            continue

        src_dir = user_dir(username, base)
        if not src_dir.exists():
            results.append({"location": str(base), "backup_path": "", "files_backed_up": 0})
            continue

        backup_root = src_dir / "backups"
        backup_root.mkdir(parents=True, exist_ok=True)
        backup_dir = backup_root / f"backup_{timestamp}"

        for subdir in ["databases", "notebooks", "timelines"]:
            src = src_dir / subdir
            if src.exists() and any(src.iterdir()):
                dst = backup_dir / subdir
                shutil.copytree(src, dst, dirs_exist_ok=True)

        manifest = {
            "timestamp": timestamp,
            "username": username,
            "location": str(base),
            "contents": [],
        }
        if backup_dir.exists():
            for f in backup_dir.rglob("*"):
                if f.is_file():
                    manifest["contents"].append(str(f.relative_to(backup_dir)))
            (backup_dir / "manifest.json").write_text(json.dumps(manifest, indent=2))

        existing = sorted(
            [d for d in backup_root.iterdir() if d.is_dir() and d.name.startswith("backup_")],
            key=lambda d: d.name,
        )
        while len(existing) > MAX_BACKUPS:
            oldest = existing.pop(0)
            shutil.rmtree(oldest)

        results.append({
            "location": str(base),
            "backup_path": str(backup_dir),
            "files_backed_up": len(manifest["contents"]),
        })

    return results


def list_backups(username: str) -> list:
    backups = []
    for base in [LOCAL_DATA_DIR, SERVER_DATA_DIR]:
        if base is None:
            continue
        backup_root = user_dir(username, base) / "backups"
        if not backup_root.exists():
            continue
        for d in sorted(backup_root.iterdir(), reverse=True):
            if d.is_dir() and d.name.startswith("backup_"):
                manifest_path = d / "manifest.json"
                if manifest_path.exists():
                    manifest = json.loads(manifest_path.read_text())
                else:
                    manifest = {"timestamp": d.name.replace("backup_", ""), "contents": []}
                backups.append({
                    "name": d.name,
                    "location": str(base),
                    "timestamp": manifest.get("timestamp", ""),
                    "file_count": len(manifest.get("contents", [])),
                })
    return backups
