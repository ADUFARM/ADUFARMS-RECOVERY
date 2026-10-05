"""Customer balances, credit sales with due dates, overdue tracking and payment reminders.

Everything is computed from records ADUFARMS already holds (sales, payments, customer opening balances); nobody has to
re-enter anything. The rule is the one used across the system:

    outstanding balance = sale total - active (not deleted) payments

A sale is on credit while it has an outstanding balance. Its due date is the sale date plus the credit period
(``ADUFARMS_CREDIT_DAYS``, 30 by default). It is overdue once today is past the due date.
"""
from __future__ import annotations

import os
from datetime import date, datetime, timedelta
from urllib.parse import quote

DUE_SOON_DAYS = 7
EPSILON = 0.005


def credit_days() -> int:
    try:
        return max(0, int(os.environ.get("ADUFARMS_CREDIT_DAYS", "30")))
    except ValueError:
        return 30


def _parse(value) -> date | None:
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def open_credit_sales(conn, today: date, terms: int | None = None):
    """Every sale that still has an outstanding balance, oldest first, with due date and days overdue."""
    terms = credit_days() if terms is None else terms
    rows = conn.execute(
        """SELECT s.sales_id, s.transaction_id, s.sale_date, s.total_sale, c.id customer_id, c.name customer_name, c.phone,
                  COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.transaction_id=s.transaction_id AND p.deleted=0), 0) paid
           FROM sales s JOIN customers c ON c.id=s.customer_id
           WHERE s.deleted=0 ORDER BY s.sale_date, s.id""").fetchall()
    out = []
    for row in rows:
        total, paid = float(row["total_sale"] or 0), float(row["paid"] or 0)
        balance = round(total - paid, 2)
        if balance <= EPSILON:
            continue
        sold_on = _parse(row["sale_date"]) or today
        due = sold_on + timedelta(days=terms)
        overdue_days = max(0, (today - due).days)
        if overdue_days > 0:
            status = "Overdue"
        elif (due - today).days <= DUE_SOON_DAYS:
            status = "Due soon"
        else:
            status = "Current"
        out.append({"sales_id": row["sales_id"], "customer_id": row["customer_id"], "customer": row["customer_name"],
                    "phone": row["phone"], "sale_date": sold_on.isoformat(), "due_date": due.isoformat(), "total": total,
                    "paid": paid, "balance": balance, "days_overdue": overdue_days, "status": status})
    return out


def customer_balances(conn, today: date, terms: int | None = None, only_owing: bool = False):
    """One row per customer: what they bought, what they paid, what they still owe and how much of it is overdue."""
    open_sales = open_credit_sales(conn, today, terms)
    overdue, oldest = {}, {}
    for sale in open_sales:
        if sale["days_overdue"] > 0:
            overdue[sale["customer_id"]] = overdue.get(sale["customer_id"], 0.0) + sale["balance"]
        oldest[sale["customer_id"]] = max(oldest.get(sale["customer_id"], 0), sale["days_overdue"])
    rows = conn.execute(
        """SELECT c.id, c.name, c.phone, COALESCE(c.opening_balance, 0) opening,
                  COALESCE((SELECT SUM(s.total_sale) FROM sales s WHERE s.customer_id=c.id AND s.deleted=0), 0) bought,
                  COALESCE((SELECT SUM(p.amount) FROM payments p JOIN sales s ON s.transaction_id=p.transaction_id
                            WHERE s.customer_id=c.id AND s.deleted=0 AND p.deleted=0), 0) paid,
                  (SELECT MAX(p.payment_date) FROM payments p JOIN sales s ON s.transaction_id=p.transaction_id
                   WHERE s.customer_id=c.id AND s.deleted=0 AND p.deleted=0) last_payment
           FROM customers c WHERE c.active=1 ORDER BY lower(c.name)""").fetchall()
    out = []
    for row in rows:
        bought, paid, opening = float(row["bought"]), float(row["paid"]), float(row["opening"])
        outstanding = round(bought - paid + opening, 2)
        if only_owing and outstanding <= EPSILON:
            continue
        out.append({"id": row["id"], "name": row["name"], "phone": row["phone"], "opening": opening, "bought": bought,
                    "paid": paid, "outstanding": outstanding,
                    "overdue": round(overdue.get(row["id"], 0.0), 2), "days_overdue": oldest.get(row["id"], 0),
                    "last_payment": row["last_payment"]})
    return out


def ghana_phone_digits(phone) -> str:
    """Digits in international form for wa.me links: 024 412 3456 -> 233244123456."""
    digits = "".join(ch for ch in str(phone or "") if ch.isdigit())
    if digits.startswith("00"):
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 10:
        digits = "233" + digits[1:]
    return digits


def reminder_text(customer: str, balance: float, overdue_sales: list[dict], business: str, money) -> str:
    lines = [f"Hello {customer}, this is a friendly reminder from {business}.",
             f"Your outstanding balance is {money(balance)}."]
    for sale in overdue_sales[:5]:
        lines.append(f"- {sale['sales_id']}: {money(sale['balance'])} was due on {sale['due_date']} ({sale['days_overdue']} days ago)")
    lines.append("Please arrange payment at your earliest convenience. Thank you.")
    return "\n".join(lines)


def reminders(conn, today: date, business: str, money, terms: int | None = None):
    """One reminder per customer with an overdue balance, with ready-to-send WhatsApp and SMS links."""
    by_customer: dict = {}
    for sale in open_credit_sales(conn, today, terms):
        if sale["days_overdue"] > 0:
            by_customer.setdefault(sale["customer_id"], []).append(sale)
    out = []
    for sales in by_customer.values():
        sales.sort(key=lambda s: s["days_overdue"], reverse=True)
        total = round(sum(s["balance"] for s in sales), 2)
        first = sales[0]
        text = reminder_text(first["customer"], total, sales, business, money)
        digits = ghana_phone_digits(first["phone"])
        out.append({"customer_id": first["customer_id"], "customer": first["customer"], "phone": first["phone"],
                    "overdue_total": total, "sales_count": len(sales), "oldest_days": first["days_overdue"], "message": text,
                    "whatsapp": f"https://wa.me/{digits}?text={quote(text)}" if digits else None,
                    "sms": f"sms:{digits}?body={quote(text)}" if digits else None})
    out.sort(key=lambda r: (r["oldest_days"], r["overdue_total"]), reverse=True)
    return out


def period_range(period: str, today: date):
    """Daily / weekly / monthly report windows as (start, end) ISO dates, or None for 'all'."""
    if period == "daily":
        return today.isoformat(), today.isoformat()
    if period == "weekly":
        return (today - timedelta(days=6)).isoformat(), today.isoformat()
    if period == "monthly":
        return today.replace(day=1).isoformat(), today.isoformat()
    return None
