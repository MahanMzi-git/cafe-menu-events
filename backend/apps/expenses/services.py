"""Domain services for Sinadia café & event expenses: numbering, fingerprinting, date parsing, and snapshots."""

from __future__ import annotations

from datetime import date
import hashlib
import json
import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import connection
from django.db.models import Max

from apps.catalog.calendar import format_jalali_date, normalize_digits, parse_jalali_date
from .models import Expense, ExpenseCategory

_EXPENSE_NUMBER_LOCK_KEY = int.from_bytes(
    hashlib.sha256(b"sinadia:expenses:number_seq").digest()[:8],
    "big",
    signed=True,
)


def acquire_expense_number_lock() -> None:
    """Serialize gap-free expense numbering on PostgreSQL inside transaction.atomic()."""
    if connection.vendor != "postgresql":
        return
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [_EXPENSE_NUMBER_LOCK_KEY])


def next_expense_number() -> int:
    acquire_expense_number_lock()
    current_max = Expense.objects.aggregate(m=Max("expense_number"))["m"]
    return 1 if current_max is None else int(current_max) + 1


def format_expense_code(expense_number: int) -> str:
    return f"EXP-{expense_number:06d}"


def parse_expense_date(raw_value, *, field_name: str = "incurred_on") -> date:
    """Accept ISO YYYY-MM-DD or Jalali 13xx/14xx-MM-DD (with Persian/Arabic/Latin digits)."""
    if isinstance(raw_value, date):
        return raw_value
    if not isinstance(raw_value, str) or not raw_value.strip():
        raise ValueError(f"تاریخ {field_name} الزامی است.")
    cleaned = normalize_digits(raw_value.strip())
    match = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", cleaned)
    if not match:
        raise ValueError(f"فرمت تاریخ {field_name} نامعتبر است (YYYY-MM-DD یا تاریخ شمسی 14xx-MM-DD).")
    year = int(match.group(1))
    if 1200 <= year <= 1599:
        try:
            return parse_jalali_date(cleaned)
        except DjangoValidationError as exc:
            raise ValueError(f"تاریخ شمسی {field_name} معتبر نیست.") from exc
    try:
        return date(year, int(match.group(2)), int(match.group(3)))
    except ValueError as exc:
        raise ValueError(f"تاریخ {field_name} معتبر نیست.") from exc


def compute_expense_payload_hash(data: dict) -> str:
    """Deterministic SHA-256 fingerprint for race-safe expense idempotency verification."""
    cat = data.get("category")
    category_id = cat.pk if hasattr(cat, "pk") else (int(cat) if cat is not None else None)
    ev = data.get("event_series")
    event_series_id = ev.pk if hasattr(ev, "pk") else (int(ev) if ev is not None else None)
    incurred = data.get("incurred_on")
    incurred_iso = incurred.isoformat() if isinstance(incurred, date) else str(incurred or "").strip()

    canonical = {
        "category_id": category_id,
        "scope": str(data.get("scope") or "").strip(),
        "event_series_id": event_series_id,
        "title": str(data.get("title") or "").strip(),
        "amount_toman": int(data.get("amount_toman") or 0),
        "payment_method": str(data.get("payment_method") or "").strip(),
        "incurred_on": incurred_iso,
        "vendor_name": str(data.get("vendor_name") or "").strip(),
        "note": str(data.get("note") or "").strip(),
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def build_expense_snapshot(expense: Expense) -> dict:
    """Full point-in-time snapshot stored in ExpenseAuditLog before/after fields."""
    return {
        "id": expense.pk,
        "expense_number": expense.expense_number,
        "expense_code": expense.expense_code,
        "category_id": expense.category_id,
        "category_name": expense.category.name if expense.category_id else "",
        "scope": expense.scope,
        "event_series_id": expense.event_series_id,
        "title": expense.title,
        "amount_toman": int(expense.amount_toman),
        "payment_method": expense.payment_method,
        "incurred_on": expense.incurred_on.isoformat(),
        "incurred_on_jalali": format_jalali_date(expense.incurred_on, persian_digits=False),
        "vendor_name": expense.vendor_name,
        "note": expense.note,
        "status": expense.status,
        "current_revision": expense.current_revision,
    }


def validate_category_scope_compatibility(category: ExpenseCategory, scope: str) -> None:
    if category.scope != ExpenseCategory.Scope.BOTH and category.scope != scope:
        raise ValueError("دسته‌بندی انتخاب‌شده با نوع هزینه (کافه/رویداد) سازگار نیست.")
