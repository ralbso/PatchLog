"""
Import Data from Excel
======================
Converts Master_DB__3_.xlsx into the ELN's data formats:
  - Notebook sheets (WT V1, NDNF V1, WT RSC) → JSON
  - Database sheets (Animals, Sessions, Cells, Recordings) → SQLite
  - Plast. Grat. DB → SQLite (standalone table)
  - MS Experiments Timeline → JSON timeline

Usage:
    python import_data.py <path_to_xlsx> <username>

Example:
    python import_data.py Master_DB__3_.xlsx RM
"""

import sys
import json
import uuid
import sqlite3
from pathlib import Path
from datetime import datetime

import openpyxl

# Ensure project root is on path
sys.path.insert(0, str(Path(__file__).resolve().parent))

from config import ensure_user_dirs, user_dir, LOCAL_DATA_DIR
from models.database import init_db, get_connection


def _id():
    return uuid.uuid4().hex[:12]


def import_all(xlsx_path: str, username: str):
    """Run the full import pipeline."""
    ensure_user_dirs(username)
    init_db(username)

    wb = openpyxl.load_workbook(xlsx_path, data_only=True)

    print(f"Importing data for user '{username}'…")

    # 1. Import database tables
    import_animals(wb, username)
    import_sessions(wb, username)
    import_cells(wb, username)
    import_recordings(wb, username)
    import_plasticity(wb, username)

    # 2. Import notebooks
    import_notebook(wb, username, "WT V1", "wt_v1", extra_session_cols=[], extra_sweep_cols=[])
    import_notebook(
        wb, username, "NDNF V1", "ndnf_v1",
        extra_session_cols=["gen", "inj_date", "inj_protocol", "viral_construct", "dilution"],
        extra_sweep_cols=["opto_protocol"],
    )
    import_notebook(wb, username, "WT RSC", "wt_rsc", extra_session_cols=[], extra_sweep_cols=[])

    # 3. Import timeline
    import_timeline(wb, username)

    print("✓ Import complete!")


# ── Database imports ─────────────────────────────────────────────────────────

def _import_conn(username):
    """Connection with FK constraints OFF for bulk import."""
    conn = get_connection(username)
    conn.execute("PRAGMA foreign_keys = OFF")
    return conn


def import_animals(wb, username):
    ws = wb["Animals"]
    conn = _import_conn(username)
    count = 0
    try:
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row[0] is None:
                continue
            conn.execute(
                "INSERT OR IGNORE INTO animals (mouse_id,sex,line,gen,inj_date,virus,dilution,vol) VALUES (?,?,?,?,?,?,?,?)",
                tuple(_clean(v) for v in row[:8]),
            )
            count += 1
        conn.commit()
    finally:
        conn.close()
    print(f"  Animals: {count} rows")


def import_sessions(wb, username):
    ws = wb["Sessions"]
    conn = _import_conn(username)
    count = 0
    try:
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row[0] is None:
                continue
            vals = list(row[:9])
            # Convert date
            if isinstance(vals[2], datetime):
                vals[2] = vals[2].strftime("%Y-%m-%d")
            # Convert booleans to int
            for i in range(4, 9):
                vals[i] = 1 if vals[i] else 0
            conn.execute(
                "INSERT OR IGNORE INTO sessions VALUES (?,?,?,?,?,?,?,?,?)",
                # Reorder: session_id, mouse_id, date, ...
                (
                    _clean(vals[1]),  # session_id
                    _clean(vals[0]),  # mouse_id
                    _clean(vals[2]),  # date
                    _clean(vals[3]),  # experimenter
                    vals[4], vals[5], vals[6], vals[7], vals[8],
                ),
            )
            count += 1
        conn.commit()
    finally:
        conn.close()
    print(f"  Sessions: {count} rows")


