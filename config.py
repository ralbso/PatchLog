"""
ELN Configuration
=================
All configurable paths, users, and settings live here.
Edit this file to customize your deployment.
"""

import os
from pathlib import Path

# ---------------------------------------------------------------------------
# Base directories
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent

# Primary save location (local machine)
LOCAL_DATA_DIR = BASE_DIR / "data"

# Secondary save location (network drive / server) — set to None to disable
# Examples:
#   Path("//foodissues.mit.edu/rmojica/eln_data")
#   Path("/mnt/server/eln_data")
#   None
SERVER_DATA_DIR = None  # <-- Configure your server path here

# ---------------------------------------------------------------------------
# Backup settings
# ---------------------------------------------------------------------------
MAX_BACKUPS = 3  # Rolling backup count (per user)

# ---------------------------------------------------------------------------
# Registered users (shown in the dropdown at launch)
# Add or remove names as needed.
# ---------------------------------------------------------------------------
USERS = ["RM", "WL", "CY"]

# ---------------------------------------------------------------------------
# Server settings
# ---------------------------------------------------------------------------
HOST = "0.0.0.0"
PORT = 8000

# ---------------------------------------------------------------------------
# Notebook defaults — columns that MUST exist in every project
# ---------------------------------------------------------------------------
REQUIRED_SESSION_COLUMNS = ["date", "animal_id", "sex", "day"]
REQUIRED_PIPETTE_COLUMNS = ["pipette", "rp", "depth", "ri", "bridge", "vm"]
REQUIRED_SWEEP_COLUMNS   = ["sweep", "test", "sweep_notes"]

# Display-friendly labels for required columns
COLUMN_LABELS = {
    "date": "Date",
    "animal_id": "Animal ID",
    "sex": "Sex",
    "day": "Day",
    "overall_notes": "Overall Notes",
    "pipette": "Pipette",
    "rp": "Rp",
    "depth": "Depth",
    "ri": "Ri",
    "bridge": "Bridge",
    "vm": "Vm",
    "sweep": "Sweep",
    "test": "Test",
    "sweep_notes": "Sweep Notes",
}

# ---------------------------------------------------------------------------
# Database table schemas (column_name: type)
# Used for SQLite creation and validation
# ---------------------------------------------------------------------------
DB_SCHEMAS = {
    "animals": {
        "mouse_id":    "TEXT PRIMARY KEY",
        "sex":         "TEXT",
        "line":        "TEXT",
        "gen":         "TEXT",
        "inj_date":    "TEXT",
        "virus":       "TEXT",
        "dilution":    "TEXT",
        "vol":         "TEXT",
        "image_paths": "TEXT",
    },
    "sessions": {
        "session_id":    "TEXT PRIMARY KEY",
        "mouse_id":      "TEXT NOT NULL",
        "date":          "TEXT",
        "experimenter":  "TEXT",
        "perfused":      "INTEGER DEFAULT 0",
        "room":          "INTEGER DEFAULT 0",
        "lfp":           "INTEGER DEFAULT 0",
        "per_sweep_vid": "INTEGER DEFAULT 0",
        "daq_locom":     "INTEGER DEFAULT 0",
    },
    "cells": {
        "cell_id":       "TEXT PRIMARY KEY",
        "session_id":    "TEXT NOT NULL",
        "pipette":       "TEXT",
        "Rp":            "REAL",
        "depth":         "REAL",
        "layer":         "TEXT",
        "area":          "TEXT",
        "exclude":       "INTEGER DEFAULT 0",
        "reason":        "TEXT",
        "final_dataset": "INTEGER DEFAULT 0",
        "notes":         "TEXT",
    },
    "recordings": {
        "sweep_id":   "TEXT PRIMARY KEY",
        "cell_id":    "TEXT NOT NULL",
        "sweep":      "TEXT",
        "stimulus":   "TEXT",
        "stim_file":  "TEXT",
        "exp_type":   "TEXT",
        "stim_ext":   "TEXT",
        "group_name": "TEXT",
    },
    "plasticity_experiments": {
        "id":              "INTEGER PRIMARY KEY AUTOINCREMENT",
        "cell_id":         "TEXT",
        "layer":           "TEXT",
        "depth":           "REAL",
        "efficacy":        "REAL",
        "stimulus":        "TEXT",
        "path":            "TEXT",
        "pre_sweep":       "TEXT",
        "pre_stim":        "TEXT",
        "pre_ws":          "TEXT",
        "pair_sweep":      "TEXT",
        "pair_stim":       "TEXT",
        "pair_ws":         "TEXT",
        "post_sweep":      "TEXT",
        "post_stim":       "TEXT",
        "post_ws":         "TEXT",
        "pre_Rin_sweep":   "TEXT",
        "pre_Rin_ws":      "TEXT",
        "pre_t_start":     "REAL",
        "pre_interval":    "REAL",
        "pre_pulse_dur":   "REAL",
        "pre_n_pulses":    "REAL",
        "post_Rin_sweep":  "TEXT",
        "post_Rin_ws":     "TEXT",
        "post_t_start":    "REAL",
        "post_interval":   "REAL",
        "post_pulse_dur":  "REAL",
        "post_n_pulses":   "REAL",
    },
}

