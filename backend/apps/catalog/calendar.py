import re
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

import jdatetime
from django.core.exceptions import ValidationError


BUSINESS_TIME_ZONE = ZoneInfo("Asia/Tehran")
_DIGIT_TRANSLATION = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_PERSIAN_DIGIT_TRANSLATION = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
_JALALI_MONTH_NAMES = (
    "",
    "فروردین",
    "اردیبهشت",
    "خرداد",
    "تیر",
    "مرداد",
    "شهریور",
    "مهر",
    "آبان",
    "آذر",
    "دی",
    "بهمن",
    "اسفند",
)
_PERSIAN_WEEKDAY_NAMES = (
    "دوشنبه",
    "سه‌شنبه",
    "چهارشنبه",
    "پنج‌شنبه",
    "جمعه",
    "شنبه",
    "یکشنبه",
)


def to_persian_digits(value: str) -> str:
    return value.translate(_PERSIAN_DIGIT_TRANSLATION)


def format_jalali_display_label(value: date) -> str:
    """Format a confirmed canonical date into the site's Persian day/month/weekday label."""

    jalali = jdatetime.date.fromgregorian(date=value)
    day_text = to_persian_digits(str(jalali.day))
    month_name = _JALALI_MONTH_NAMES[jalali.month]
    weekday_name = _PERSIAN_WEEKDAY_NAMES[value.weekday()]
    return f"{day_text} {month_name} · {weekday_name}"


def format_persian_time(value: time | None) -> str:
    if value is None:
        return ""
    return to_persian_digits(f"{value.hour:02d}:{value.minute:02d}")


def normalize_digits(value: str) -> str:
    return value.translate(_DIGIT_TRANSLATION)


def parse_jalali_date(value: str) -> date:
    """Validate a Jalali YYYY-MM-DD/YYYY/MM/DD value and store Gregorian date."""

    if not isinstance(value, str):
        raise ValidationError("Enter a Jalali date as YYYY-MM-DD.")
    normalized = normalize_digits(value.strip())
    match = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", normalized)
    if not match:
        raise ValidationError("Enter a Jalali date as YYYY-MM-DD.")
    year, month, day = (int(part) for part in match.groups())
    try:
        return jdatetime.date(year, month, day).togregorian()
    except ValueError as exc:
        raise ValidationError("The Jalali date does not exist in the calendar.") from exc


def format_jalali_date(value: date, *, persian_digits: bool = True) -> str:
    jalali = jdatetime.date.fromgregorian(date=value)
    result = f"{jalali.year:04d}-{jalali.month:02d}-{jalali.day:02d}"
    if persian_digits:
        return result.translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
    return result


def parse_local_time(value: str) -> time:
    if not isinstance(value, str):
        raise ValidationError("Enter a time as HH:MM or HH:MM:SS.")
    normalized = normalize_digits(value.strip())
    match = re.fullmatch(r"(\d{1,2}):(\d{2})(?::(\d{2}))?", normalized)
    if not match:
        raise ValidationError("Enter a time as HH:MM or HH:MM:SS.")
    hour, minute, second = (int(part or 0) for part in match.groups())
    try:
        return time(hour, minute, second)
    except ValueError as exc:
        raise ValidationError("The event time is outside the valid clock range.") from exc


def jalali_datetime_as_tehran(value: date, local_time: time) -> datetime:
    """Combine a canonical date and owner-entered Tehran wall time explicitly."""

    if local_time.tzinfo is not None:
        raise ValidationError("Event wall times must not carry a separate timezone.")
    return datetime.combine(value, local_time).replace(tzinfo=BUSINESS_TIME_ZONE)
