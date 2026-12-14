# ADUFARMS – Maize Distribution Management System

A Flask + SQLite web application for maize trading/distribution.

## Features
- Admin/staff login and role-based access
- Purchase entry with automatic purchase IDs
- Customer sales with automatic transaction IDs
- Stock control; sales cannot exceed available stock
- Multiple payments per customer transaction
- Automatic PAID / PART PAYMENT / UNPAID status
- Printable A4 invoice and PDF export
- Customer/transaction search
- Customer ledger with statements, opening balances and derived outstanding balances
- Dashboard: live KPIs with real month-over-month trends, six-month sales/collections/purchases chart, payment-status breakdown, activity feed, stock position and outstanding customer balances
- Verified database assistant for stock, activity, balances and top-customer questions
- Official branding path: `static/images/branding/adufarms-logo.jpg`
- SQLite database
- Filterable audit log with CSV export
- Stock-movement CSV export for warehouse reconciliation
- Responsive business interface

## Analytics and smart assistance

Every area has the same three-part layout: **enter data, review the ledger, analyse**. All figures are calculated live from your records (deleted and reversed entries are excluded).

| Area | What you get |
|---|---|
| Dashboard | Period picker, KPIs with change vs the previous period, smart insights, receivables ageing, top customers |
| Analytics (Admin / Manager / Accountant) | Business health score, sales outlook, price spread, cash flow, customer and supplier performance, custom date range, print, CSV |
| Purchases | Live purchase check (real cost per KG, shortfall, price vs history), supplier memory, scorecards, restock assistant |
| Sales | Live sale check (profit, margin, stock, customer balance), price suggestions, pricing guide, risky-sale detection |
| Customers | Duplicate check while typing, credit score, segments (champion, loyal, at risk...), directory filters |
| Payments | Open-sales picker, payment check, collections analytics, slow payers, "about to pass 60 days" watch |
| Stock | Stock age (FIFO), ledger reconciliation, turnover, flow and level charts |
| Invoices | Invoice health, ageing of unpaid invoices, "chase first" list |
| Audit log | Activity insights: failed sign-ins, after-hours changes, sensitive actions, log-clearing warning |
| Notifications | One prioritised alert per real issue, each linking to the screen that fixes it |
| AI Assistant | Answers such as "Who should I call?", "Which supplier is best?", "When should I reorder?" from verified data |

Set `ADUFARMS_LOW_STOCK_KG` to change the stock level that triggers low-stock alerts (default 1000).
Set `ADUFARMS_SESSION_MINUTES` to change the inactivity sign-out period (default 30 minutes; minimum 1 minute).

Provision accounts with `python create_admin.py` (random passwords, shown once; existing accounts are never overwritten unless you pass `--reset`; `--reset-admin` targets the sole ADMIN-role account, whatever its username).

## Run on Windows PowerShell

```powershell
cd ADUFARMS
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python create_admin.py   # creates role accounts with generated passwords (shown once)
python app.py
```

## Production on Windows

Set a stable secret before starting the production server. The application refuses to start in production without it.

```powershell
$env:ADUFARMS_ENV = "production"
$env:ADUFARMS_SECRET_KEY = "generate-a-long-random-secret"
$env:ADUFARMS_COOKIE_SECURE = "1" # Use only when served over HTTPS
$env:ADUFARMS_HOST = "127.0.0.1"
$env:ADUFARMS_PORT = "5000"
$env:ADUFARMS_LOW_STOCK_KG = "1000" # stock level that triggers low-stock alerts
 .\.venv\Scripts\Activate.ps1
python run_production.py
```

Use a reverse proxy with HTTPS when exposing the service beyond the local machine. Keep `ADUFARMS_COOKIE_SECURE=0` for plain local HTTP development.

Run the automated checks with:

```powershell
pip install -r requirements-dev.txt
python -m pytest -q
```

## Invoice payment details

Invoices print Mobile Money and bank details only when they are configured (`ADUFARMS_MOMO_NUMBER`, `ADUFARMS_MOMO_NAME`,
`ADUFARMS_BANK_NAME`, `ADUFARMS_BANK_ACCOUNT`, `ADUFARMS_BANK_ACCOUNT_NAME`, `ADUFARMS_BANK_BRANCH`; see `.env.example`).
Set them in `.env` locally and in Vercel's Environment Variables for the live site.

## Roles at a glance

| Role | Can do |
|---|---|
| Administrator | Everything, including users, audit log, recycle bin, backups, reversals and permanent deletion |
| Manager | Sales, purchases, customers, payments, invoices, stock, analytics and reports |
| Sales officer | Customers, sales, payments, invoices, reports |
| Inventory officer | Purchases and stock; can view sales and customers; reports |
| Accountant | Payments; views sales, purchases, customers and invoices; analytics and reports |
| Staff | Customers, sales, purchases, stock; prints invoices; reports |
| Viewer | Dashboard and reports only |

The sidebar shows each person only the pages their role can open, and every route checks the same permission on the server.