def import_cells(wb, username):
    ws = wb["Cells"]
    conn = _import_conn(username)
    count = 0
    try:
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row[0] is None:
                continue
            vals = [_clean(v) for v in row[:11]]
            conn.execute(
                "INSERT OR IGNORE INTO cells VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (
                    vals[2],  # cell_id
                    vals[0],  # session_id
                    vals[1],  # pipette
                    _num(row[3]),   # Rp
                    _num(row[4]),   # depth
                    vals[5],  # layer
                    vals[6],  # area
                    int(row[7]) if row[7] is not None else 0,  # exclude
                    vals[8],  # reason
                    int(row[9]) if row[9] is not None else 0,  # final_dataset
                    vals[10], # notes
                ),
            )
            count += 1
        conn.commit()
    finally:
        conn.close()
    print(f"  Cells: {count} rows")


def import_recordings(wb, username):
    ws = wb["Recordings"]
    conn = _import_conn(username)
    count = 0
    try:
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row[0] is None:
                continue
            vals = [_clean(v) for v in row[:8]]
            conn.execute(
                "INSERT OR IGNORE INTO recordings VALUES (?,?,?,?,?,?,?,?)",
                (
                    vals[1],  # sweep_id
                    vals[0],  # cell_id
                    vals[2],  # sweep
                    vals[3],  # stimulus
                    vals[4],  # stim_file
                    vals[5],  # exp_type
                    vals[6],  # stim_ext
                    vals[7],  # group_name
                ),
            )
            count += 1
        conn.commit()
    finally:
        conn.close()
    print(f"  Recordings: {count} rows")


