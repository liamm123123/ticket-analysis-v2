#!/usr/bin/env python3
"""
Migrate data from SQLite → PostgreSQL.
Preserves all row IDs and resets SERIAL sequences after import.

Usage:
  pip3 install psycopg2-binary
  python3 migrate_sqlite_to_pg.py \
    --sqlite-path ./data/ticket_analysis.db \
    --pg-dsn "postgresql://ticket_user:ticket2026@localhost/ticket_analysis"
"""

import argparse
import sqlite3
import sys

try:
    import psycopg2
    import psycopg2.extras
except ImportError:
    print("ERROR: psycopg2 not found. Run: pip3 install psycopg2-binary")
    sys.exit(1)


# Tables in dependency order. Each entry: (table_name, serial_pk_col or None)
TABLES = [
    ("users",                        "id"),
    ("classification_rules",         "id"),
    ("ticket_classifications",       None),
    ("ticket_classifications_non_sa",None),
    ("ticket_classifications_v2",    None),
    ("ticket_classifications_non_sa_v2", None),
    ("app_state",                    None),
    ("pending_new",                  "id"),
    ("project_skill_delta",          None),
    ("test_analysis_results",        "id"),
    ("test_analysis_report",         "id"),
    ("project_skills",               "id"),
    ("auto_update_log",              "id"),
    ("voc_explore_tags",             None),
    ("voc_classifications",          None),
    ("voc_trees",                    "id"),
    ("voc_troubleshoot_cache",       None),
    ("weekly_reports",               "id"),
    ("weekly_report_items",          "id"),
    ("weekly_report_summaries",      "id"),
    ("audit_logs",                   "id"),
]


def clean_row(row):
    """Strip NUL bytes that PostgreSQL rejects in TEXT columns."""
    return tuple(
        v.replace('\x00', '') if isinstance(v, str) else v
        for v in row
    )


def migrate_table(sqlite_cur, pg_cur, table, serial_pk):
    # Check if table exists in SQLite
    sqlite_cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,))
    if not sqlite_cur.fetchone():
        print(f"  [skip] {table} — not found in SQLite")
        return 0

    sqlite_cur.execute(f"SELECT * FROM \"{table}\"")
    rows = sqlite_cur.fetchall()
    if not rows:
        print(f"  [empty] {table}")
        return 0

    cols = [d[0].lower() for d in sqlite_cur.description]
    placeholders = ", ".join(["%s"] * len(cols))
    quoted_cols  = ", ".join([f'"{c}"' for c in cols])

    # ON CONFLICT DO NOTHING so re-runs are safe
    sql = (f'INSERT INTO "{table}" ({quoted_cols}) VALUES ({placeholders})'
           f' ON CONFLICT DO NOTHING')

    pg_cur.executemany(sql, [clean_row(r) for r in rows])

    # Reset SERIAL sequence to max(id) so future inserts don't collide
    if serial_pk:
        pg_cur.execute(
            f"SELECT setval(pg_get_serial_sequence('{table}', '{serial_pk}'), "
            f"COALESCE((SELECT MAX(\"{serial_pk}\") FROM \"{table}\"), 1))"
        )

    print(f"  [ok] {table}: {len(rows)} rows")
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description="Migrate SQLite → PostgreSQL")
    parser.add_argument("--sqlite-path", required=True)
    parser.add_argument("--pg-dsn",      required=True)
    args = parser.parse_args()

    print(f"Source SQLite : {args.sqlite_path}")
    print(f"Target PG DSN : {args.pg_dsn}")
    print()

    sqlite_conn = sqlite3.connect(args.sqlite_path)
    sqlite_conn.row_factory = sqlite3.Row
    sqlite_cur  = sqlite_conn.cursor()

    pg_conn = psycopg2.connect(args.pg_dsn)
    pg_conn.autocommit = False
    pg_cur  = pg_conn.cursor()

    total = 0
    try:
        for table, serial_pk in TABLES:
            total += migrate_table(sqlite_cur, pg_cur, table, serial_pk)
        pg_conn.commit()
        print(f"\nDone — {total} rows migrated successfully.")
    except Exception as e:
        pg_conn.rollback()
        print(f"\nERROR: {e}")
        print("All changes rolled back.")
        sys.exit(1)
    finally:
        sqlite_conn.close()
        pg_conn.close()


if __name__ == "__main__":
    main()
