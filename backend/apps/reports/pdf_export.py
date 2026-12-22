"""Persian RTL PDF financial report generator for Sinadia (PR10).

Uses pure-Python ReportLab + arabic-reshaper + python-bidi with Sinadia's bundled
MarkaziText TTF fonts for deterministic rendering on both Windows and Linux CI.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

import arabic_reshaper
from bidi.algorithm import get_display
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from apps.catalog.calendar import to_persian_digits

FONT_DIR = Path(__file__).resolve().parent / "assets" / "fonts"
FONT_REGULAR = "SinadiaMarkazi"
FONT_BOLD = "SinadiaMarkaziBold"

NAVY = colors.HexColor("#0F2942")
NAVY_SOFT = colors.HexColor("#1C456B")
CREAM = colors.HexColor("#F7F2E9")
CREAM_ALT = colors.HexColor("#FAF7F2")
BORDER = colors.HexColor("#D5DCE3")
TEXT_DARK = colors.HexColor("#172330")
TEXT_MUTED = colors.HexColor("#526477")
ACCENT_GREEN = colors.HexColor("#166534")
ACCENT_RED = colors.HexColor("#991B1B")

_FONTS_REGISTERED = False


def _ensure_fonts() -> None:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return
    regular_path = FONT_DIR / "MarkaziText-Regular.ttf"
    bold_path = FONT_DIR / "MarkaziText-SemiBold.ttf"
    pdfmetrics.registerFont(TTFont(FONT_REGULAR, str(regular_path)))
    pdfmetrics.registerFont(TTFont(FONT_BOLD, str(bold_path)))
    _FONTS_REGISTERED = True


def fa_rtl(text: str) -> str:
    """Reshape Persian/Arabic glyphs and convert to visual RTL order for ReportLab."""
    raw = str(text or "")
    if not raw:
        return ""
    reshaped = arabic_reshaper.reshape(raw)
    return get_display(reshaped)


def format_toman_fa(amount: int) -> str:
    sign = "-" if amount < 0 else ""
    formatted = f"{abs(int(amount)):,}"
    return f"{sign}{to_persian_digits(formatted)} تومان"


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(fa_rtl(text), style)


def _draw_page_chrome(canvas, doc, *, generated_jalali: str) -> None:
    canvas.saveState()
    width, _ = A4
    canvas.setStrokeColor(BORDER)
    canvas.setLineWidth(0.6)
    canvas.line(16 * mm, 14 * mm, width - 16 * mm, 14 * mm)
    canvas.setFont(FONT_REGULAR, 9)
    canvas.setFillColor(TEXT_MUTED)
    footer_right = fa_rtl(f"خانه سینادیا — گزارش مدیریتی مالی | تاریخ تهیه: {generated_jalali}")
    footer_left = fa_rtl(f"صفحه {to_persian_digits(str(doc.page))}")
    canvas.drawRightString(width - 16 * mm, 9.5 * mm, footer_right)
    canvas.drawString(16 * mm, 9.5 * mm, footer_left)
    canvas.restoreState()


def render_financial_report_pdf(report: dict) -> bytes:
    """Render the financial dashboard report dict as a styled Persian RTL A4 PDF."""
    _ensure_fonts()
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=16 * mm,
        leftMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=20 * mm,
        title="Sinadia Financial Management Report",
        author="Sinadia House",
    )

    styles = {
        "title": ParagraphStyle(
            "SinadiaTitle",
            fontName=FONT_BOLD,
            fontSize=19,
            leading=24,
            alignment=TA_RIGHT,
            textColor=colors.white,
        ),
        "subtitle": ParagraphStyle(
            "SinadiaSubtitle",
            fontName=FONT_REGULAR,
            fontSize=11,
            leading=15,
            alignment=TA_RIGHT,
            textColor=colors.HexColor("#DCE7F2"),
        ),
        "h2": ParagraphStyle(
            "SinadiaH2",
            fontName=FONT_BOLD,
            fontSize=13,
            leading=18,
            alignment=TA_RIGHT,
            textColor=NAVY,
            spaceBefore=8,
            spaceAfter=4,
        ),
        "cell": ParagraphStyle(
            "SinadiaCell",
            fontName=FONT_REGULAR,
            fontSize=10.5,
            leading=14,
            alignment=TA_RIGHT,
            textColor=TEXT_DARK,
        ),
        "cell_bold": ParagraphStyle(
            "SinadiaCellBold",
            fontName=FONT_BOLD,
            fontSize=10.5,
            leading=14,
            alignment=TA_RIGHT,
            textColor=NAVY,
        ),
        "cell_header": ParagraphStyle(
            "SinadiaHeader",
            fontName=FONT_BOLD,
            fontSize=10.5,
            leading=14,
            alignment=TA_RIGHT,
            textColor=colors.white,
        ),
        "cell_center": ParagraphStyle(
            "SinadiaCenter",
            fontName=FONT_REGULAR,
            fontSize=10.5,
            leading=14,
            alignment=TA_CENTER,
            textColor=TEXT_DARK,
        ),
        "note": ParagraphStyle(
            "SinadiaNote",
            fontName=FONT_REGULAR,
            fontSize=9.5,
            leading=14,
            alignment=TA_RIGHT,
            textColor=TEXT_MUTED,
        ),
    }

    filters = report["filters"]
    sales = report["sales"]
    expenses = report["expenses"]
    overview = report["operating_overview"]
    comparison = report["comparison"]

    story = []

    # Branded Header Banner
    period_line = f"بازه گزارش: {filters['date_from_jalali']} تا {filters['date_to_jalali']} ({to_persian_digits(str(filters['span_days']))} روز)"
    filter_parts = []
    if filters.get("category_name"):
        filter_parts.append(f"دسته: {filters['category_name']}")
    if filters.get("product_name"):
        filter_parts.append(f"محصول: {filters['product_name']}")
    if filters.get("payment_method"):
        filter_parts.append(f"پرداخت: {filters['payment_method']}")
    if filters.get("expense_scope") and filters["expense_scope"] != "all":
        scope_fa = "کافه" if filters["expense_scope"] == "cafe" else "رویداد"
        filter_parts.append(f"هزینه: {scope_fa}")
    subtitle_text = period_line + (" | " + " · ".join(filter_parts) if filter_parts else "")

    banner = Table(
        [
            [_p("خانه سینادیا — گزارش جامع مدیریت مالی", styles["title"])],
            [_p(subtitle_text, styles["subtitle"])],
        ],
        colWidths=[178 * mm],
    )
    banner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), NAVY),
                ("TOPPADDING", (0, 0), (-1, 0), 10),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 2),
                ("TOPPADDING", (0, 1), (-1, 1), 2),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
            ]
        )
    )
    story.append(banner)
    story.append(Spacer(1, 5 * mm))

    # Section 1: Sales & Operating Balance Summary
    story.append(_p("۱. خلاصه فروش، هزینه‌ها و تراز عملیاتی تقریبی", styles["h2"]))
    summary_rows = [
        [_p("مقدار", styles["cell_header"]), _p("شاخص مالی", styles["cell_header"])],
        [_p(format_toman_fa(sales["subtotal_toman"]), styles["cell"]), _p("جمع کل ناخالص فروش", styles["cell"])],
        [_p(format_toman_fa(sales["total_discount_toman"]), styles["cell"]), _p("مجموع تخفیف‌ها (محصول و فاکتور)", styles["cell"])],
        [_p(format_toman_fa(sales["paid_amount_toman"]), styles["cell"]), _p("مبلغ وصول‌شده از خریدها", styles["cell"])],
        [_p(format_toman_fa(sales["refunded_amount_toman"]), styles["cell"]), _p("مجموع استردادها (کامل و جزئی)", styles["cell"])],
        [_p(format_toman_fa(sales["net_sales_toman"]), styles["cell_bold"]), _p("فروش خالص وصول‌شده", styles["cell_bold"])],
        [
            _p(f"{to_persian_digits(str(sales['active_purchase_count']))} فاکتور (میانگین {format_toman_fa(sales['average_purchase_toman'])})", styles["cell"]),
            _p("تعداد خریدهای فعال و میانگین هر خرید", styles["cell"]),
        ],
        [_p(format_toman_fa(expenses["cafe_expenses_toman"]), styles["cell"]), _p("هزینه‌های فعال کافه", styles["cell"])],
        [_p(format_toman_fa(expenses["event_expenses_toman"]), styles["cell"]), _p("هزینه‌های فعال رویدادها", styles["cell"])],
        [_p(format_toman_fa(expenses["total_expenses_toman"]), styles["cell_bold"]), _p("جمع کل هزینه‌های فعال", styles["cell_bold"])],
        [_p(format_toman_fa(overview["approximate_operating_balance_toman"]), styles["cell_bold"]), _p("تراز عملیاتی تقریبی (فروش خالص منهای هزینه‌ها)", styles["cell_bold"])],
        [
            _p(
                f"{format_toman_fa(comparison['previous_net_sales_toman'])} (تغییر: {format_toman_fa(comparison['net_sales_delta_toman'])})",
                styles["cell"],
            ),
            _p(f"مقایسه با دوره قبل ({comparison['previous_date_from_jalali']} تا {comparison['previous_date_to_jalali']})", styles["cell"]),
        ],
    ]
    summary_table = Table(summary_rows, colWidths=[72 * mm, 106 * mm], repeatRows=1)
    summary_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), NAVY_SOFT),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, CREAM_ALT]),
                ("BACKGROUND", (0, 10), (-1, 10), CREAM),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(summary_table)
    story.append(Spacer(1, 3 * mm))

    # Explicit disclaimer box
    disclaimer_box = Table([[_p(overview["disclaimer"], styles["note"])]], colWidths=[178 * mm])
    disclaimer_box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), CREAM),
                ("BOX", (0, 0), (-1, -1), 0.7, BORDER),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(disclaimer_box)
    story.append(Spacer(1, 5 * mm))

    # Section 2: Payment Method Breakdown
    story.append(_p("۲. تفکیک روش‌های پرداخت", styles["h2"]))
    pay_rows = [
        [
            _p("سهم درصد", styles["cell_header"]),
            _p("تعداد پرداخت", styles["cell_header"]),
            _p("مبلغ", styles["cell_header"]),
            _p("روش پرداخت", styles["cell_header"]),
        ]
    ]
    for item in report["payment_breakdown"]:
        pay_rows.append(
            [
                _p(f"{to_persian_digits(str(item['share_percent']))}٪", styles["cell_center"]),
                _p(to_persian_digits(str(item["entry_count"])), styles["cell_center"]),
                _p(format_toman_fa(item["amount_toman"]), styles["cell"]),
                _p(item["label"], styles["cell_bold"]),
            ]
        )
    pay_table = Table(pay_rows, colWidths=[30 * mm, 32 * mm, 58 * mm, 58 * mm], repeatRows=1)
    pay_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), NAVY_SOFT),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, CREAM_ALT]),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(pay_table)
    story.append(Spacer(1, 5 * mm))

    # Section 3: Top Products
    story.append(_p("۳. پرفروش‌ترین محصولات", styles["h2"]))
    if report["top_products"]:
        prod_rows = [
            [
                _p("فروش خالص", styles["cell_header"]),
                _p("تعداد", styles["cell_header"]),
                _p("دسته‌بندی", styles["cell_header"]),
                _p("نام محصول", styles["cell_header"]),
            ]
        ]
        for prod in report["top_products"]:
            prod_rows.append(
                [
                    _p(format_toman_fa(prod["net_toman"]), styles["cell"]),
                    _p(to_persian_digits(str(prod["quantity_sold"])), styles["cell_center"]),
                    _p(prod["category_name"], styles["cell"]),
                    _p(prod["product_name"], styles["cell_bold"]),
                ]
            )
        prod_table = Table(prod_rows, colWidths=[44 * mm, 22 * mm, 50 * mm, 62 * mm], repeatRows=1)
        prod_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), NAVY_SOFT),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, CREAM_ALT]),
                    ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        story.append(prod_table)
    else:
        story.append(_p("در بازه انتخابی هیچ فروش محصولی ثبت نشده است.", styles["note"]))
    story.append(Spacer(1, 5 * mm))

    # Section 4: Expense Breakdown by Category
    story.append(_p("۴. تفکیک هزینه‌های ثبت‌شده بر اساس دسته‌بندی", styles["h2"]))
    if expenses["by_category"]:
        exp_rows = [
            [
                _p("مبلغ", styles["cell_header"]),
                _p("تعداد", styles["cell_header"]),
                _p("حوزه", styles["cell_header"]),
                _p("دسته‌بندی هزینه", styles["cell_header"]),
            ]
        ]
        for row in expenses["by_category"]:
            exp_rows.append(
                [
                    _p(format_toman_fa(row["total_toman"]), styles["cell"]),
                    _p(to_persian_digits(str(row["count"])), styles["cell_center"]),
                    _p(row["scope_label"], styles["cell_center"]),
                    _p(row["category_name"], styles["cell_bold"]),
                ]
            )
        exp_table = Table(exp_rows, colWidths=[48 * mm, 24 * mm, 32 * mm, 74 * mm], repeatRows=1)
        exp_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), NAVY_SOFT),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, CREAM_ALT]),
                    ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        story.append(exp_table)
    else:
        story.append(_p("در بازه انتخابی هیچ هزینه فعالی ثبت نشده است.", styles["note"]))

    generated_jalali = report.get("generated_at_jalali", "")
    doc.build(
        story,
        onFirstPage=lambda c, d: _draw_page_chrome(c, d, generated_jalali=generated_jalali),
        onLaterPages=lambda c, d: _draw_page_chrome(c, d, generated_jalali=generated_jalali),
    )
    return buffer.getvalue()