def import_plasticity(wb, username):
    ws = wb["Plast. Grat. DB"]
    conn = _import_conn(username)
    count = 0
    try:
        for row in ws.iter_rows(min_row=2, max_col=27, values_only=True):
            if row[0] is None:
                continue
            vals = [_clean(v) for v in row[:27]]
            conn.execute(
                """INSERT INTO plasticity_experiments
                   (cell_id, layer, depth, efficacy, stimulus, path,
                    pre_sweep, pre_stim, pre_ws,
                    pair_sweep, pair_stim, pair_ws,
                    post_sweep, post_stim, post_ws,
                    pre_Rin_sweep, pre_Rin_ws,
                    pre_t_start, pre_interval, pre_pulse_dur, pre_n_pulses,
                    post_Rin_sweep, post_Rin_ws,
                    post_t_start, post_interval, post_pulse_dur, post_n_pulses)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    vals[0], vals[1], _num(row[2]), _num(row[3]), vals[4], vals[5],
                    vals[6], vals[7], vals[8],
                    vals[9], vals[10], vals[11],
                    vals[12], vals[13], vals[14],
                    vals[15], vals[16],
                    _num(row[17]), _num(row[18]), _num(row[19]), _num(row[20]),
                    vals[21], vals[22],
                    _num(row[23]), _num(row[24]), _num(row[25]), _num(row[26]),
                ),
            )
            count += 1
        conn.commit()
    finally:
        conn.close()
    print(f"  Plasticity Experiments: {count} rows")


# ── Notebook import ──────────────────────────────────────────────────────────

def import_notebook(wb, username, sheet_name, project_id,
                    extra_session_cols=None, extra_sweep_cols=None):
    """
    Parse the hierarchical notebook sheet into JSON.
    The hierarchy is inferred by which columns are filled in each row:
    - Date/Animal ID present → new session
    - Pipette present → new pipette within current session
    - Sweep present → new sweep within current pipette
    """
    ws = wb[sheet_name]
    headers = [cell.value for cell in ws[1]]
    header_map = {h: i for i, h in enumerate(headers) if h}

    # Map Excel column names to internal names
    col_mapping = {
        "Date": "date", "Animal ID": "animal_id", "Sex": "sex", "Day": "day",
        "Pipette": "pipette", "Rp": "rp", "Depth": "depth",
        "Ri": "ri", "Bridge": "bridge", "Vm": "vm",
        "Sweep": "sweep", "Test": "test",
        "Sweep Notes": "sweep_notes", "Sweep notes": "sweep_notes",
        "Overall Notes": "overall_notes", "Overall notes": "overall_notes",
        # NDNF-specific
        "Gen": "gen", "Inj date": "inj_date", "Inj protocol": "inj_protocol",
        "Viral construct": "viral_construct", "Dilution": "dilution",
        "Opto protocol": "opto_protocol",
    }

    def get_val(row_vals, col_name):
        excel_names = [k for k, v in col_mapping.items() if v == col_name]
        for en in excel_names:
            if en in header_map:
                idx = header_map[en]
                if idx < len(row_vals):
                    return row_vals[idx]
        return None

    sessions = []
    current_session = None
    current_pipette = None

    for row in ws.iter_rows(min_row=2, values_only=True):
        row_vals = list(row)
        if not any(v is not None for v in row_vals):
            continue

        date_val = get_val(row_vals, "date")
        animal_val = get_val(row_vals, "animal_id")
        pipette_val = get_val(row_vals, "pipette")
        sweep_val = get_val(row_vals, "sweep")

        # New session?
        if date_val is not None or animal_val is not None:
            session_data = {"id": _id(), "pipettes": []}
            for col in ["date", "animal_id", "sex", "day", "overall_notes"]:
                v = get_val(row_vals, col)
                if v is not None:
                    session_data[col] = _clean(v)
            # Extra session columns (NDNF-specific)
            if extra_session_cols:
                for col in extra_session_cols:
                    v = get_val(row_vals, col)
                    if v is not None:
                        session_data[col] = _clean(v)
            sessions.append(session_data)
            current_session = session_data
            current_pipette = None

            # This row might also have pipette + sweep data
            if pipette_val is not None:
                pip_data = {"id": _id(), "sweeps": []}
                for col in ["pipette", "rp", "depth", "ri", "bridge", "vm"]:
                    v = get_val(row_vals, col)
                    if v is not None:
                        pip_data[col] = _clean(v)
                current_session["pipettes"].append(pip_data)
                current_pipette = pip_data

                if sweep_val is not None:
                    sw_data = {"id": _id()}
                    for col in ["sweep", "test", "sweep_notes"]:
                        v = get_val(row_vals, col)
                        if v is not None:
                            sw_data[col] = _clean(v)
                    if extra_sweep_cols:
                        for col in extra_sweep_cols:
                            v = get_val(row_vals, col)
                            if v is not None:
                                sw_data[col] = _clean(v)
                    current_pipette["sweeps"].append(sw_data)
            continue

        # New pipette?
        if pipette_val is not None and current_session is not None:
            pip_data = {"id": _id(), "sweeps": []}
            for col in ["pipette", "rp", "depth", "ri", "bridge", "vm"]:
                v = get_val(row_vals, col)
                if v is not None:
                    pip_data[col] = _clean(v)
            current_session["pipettes"].append(pip_data)
            current_pipette = pip_data

            # Might also have sweep
            if sweep_val is not None:
                sw_data = {"id": _id()}
                for col in ["sweep", "test", "sweep_notes"]:
                    v = get_val(row_vals, col)
                    if v is not None:
                        sw_data[col] = _clean(v)
                if extra_sweep_cols:
                    for col in extra_sweep_cols:
                        v = get_val(row_vals, col)
                        if v is not None:
                            sw_data[col] = _clean(v)
                current_pipette["sweeps"].append(sw_data)
            continue

        # New sweep (or extra data for current pipette)?
        if sweep_val is not None and current_pipette is not None:
            sw_data = {"id": _id()}
            for col in ["sweep", "test", "sweep_notes"]:
                v = get_val(row_vals, col)
                if v is not None:
                    sw_data[col] = _clean(v)
            if extra_sweep_cols:
                for col in extra_sweep_cols:
                    v = get_val(row_vals, col)
                    if v is not None:
                        sw_data[col] = _clean(v)
            # Also capture any updated pipette-level values on this row
            for col in ["ri", "bridge", "vm"]:
                v = get_val(row_vals, col)
                if v is not None:
                    current_pipette[col] = _clean(v)
            current_pipette["sweeps"].append(sw_data)
            continue

        # Row with only notes or partial data — attach to current context
        notes = get_val(row_vals, "overall_notes")
        if notes and current_session:
            existing = current_session.get("overall_notes", "")
            current_session["overall_notes"] = (existing + "\n" + _clean(notes)).strip()

        sweep_notes = get_val(row_vals, "sweep_notes")
        if sweep_notes and current_pipette:
            # Attach as a note to the pipette level if no sweep
            existing_sweeps = current_pipette.get("sweeps", [])
            if existing_sweeps:
                last_sw = existing_sweeps[-1]
                existing_note = last_sw.get("sweep_notes", "")
                last_sw["sweep_notes"] = (existing_note + "\n" + _clean(sweep_notes)).strip()
            else:
                # No sweeps yet — store as pipette note
                current_pipette["notes"] = _clean(sweep_notes)

    # Build project JSON
    project = {
        "id": project_id,
        "name": sheet_name,
        "custom_session_columns": extra_session_cols or [],
        "custom_pipette_columns": [],
        "custom_sweep_columns": extra_sweep_cols or [],
        "sessions": sessions,
    }

    # Save
    nb_dir = user_dir(username) / "notebooks"
    nb_dir.mkdir(parents=True, exist_ok=True)
    (nb_dir / f"{project_id}.json").write_text(json.dumps(project, indent=2, default=str))
    print(f"  Notebook '{sheet_name}': {len(sessions)} sessions")


# ── Timeline import ──────────────────────────────────────────────────────────

def import_timeline(wb, username):
    ws = wb["MS Experiments Timeline"]

    tasks = []
    current_task = None

    for row in ws.iter_rows(min_row=3, max_col=7, values_only=True):
        task_name = row[0]
        subtask_name = row[1]
        start = row[2]
        duration = row[3]
        end = row[4]
        owner = row[5]
        hours = row[6]

        if not any(v is not None for v in row):
            continue

        # New top-level task
        if task_name is not None:
            current_task = {
                "id": _id(),
                "name": _clean(task_name),
                "description": "",
                "subtasks": [],
            }
            tasks.append(current_task)

        # Subtask
        if subtask_name is not None and current_task is not None:
            start_str = ""
            if isinstance(start, datetime):
                start_str = start.strftime("%Y-%m-%d")
            elif start:
                start_str = str(start)

            dur_days = int(duration) if duration else 1

            # Heuristic: if owner is "NA" and hours is empty, it's likely
            # a background process (workweek-independent, like "Expression")
            is_background = (
                (owner and str(owner).strip().upper() == "NA")
                or (subtask_name and "expression" in str(subtask_name).lower())
            )

            subtask = {
                "id": _id(),
                "name": _clean(subtask_name),
                "start": start_str,
                "duration_days": dur_days,
                "owner": _clean(owner) if owner else "",
                "hours": float(hours) if hours else 0,
                "workweek_dependent": not is_background,
            }
            current_task["subtasks"].append(subtask)

    timeline = {
        "id": "ms_experiments",
        "name": "MS Experiments Timeline",
        "tasks": tasks,
    }

    tl_dir = user_dir(username) / "timelines"
    tl_dir.mkdir(parents=True, exist_ok=True)
    (tl_dir / "ms_experiments.json").write_text(json.dumps(timeline, indent=2))
    print(f"  Timeline: {len(tasks)} tasks")


# ── Helpers ──────────────────────────────────────────────────────────────────

def _clean(v):
    """Convert a cell value to a clean string or None."""
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d")
    if isinstance(v, float) and v == int(v):
        return str(int(v))
    return str(v)


def _num(v):
    """Convert to float or None."""
    if v is None:
        return None
    try:
        return float(v)
    except (ValueError, TypeError):
        return None


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python import_data.py <xlsx_path> <username>")
        sys.exit(1)
    import_all(sys.argv[1], sys.argv[2])