# Foreign key relationships: child_table -> (fk_column, parent_table, parent_pk)
FK_RELATIONSHIPS = {
    "sessions":   ("mouse_id",   "animals",   "mouse_id"),
    "cells":      ("session_id", "sessions",  "session_id"),
    "recordings": ("cell_id",    "cells",     "cell_id"),
}

# Hierarchy order for the database editor
DB_HIERARCHY = ["animals", "sessions", "cells", "recordings", "plasticity_experiments"]


# ---------------------------------------------------------------------------
# Dropdown options for database fields
# Users can add new values at runtime; these are the initial options.
# ---------------------------------------------------------------------------
DROPDOWN_OPTIONS = {
    "animals.sex":       ["M", "F"],
    "animals.line":      ["WT", "NDNF", "RBP4"],
    "animals.gen":       ["Hom", "Het"],
    "animals.virus":     ["ChRmine-oScarlet", "ArchT-tdTomato"],
    "animals.dilution":  ["Undiluted", "1:5", "1:10", "1:20", "1:50"],
    "sessions.experimenter": ["CY", "RM"],
    "cells.layer":       ["L2/3", "L4", "L5", "L6"],
    "cells.area":        ["V1", "RSC"],
    "recordings.stim_ext":   [".csv", ".mat"],
    "recordings.group_name": ["exp", "ctrl"],
}

# Fields that should use a date picker (stored as YYYYMMDD)
DATE_FIELDS = {
    "animals.inj_date",
    "sessions.date",
}

# Fields that are auto-generated (not shown in add forms)
AUTO_ID_FIELDS = {
    "sessions.session_id",   # = mouse_id + "-" + date
    "cells.cell_id",         # = session_id + "p" + pipette
    "recordings.sweep_id",   # = cell_id + "_" + zero-padded sweep
}

# ---------------------------------------------------------------------------
# Gantt color palette (curated, 16 colors)
# ---------------------------------------------------------------------------
GANTT_COLORS = [
    "#00d4aa",  # teal (default accent)
    "#4ea8de",  # sky blue
    "#f0a856",  # amber
    "#e05577",  # rose
    "#a78bfa",  # purple
    "#f472b6",  # pink
    "#34d399",  # emerald
    "#fbbf24",  # yellow
    "#60a5fa",  # blue
    "#fb923c",  # orange
    "#c084fc",  # violet
    "#22d3ee",  # cyan
    "#f87171",  # red
    "#a3e635",  # lime
    "#e879f9",  # magenta
    "#94a3b8",  # slate
]


def user_dir(username: str, base: Path = None) -> Path:
    """Return the data directory for a given user."""
    if base is None:
        base = LOCAL_DATA_DIR
    return base / "users" / username


def ensure_user_dirs(username: str):
    """Create all required subdirectories for a user."""
    for base in [LOCAL_DATA_DIR, SERVER_DATA_DIR]:
        if base is None:
            continue
        d = user_dir(username, base)
        (d / "databases").mkdir(parents=True, exist_ok=True)
        (d / "notebooks").mkdir(parents=True, exist_ok=True)
        (d / "timelines").mkdir(parents=True, exist_ok=True)
        (d / "backups").mkdir(parents=True, exist_ok=True)
