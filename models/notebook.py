"""
Notebook Model
==============
JSON-based storage for the lab notebook.
Each project is stored as a separate JSON file.
Structure: sessions → pipettes → sweeps (collapsible tree)
"""

import json
import uuid
from pathlib import Path
from typing import Optional
from config import (
    user_dir,
    REQUIRED_SESSION_COLUMNS,
    REQUIRED_PIPETTE_COLUMNS,
    REQUIRED_SWEEP_COLUMNS,
)


def _notebooks_dir(username: str, base: Path = None) -> Path:
    d = user_dir(username, base) / "notebooks"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _project_path(username: str, project_id: str, base: Path = None) -> Path:
    return _notebooks_dir(username, base) / f"{project_id}.json"


def _new_id() -> str:
    return uuid.uuid4().hex[:12]


# ── Project CRUD ─────────────────────────────────────────────────────────────

def list_projects(username: str) -> list[dict]:
    """Return metadata for all notebook projects."""
    d = _notebooks_dir(username)
    projects = []
    for f in sorted(d.glob("*.json")):
        try:
            data = json.loads(f.read_text())
            projects.append({
                "id": f.stem,
                "name": data.get("name", f.stem),
                "session_count": len(data.get("sessions", [])),
                "custom_session_columns": data.get("custom_session_columns", []),
                "custom_pipette_columns": data.get("custom_pipette_columns", []),
                "custom_sweep_columns": data.get("custom_sweep_columns", []),
            })
        except (json.JSONDecodeError, KeyError):
            continue
    return projects


def get_project(username: str, project_id: str) -> Optional[dict]:
    """Load full project data."""
    path = _project_path(username, project_id)
    if not path.exists():
        return None
    return json.loads(path.read_text())


def create_project(
    username: str,
    name: str,
    custom_session_columns: list[str] = None,
    custom_pipette_columns: list[str] = None,
    custom_sweep_columns: list[str] = None,
) -> dict:
    """Create a new notebook project."""
    project_id = name.lower().replace(" ", "_").replace("/", "_")
    # Avoid collisions
    base_id = project_id
    counter = 1
    while _project_path(username, project_id).exists():
        project_id = f"{base_id}_{counter}"
        counter += 1

    data = {
        "id": project_id,
        "name": name,
        "custom_session_columns": custom_session_columns or [],
        "custom_pipette_columns": custom_pipette_columns or [],
        "custom_sweep_columns": custom_sweep_columns or [],
        "sessions": [],
    }
    _save_project(username, project_id, data)
    return data


def update_project_meta(
    username: str,
    project_id: str,
    name: str = None,
    custom_session_columns: list[str] = None,
    custom_pipette_columns: list[str] = None,
    custom_sweep_columns: list[str] = None,
) -> Optional[dict]:
    """Update project metadata (name, custom columns)."""
    data = get_project(username, project_id)
    if data is None:
        return None
    if name is not None:
        data["name"] = name
    if custom_session_columns is not None:
        data["custom_session_columns"] = custom_session_columns
    if custom_pipette_columns is not None:
        data["custom_pipette_columns"] = custom_pipette_columns
    if custom_sweep_columns is not None:
        data["custom_sweep_columns"] = custom_sweep_columns
    _save_project(username, project_id, data)
    return data


def delete_project(username: str, project_id: str) -> bool:
    path = _project_path(username, project_id)
    if path.exists():
        path.unlink()
        return True
    return False


# ── Session CRUD ─────────────────────────────────────────────────────────────

def add_session(username: str, project_id: str, session_data: dict) -> Optional[dict]:
    """Add a new experiment session to a project."""
    data = get_project(username, project_id)
    if data is None:
        return None
    session = {"id": _new_id(), "pipettes": [], **session_data}
    data["sessions"].insert(0, session)  # prepend: newest on top
    _save_project(username, project_id, data)
    return session


def update_session(username: str, project_id: str, session_id: str, updates: dict) -> Optional[dict]:
    data = get_project(username, project_id)
    if data is None:
        return None
    for s in data["sessions"]:
        if s["id"] == session_id:
            s.update(updates)
            # Don't overwrite pipettes from updates
            if "pipettes" in updates:
                del s["pipettes"]
                s["pipettes"] = next(
                    x["pipettes"] for x in data["sessions"] if x["id"] == session_id
                )
            _save_project(username, project_id, data)
            return s
    return None


