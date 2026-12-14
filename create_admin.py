"""Provision ADUFARMS role accounts (works on SQLite, or on PostgreSQL when DATABASE_URL is set).

Safe by default:
  * passwords come from environment variables, or are generated randomly
    (and shown once) - there are no well-known default passwords;
  * existing accounts are left untouched unless a reset option targets them.

    python create_admin.py            # create any missing accounts
    python create_admin.py --reset    # also reset passwords of existing accounts
    python create_admin.py --reset-admin  # reset only the administrator account

Set ADUFARMS_ADMIN_PASSWORD, ADUFARMS_MANAGER_PASSWORD, ... to choose passwords yourself.
Honours DATABASE_PATH / ADUFARMS_DB_PATH like the main application.
"""
import os
import secrets
import string
import sys
from datetime import datetime
from pathlib import Path

from werkzeug.security import generate_password_hash

import database

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("DATABASE_PATH") or os.environ.get("ADUFARMS_DB_PATH") or BASE_DIR / "adufarms.db")

ACCOUNTS = [
    ("admin", "Business Administrator", "ADMIN", "ADUFARMS_ADMIN_PASSWORD"),
    ("manager", "Operations Manager", "MANAGER", "ADUFARMS_MANAGER_PASSWORD"),
    ("sales", "Sales Officer", "SALES_OFFICER", "ADUFARMS_SALES_PASSWORD"),
    ("inventory", "Inventory Officer", "INVENTORY_OFFICER", "ADUFARMS_INVENTORY_PASSWORD"),
    ("accounts", "Accountant", "ACCOUNTANT", "ADUFARMS_ACCOUNTANT_PASSWORD"),
]


def random_password(length=16):
    alphabet = string.ascii_letters + string.digits + "!@#$%^&*"
    while True:
        candidate = "".join(secrets.choice(alphabet) for _ in range(length))
        if (any(c.islower() for c in candidate) and any(c.isupper() for c in candidate)
                and any(c.isdigit() for c in candidate) and any(c in "!@#$%^&*" for c in candidate)):
            return candidate


def main(reset=False, reset_admin=False):
    if database.is_postgres():
        # A brand-new PostgreSQL database has no tables yet; create them first (safe to repeat).
        os.environ.setdefault("ADUFARMS_SECRET_KEY", "provisioning-only")
        import app as adufarms
        adufarms.init_db()
    conn = database.connect(DB_PATH)
    try:
        accounts = ACCOUNTS
        if reset_admin:
            admins = conn.execute("SELECT id, username FROM users WHERE role='ADMIN'").fetchall()
            if len(admins) > 1:
                raise RuntimeError("Multiple administrator accounts found; refusing an ambiguous reset.")
            if admins:
                admin_id, username = admins[0]["id"], admins[0]["username"]
                env_var = ACCOUNTS[0][3]
                supplied = os.environ.get(env_var, "").strip()
                password = supplied or random_password()
                conn.execute(
                    "UPDATE users SET password_hash=?,active=1,failed_login_attempts=0,locked_until=NULL WHERE id=?",
                    (generate_password_hash(password), admin_id),
                )
                conn.commit()
                shown = "(from " + env_var + ")" if supplied else password
                print(f"{username} [ADMIN]: {shown}")
                print("\nStore any generated passwords now - they are not saved anywhere.")
                return
            if conn.execute("SELECT 1 FROM users WHERE username='admin'").fetchone():
                raise RuntimeError("The username 'admin' is already assigned to a non-administrator account.")
            accounts = ACCOUNTS[:1]
        for username, full_name, role, env_var in accounts:
            exists = conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone()
            if exists and not reset:
                print(f"{username}: already exists - left unchanged")
                continue
            supplied = os.environ.get(env_var, "").strip()
            password = supplied or random_password()
            conn.execute(
                """
                INSERT INTO users (username, full_name, password_hash, role, active, created_at)
                VALUES (?, ?, ?, ?, 1, ?)
                ON CONFLICT(username) DO UPDATE SET
                    full_name = excluded.full_name,
                    password_hash = excluded.password_hash,
                    role = excluded.role,
                    active = 1,
                    failed_login_attempts = 0,
                    locked_until = NULL
                """,
                (username, full_name, generate_password_hash(password), role,
                 datetime.now().isoformat(timespec="seconds")),
            )
            shown = "(from " + env_var + ")" if supplied else password
            print(f"{username} [{role}]: {shown}")
        conn.commit()
    finally:
        conn.close()
    print("\nStore any generated passwords now - they are not saved anywhere.")


if __name__ == "__main__":
    if "--reset" in sys.argv and "--reset-admin" in sys.argv:
        raise SystemExit("Choose either --reset or --reset-admin, not both.")
    main(reset="--reset" in sys.argv, reset_admin="--reset-admin" in sys.argv)
