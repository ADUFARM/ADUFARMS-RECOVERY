"""Copy an existing ADUFARMS SQLite database into PostgreSQL, then verify the copy.

    set DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require      (PowerShell: $env:DATABASE_URL="...")
    python tools/migrate_sqlite_to_postgres.py                  # reads ./adufarms.db
    python tools/migrate_sqlite_to_postgres.py --sqlite backups/adufarms_x.db

Safe by design:
  * The SQLite file is opened read-only and is never modified.
  * IDs are preserved, so invoices, payments and balances keep pointing at the right records.
  * If the PostgreSQL database already contains users or transactions the script stops, unless you pass --replace
    (which empties ADUFARMS's tables in that database first).
  * Afterwards it compares row counts and money totals between the two databases and exits non-zero on any difference.
"""
import argparse
import mimetypes
import os
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# Parents before children, because of the foreign keys.
TABLES = ["users", "customers", "purchases", "sales", "payments", "invoices", "audit_log", "reversals",
          "stock_movements", "dashboard_images", "media_files"]
MONEY_CHECKS = [
    ("sales", "total_sale"), ("payments", "amount"), ("purchases", "total_cost"),
    ("purchases", "quantity_received_kg"), ("sales", "quantity_kg"), ("stock_movements", "quantity_kg"),
]


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sqlite", default=str(ROOT / "adufarms.db"), help="path to the SQLite database (default: ./adufarms.db)")
    parser.add_argument("--database-url", default=os.environ.get("DATABASE_URL"), help="PostgreSQL URL (default: $DATABASE_URL)")
    parser.add_argument("--replace", action="store_true", help="empty the ADUFARMS tables in PostgreSQL before copying")
    return parser.parse_args()


