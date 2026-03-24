"""
Timeline Model
==============
JSON-based storage for experiment timelines / Gantt charts.
Each timeline file contains tasks, each with subtasks.
Tasks support workweek-dependent and workweek-independent scheduling.
"""

import json
import uuid
from pathlib import Path
from typing import Optional
from config import user_dir


def _timelines_dir(username: str, base: Path = None) -> Path:
    d = user_dir(username, base) / "timelines"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _timeline_path(username: str, timeline_id: str, base: Path = None) -> Path:
    return _timelines_dir(username, base) / f"{timeline_id}.json"


def _new_id() -> str:
    return uuid.uuid4().hex[:12]


# ── Timeline CRUD ────────────────────────────────────────────────────────────

def list_timelines(username: str) -> list[dict]:
    """Return metadata for all timelines."""
    d = _timelines_dir(username)
    timelines = []
    for f in sorted(d.glob("*.json")):
        try:
            data = json.loads(f.read_text())
            timelines.append({
                "id": f.stem,
                "name": data.get("name", f.stem),
                "task_count": len(data.get("tasks", [])),
            })
        except (json.JSONDecodeError, KeyError):
            continue
    return timelines


def get_timeline(username: str, timeline_id: str) -> Optional[dict]:
    path = _timeline_path(username, timeline_id)
    if not path.exists():
        return None
    return json.loads(path.read_text())


def create_timeline(username: str, name: str) -> dict:
    timeline_id = name.lower().replace(" ", "_").replace("/", "_")
    base_id = timeline_id
    counter = 1
    while _timeline_path(username, timeline_id).exists():
        timeline_id = f"{base_id}_{counter}"
        counter += 1

    data = {
        "id": timeline_id,
        "name": name,
        "tasks": [],
    }
    _save_timeline(username, timeline_id, data)
    return data


def delete_timeline(username: str, timeline_id: str) -> bool:
    path = _timeline_path(username, timeline_id)
    if path.exists():
        path.unlink()
        return True
    return False


# ── Task CRUD ────────────────────────────────────────────────────────────────

def add_task(username: str, timeline_id: str, task_data: dict) -> Optional[dict]:
    """
    Add a top-level task.
    task_data should include: name, (optional) description
    """
    data = get_timeline(username, timeline_id)
    if data is None:
        return None
    task = {
        "id": _new_id(),
        "name": task_data.get("name", "New Task"),
        "description": task_data.get("description", ""),
        "subtasks": [],
    }
    data["tasks"].append(task)
    _save_timeline(username, timeline_id, data)
    return task


def update_task(username: str, timeline_id: str, task_id: str, updates: dict) -> Optional[dict]:
    data = get_timeline(username, timeline_id)
    if data is None:
        return None
    for t in data["tasks"]:
        if t["id"] == task_id:
            subtasks = t["subtasks"]
            t.update(updates)
            t["subtasks"] = subtasks
            _save_timeline(username, timeline_id, data)
            return t
    return None


def delete_task(username: str, timeline_id: str, task_id: str) -> bool:
    data = get_timeline(username, timeline_id)
    if data is None:
        return False
    original = len(data["tasks"])
    data["tasks"] = [t for t in data["tasks"] if t["id"] != task_id]
    if len(data["tasks"]) < original:
        _save_timeline(username, timeline_id, data)
        return True
    return False


# ── Subtask CRUD ─────────────────────────────────────────────────────────────

def add_subtask(username: str, timeline_id: str, task_id: str, subtask_data: dict) -> Optional[dict]:
    """
    Add a subtask to a task.
    subtask_data fields:
      - name: str
      - start: str (ISO date, e.g. "2026-03-01")
      - duration_days: int
      - owner: str
      - hours: float (estimated hours of work)
      - workweek_dependent: bool (True = skip weekends in duration calc)
    """
    data = get_timeline(username, timeline_id)
    if data is None:
        return None
    for t in data["tasks"]:
        if t["id"] == task_id:
            subtask = {
                "id": _new_id(),
                "name": subtask_data.get("name", "New Subtask"),
                "start": subtask_data.get("start", ""),
                "duration_days": subtask_data.get("duration_days", 1),
                "owner": subtask_data.get("owner", ""),
                "hours": subtask_data.get("hours", 0),
                "workweek_dependent": subtask_data.get("workweek_dependent", True),
            }
            t["subtasks"].append(subtask)
            _save_timeline(username, timeline_id, data)
            return subtask
    return None


def update_subtask(username: str, timeline_id: str, task_id: str, subtask_id: str, updates: dict) -> Optional[dict]:
    data = get_timeline(username, timeline_id)
    if data is None:
        return None
    for t in data["tasks"]:
        if t["id"] == task_id:
            for st in t["subtasks"]:
                if st["id"] == subtask_id:
                    st.update(updates)
                    _save_timeline(username, timeline_id, data)
                    return st
    return None


def delete_subtask(username: str, timeline_id: str, task_id: str, subtask_id: str) -> bool:
    data = get_timeline(username, timeline_id)
    if data is None:
        return False
    for t in data["tasks"]:
        if t["id"] == task_id:
            original = len(t["subtasks"])
            t["subtasks"] = [st for st in t["subtasks"] if st["id"] != subtask_id]
            if len(t["subtasks"]) < original:
                _save_timeline(username, timeline_id, data)
                return True
    return False


# ── Internal helpers ─────────────────────────────────────────────────────────

def _save_timeline(username: str, timeline_id: str, data: dict):
    from config import LOCAL_DATA_DIR, SERVER_DATA_DIR

    for base in [LOCAL_DATA_DIR, SERVER_DATA_DIR]:
        if base is None:
            continue
        path = _timeline_path(username, timeline_id, base)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=2, default=str))
