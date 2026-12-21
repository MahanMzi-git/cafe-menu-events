"""Phone normalization helpers for Sinadia customer lookup & deduplication."""

from __future__ import annotations

import re

_PERSIAN_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_NON_DIGIT_RE = re.compile(r"\D+")


def normalize_phone(raw: str | None) -> str:
    """Normalize Iranian mobile/landline numbers into a canonical digit string."""
    if not raw:
        return ""
    ascii_digits = _NON_DIGIT_RE.sub("", str(raw).translate(_PERSIAN_DIGITS))
    if not ascii_digits:
        return ""
    if ascii_digits.startswith("0098") and len(ascii_digits) >= 14:
        ascii_digits = "0" + ascii_digits[4:]
    elif ascii_digits.startswith("98") and len(ascii_digits) == 12:
        ascii_digits = "0" + ascii_digits[2:]
    elif ascii_digits.startswith("9") and len(ascii_digits) == 10:
        ascii_digits = "0" + ascii_digits
    return ascii_digits