def main():
    args = parse_args()
    if not args.database_url:
        sys.exit("Set DATABASE_URL (or pass --database-url) to the PostgreSQL database you want to fill.")
    source_path = Path(args.sqlite)
    if not source_path.exists():
        sys.exit(f"SQLite file not found: {source_path}")

    os.environ["DATABASE_URL"] = args.database_url
    os.environ.setdefault("ADUFARMS_SECRET_KEY", "migration-only")
    import psycopg
    import app as adufarms

    print(f"Source : {source_path}  ({source_path.stat().st_size:,} bytes, opened read-only)")
    source = sqlite3.connect(f"file:{source_path.as_posix()}?mode=ro", uri=True)
    source.row_factory = sqlite3.Row
    source_tables = {r[0] for r in source.execute("SELECT name FROM sqlite_master WHERE type='table'")}

    print("Target : PostgreSQL (creating/upgrading the ADUFARMS schema)")
    adufarms.init_db()

    target = psycopg.connect(args.database_url)
    try:
        existing = {t: target.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in TABLES}
        # init_db() backfills a few rows (e.g. invoices) when it sees sales; an empty target has no users or sales.
        if (existing["users"] or existing["sales"] or existing["customers"] or existing["purchases"]) and not args.replace:
            sys.exit("The PostgreSQL database already contains ADUFARMS data. Nothing was changed.\n"
                     "Use an empty database, or re-run with --replace if you really want to overwrite it.")
        if args.replace:
            print("Emptying existing ADUFARMS tables (--replace)")
            target.execute("TRUNCATE " + ", ".join(reversed(TABLES)) + " RESTART IDENTITY CASCADE")

        for table in TABLES:
            if table not in source_tables:
                continue
            source_cols = [r[1] for r in source.execute(f"PRAGMA table_info({table})")]
            target_cols = {r[0] for r in target.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=%s", (table,))}
            columns = [c for c in source_cols if c in target_cols]
            rows = source.execute(f"SELECT {', '.join(columns)} FROM {table}").fetchall()
            if rows:
                sql = f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join(['%s'] * len(columns))})"
                with target.cursor() as cursor:
                    cursor.executemany(sql, [tuple(row) for row in rows])
            print(f"  copied {len(rows):>5} rows  {table}")

        # Serial counters must continue after the highest copied id, or the next insert would collide.
        for table in TABLES:
            if table in ("dashboard_images", "media_files"):
                continue
            target.execute(f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM {table}")

        # Photos saved on this computer's disk would not exist on Vercel: move them into the database.
        moved = 0
        for user_id, name in target.execute("SELECT id, profile_image FROM users WHERE profile_image IS NOT NULL").fetchall():
            if name.startswith("media:"):
                continue
            path = ROOT / "static" / "images" / "users" / name
            if path.exists():
                kind = mimetypes.guess_type(path.name)[0] or "image/jpeg"
                target.execute("INSERT INTO media_files(name,content_type,data,created_at) VALUES(%s,%s,%s,%s) ON CONFLICT(name) DO NOTHING",
                               (name, kind, path.read_bytes(), adufarms.now()))
                target.execute("UPDATE users SET profile_image=%s WHERE id=%s", (f"media:{name}", user_id))
                moved += 1
            else:
                target.execute("UPDATE users SET profile_image=NULL WHERE id=%s", (user_id,))     # file is gone; show the default avatar
        for slot, name in target.execute("SELECT slot, filename FROM dashboard_images").fetchall():
            if name.startswith("images/dashboard/custom/"):
                path = ROOT / "static" / name
                if path.exists():
                    media_name = path.name
                    kind = mimetypes.guess_type(path.name)[0] or "image/jpeg"
                    target.execute("INSERT INTO media_files(name,content_type,data,created_at) VALUES(%s,%s,%s,%s) ON CONFLICT(name) DO NOTHING",
                                   (media_name, kind, path.read_bytes(), adufarms.now()))
                    target.execute("UPDATE dashboard_images SET filename=%s WHERE slot=%s", (f"media:{media_name}", slot))
                    moved += 1
                else:
                    target.execute("DELETE FROM dashboard_images WHERE slot=%s", (slot,))
        if moved:
            print(f"  moved {moved} image file(s) into the database")
        target.commit()

        # ---- verification --------------------------------------------------------------------------------------
        print("\nVerification (SQLite -> PostgreSQL)")
        problems = 0
        for table in TABLES:
            if table not in source_tables or table == "media_files":
                continue
            a = source.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            b = target.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            ok = a == b
            problems += not ok
            print(f"  {'OK ' if ok else 'BAD'} {table:<17} {a:>6} -> {b:>6}")
        for table, column in MONEY_CHECKS:
            if table not in source_tables:
                continue
            a = round(float(source.execute(f"SELECT COALESCE(SUM({column}),0) FROM {table}").fetchone()[0]), 4)
            b = round(float(target.execute(f"SELECT COALESCE(SUM({column}),0) FROM {table}").fetchone()[0]), 4)
            ok = abs(a - b) < 0.005
            problems += not ok
            print(f"  {'OK ' if ok else 'BAD'} SUM({table}.{column})".ljust(42) + f"{a:>16,.2f} -> {b:>16,.2f}")
        # Every customer's balance must agree, not just the grand total.
        balance_sql = """SELECT c.id, ROUND(CAST(COALESCE((SELECT SUM(s.total_sale) FROM sales s WHERE s.customer_id=c.id AND s.deleted=0),0)
                         - COALESCE((SELECT SUM(p.amount) FROM payments p JOIN sales s ON s.transaction_id=p.transaction_id
                                     WHERE s.customer_id=c.id AND p.deleted=0),0) AS NUMERIC), 2) FROM customers c ORDER BY c.id"""
        left = {r[0]: float(r[1]) for r in source.execute(balance_sql.replace("CAST(", "(").replace(" AS NUMERIC)", ")"))}
        right = {r[0]: float(r[1]) for r in target.execute(balance_sql).fetchall()}
        ok = left == right
        problems += not ok
        print(f"  {'OK ' if ok else 'BAD'} per-customer outstanding balances ({len(right)} customers)")
        orphans = target.execute("SELECT COUNT(*) FROM payments p LEFT JOIN sales s ON s.transaction_id=p.transaction_id WHERE s.id IS NULL").fetchone()[0]
        problems += bool(orphans)
        print(f"  {'OK ' if not orphans else 'BAD'} payments without a matching sale: {orphans}")
    finally:
        target.close()
        source.close()

    if problems:
        sys.exit(f"\n{problems} check(s) FAILED. The SQLite file is untouched; fix the cause and run again (use --replace).")
    print("\nMigration complete and verified. Your SQLite file was not modified.")


if __name__ == "__main__":
    main()
