"""
ELN Server (Flask)
==================
Run with: python server.py
"""

import sys
import json
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from flask import Flask, request, jsonify, send_from_directory

from config import USERS, HOST, PORT, ensure_user_dirs
from models.database import init_db
from routes_flask.backup import create_backup, list_backups
from models import database as db_mod
from models import notebook as nb_mod
from models import timeline as tl_mod

app = Flask(__name__, static_folder="static")


# ── Helpers ──────────────────────────────────────────────────────────────────

def on_startup():
    print("╔══════════════════════════════════════════╗")
    print("║   Electronic Lab Notebook — Starting…    ║")
    print("╚══════════════════════════════════════════╝")
    for user in USERS:
        ensure_user_dirs(user)
        init_db(user)
        results = create_backup(user)
        for r in results:
            c = r.get("files_backed_up", 0)
            print(f"  {'✓' if c else '·'} Backup for {user}: {c} files → {r['location']}")
    print(f"\n  Ready at http://{HOST}:{PORT}\n")


def get_user():
    u = request.args.get("user")
    if u:
        return u
    if request.is_json:
        return request.json.get("user")
    return None


def get_body():
    return request.get_json(force=True, silent=True) or {}


# ── Static ───────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return send_from_directory("static", "index.html")


# ── Image serving (for local histology paths) ────────────────────────────────

@app.route("/api/serve-image")
def serve_image():
    """Serve a local image file so the browser can display it."""
    import mimetypes
    filepath = request.args.get("path", "")
    if not filepath:
        return "Missing path", 400
    p = Path(filepath)
    if not p.exists() or not p.is_file():
        return "File not found", 404
    mime = mimetypes.guess_type(str(p))[0] or "image/png"
    return send_from_directory(str(p.parent), p.name, mimetype=mime)


# ── Users ────────────────────────────────────────────────────────────────────

@app.route("/api/users")
def api_users():
    return jsonify(USERS)


@app.route("/api/users/<username>", methods=["POST"])
def api_register_user(username):
    if username not in USERS:
        USERS.append(username)
    ensure_user_dirs(username)
    init_db(username)
    return jsonify({"status": "ok", "user": username})


# ── Backup ───────────────────────────────────────────────────────────────────

@app.route("/api/backup/list")
def api_backup_list():
    return jsonify(list_backups(get_user()))


@app.route("/api/backup/create", methods=["POST"])
def api_backup_create():
    return jsonify({"status": "ok", "backups": create_backup(get_user())})


# ── Config / Dropdowns ───────────────────────────────────────────────────────

@app.route("/api/config")
def api_config():
    from config import DROPDOWN_OPTIONS, DATE_FIELDS, AUTO_ID_FIELDS, GANTT_COLORS
    return jsonify({
        "dropdown_options": DROPDOWN_OPTIONS,
        "date_fields": list(DATE_FIELDS),
        "auto_id_fields": list(AUTO_ID_FIELDS),
        "gantt_colors": GANTT_COLORS,
    })


@app.route("/api/db/tables/<table>/distinct/<column>")
def db_distinct(table, column):
    """Get distinct non-null values for a column (for dynamic dropdowns like stimulus)."""
    user = get_user()
    conn = db_mod.get_connection(user)
    try:
        rows = conn.execute(f"SELECT DISTINCT {column} FROM {table} WHERE {column} IS NOT NULL AND {column} != '' ORDER BY {column}").fetchall()
        return jsonify([r[0] for r in rows])
    finally:
        conn.close()


# ── Version History ───────────────────────────────────────────────────────

@app.route("/api/versions/<kind>/<item_id>", methods=["GET"])
def versions_list(kind, item_id):
    """List all saved versions for a notebook or timeline."""
    user = get_user()
    vdir = _versions_dir(user, kind, item_id)
    if not vdir or not vdir.exists():
        return jsonify([])
    versions = []
    for f in sorted(vdir.glob("*.json"), reverse=True):
        versions.append({
            "filename": f.name,
            "timestamp": f.stem,  # e.g., "20260320_143022"
        })
    return jsonify(versions)


@app.route("/api/versions/<kind>/<item_id>/<filename>", methods=["GET"])
def versions_get(kind, item_id, filename):
    """Retrieve a specific version."""
    user = get_user()
    vdir = _versions_dir(user, kind, item_id)
    if not vdir:
        return jsonify({"detail": "Invalid kind"}), 400
    path = vdir / filename
    if not path.exists():
        return jsonify({"detail": "Version not found"}), 404
    return jsonify(json.loads(path.read_text()))


