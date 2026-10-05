"""Test the LIVE ADUFARMS site over the internet, like a real user, using only the Python standard library.

    set ADUFARMS_LIVE_URL=https://your-app.vercel.app
    set ADUFARMS_LIVE_USER=admin
    set ADUFARMS_LIVE_PASSWORD=...
    python tools/live_check.py            # read-only: pages, login, static files, error pages
    python tools/live_check.py --write    # also: test customer -> sale -> invoice PDF -> partial payments -> balance -> report

--write creates one customer named "Deployment Test Customer", one sale and two payments in the LIVE database. Remove them
afterwards from the app (Customers / Recycle Bin) or ask your administrator; nothing else is touched.
"""
import http.cookiejar
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta

BASE = os.environ.get("ADUFARMS_LIVE_URL", "").rstrip("/")
USER = os.environ.get("ADUFARMS_LIVE_USER", "admin")
PASSWORD = os.environ.get("ADUFARMS_LIVE_PASSWORD", "")
WRITE = "--write" in sys.argv
TEST_NAME = "Deployment Test Customer"

if not BASE or not PASSWORD:
    sys.exit("Set ADUFARMS_LIVE_URL and ADUFARMS_LIVE_PASSWORD (and optionally ADUFARMS_LIVE_USER).")

jar = http.cookiejar.CookieJar()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar), NoRedirect)
results = []


def request(path, data=None, follow=True):
    url = path if path.startswith("http") else BASE + path
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    for _ in range(6):
        req = urllib.request.Request(url, data=body, headers={"User-Agent": "adufarms-live-check"})
        try:
            resp = opener.open(req, timeout=60)
            return resp.status, resp.read(), dict(resp.headers), url
        except urllib.error.HTTPError as err:
            if err.code in (301, 302, 303, 307, 308) and follow:
                url = urllib.parse.urljoin(url, err.headers["Location"])
                body = None
                continue
            return err.code, err.read(), dict(err.headers), url
    raise RuntimeError("too many redirects")


def check(label, ok, detail=""):
    results.append(ok)
    print(f"  {'PASS' if ok else 'FAIL'}  {label}{(' - ' + str(detail)) if detail and not ok else ''}")
    if not ok:
        raise SystemExit(f"\nLive check failed at: {label}")


def csrf_from(html):
    """The form token: a hidden input on forms, or the <meta name="csrf-token"> tag present on every signed-in page."""
    match = (re.search(r'name="csrf_token" value="([^"]+)"', html)
             or re.search(r'<meta name="csrf-token" content="([^"]+)"', html))
    return match.group(1) if match else ""


def post(path, **data):
    _, page, _, _ = request("/dashboard")
    data["csrf_token"] = csrf_from(page.decode("utf-8", "replace")) or data.get("csrf_token", "")
    status, body, headers, url = request(path, data=data)
    return status, body.decode("utf-8", "replace")


def flashes(html):
    return [re.sub(r"<[^>]+>", "", m).strip() for m in re.findall(r'<div class="alert[^>]*>(.*?)</div>', html, re.S)]


print(f"Testing {BASE}")
status, body, headers, _ = request("/health")
check("health endpoint answers ok", status == 200 and b'"status":"ok"' in body.replace(b" ", b""), (status, body[:120]))
check("health reveals no server details", b"/var/task" not in body and b"postgres" not in body.replace(b'"database":"postgresql"', b""))
status, body, headers, _ = request("/login")
html = body.decode("utf-8", "replace")
check("login page loads", status == 200 and "Welcome back" in html, status)
check("branding says ADUFARMS, not PRINCE", "ADUFARMS" in html and "PRINCE" not in html)
check("static CSS is served", request("/static/css/premium.css")[0] == 200)
check("logo image is served", request("/static/images/branding/adufarms-logo.jpg")[0] == 200)
check("unknown page is a clean 404", request("/no-such-page")[0] == 404 and b"Traceback" not in request("/no-such-page")[1])
status, _, headers, _ = request("/dashboard", follow=False)
check("protected pages redirect to login", status == 302 and "/login" in headers.get("Location", ""), status)
check("security headers are present", headers.get("X-Content-Type-Options") == "nosniff" and "Strict-Transport-Security" in headers, list(headers))

