from datetime import date, time, timedelta, timezone

from django.core.exceptions import ValidationError
from django.test import SimpleTestCase

from apps.catalog.calendar import (
    BUSINESS_TIME_ZONE,
    format_jalali_date,
    jalali_datetime_as_tehran,
    parse_jalali_date,
    parse_local_time,
)


class CalendarTests(SimpleTestCase):
    def test_nowruz_and_persian_arabic_digits_round_trip(self):
        for source in ("1403-01-01", "۱۴۰۳/۱/۱", "١٤٠٣-٠١-٠١"):
            with self.subTest(source=source):
                actual = parse_jalali_date(source)
                self.assertEqual(actual, date(2024, 3, 20))
                self.assertEqual(format_jalali_date(actual), "۱۴۰۳-۰۱-۰۱")
                self.assertEqual(format_jalali_date(actual, persian_digits=False), "1403-01-01")

    def test_jalali_leap_boundary(self):
        self.assertEqual(parse_jalali_date("1399-12-30"), date(2021, 3, 20))
        self.assertEqual(parse_jalali_date("1400-01-01"), date(2021, 3, 21))
        with self.assertRaises(ValidationError):
            parse_jalali_date("1400-12-30")

    def test_invalid_and_incomplete_jalali_dates_are_rejected(self):
        for source in ("", "اسفند ۸", "1403-13-01", "1403-07-31", "1403-00-01", "1403-01-00", None):
            with self.subTest(source=source), self.assertRaises(ValidationError):
                parse_jalali_date(source)

    def test_optional_time_parser_accepts_only_wall_clock_times(self):
        self.assertEqual(parse_local_time("۱۸:۰۵"), time(18, 5))
        self.assertEqual(parse_local_time("٠٩:٣٠:٠١"), time(9, 30, 1))
        for source in ("24:00", "12:60", "12:00:60", "9", "12:30+03:30", "", None):
            with self.subTest(source=source), self.assertRaises(ValidationError):
                parse_local_time(source)

    def test_tehran_wall_time_is_aware_and_has_correct_modern_offset(self):
        actual = jalali_datetime_as_tehran(date(2026, 12, 3), time(18, 30))
        self.assertEqual(actual.tzinfo, BUSINESS_TIME_ZONE)
        self.assertEqual(actual.utcoffset(), timedelta(hours=3, minutes=30))
        self.assertEqual(actual.astimezone(timezone.utc).hour, 15)
        self.assertEqual(actual.astimezone(timezone.utc).minute, 0)
        with self.assertRaises(ValidationError):
            jalali_datetime_as_tehran(date(2026, 12, 3), time(18, tzinfo=timezone.utc))
