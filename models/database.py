"""
Database Model
==============
SQLite operations for the relational experiment database.
Tables: animals, sessions, cells, recordings, plasticity_experiments
"""

import sqlite3
from pathlib import Path
from typing import Optional
from config import DB_SCHEMAS, FK_RELATIONSHIPS, user_dir


def _db_path(username: str, base: Path = None) -> Path:
    return user_dir(username, base) / "databases" / "experiments.db"


def get_connection(username: str, base: Path = None) -> sqlite3.Connection:
    """Return a connection with row_factory and FK enforcement."""
    path = _db_path(username, base)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db(username: str, base: Path = None):
    """Create all tables if they don't exist."""
    conn = get_connection(username, base)
    try:
        # Animals
        conn.execute("""
            CREATE TABLE IF NOT EXISTS animals (
                mouse_id    TEXT PRIMARY KEY,
                sex         TEXT,
                line        TEXT,
                gen         TEXT,
                inj_date    TEXT,
                virus       TEXT,
                dilution    TEXT,
                vol         TEXT,
                image_paths TEXT
            )
        """)
        # Migration: add image_paths to existing tables that lack it
        try:
            conn.execute("ALTER TABLE animals ADD COLUMN image_paths TEXT")
        except Exception:
            pass  # Column already exists
        # Sessions
        conn.execute("""
            CREATE TABLE IF NOT EXISTS sessions (
                session_id    TEXT PRIMARY KEY,
                mouse_id      TEXT NOT NULL,
                date          TEXT,
                experimenter  TEXT,
                perfused      INTEGER DEFAULT 0,
                room          INTEGER DEFAULT 0,
                lfp           INTEGER DEFAULT 0,
                per_sweep_vid INTEGER DEFAULT 0,
                daq_locom     INTEGER DEFAULT 0,
                FOREIGN KEY (mouse_id) REFERENCES animals(mouse_id)
            )
        """)
        # Cells
        conn.execute("""
            CREATE TABLE IF NOT EXISTS cells (
                cell_id       TEXT PRIMARY KEY,
                session_id    TEXT NOT NULL,
                pipette       TEXT,
                Rp            REAL,
                depth         REAL,
                layer         TEXT,
                area          TEXT,
                exclude       INTEGER DEFAULT 0,
                reason        TEXT,
                final_dataset INTEGER DEFAULT 0,
                notes         TEXT,
                FOREIGN KEY (session_id) REFERENCES sessions(session_id)
            )
        """)
        # Recordings
        conn.execute("""
            CREATE TABLE IF NOT EXISTS recordings (
                sweep_id   TEXT PRIMARY KEY,
                cell_id    TEXT NOT NULL,
                sweep      TEXT,
                stimulus   TEXT,
                stim_file  TEXT,
                exp_type   TEXT,
                stim_ext   TEXT,
                group_name TEXT,
                FOREIGN KEY (cell_id) REFERENCES cells(cell_id)
            )
        """)
        # Plasticity experiments (standalone legacy table)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS plasticity_experiments (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                cell_id         TEXT,
                layer           TEXT,
                depth           REAL,
                efficacy        REAL,
                stimulus        TEXT,
                path            TEXT,
                pre_sweep       TEXT,
                pre_stim        TEXT,
                pre_ws          TEXT,
                pair_sweep      TEXT,
                pair_stim       TEXT,
                pair_ws         TEXT,
                post_sweep      TEXT,
                post_stim       TEXT,
                post_ws         TEXT,
                pre_Rin_sweep   TEXT,
                pre_Rin_ws      TEXT,
                pre_t_start     REAL,
                pre_interval    REAL,
                pre_pulse_dur   REAL,
                pre_n_pulses    REAL,
                post_Rin_sweep  TEXT,
                post_Rin_ws     TEXT,
                post_t_start    REAL,
                post_interval   REAL,
                post_pulse_dur  REAL,
                post_n_pulses   REAL
            )
        """)
        conn.commit()
    finally:
        conn.close()


# ── CRUD operations ──────────────────────────────────────────────────────────

def list_rows(username: str, table: str, filters: dict = None) -> list[dict]:
    """Return all rows from a table, optionally filtered."""
    conn = get_connection(username)
    try:
        query = f"SELECT * FROM {table}"
        params = []
        if filters:
            clauses = []
            for k, v in filters.items():
                clauses.append(f"{k} = ?")
                params.append(v)
            query += " WHERE " + " AND ".join(clauses)
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_row(username: str, table: str, pk_col: str, pk_val: str) -> Optional[dict]:
    """Fetch a single row by primary key."""
    conn = get_connection(username)
    try:
        row = conn.execute(
            f"SELECT * FROM {table} WHERE {pk_col} = ?", (pk_val,)
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def check_parent_exists(username: str, table: str, data: dict) -> Optional[str]:
    """
    Check foreign key constraints before insert.
    Returns an error message if the parent doesn't exist, else None.
    """
    if table not in FK_RELATIONSHIPS:
        return None
    fk_col, parent_table, parent_pk = FK_RELATIONSHIPS[table]
    fk_val = data.get(fk_col)
    if not fk_val:
        return f"Missing required field: {fk_col}"
    conn = get_connection(username)
    try:
        row = conn.execute(
            f"SELECT 1 FROM {parent_table} WHERE {parent_pk} = ?", (fk_val,)
        ).fetchone()
        if not row:
            return (
                f"Cannot add to '{table}': no matching {parent_pk}='{fk_val}' "
                f"in '{parent_table}'. Add the parent entry first."
            )
        return None
    finally:
        conn.close()


def insert_row(username: str, table: str, data: dict) -> dict:
    """Insert a row. Raises ValueError if FK constraint fails."""
    # Check parent exists
    err = check_parent_exists(username, table, data)
    if err:
        raise ValueError(err)

    conn = get_connection(username)
    try:
        cols = list(data.keys())
        placeholders = ", ".join(["?"] * len(cols))
        col_str = ", ".join(cols)
        conn.execute(
            f"INSERT INTO {table} ({col_str}) VALUES ({placeholders})",
            [data[c] for c in cols],
        )
        conn.commit()
        return data
    except sqlite3.IntegrityError as e:
        raise ValueError(str(e))
    finally:
        conn.close()


def update_row(username: str, table: str, pk_col: str, pk_val: str, data: dict) -> dict:
    """Update a row by primary key."""
    conn = get_connection(username)
    try:
        sets = ", ".join([f"{k} = ?" for k in data.keys()])
        vals = list(data.values()) + [pk_val]
        conn.execute(f"UPDATE {table} SET {sets} WHERE {pk_col} = ?", vals)
        conn.commit()
        return {pk_col: pk_val, **data}
    finally:
        conn.close()


def delete_row(username: str, table: str, pk_col: str, pk_val: str) -> bool:
    """Delete a row. SQLite FK constraints will block if children exist."""
    conn = get_connection(username)
    try:
        cursor = conn.execute(
            f"DELETE FROM {table} WHERE {pk_col} = ?", (pk_val,)
        )
        conn.commit()
        return cursor.rowcount > 0
    except sqlite3.IntegrityError as e:
        raise ValueError(
            f"Cannot delete: this entry has dependent records. "
            f"Remove child entries first. ({e})"
        )
    finally:
        conn.close()


def get_parent_options(username: str, table: str) -> list[str]:
    """
    Return the list of valid parent IDs for a given table.
    E.g., for 'sessions', returns all mouse_id values from animals.
    """
    if table not in FK_RELATIONSHIPS:
        return []
    fk_col, parent_table, parent_pk = FK_RELATIONSHIPS[table]
    conn = get_connection(username)
    try:
        rows = conn.execute(
            f"SELECT {parent_pk} FROM {parent_table} ORDER BY {parent_pk}"
        ).fetchall()
        return [r[0] for r in rows]
    finally:
        conn.close()


def get_table_columns(table: str) -> list[str]:
    """Return column names for a table from schema."""
    if table in DB_SCHEMAS:
        return list(DB_SCHEMAS[table].keys())
    return []


def get_table_pk(table: str) -> str:
    """Return the primary key column name for a table."""
    pk_map = {
        "animals": "mouse_id",
        "sessions": "session_id",
        "cells": "cell_id",
        "recordings": "sweep_id",
        "plasticity_experiments": "id",
    }
    return pk_map.get(table, "id")
