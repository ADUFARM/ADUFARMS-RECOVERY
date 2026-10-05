"""Production-style smoke test: the whole ADUFARMS workflow against a throwaway PostgreSQL, behaving like Vercel.

    python tools/smoke_test_production.py

What makes it "production-like":
  * VERCEL=1 and a PostgreSQL DATABASE_URL (a temporary local server, deleted afterwards), no SQLite file involved.
  * The database starts completely empty; the app must create its own schema on the first request.
  * Creating any folder inside the project fails exactly as on Vercel's read-only filesystem, and afterwards it checks that
    the app wrote nothing into its own folders.
It exits non-zero on the first failed step.
"""
import hashlib
import os
import re
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def snapshot():
    """Fingerprint every file the app could have written to."""
    state = {}
    for folder in ("static", "exports", "backups", "templates"):
        for path in (ROOT / folder).rglob("*"):
            if path.is_file() and "__pycache__" not in path.parts:
                state[str(path)] = (path.stat().st_size, path.stat().st_mtime_ns)
    return state


def main():
    import pgserver

    with tempfile.TemporaryDirectory(prefix="adufarms-smoke-") as data_dir:
        server = pgserver.get_server(Path(data_dir), cleanup_mode="stop")
        os.environ.update(DATABASE_URL=server.get_uri(), VERCEL="1", VERCEL_ENV="production", SECRET_KEY="smoke-test-secret-key-0123456789")
        for name in ("ADUFARMS_SECRET_KEY", "POSTGRES_URL", "DATABASE_PATH", "ADUFARMS_DB_PATH"):
            os.environ.pop(name, None)
        try:
            run()
        finally:
            server.cleanup()


def simulate_read_only_filesystem():
    """Vercel's /var/task is read-only. Make any attempt to create a folder inside the project fail the way it would there."""
    import errno
    import pathlib

    real_mkdir = pathlib.Path.mkdir

    def read_only_mkdir(self, *args, **kwargs):
        if ROOT == self or ROOT in self.parents:
            raise OSError(errno.EROFS, "Read-only file system", str(self))
        return real_mkdir(self, *args, **kwargs)

    pathlib.Path.mkdir = read_only_mkdir