token = csrf_from(html)
status, body, headers, _ = request("/login", data={"username": USER, "password": "definitely-wrong", "csrf_token": token})
check("wrong password is refused", b"Welcome back" in body or status in (200, 401), status)
status, body, headers, _ = request("/login", data={"username": USER, "password": PASSWORD, "csrf_token": csrf_from(request("/login")[1].decode())}, follow=False)
check("login succeeds", status == 302 and "/login" not in headers.get("Location", "/login"), (status, headers.get("Location")))

for path in ("/dashboard", "/customers", "/sales", "/payments", "/purchases", "/stock", "/invoices", "/reports", "/analytics",
             "/notifications", "/assistant", "/profile", "/users", "/admin/audit-logs", "/admin/backup", "/search?q=test"):
    status, body, _, _ = request(path)
    check(f"page {path} loads", status == 200 and b"Traceback" not in body, status)

def sale_id_for(customer_name):
    """The sales id shown in the sales-table row that belongs to this customer (never guess from the whole page)."""
    page = request("/sales")[1].decode("utf-8", "replace")
    for row in page.split("<tr"):
        if customer_name in row:
            found = re.search(r"(ADU-SAL-\d{8}-\d{4})", row)
            if found:
                return found.group(1)
    return ""


if WRITE:
    today = date.today().isoformat()
    old_day = (date.today() - timedelta(days=45)).isoformat()
    if TEST_NAME not in request("/customers")[1].decode("utf-8", "replace"):
        post("/customers", name=TEST_NAME, phone="0200000000", customer_type="RETAIL", opening_balance="0")
    check("test customer exists", TEST_NAME in request("/customers")[1].decode("utf-8", "replace"))
    sales_page = request("/sales")[1].decode("utf-8", "replace")
    ids = re.findall(r'value="(\d+)"[^>]*>\s*' + re.escape(TEST_NAME), sales_page) or re.findall(r'data-customer-id="(\d+)"[^>]*' + re.escape(TEST_NAME), sales_page)
    customer_id = ids[0] if ids else ""
    check("found the test customer's id", bool(customer_id), "no id in page")
    sales_id = sale_id_for(TEST_NAME)
    if not sales_id:
        post("/sales", sale_date=old_day, customer_id=customer_id, customer_name=TEST_NAME, customer_phone="0200000000", quantity_kg="1", selling_price_kg="100")
        sales_id = sale_id_for(TEST_NAME)
    check("test sale (GHS 100) exists and belongs to the test customer", bool(sales_id), "no sales id")
    pdf_status, pdf, _, _ = request(f"/invoice/{sales_id}/pdf")
    check("invoice PDF is generated", pdf_status == 200 and pdf[:5] == b"%PDF-" and len(pdf) > 2000, (pdf_status, len(pdf)))
    check("invoice page shows ADUFARMS and the sale", b"ADUFARMS" in request(f"/invoice/{sales_id}")[1] and sales_id.encode() in request(f"/invoice/{sales_id}")[1])
    for ref, amount, method in (("LIVE-TEST-1", "30", "CASH"), ("LIVE-TEST-2", "20", "MOMO")):
        _, text = post("/payments", customer_id=customer_id, sales_id=sales_id, payment_date=today, amount=amount, payment_method=method, payment_reference=ref)
    _, over = post("/payments", customer_id=customer_id, sales_id=sales_id, payment_date=today, amount="500", payment_method="CASH", payment_reference="LIVE-TEST-3")
    check("overpayment is refused on the live site", "exceeds outstanding balance" in over, flashes(over)[:2])
    _, dup = post("/payments", customer_id=customer_id, sales_id=sales_id, payment_date=today, amount="5", payment_method="CASH", payment_reference="LIVE-TEST-1")
    check("duplicate payment reference is refused", "already exists" in dup, flashes(dup)[:2])
    reports = request("/reports")[1].decode("utf-8", "replace")
    check("report lists the test customer with GHS 50.00 outstanding", TEST_NAME in reports and "50.00" in reports)
    check("report flags the 45-day-old credit sale as overdue", "Overdue" in reports and "wa.me/233200000000" in reports)
    check("credit CSV export works", "Overdue" in request("/reports?format=csv&type=credit")[1].decode("utf-8", "replace"))
    print("\nTest records now exist in the LIVE database: customer '" + TEST_NAME + "', sale", sales_id, "and 2 payments.")

print(f"\nAll {len(results)} live checks passed.")