def delete_session(username: str, project_id: str, session_id: str) -> bool:
    data = get_project(username, project_id)
    if data is None:
        return False
    original_len = len(data["sessions"])
    data["sessions"] = [s for s in data["sessions"] if s["id"] != session_id]
    if len(data["sessions"]) < original_len:
        _save_project(username, project_id, data)
        return True
    return False


# ── Pipette CRUD ─────────────────────────────────────────────────────────────

def add_pipette(username: str, project_id: str, session_id: str, pipette_data: dict) -> Optional[dict]:
    data = get_project(username, project_id)
    if data is None:
        return None
    for s in data["sessions"]:
        if s["id"] == session_id:
            pipette = {"id": _new_id(), "sweeps": [], **pipette_data}
            s["pipettes"].append(pipette)
            _save_project(username, project_id, data)
            return pipette
    return None


def update_pipette(username: str, project_id: str, session_id: str, pipette_id: str, updates: dict) -> Optional[dict]:
    data = get_project(username, project_id)
    if data is None:
        return None
    for s in data["sessions"]:
        if s["id"] == session_id:
            for p in s["pipettes"]:
                if p["id"] == pipette_id:
                    sweeps = p["sweeps"]
                    p.update(updates)
                    p["sweeps"] = sweeps
                    _save_project(username, project_id, data)
                    return p
    return None


def delete_pipette(username: str, project_id: str, session_id: str, pipette_id: str) -> bool:
    data = get_project(username, project_id)
    if data is None:
        return False
    for s in data["sessions"]:
        if s["id"] == session_id:
            original = len(s["pipettes"])
            s["pipettes"] = [p for p in s["pipettes"] if p["id"] != pipette_id]
            if len(s["pipettes"]) < original:
                _save_project(username, project_id, data)
                return True
    return False


# ── Sweep CRUD ───────────────────────────────────────────────────────────────

def add_sweep(username: str, project_id: str, session_id: str, pipette_id: str, sweep_data: dict) -> Optional[dict]:
    data = get_project(username, project_id)
    if data is None:
        return None
    for s in data["sessions"]:
        if s["id"] == session_id:
            for p in s["pipettes"]:
                if p["id"] == pipette_id:
                    sweep = {"id": _new_id(), **sweep_data}
                    p["sweeps"].append(sweep)
                    _save_project(username, project_id, data)
                    return sweep
    return None


def update_sweep(username: str, project_id: str, session_id: str, pipette_id: str, sweep_id: str, updates: dict) -> Optional[dict]:
    data = get_project(username, project_id)
    if data is None:
        return None
    for s in data["sessions"]:
        if s["id"] == session_id:
            for p in s["pipettes"]:
                if p["id"] == pipette_id:
                    for sw in p["sweeps"]:
                        if sw["id"] == sweep_id:
                            sw.update(updates)
                            _save_project(username, project_id, data)
                            return sw
    return None


def delete_sweep(username: str, project_id: str, session_id: str, pipette_id: str, sweep_id: str) -> bool:
    data = get_project(username, project_id)
    if data is None:
        return False
    for s in data["sessions"]:
        if s["id"] == session_id:
            for p in s["pipettes"]:
                if p["id"] == pipette_id:
                    original = len(p["sweeps"])
                    p["sweeps"] = [sw for sw in p["sweeps"] if sw["id"] != sweep_id]
                    if len(p["sweeps"]) < original:
                        _save_project(username, project_id, data)
                        return True
    return False


# ── Internal helpers ─────────────────────────────────────────────────────────

def _save_project(username: str, project_id: str, data: dict):
    """Save project JSON to all configured locations."""
    from config import LOCAL_DATA_DIR, SERVER_DATA_DIR

    for base in [LOCAL_DATA_DIR, SERVER_DATA_DIR]:
        if base is None:
            continue
        path = _project_path(username, project_id, base)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=2, default=str))