@app.route("/api/versions/<kind>/<item_id>", methods=["POST"])
def versions_save(kind, item_id):
    """Save a timestamped snapshot of the current data."""
    from datetime import datetime
    user = get_user()
    body = get_body()
    vdir = _versions_dir(user, kind, item_id)
    if not vdir:
        return jsonify({"detail": "Invalid kind"}), 400
    vdir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    path = vdir / f"{ts}.json"
    path.write_text(json.dumps(body.get("data", {}), indent=2, default=str))
    return jsonify({"status": "ok", "filename": path.name, "timestamp": ts})


def _versions_dir(user, kind, item_id):
    from config import user_dir as udir
    base = udir(user)
    if kind == "notebook":
        return base / "notebooks" / "versions" / item_id
    elif kind == "timeline":
        return base / "timelines" / "versions" / item_id
    return None


# ══════════════════════════════════════════════════════════════════════════════
#  DATABASE API
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/db/tables")
def db_tables():
    from config import DB_SCHEMAS, FK_RELATIONSHIPS, DB_HIERARCHY
    tables = []
    for t in DB_HIERARCHY:
        pk = db_mod.get_table_pk(t)
        fk = FK_RELATIONSHIPS.get(t)
        tables.append({
            "name": t,
            "columns": db_mod.get_table_columns(t),
            "primary_key": pk,
            "foreign_key": {"column": fk[0], "parent_table": fk[1], "parent_pk": fk[2]} if fk else None,
        })
    return jsonify(tables)


@app.route("/api/db/tables/<table>/rows", methods=["GET"])
def db_get_rows(table):
    from config import DB_SCHEMAS
    if table not in DB_SCHEMAS:
        return jsonify({"detail": f"Table '{table}' not found"}), 404
    fc, fv = request.args.get("filter_col"), request.args.get("filter_val")
    filters = {fc: fv} if fc and fv else None
    return jsonify(db_mod.list_rows(get_user(), table, filters))


@app.route("/api/db/tables/<table>/parents")
def db_parents(table):
    return jsonify(db_mod.get_parent_options(get_user(), table))


@app.route("/api/db/tables/<table>/rows", methods=["POST"])
def db_add_row(table):
    from config import DB_SCHEMAS
    if table not in DB_SCHEMAS:
        return jsonify({"detail": f"Table '{table}' not found"}), 404
    b = get_body()
    try:
        return jsonify(db_mod.insert_row(b["user"], table, b["data"]))
    except ValueError as e:
        return jsonify({"detail": str(e)}), 400


@app.route("/api/db/tables/<table>/rows/<pk_val>", methods=["PUT"])
def db_update_row(table, pk_val):
    b = get_body()
    pk_col = db_mod.get_table_pk(table)
    return jsonify(db_mod.update_row(b["user"], table, pk_col, pk_val, b["data"]))


@app.route("/api/db/tables/<table>/rows/<pk_val>", methods=["DELETE"])
def db_delete_row(table, pk_val):
    pk_col = db_mod.get_table_pk(table)
    try:
        ok = db_mod.delete_row(get_user(), table, pk_col, pk_val)
        return jsonify({"deleted": True}) if ok else (jsonify({"detail": "Not found"}), 404)
    except ValueError as e:
        return jsonify({"detail": str(e)}), 400


# ══════════════════════════════════════════════════════════════════════════════
#  NOTEBOOK API
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/notebook/projects")
def nb_projects():
    return jsonify(nb_mod.list_projects(get_user()))


@app.route("/api/notebook/projects/<pid>", methods=["GET"])
def nb_get_project(pid):
    d = nb_mod.get_project(get_user(), pid)
    return jsonify(d) if d else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/restore", methods=["POST"])
def nb_restore_project(pid):
    """Overwrite a project with full data (for undo/redo/version restore)."""
    b = get_body()
    data = b.get("data", {})
    data["id"] = pid
    nb_mod._save_project(b["user"], pid, data)
    return jsonify({"status": "ok"})


@app.route("/api/notebook/projects", methods=["POST"])
def nb_create_project():
    b = get_body()
    return jsonify(nb_mod.create_project(
        b["user"], b["name"],
        b.get("custom_session_columns", []),
        b.get("custom_pipette_columns", []),
        b.get("custom_sweep_columns", []),
    ))


@app.route("/api/notebook/projects/<pid>", methods=["PUT"])
def nb_update_project(pid):
    b = get_body()
    r = nb_mod.update_project_meta(b["user"], pid, b.get("name"), b.get("custom_session_columns"), b.get("custom_pipette_columns"), b.get("custom_sweep_columns"))
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>", methods=["DELETE"])
def nb_delete_project(pid):
    return jsonify({"deleted": True}) if nb_mod.delete_project(get_user(), pid) else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions", methods=["POST"])