## First login
Run `python create_admin.py` to provision the role accounts. It never uses well-known default passwords: set `ADUFARMS_ADMIN_PASSWORD` (etc.) yourself, or a strong random password is generated and shown once. Existing accounts are left alone unless you pass `--reset`; `--reset-admin` resets only the administrator account.

Use the exact username of the administrator account already provisioned for your environment; it may not be `admin`. The application does not display or create a known default password.

Staff can create purchases, customers, sales and payments. Financial-record edits, reversals, permanent deletion, user management, backups and audit logs are restricted to administrators.

The AI Assistant is local and database-backed. It does not call an external provider or invent financial figures; unsupported questions receive a clear limitation message. External AI or notification integrations can be added later using environment variables.

## Database
The SQLite database `adufarms.db` is created automatically on first run.

Administrator backup and restore actions create integrity-checked SQLite snapshots. Restore first creates a safety backup, verifies a temporary restore image, and replaces the database atomically. Restores must be performed when no other application session is actively using the database; if Windows reports the database is locked, the restore is cancelled without changing live data. Keep the `backups` directory on a separate protected drive for disaster recovery.

For automatic protection, configure a second drive or synchronized protected folder and run the scheduled backup command daily:

```powershell
$env:ADUFARMS_OFFSITE_BACKUP_DIR = "D:\ADUFARMS-Backups"
$env:ADUFARMS_BACKUP_KEEP_COUNT = "90"
python run_backup.py
```

`run_backup.py` creates a consistent SQLite snapshot, writes a SHA-256 manifest, verifies the snapshot, and copies both files to the off-site folder. Schedule it with Windows Task Scheduler after the application account has access to that folder. A backup is only truly protected when the off-site folder is on a different disk, machine, or managed cloud-synchronization service.

## Deploy on Vercel (PostgreSQL)

Vercel has no persistent disk, so the live system uses a managed **PostgreSQL** database (Neon is the easiest, via the Vercel
Marketplace). Local development keeps using the SQLite file; the same code runs on both.

**What runs where**

| | Local development | Production (Vercel) |
|---|---|---|
| Database | SQLite file `adufarms.db` | PostgreSQL (`DATABASE_URL`) |
| Profile photos / dashboard pictures | files in `static/images/...` | stored in the database (`media_files`) |
| Backups | Admin > Backup & Restore | your database provider (point-in-time restore) |
| Static files | Flask `static/` | CDN, copied to `public/static/` by `tools/build_public.py` |

**1. Create the database.** In the Vercel project: *Storage > Create Database > Neon*. This adds `DATABASE_URL` to the project.

**2. Set the environment variables** (Project Settings > Environment Variables, for *Production* and *Preview*):

- `SECRET_KEY` - a long random string (`python -c "import secrets; print(secrets.token_urlsafe(48))"`)
- `DATABASE_URL` - added by the Neon integration (or paste your PostgreSQL URL)
- optional: `ADUFARMS_CREDIT_DAYS`, `ADUFARMS_SMTP_*`, `ADUFARMS_AI_*` (see `.env.example`)

**3. Move your existing data (once).** From this folder, with `DATABASE_URL` pointing at the new empty database:

```powershell
$env:DATABASE_URL = "postgresql://..."          # the Neon URL
python tools/migrate_sqlite_to_postgres.py      # copies adufarms.db, then verifies counts, totals and every customer balance
```

The script never modifies the SQLite file, preserves all IDs, refuses to overwrite a database that already has data, and exits
with an error if any check fails.

**4. Import the GitHub repository into Vercel** (*Add New > Project*). No framework settings are needed: Vercel detects
`app.py` (the Flask `app`), installs `requirements.txt`, and `vercel.json` runs the static-file build step.

**5. Create your first administrator** if the database is new: `python create_admin.py` with `DATABASE_URL` set (it prints a
random password once), or use the migrated accounts.

To reset only the hosted administrator password, set `DATABASE_URL` to the same PostgreSQL database used by the target Vercel
deployment and set `ADUFARMS_ADMIN_PASSWORD`, then run `python create_admin.py --reset-admin`. This targets the existing
`ADMIN` account even if its username is customized, and leaves other accounts unchanged. If multiple administrator accounts
exist, the command refuses to guess which one to reset. Keep both values private; do not commit them.

**Checks before going live**

```powershell
python -m pytest -q                              # all tests on SQLite
python tools/run_tests_postgres.py               # the same tests on a throwaway local PostgreSQL
python tools/smoke_test_production.py            # full customer -> sale -> invoice -> payment -> balance -> report run in Vercel mode
```

**Credit, overdue accounts and reminders.** A sale is "on credit" while it has an unpaid balance
(`balance = sale total - active payments`). It is due `ADUFARMS_CREDIT_DAYS` (default 30) after the sale date. *Reports* shows
customer balances, credit and overdue accounts, and one-tap WhatsApp/SMS reminders with the message pre-written. Nothing is sent
automatically, so no background job is needed on Vercel.

## Notes
This version is designed as a solid local business system. For multi-computer/network deployment, use a production WSGI server and a shared database such as PostgreSQL.