def run():
    simulate_read_only_filesystem()          # must be active BEFORE the app (and every module it imports) loads
    before = snapshot()
    import psycopg
    from werkzeug.security import generate_password_hash

    import app as adufarms
    import database

    steps = []

    def check(label, condition, detail=""):
        steps.append((label, bool(condition)))
        print(f"  {'PASS' if condition else 'FAIL'}  {label}{(' - ' + str(detail)) if detail and not condition else ''}")
        if not condition:
            sys.exit(f"Smoke test failed at: {label}")

    print("Environment: PostgreSQL =", database.is_postgres(), "| Vercel mode =", adufarms.ON_VERCEL, "| media in database =", adufarms.MEDIA_IN_DB)
    check("running on PostgreSQL, not SQLite", database.is_postgres() and adufarms.USE_POSTGRES)

    # An empty database: the app has not been initialised by us, the first request must do it.
    with psycopg.connect(os.environ["DATABASE_URL"]) as raw:
        tables = raw.execute("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public'").fetchone()[0]
    check("database starts empty (no tables)", tables == 0, tables)

    client = adufarms.app.test_client()
    response = client.get("/login")
    check("first request creates the schema and shows the login page", response.status_code == 200, response.status_code)
    with psycopg.connect(os.environ["DATABASE_URL"]) as raw:
        tables = raw.execute("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public'").fetchone()[0]
    check("schema exists after the first request", tables >= 10, tables)
    check("unauthenticated visitors are sent to the login page", client.get("/dashboard").status_code == 302)

    # Real login through the form (with its CSRF token), as an administrator.
    conn = adufarms.db()
    conn.execute("INSERT INTO users(username,full_name,password_hash,role,active,created_at) VALUES(?,?,?,?,1,?)",
                 ("admin", "Smoke Admin", generate_password_hash("Sm0ke-Test-Passw0rd!"), "ADMIN", adufarms.now()))
    conn.commit()
    conn.close()
    page = client.get("/login").get_data(as_text=True)
    token = re.search(r'name="csrf_token" value="([^"]+)"', page).group(1)
    response = client.post("/login", data={"username": "admin", "password": "Sm0ke-Test-Passw0rd!", "csrf_token": token}, follow_redirects=False)
    check("login works", response.status_code == 302 and "/login" not in response.headers["Location"], (response.status_code, response.headers.get("Location")))

    def csrf():
        with client.session_transaction() as s:
            return s.get("csrf_token", "")

    def post(path, **data):
        client.get("/dashboard")                         # makes sure a CSRF token exists in the session
        data["csrf_token"] = csrf()
        return client.post(path, data=data, follow_redirects=True)

    for path in ("/dashboard", "/customers", "/sales", "/payments", "/purchases", "/stock", "/invoices", "/reports", "/analytics", "/notifications", "/assistant", "/profile", "/admin/backup"):
        r = client.get(path)
        check(f"page {path} loads", r.status_code == 200, r.status_code)
    check("static CSS is reachable", client.get("/static/css/premium.css").status_code == 200)
    check("logo file is reachable", client.get("/static/images/branding/adufarms-logo.jpg").status_code == 200)

    today = date.today().isoformat()
    old_day = (date.today() - timedelta(days=45)).isoformat()

    # CUSTOMER -> (stock) -> SALE -> INVOICE -> PAYMENT -> BALANCE -> REPORT
    post("/customers", name="Deployment Test Customer", phone="0244123456", customer_type="RETAIL", opening_balance="0")
    conn = adufarms.db()
    customer = conn.execute("SELECT id FROM customers WHERE name=?", ("Deployment Test Customer",)).fetchone()
    conn.close()
    check("customer created", customer is not None)

    post("/purchases", purchase_date=today, local_agent="Test Supplier", quantity_kg="1000", price_per_kg="5", transport_cost="0",
         other_expenses="0", quantity_received_kg="1000")
    post("/sales", sale_date=old_day, customer_id=str(customer["id"]), customer_name="Deployment Test Customer", customer_phone="0244123456",
         quantity_kg="100", selling_price_kg="10")
    conn = adufarms.db()
    sale = conn.execute("SELECT sales_id, transaction_id, total_sale, invoice_number FROM sales").fetchone()
    conn.close()
    check("sale recorded with invoice number", sale is not None and sale["invoice_number"], dict(sale) if sale else None)
    check("sale total is quantity x price", float(sale["total_sale"]) == 1000.0, sale["total_sale"])

    invoice = client.get(f"/invoice/{sale['transaction_id']}")
    check("invoice page shows the sale and business name", invoice.status_code == 200 and sale["sales_id"] in invoice.get_data(as_text=True)
          and "ADUFARMS" in invoice.get_data(as_text=True))
    pdf = client.get(f"/invoice/{sale['transaction_id']}/pdf")
    check("invoice PDF is generated", pdf.status_code == 200 and pdf.data[:5] == b"%PDF-" and len(pdf.data) > 2000, (pdf.status_code, len(pdf.data)))

    post("/payments", customer_id=str(customer["id"]), sales_id=sale["sales_id"], payment_date=today, amount="400", payment_method="CASH", payment_reference="REF-1")
    post("/payments", customer_id=str(customer["id"]), sales_id=sale["sales_id"], payment_date=today, amount="100", payment_method="MOMO", payment_reference="REF-2")
    over = post("/payments", customer_id=str(customer["id"]), sales_id=sale["sales_id"], payment_date=today, amount="900", payment_method="CASH", payment_reference="REF-3")
    over_text = over.get_data(as_text=True)
    flashes = [re.sub(r"<[^>]+>", "", m).strip() for m in re.findall(r'<div class="alert[^>]*>(.*?)</div>', over_text, re.S)]
    check("overpayment is refused", "exceeds outstanding balance" in over_text, flashes)
    dup = post("/payments", customer_id=str(customer["id"]), sales_id=sale["sales_id"], payment_date=today, amount="10", payment_method="CASH", payment_reference="REF-1")
    check("duplicate payment reference is refused", "already exists" in dup.get_data(as_text=True))
    conn = adufarms.db()
    paid = float(conn.execute("SELECT COALESCE(SUM(amount),0) FROM payments WHERE deleted=0").fetchone()[0])
    count = conn.execute("SELECT COUNT(*) FROM payments WHERE deleted=0").fetchone()[0]
    conn.close()
    check("two partial payments recorded, bad ones rejected", paid == 500.0 and count == 2, (paid, count))

    import credit_service
    conn = adufarms.db()
    balances = credit_service.customer_balances(conn, date.today())
    conn.close()
    row = [b for b in balances if b["name"] == "Deployment Test Customer"][0]
    check("balance = sale total - payments (1000 - 500)", row["outstanding"] == 500.0 and row["paid"] == 500.0, row)
    check("45-day-old credit sale is overdue", row["overdue"] == 500.0 and row["days_overdue"] == 15, row)

    reports = client.get("/reports").get_data(as_text=True)
    check("reports show balance, overdue status and reminder", all(t in reports for t in ("Deployment Test Customer", "Overdue 15d", "wa.me/233244123456")))
    check("credit CSV export works", "Overdue" in client.get("/reports?format=csv&type=credit").get_data(as_text=True))

    post("/payments", customer_id=str(customer["id"]), sales_id=sale["sales_id"], payment_date=today, amount="500", payment_method="CASH", payment_reference="REF-4")
    conn = adufarms.db()
    balances = credit_service.customer_balances(conn, date.today())
    conn.close()
    row = [b for b in balances if b["name"] == "Deployment Test Customer"][0]
    check("final payment clears the balance", row["outstanding"] == 0.0 and row["overdue"] == 0.0, row)

    # Photos are stored in the database, so they survive deployments.
    from io import BytesIO
    from PIL import Image
    buffer = BytesIO()
    Image.new("RGB", (40, 40), (20, 120, 60)).save(buffer, "PNG")
    buffer.seek(0)
    client.get("/profile")
    r = client.post("/profile", data={"action": "image", "csrf_token": csrf(), "profile_image": (buffer, "me.png", "image/png")},
                    content_type="multipart/form-data", follow_redirects=True)
    conn = adufarms.db()
    stored = conn.execute("SELECT profile_image FROM users WHERE username='admin'").fetchone()[0]
    media_rows = conn.execute("SELECT COUNT(*) FROM media_files").fetchone()[0]
    conn.close()
    check("profile photo saved in the database", str(stored).startswith("media:") and media_rows == 1, (stored, media_rows))
    served = client.get("/media/" + stored[len("media:"):])
    check("photo is served back from the database", served.status_code == 200 and served.mimetype == "image/png" and served.data[:4] == b"\x89PNG")
    check("photo requires login", adufarms.app.test_client().get("/media/" + stored[len("media:"):]).status_code == 302)

    # Data must persist: open a brand-new connection and a brand-new client.
    fresh = adufarms.app.test_client()
    with fresh.session_transaction() as s:
        s.update(user_id=1, username="admin", full_name="Smoke Admin", role="ADMIN")
    check("data persists for a new client/connection", "Deployment Test Customer" in fresh.get("/customers").get_data(as_text=True))

    # Errors are clean pages, never stack traces.
    missing = client.get("/no-such-page")
    check("404 is a clean page", missing.status_code == 404 and "Traceback" not in missing.get_data(as_text=True))
    check("security headers present", client.get("/login").headers.get("X-Content-Type-Options") == "nosniff")
    cookie = client.get("/login").headers.get("Set-Cookie", "")
    check("session cookie is Secure + HttpOnly", "Secure" in cookie and "HttpOnly" in cookie or not cookie, cookie)
    out = client.get("/logout", follow_redirects=False)
    check("logout works and protects pages again", out.status_code in (302, 200) and client.get("/dashboard").status_code == 302)

    after = snapshot()
    changed = [p for p in after if before.get(p) != after[p]]
    check("app wrote nothing to its own folders (read-only safe)", not changed, changed[:3])
    print(f"\nAll {len(steps)} checks passed.")


if __name__ == "__main__":
    main()