def nb_add_session(pid):
    b = get_body()
    r = nb_mod.add_session(b["user"], pid, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>", methods=["PUT"])
def nb_update_session(pid, sid):
    b = get_body()
    r = nb_mod.update_session(b["user"], pid, sid, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>", methods=["DELETE"])
def nb_delete_session(pid, sid):
    return jsonify({"deleted": True}) if nb_mod.delete_session(get_user(), pid, sid) else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>/pipettes", methods=["POST"])
def nb_add_pipette(pid, sid):
    b = get_body()
    r = nb_mod.add_pipette(b["user"], pid, sid, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>/pipettes/<pip>", methods=["PUT"])
def nb_update_pipette(pid, sid, pip):
    b = get_body()
    r = nb_mod.update_pipette(b["user"], pid, sid, pip, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>/pipettes/<pip>", methods=["DELETE"])
def nb_delete_pipette(pid, sid, pip):
    return jsonify({"deleted": True}) if nb_mod.delete_pipette(get_user(), pid, sid, pip) else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>/pipettes/<pip>/sweeps", methods=["POST"])
def nb_add_sweep(pid, sid, pip):
    b = get_body()
    r = nb_mod.add_sweep(b["user"], pid, sid, pip, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>/pipettes/<pip>/sweeps/<sw>", methods=["PUT"])
def nb_update_sweep(pid, sid, pip, sw):
    b = get_body()
    r = nb_mod.update_sweep(b["user"], pid, sid, pip, sw, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/notebook/projects/<pid>/sessions/<sid>/pipettes/<pip>/sweeps/<sw>", methods=["DELETE"])
def nb_delete_sweep(pid, sid, pip, sw):
    return jsonify({"deleted": True}) if nb_mod.delete_sweep(get_user(), pid, sid, pip, sw) else (jsonify({"detail": "Not found"}), 404)


# ══════════════════════════════════════════════════════════════════════════════
#  TIMELINE API
# ══════════════════════════════════════════════════════════════════════════════

@app.route("/api/timeline/timelines")
def tl_list():
    return jsonify(tl_mod.list_timelines(get_user()))


@app.route("/api/timeline/timelines/<tid>", methods=["GET"])
def tl_get(tid):
    d = tl_mod.get_timeline(get_user(), tid)
    return jsonify(d) if d else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/timeline/timelines/<tid>/restore", methods=["POST"])
def tl_restore(tid):
    """Overwrite a timeline with full data (for undo/redo/version restore)."""
    b = get_body()
    data = b.get("data", {})
    data["id"] = tid
    tl_mod._save_timeline(b["user"], tid, data)
    return jsonify({"status": "ok"})


@app.route("/api/timeline/timelines", methods=["POST"])
def tl_create():
    b = get_body()
    return jsonify(tl_mod.create_timeline(b["user"], b["name"]))


@app.route("/api/timeline/timelines/<tid>", methods=["DELETE"])
def tl_delete(tid):
    return jsonify({"deleted": True}) if tl_mod.delete_timeline(get_user(), tid) else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/timeline/timelines/<tid>/tasks", methods=["POST"])
def tl_add_task(tid):
    b = get_body()
    r = tl_mod.add_task(b["user"], tid, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/timeline/timelines/<tid>/tasks/<task_id>", methods=["PUT"])
def tl_update_task(tid, task_id):
    b = get_body()
    r = tl_mod.update_task(b["user"], tid, task_id, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/timeline/timelines/<tid>/tasks/<task_id>", methods=["DELETE"])
def tl_delete_task(tid, task_id):
    return jsonify({"deleted": True}) if tl_mod.delete_task(get_user(), tid, task_id) else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/timeline/timelines/<tid>/tasks/<task_id>/subtasks", methods=["POST"])
def tl_add_subtask(tid, task_id):
    b = get_body()
    r = tl_mod.add_subtask(b["user"], tid, task_id, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/timeline/timelines/<tid>/tasks/<task_id>/subtasks/<sub_id>", methods=["PUT"])
def tl_update_subtask(tid, task_id, sub_id):
    b = get_body()
    r = tl_mod.update_subtask(b["user"], tid, task_id, sub_id, b["data"])
    return jsonify(r) if r else (jsonify({"detail": "Not found"}), 404)


@app.route("/api/timeline/timelines/<tid>/tasks/<task_id>/subtasks/<sub_id>", methods=["DELETE"])
def tl_delete_subtask(tid, task_id, sub_id):
    return jsonify({"deleted": True}) if tl_mod.delete_subtask(get_user(), tid, task_id, sub_id) else (jsonify({"detail": "Not found"}), 404)


# ── Run ──────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    on_startup()
    app.run(host=HOST, port=PORT, debug=True)
