"""Management-First Persian RTL Editorial PDF Financial Report Generator for Sinadia (PR10).

Design Principle: Nostalgia in Brand Identity. Simplicity in Information Presentation.
- Strict Page Grid: A4 portrait, 18 mm left/right margins, exact 174 mm content boundary
  shared by masthead, KPI cards, charts, section rules, tables, headers, and footers.
- 10-Second Executive Hierarchy (Page 1):
    1. Hero Approximate Operating Balance (20 pt, semantic forest green / muted red + status label)
    2. Three equal-width, equal-height KPI cards:
       - Net Sales (Sinadia Cobalt #1F4A84)
       - Total Active Expenses (Warm Muted Amber #9A5B13)
       - Active Invoices Count (Neutral Slate #334155)
- Restrained Sinadia Identity: Original unedited sinadia-logo-blue.png, warm ivory paper
  (#FBF8F3), single refined cobalt + antique-gold top rule on Page 1, open editorial ledger
  tables (horizontal hairlines, zero cluttered vertical grids or nested ornament boxes).
- Persian Typography: Bundled Vazirmatn TTF (0 missing glyphs) + logical-first multi-line RTL.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

import arabic_reshaper
from bidi.algorithm import get_display
from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    CondPageBreak,
    Flowable,
    Image as RLImage,
    KeepTogether,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from apps.catalog.calendar import to_persian_digits

# ---------------------------------------------------------------------------
# Assets & Font Registration
# ---------------------------------------------------------------------------

ASSETS_DIR = Path(__file__).resolve().parent / "assets"
FONT_DIR = ASSETS_DIR / "fonts"
LOGO_PATH = ASSETS_DIR / "images" / "sinadia-logo-blue.png"

FONT_REGULAR = "SinadiaVazir"
FONT_SEMIBOLD = "SinadiaVazirSemiBold"
FONT_BOLD = "SinadiaVazirBold"

# ---------------------------------------------------------------------------
# Sinadia Brand & Semantic Color System
# ---------------------------------------------------------------------------

# Brand & Neutral Surfaces
ROYAL_NAVY = colors.HexColor("#16325B")
COBALT = colors.HexColor("#1F4A84")
ANTIQUE_GOLD = colors.HexColor("#B58C44")
GOLD_MUTED = colors.HexColor("#D9C7A3")
IVORY_PAPER = colors.HexColor("#FBF8F3")
CREAM_SOFT = colors.HexColor("#F4EFE6")
CREAM_ALT = colors.HexColor("#F9F6F0")
SURFACE_WHITE = colors.HexColor("#FFFFFF")
RULE_LIGHT = colors.HexColor("#E6DFD3")
INK_DARK = colors.HexColor("#1C2430")
INK_SECONDARY = colors.HexColor("#4B5563")
INK_MUTED = colors.HexColor("#6B7280")

# Semantic Financial Signals (paired with explicit Persian labels, never color alone)
SEMANTIC_SALES = COBALT                           # Sinadia Cobalt for Sales
SEMANTIC_EXPENSE = colors.HexColor("#9A5B13")     # Warm Muted Amber for Expenses
SEMANTIC_POSITIVE = colors.HexColor("#1B5E3A")    # Restrained Dark Green for Positive Balance
SEMANTIC_POSITIVE_BG = colors.HexColor("#F2F7F4")
SEMANTIC_NEGATIVE = colors.HexColor("#9B2C2C")    # Muted Crimson for Negative / Refunds
SEMANTIC_NEGATIVE_BG = colors.HexColor("#FBF3F3")
SEMANTIC_NEUTRAL = colors.HexColor("#334155")     # Neutral Slate for Operational Counts

# Strict Page Grid Constants
PAGE_W, PAGE_H = A4
MARGIN_X = 18.0 * mm
MARGIN_TOP = 18.0 * mm
MARGIN_BOTTOM = 18.0 * mm
CONTENT_W = PAGE_W - (2.0 * MARGIN_X)  # Exact 174.0 mm

_FONTS_REGISTERED = False
_RESHAPER = arabic_reshaper.ArabicReshaper(
    {
        "delete_harakat": False,
        "support_ligatures": True,
        "use_unshaped_instead_of_isolated": False,
    }
)


def _ensure_fonts() -> None:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return
    pdfmetrics.registerFont(TTFont(FONT_REGULAR, str(FONT_DIR / "Vazirmatn-Regular.ttf")))
    pdfmetrics.registerFont(TTFont(FONT_SEMIBOLD, str(FONT_DIR / "Vazirmatn-SemiBold.ttf")))
    pdfmetrics.registerFont(TTFont(FONT_BOLD, str(FONT_DIR / "Vazirmatn-Bold.ttf")))
    _FONTS_REGISTERED = True


def fa_rtl(text: str) -> str:
    """Reshape a single line of Persian/Arabic text and convert to visual RTL order."""
    raw = str(text or "")
    if not raw:
        return ""
    reshaped = _RESHAPER.reshape(raw)
    return get_display(reshaped)


def format_toman_fa(amount: int) -> str:
    value = int(amount)
    formatted = to_persian_digits(f"{abs(value):,}")
    if value < 0:
        return f"({formatted}-) تومان"
    return f"{formatted} تومان"


def format_signed_toman_fa(amount: int) -> str:
    value = int(amount)
    formatted = to_persian_digits(f"{abs(value):,}")
    if value > 0:
        return f"+{formatted} تومان"
    if value < 0:
        return f"-{formatted} تومان"
    return "۰ تومان"


def _format_compact_toman_axis(amount: int) -> str:
    value = int(amount)
    if value >= 1_000_000:
        millions = value / 1_000_000
        label = f"{millions:.1f}".rstrip("0").rstrip(".")
        return f"{to_persian_digits(label)}م"
    if value >= 1_000:
        thousands = round(value / 1_000)
        return f"{to_persian_digits(str(thousands))}هـ"
    return to_persian_digits(str(value))


# ---------------------------------------------------------------------------
# Logical-First Multi-Line Persian RTL Flowable
# ---------------------------------------------------------------------------


def _wrap_rtl_lines(text: str, font_name: str, font_size: float, max_width: float) -> list[str]:
    """Wrap logical Persian text into lines BEFORE applying bidi so line order is top-to-bottom."""
    raw = str(text or "")
    if not raw:
        return [""]
    lines: list[str] = []
    for paragraph in raw.split("\n"):
        words = paragraph.split()
        if not words:
            lines.append("")
            continue
        current = words[0]
        for word in words[1:]:
            candidate = f"{current} {word}"
            if pdfmetrics.stringWidth(fa_rtl(candidate), font_name, font_size) <= max_width:
                current = candidate
            else:
                lines.append(current)
                current = word
        lines.append(current)
    return lines


class RTLText(Flowable):
    """Multi-line Persian RTL flowable with accurate top-to-bottom line ordering."""

    def __init__(
        self,
        text: str,
        *,
        font_name: str = FONT_REGULAR,
        font_size: float = 9.0,
        leading: float | None = None,
        color=INK_DARK,
        align: int = TA_RIGHT,
        space_after: float = 0,
    ) -> None:
        super().__init__()
        self.text = str(text or "")
        self.font_name = font_name
        self.font_size = font_size
        self.leading = leading if leading is not None else round(font_size * 1.45, 2)
        self.color = color
        self.align = align
        self.space_after = space_after
        self._lines: list[str] = []
        self._avail_width = 0.0

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        self._avail_width = max(availWidth, 12.0)
        self._lines = _wrap_rtl_lines(self.text, self.font_name, self.font_size, self._avail_width)
        total_height = max(1, len(self._lines)) * self.leading + self.space_after
        return (self._avail_width, total_height)

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setFont(self.font_name, self.font_size)
        c.setFillColor(self.color)
        total_lines = len(self._lines)
        for idx, logical_line in enumerate(self._lines):
            visual_line = fa_rtl(logical_line)
            y = self.space_after + (total_lines - 1 - idx) * self.leading + (self.leading - self.font_size) * 0.34
            if self.align == TA_RIGHT:
                c.drawRightString(self._avail_width, y, visual_line)
            elif self.align == TA_CENTER:
                c.drawCentredString(self._avail_width / 2.0, y, visual_line)
            else:
                c.drawString(0, y, visual_line)
        c.restoreState()


class BrandRule(Flowable):
    """Single refined cobalt + antique-gold rule used exclusively under the Page 1 masthead."""

    def __init__(self, width: float = CONTENT_W) -> None:
        super().__init__()
        self._width = width
        self.height = 3.2 * mm

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        self._width = min(self._width, availWidth)
        return (self._width, self.height)

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setStrokeColor(ROYAL_NAVY)
        c.setLineWidth(1.4)
        c.line(0, 2.0 * mm, self._width, 2.0 * mm)
        c.setStrokeColor(ANTIQUE_GOLD)
        c.setLineWidth(0.55)
        c.line(0, 0.9 * mm, self._width, 0.9 * mm)
        c.restoreState()


class ShareBar(Flowable):
    """Clean horizontal proportion bar aligned inside the payment breakdown table."""

    def __init__(self, percent: float, width: float = 24 * mm, height: float = 3.0 * mm) -> None:
        super().__init__()
        self.percent = max(0.0, min(100.0, float(percent)))
        self.width = width
        self.height = height

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setFillColor(CREAM_SOFT)
        c.roundRect(0, 0.4 * mm, self.width, self.height - 0.8 * mm, 1.1 * mm, fill=1, stroke=0)
        fill_w = (self.width * self.percent) / 100.0
        if fill_w > 0.6 * mm:
            c.setFillColor(SEMANTIC_SALES)
            c.roundRect(self.width - fill_w, 0.4 * mm, fill_w, self.height - 0.8 * mm, 1.1 * mm, fill=1, stroke=0)
        c.restoreState()


# ---------------------------------------------------------------------------
# Two-Pass Minimalist Editorial Canvas (Exact Grid Margins, Clean Running Chrome)
# ---------------------------------------------------------------------------


class SinadiaNumberedCanvas(rl_canvas.Canvas):
    """Two-pass canvas with subtle ivory paper, clean continuation header, and aligned X of Y footer."""

    def __init__(self, *args, generated_jalali: str = "", period_label: str = "", **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict] = []
        self._generated_jalali = generated_jalali
        self._period_label = period_label

    def showPage(self) -> None:
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(total_pages)
            super().showPage()
        super().save()

    def _draw_chrome(self, total_pages: int) -> None:
        self.saveState()

        # Subtle top cobalt edge accent on Page 1 only (restrained brand signature, zero page box clutter)
        if self._pageNumber == 1:
            self.setFillColor(ROYAL_NAVY)
            self.rect(0, PAGE_H - 2.4 * mm, PAGE_W, 2.4 * mm, fill=1, stroke=0)
            self.setFillColor(ANTIQUE_GOLD)
            self.rect(0, PAGE_H - 3.0 * mm, PAGE_W, 0.6 * mm, fill=1, stroke=0)

        # Clean continuation header on pages 2+ aligned to exact MARGIN_X .. PAGE_W - MARGIN_X
        if self._pageNumber > 1:
            hdr_line_y = PAGE_H - 14.8 * mm
            hdr_text_y = PAGE_H - 12.2 * mm
            self.setStrokeColor(GOLD_MUTED)
            self.setLineWidth(0.55)
            self.line(MARGIN_X, hdr_line_y, PAGE_W - MARGIN_X, hdr_line_y)

            right_x = PAGE_W - MARGIN_X
            if LOGO_PATH.is_file():
                logo_sz = 4.8 * mm
                self.drawImage(
                    str(LOGO_PATH),
                    PAGE_W - MARGIN_X - logo_sz,
                    hdr_line_y + 1.1 * mm,
                    width=logo_sz,
                    height=logo_sz,
                    mask="auto",
                )
                right_x = PAGE_W - MARGIN_X - logo_sz - 2.0 * mm

            self.setFont(FONT_SEMIBOLD, 8.2)
            self.setFillColor(ROYAL_NAVY)
            self.drawRightString(right_x, hdr_text_y, fa_rtl("خانه سینادیا  ·  گزارش مالی مدیریتی"))

            self.setFont(FONT_REGULAR, 7.9)
            self.setFillColor(INK_MUTED)
            self.drawString(MARGIN_X, hdr_text_y, fa_rtl(self._period_label))

        # Clean footer on every page aligned to exact MARGIN_X .. PAGE_W - MARGIN_X
        ftr_line_y = 13.5 * mm
        ftr_text_y = 9.8 * mm
        self.setStrokeColor(RULE_LIGHT)
        self.setLineWidth(0.5)
        self.line(MARGIN_X, ftr_line_y, PAGE_W - MARGIN_X, ftr_line_y)

        self.setFont(FONT_REGULAR, 7.8)
        self.setFillColor(INK_MUTED)
        footer_right = fa_rtl(f"خانه سینادیا  ·  تاریخ تهیه: {self._generated_jalali}")
        footer_left = fa_rtl(
            f"صفحه {to_persian_digits(str(self._pageNumber))} از {to_persian_digits(str(total_pages))}"
        )
        self.drawRightString(PAGE_W - MARGIN_X, ftr_text_y, footer_right)
        self.drawString(MARGIN_X, ftr_text_y, footer_left)

        self.restoreState()


def _paint_ivory_background(c: rl_canvas.Canvas, doc) -> None:
    """Paint calm warm-ivory paper surface BEFORE story flowables are drawn."""
    c.saveState()
    c.setFillColor(IVORY_PAPER)
    c.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
    c.restoreState()


# ---------------------------------------------------------------------------
# Grid-Aligned Editorial Components (All Exactly CONTENT_W = 174.0 mm)
# ---------------------------------------------------------------------------


def _build_masthead(report: dict) -> list[Flowable]:
    """Uncluttered Page 1 header aligned strictly to the 174 mm grid."""
    filters = report["filters"]
    generated_jalali = report.get("generated_at_jalali", "")

    period_line = f"{filters['date_from_jalali']} تا {filters['date_to_jalali']} ({to_persian_digits(str(filters['span_days']))} روز)"
    filter_parts = []
    if filters.get("category_name"):
        filter_parts.append(f"دسته: {filters['category_name']}")
    if filters.get("product_name"):
        filter_parts.append(f"محصول: {filters['product_name']}")
    if filters.get("payment_method"):
        method_map = {
            "pos_terminal": "کارت‌خوان",
            "cash": "نقدی",
            "card_to_card": "کارت‌به‌کارت",
            "mixed": "ترکیبی",
            "unpaid": "تسویه‌نشده",
        }
        filter_parts.append(f"پرداخت: {method_map.get(filters['payment_method'], filters['payment_method'])}")
    if filters.get("expense_scope") and filters["expense_scope"] != "all":
        scope_fa = "کافه" if filters["expense_scope"] == "cafe" else "رویداد"
        filter_parts.append(f"هزینه: {scope_fa}")

    # Left-aligned metadata (no extra box!)
    meta_block: list[Flowable] = [
        RTLText("بازه گزارش", font_name=FONT_SEMIBOLD, font_size=7.8, leading=11.0, color=ANTIQUE_GOLD, align=TA_LEFT),
        RTLText(period_line, font_name=FONT_BOLD, font_size=9.2, leading=13.2, color=ROYAL_NAVY, align=TA_LEFT),
        RTLText(f"تاریخ تهیه: {generated_jalali}", font_name=FONT_REGULAR, font_size=8.0, leading=11.5, color=INK_MUTED, align=TA_LEFT),
    ]
    if filter_parts:
        meta_block.append(
            RTLText(" · ".join(filter_parts), font_name=FONT_REGULAR, font_size=7.6, leading=10.8, color=COBALT, align=TA_LEFT)
        )

    # Right-aligned brand identity
    title_block: list[Flowable] = [
        RTLText("خانه سینادیا", font_name=FONT_BOLD, font_size=17.0, leading=22.0, color=ROYAL_NAVY),
        RTLText("گزارش مالی مدیریتی — فروش، هزینه‌ها و تراز عملیاتی", font_name=FONT_REGULAR, font_size=9.0, leading=13.0, color=INK_SECONDARY),
    ]

    # Exact original Sinadia logo (1:1 aspect ratio, 18 mm x 18 mm)
    logo: Flowable = (
        RLImage(str(LOGO_PATH), width=18 * mm, height=18 * mm, kind="proportional", mask="auto")
        if LOGO_PATH.is_file()
        else Spacer(18 * mm, 18 * mm)
    )

    masthead = Table(
        [[meta_block, title_block, logo]],
        colWidths=[58.0 * mm, CONTENT_W - 58.0 * mm - 20.0 * mm, 20.0 * mm],
    )
    masthead.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (2, 0), (2, 0), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (1, 0), (1, 0), 4),
            ]
        )
    )

    return [masthead, Spacer(1, 2.0 * mm), BrandRule(CONTENT_W), Spacer(1, 4.5 * mm)]


def _build_executive_summary(report: dict) -> list[Flowable]:
    """10-second executive hierarchy on Page 1:
    - Tier 1: Hero Approximate Operating Balance (full 174 mm width, strongest visual weight)
    - Tier 2: Three equal-width (56 mm), equal-height (25 mm) KPI cards with exact 3 mm gutters
    """
    sales = report["sales"]
    expenses = report["expenses"]
    overview = report["operating_overview"]
    comparison = report["comparison"]

    balance = int(overview["approximate_operating_balance_toman"])
    if balance > 0:
        bal_color = SEMANTIC_POSITIVE
        bal_bg = SEMANTIC_POSITIVE_BG
        bal_status = "وضعیت: مثبت"
    elif balance < 0:
        bal_color = SEMANTIC_NEGATIVE
        bal_bg = SEMANTIC_NEGATIVE_BG
        bal_status = "وضعیت: منفی"
    else:
        bal_color = ROYAL_NAVY
        bal_bg = SURFACE_WHITE
        bal_status = "وضعیت: متعادل"

    bal_delta = int(comparison.get("operating_balance_delta_toman", 0))
    prev_period_str = f"دوره قبل ({comparison['previous_date_from_jalali']} تا {comparison['previous_date_to_jalali']})"

    # Tier 1: Hero Operating Balance Strip (exact 174 mm width)
    hero_left = [
        RTLText(bal_status, font_name=FONT_BOLD, font_size=9.2, leading=13.0, color=bal_color, align=TA_LEFT),
        RTLText(
            f"تغییر نسبت به دوره قبل: {format_signed_toman_fa(bal_delta)}",
            font_name=FONT_REGULAR,
            font_size=8.2,
            leading=12.0,
            color=INK_SECONDARY,
            align=TA_LEFT,
        ),
        RTLText(prev_period_str, font_name=FONT_REGULAR, font_size=7.6, leading=11.0, color=INK_MUTED, align=TA_LEFT),
    ]
    hero_right = [
        RTLText("تراز عملیاتی تقریبی (فروش خالص منهای هزینه‌های فعال)", font_name=FONT_SEMIBOLD, font_size=9.0, leading=12.8, color=INK_SECONDARY),
        RTLText(format_toman_fa(balance), font_name=FONT_BOLD, font_size=19.5, leading=25.0, color=bal_color),
    ]
    hero = Table(
        [[hero_left, hero_right]],
        colWidths=[66.0 * mm, CONTENT_W - 66.0 * mm],
    )
    hero.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), bal_bg),
                ("LINEABOVE", (0, 0), (-1, 0), 2.0, bal_color),
                ("LINEBELOW", (0, 0), (-1, -1), 0.6, RULE_LIGHT),
                ("LINEAFTER", (1, 0), (1, 0), 2.6, bal_color),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (1, 0), (1, 0), 9),
                ("LEFTPADDING", (0, 0), (0, 0), 9),
                ("LEFTPADDING", (1, 0), (1, 0), 4),
                ("RIGHTPADDING", (0, 0), (0, 0), 4),
            ]
        )
    )

    # Tier 2: Strict 3-Column Equal-Width, Equal-Height KPI Row (56 + 3 + 56 + 3 + 56 = 174 mm exact)
    gutter = 3.0 * mm
    card_w = (CONTENT_W - 2.0 * gutter) / 3.0  # Exact 56.0 mm

    def _uniform_kpi(label: str, value: str, sub: str, *, accent, value_color, value_size: float = 13.5) -> Table:
        t = Table(
            [
                [RTLText(label, font_name=FONT_SEMIBOLD, font_size=8.2, leading=11.5, color=INK_SECONDARY)],
                [RTLText(value, font_name=FONT_BOLD, font_size=value_size, leading=18.0, color=value_color)],
                [RTLText(sub, font_name=FONT_REGULAR, font_size=7.5, leading=10.8, color=INK_MUTED)],
            ],
            colWidths=[card_w],
            rowHeights=[6.5 * mm, 9.5 * mm, 8.0 * mm],
        )
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), SURFACE_WHITE),
                    ("LINEABOVE", (0, 0), (-1, 0), 1.8, accent),
                    ("LINEBELOW", (0, -1), (-1, -1), 0.5, RULE_LIGHT),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("TOPPADDING", (0, 0), (-1, -1), 2),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                    ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ]
            )
        )
        return t

    net_pct = comparison.get("net_sales_delta_percent")
    if net_pct is not None and net_pct != 0:
        sales_sub = f"{to_persian_digits(str(abs(net_pct)))}٪ {'رشد' if net_pct > 0 else 'کاهش'} نسبت به دوره قبل"
    else:
        sales_sub = f"تغییر: {format_signed_toman_fa(comparison['net_sales_delta_toman'])}"

    exp_sub = f"کافه {to_persian_digits(str(expenses.get('cafe_expenses_count', 0)))} مورد · رویداد {to_persian_digits(str(expenses.get('event_expenses_count', 0)))} مورد"
    inv_sub = f"میانگین: {format_toman_fa(sales['average_purchase_toman'])}"

    # RTL order: Right = Sales (Cobalt), Center = Expenses (Amber), Left = Invoices (Neutral)
    kpi_row = Table(
        [
            [
                _uniform_kpi(
                    "تعداد فاکتورهای فعال",
                    f"{to_persian_digits(str(sales['active_purchase_count']))} فاکتور",
                    inv_sub,
                    accent=SEMANTIC_NEUTRAL,
                    value_color=SEMANTIC_NEUTRAL,
                    value_size=12.8,
                ),
                "",
                _uniform_kpi(
                    "جمع کل هزینه‌های فعال",
                    format_toman_fa(expenses["total_expenses_toman"]),
                    exp_sub,
                    accent=SEMANTIC_EXPENSE,
                    value_color=SEMANTIC_EXPENSE,
                ),
                "",
                _uniform_kpi(
                    "فروش خالص وصول‌شده",
                    format_toman_fa(sales["net_sales_toman"]),
                    sales_sub,
                    accent=SEMANTIC_SALES,
                    value_color=SEMANTIC_SALES,
                ),
            ]
        ],
        colWidths=[card_w, gutter, card_w, gutter, card_w],
    )
    kpi_row.setStyle(
        TableStyle(
            [
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )

    # Concise, unboxed footnote clarifying approximate operating balance
    footnote = RTLText(
        f"توضیح: {overview['disclaimer']}",
        font_name=FONT_REGULAR,
        font_size=7.6,
        leading=11.2,
        color=INK_MUTED,
    )

    return [hero, Spacer(1, 3.0 * mm), kpi_row, Spacer(1, 2.5 * mm), footnote, Spacer(1, 5.0 * mm)]


def _section_heading(number_fa: str, title: str, subtitle: str = "") -> Table:
    """Clean, unboxed section title with single antique-gold underline aligned to CONTENT_W."""
    blocks: list[Flowable] = [
        RTLText(f"{number_fa}. {title}", font_name=FONT_BOLD, font_size=10.8, leading=14.8, color=ROYAL_NAVY)
    ]
    if subtitle:
        blocks.append(RTLText(subtitle, font_name=FONT_REGULAR, font_size=7.9, leading=11.2, color=INK_MUTED))

    tbl = Table([[blocks]], colWidths=[CONTENT_W])
    tbl.setStyle(
        TableStyle(
            [
                ("LINEBELOW", (0, 0), (-1, -1), 0.75, ANTIQUE_GOLD),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.0),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    tbl.keepWithNext = True
    return tbl


def _editorial_table(
    rows: list[list[Flowable]],
    col_widths: list[float],
    *,
    highlight_rows: list[int] | None = None,
    zebra: bool = True,
) -> Table:
    """Open editorial financial table: horizontal hairlines only, zero heavy outer boxes or vertical grids."""
    tbl = Table(rows, colWidths=col_widths, repeatRows=1, splitByRow=1)
    style_cmds: list[tuple] = [
        ("BACKGROUND", (0, 0), (-1, 0), CREAM_SOFT),
        ("LINEABOVE", (0, 0), (-1, 0), 1.1, ROYAL_NAVY),
        ("LINEBELOW", (0, 0), (-1, 0), 0.7, GOLD_MUTED),
        ("LINEBELOW", (0, 1), (-1, -1), 0.35, RULE_LIGHT),
        ("LINEBELOW", (0, -1), (-1, -1), 0.8, GOLD_MUTED),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, 0), 5.0),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 5.0),
        ("TOPPADDING", (0, 1), (-1, -1), 4.2),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 4.2),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 4.5),
    ]
    if zebra:
        style_cmds.append(("ROWBACKGROUNDS", (0, 1), (-1, -1), [SURFACE_WHITE, CREAM_ALT]))
    else:
        style_cmds.append(("BACKGROUND", (0, 1), (-1, -1), SURFACE_WHITE))

    for r_idx in highlight_rows or []:
        style_cmds.append(("BACKGROUND", (0, r_idx), (-1, r_idx), CREAM_SOFT))
        style_cmds.append(("LINEABOVE", (0, r_idx), (-1, r_idx), 0.55, GOLD_MUTED))
        style_cmds.append(("LINEBELOW", (0, r_idx), (-1, r_idx), 0.55, GOLD_MUTED))

    tbl.setStyle(TableStyle(style_cmds))
    return tbl


def _hdr(text: str, align: int = TA_RIGHT) -> RTLText:
    return RTLText(text, font_name=FONT_SEMIBOLD, font_size=8.4, leading=11.8, color=ROYAL_NAVY, align=align)


def _cell(text: str, *, bold: bool = False, color=INK_DARK, align: int = TA_RIGHT, size: float = 8.5) -> RTLText:
    return RTLText(
        text,
        font_name=FONT_SEMIBOLD if bold else FONT_REGULAR,
        font_size=size,
        leading=round(size * 1.42, 2),
        color=color,
        align=align,
    )


def _build_trend_chart(daily_trend: list[dict]) -> Drawing:
    """Simplified semantic vector bar chart: Sales (Cobalt) vs Expenses (Warm Amber), aligned to 174 mm."""
    width = CONTENT_W
    height = 50 * mm
    d = Drawing(width, height)

    # Clean white surface with subtle top/bottom rules only (no heavy 4-sided box)
    d.add(Rect(0, 0, width, height, fillColor=SURFACE_WHITE, strokeColor=None, strokeWidth=0))
    d.add(Line(0, height, width, height, strokeColor=RULE_LIGHT, strokeWidth=0.6))
    d.add(Line(0, 0, width, 0, strokeColor=RULE_LIGHT, strokeWidth=0.6))

    # Compact legend at top-right
    legend_y = height - 6.8 * mm
    d.add(Rect(width - 6 * mm, legend_y, 3.0 * mm, 2.5 * mm, fillColor=SEMANTIC_SALES, strokeColor=None, strokeWidth=0))
    d.add(
        String(
            width - 8 * mm,
            legend_y + 0.3 * mm,
            fa_rtl("فروش خالص"),
            fontName=FONT_SEMIBOLD,
            fontSize=7.8,
            fillColor=SEMANTIC_SALES,
            textAnchor="end",
        )
    )
    d.add(Rect(width - 31 * mm, legend_y, 3.0 * mm, 2.5 * mm, fillColor=SEMANTIC_EXPENSE, strokeColor=None, strokeWidth=0))
    d.add(
        String(
            width - 33 * mm,
            legend_y + 0.3 * mm,
            fa_rtl("هزینه‌های فعال"),
            fontName=FONT_SEMIBOLD,
            fontSize=7.8,
            fillColor=SEMANTIC_EXPENSE,
            textAnchor="end",
        )
    )

    plot_left = 13.5 * mm
    plot_right = width - 4.0 * mm
    plot_bottom = 9.5 * mm
    plot_top = height - 11.0 * mm
    plot_w = plot_right - plot_left
    plot_h = plot_top - plot_bottom

    max_val = max(
        [max(int(row["net_sales_toman"]), int(row["expenses_toman"])) for row in daily_trend] + [1]
    )

    for step in range(4):
        frac = step / 3.0
        y = plot_bottom + frac * plot_h
        d.add(
            Line(
                plot_left,
                y,
                plot_right,
                y,
                strokeColor=RULE_LIGHT if step > 0 else GOLD_MUTED,
                strokeWidth=0.4 if step > 0 else 0.7,
            )
        )
        val = round(max_val * frac)
        d.add(
            String(
                plot_left - 2.0 * mm,
                y - 1.0 * mm,
                fa_rtl(_format_compact_toman_axis(val)),
                fontName=FONT_REGULAR,
                fontSize=7.0,
                fillColor=INK_MUTED,
                textAnchor="end",
            )
        )

    n = len(daily_trend)
    slot_w = plot_w / max(n, 1)
    pair_w = min(slot_w * 0.72, 7.0 * mm)
    bar_w = max(pair_w * 0.46, 1.1 * mm)
    gap_w = max(pair_w * 0.08, 0.35 * mm)
    tick_every = max(1, (n + 5) // 6)

    for idx, row in enumerate(daily_trend):
        center_x = plot_left + (idx + 0.5) * slot_w
        sales_h = (max(0, int(row["net_sales_toman"])) / max_val) * plot_h
        exp_h = (max(0, int(row["expenses_toman"])) / max_val) * plot_h

        if sales_h > 0.3:
            d.add(Rect(center_x - bar_w - gap_w / 2, plot_bottom, bar_w, sales_h, fillColor=SEMANTIC_SALES, strokeColor=None, strokeWidth=0))
        if exp_h > 0.3:
            d.add(Rect(center_x + gap_w / 2, plot_bottom, bar_w, exp_h, fillColor=SEMANTIC_EXPENSE, strokeColor=None, strokeWidth=0))

        if idx % tick_every == 0 or idx == n - 1:
            short_date = row["date_jalali"][5:] if len(row["date_jalali"]) >= 10 else row["date_jalali"]
            d.add(
                String(
                    center_x,
                    plot_bottom - 4.2 * mm,
                    fa_rtl(short_date),
                    fontName=FONT_REGULAR,
                    fontSize=6.8,
                    fillColor=INK_MUTED,
                    textAnchor="middle",
                )
            )

    return d


# ---------------------------------------------------------------------------
# Main Public Renderer
# ---------------------------------------------------------------------------


def render_financial_report_pdf(report: dict) -> bytes:
    """Render the financial dashboard report dict as a clean, management-first Persian RTL A4 PDF."""
    _ensure_fonts()
    buffer = BytesIO()

    filters = report["filters"]
    sales = report["sales"]
    expenses = report["expenses"]
    overview = report["operating_overview"]
    comparison = report["comparison"]
    refunds = sales.get("refunds_and_cancellations", {})

    period_label = f"بازه گزارش: {filters['date_from_jalali']} تا {filters['date_to_jalali']}"
    generated_jalali = report.get("generated_at_jalali", "")

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=MARGIN_X,
        leftMargin=MARGIN_X,
        topMargin=MARGIN_TOP,
        bottomMargin=MARGIN_BOTTOM,
        title="Sinadia Financial Management Report",
        author="Sinadia Art Gallery",
    )

    story: list[Flowable] = []

    # Page 1: Clean Masthead + 10-Second Executive Summary (Hero Balance + 3 Semantic KPI Cards)
    story.extend(_build_masthead(report))
    story.extend(_build_executive_summary(report))

    # Section 1: Concise Financial Breakdown (Sales, Refunds, Expenses, Operating Balance)
    bal_val = int(overview["approximate_operating_balance_toman"])
    bal_semantic = SEMANTIC_POSITIVE if bal_val > 0 else (SEMANTIC_NEGATIVE if bal_val < 0 else ROYAL_NAVY)

    summary_rows = [
        [_hdr("مبلغ", align=TA_LEFT), _hdr("شاخص مالی")],
        [_cell(format_toman_fa(sales["subtotal_toman"]), align=TA_LEFT), _cell("جمع کل ناخالص فروش")],
        [_cell(format_toman_fa(sales["total_discount_toman"]), align=TA_LEFT), _cell("مجموع تخفیف‌ها (محصول و فاکتور)")],
        [_cell(format_toman_fa(sales["paid_amount_toman"]), align=TA_LEFT), _cell("مبلغ وصول‌شده از خریدها")],
        [
            _cell(
                format_toman_fa(sales["refunded_amount_toman"]),
                color=SEMANTIC_NEGATIVE if sales["refunded_amount_toman"] > 0 else INK_DARK,
                align=TA_LEFT,
            ),
            _cell(
                f"مجموع استردادها ({to_persian_digits(str(refunds.get('full_refund_count', 0)))} کامل · "
                f"{to_persian_digits(str(refunds.get('partial_refund_count', 0)))} جزئی)"
            ),
        ],
        [_cell(format_toman_fa(sales["net_sales_toman"]), bold=True, color=SEMANTIC_SALES, align=TA_LEFT), _cell("فروش خالص وصول‌شده", bold=True, color=SEMANTIC_SALES)],
        [_cell(format_toman_fa(expenses["cafe_expenses_toman"]), align=TA_LEFT), _cell(f"هزینه‌های فعال کافه ({to_persian_digits(str(expenses.get('cafe_expenses_count', 0)))} مورد)")],
        [_cell(format_toman_fa(expenses["event_expenses_toman"]), align=TA_LEFT), _cell(f"هزینه‌های فعال رویدادها ({to_persian_digits(str(expenses.get('event_expenses_count', 0)))} مورد)")],
        [_cell(format_toman_fa(expenses["total_expenses_toman"]), bold=True, color=SEMANTIC_EXPENSE, align=TA_LEFT), _cell("جمع کل هزینه‌های فعال", bold=True, color=SEMANTIC_EXPENSE)],
        [_cell(format_toman_fa(bal_val), bold=True, color=bal_semantic, align=TA_LEFT), _cell("تراز عملیاتی تقریبی", bold=True, color=bal_semantic)],
    ]
    summary_table = _editorial_table(
        summary_rows,
        col_widths=[62.0 * mm, CONTENT_W - 62.0 * mm],
        highlight_rows=[5, 8, 9],
        zebra=False,
    )
    story.append(
        KeepTogether(
            [
                _section_heading("۱", "خلاصه فروش و هزینه‌ها"),
                Spacer(1, 2.0 * mm),
                summary_table,
                Spacer(1, 5.0 * mm),
            ]
        )
    )

    # Section 2: Payment Method Breakdown (fits cleanly on Page 1 alongside Section 1)
    pay_rows: list[list[Flowable]] = [
        [
            _hdr("نمودار سهم", align=TA_CENTER),
            _hdr("سهم", align=TA_CENTER),
            _hdr("تعداد", align=TA_CENTER),
            _hdr("مبلغ", align=TA_LEFT),
            _hdr("روش پرداخت"),
        ]
    ]
    for item in report.get("payment_breakdown", []):
        pay_rows.append(
            [
                ShareBar(item["share_percent"], width=24 * mm),
                _cell(f"{to_persian_digits(str(item['share_percent']))}٪", align=TA_CENTER),
                _cell(to_persian_digits(str(item["entry_count"])), align=TA_CENTER),
                _cell(format_toman_fa(item["amount_toman"]), align=TA_LEFT),
                _cell(item["label"], bold=True, color=INK_DARK),
            ]
        )
    pay_table = _editorial_table(
        pay_rows,
        col_widths=[28.0 * mm, 18.0 * mm, 18.0 * mm, 52.0 * mm, CONTENT_W - 116.0 * mm],
        zebra=False,
    )
    pay_notes: list[Flowable] = []
    mixed_count = int(report.get("mixed_purchase_count", 0))
    peak_hour = report.get("peak_hour")
    note_parts = []
    if mixed_count > 0:
        note_parts.append(f"پرداخت ترکیبی: {to_persian_digits(str(mixed_count))} فاکتور")
    if peak_hour:
        note_parts.append(
            f"ساعت اوج فروش: {peak_hour['label']} ({to_persian_digits(str(peak_hour['purchase_count']))} خرید · {format_toman_fa(peak_hour['net_sales_toman'])})"
        )
    if note_parts:
        pay_notes.append(Spacer(1, 1.8 * mm))
        pay_notes.append(RTLText("  ·  ".join(note_parts), font_name=FONT_REGULAR, font_size=8.0, color=INK_MUTED))

    story.append(
        KeepTogether(
            [
                _section_heading("۲", "تفکیک روش‌های پرداخت"),
                Spacer(1, 2.0 * mm),
                pay_table,
                *pay_notes,
                Spacer(1, 5.5 * mm),
            ]
        )
    )

    section_no = 3

    # Section 3: Daily Sales vs. Expenses Comparison Chart (multi-day reports only)
    daily_trend = report.get("daily_trend") or []
    if len(daily_trend) >= 2:
        story.append(
            KeepTogether(
                [
                    _section_heading(
                        to_persian_digits(str(section_no)),
                        "مقایسه روزانه فروش و هزینه‌ها",
                    ),
                    Spacer(1, 2.0 * mm),
                    _build_trend_chart(daily_trend),
                    Spacer(1, 5.5 * mm),
                ]
            )
        )
        section_no += 1

    # Section 4: Category Performance
    top_categories = report.get("top_categories") or []
    if top_categories:
        cat_rows = [
            [
                _hdr("فروش خالص", align=TA_LEFT),
                _hdr("تعداد فاکتور", align=TA_CENTER),
                _hdr("تعداد قلم", align=TA_CENTER),
                _hdr("دسته‌بندی منو"),
            ]
        ]
        for cat in top_categories:
            cat_rows.append(
                [
                    _cell(format_toman_fa(cat["net_toman"]), align=TA_LEFT),
                    _cell(to_persian_digits(str(cat["order_count"])), align=TA_CENTER),
                    _cell(to_persian_digits(str(cat["quantity_sold"])), align=TA_CENTER),
                    _cell(cat["category_name"], bold=True, color=INK_DARK),
                ]
            )
        cat_table = _editorial_table(cat_rows, col_widths=[48.0 * mm, 26.0 * mm, 24.0 * mm, CONTENT_W - 98.0 * mm])
        story.append(
            KeepTogether(
                [
                    _section_heading(to_persian_digits(str(section_no)), "عملکرد دسته‌بندی‌های منو"),
                    Spacer(1, 2.0 * mm),
                    cat_table,
                    Spacer(1, 5.5 * mm),
                ]
            )
        )
        section_no += 1

    # Section 5: Top-Selling Products (repeatable headers, never orphaned)
    story.append(CondPageBreak(36 * mm))
    story.append(_section_heading(to_persian_digits(str(section_no)), "پرفروش‌ترین محصولات"))
    story.append(Spacer(1, 2.0 * mm))
    top_products = report.get("top_products") or []
    if top_products:
        prod_rows = [
            [
                _hdr("فروش خالص", align=TA_LEFT),
                _hdr("تعداد", align=TA_CENTER),
                _hdr("دسته‌بندی"),
                _hdr("نام محصول"),
            ]
        ]
        for prod in top_products:
            prod_rows.append(
                [
                    _cell(format_toman_fa(prod["net_toman"]), align=TA_LEFT),
                    _cell(to_persian_digits(str(prod["quantity_sold"])), align=TA_CENTER),
                    _cell(prod["category_name"], color=INK_MUTED),
                    _cell(prod["product_name"], bold=True, color=INK_DARK),
                ]
            )
        prod_table = _editorial_table(prod_rows, col_widths=[42.0 * mm, 18.0 * mm, 44.0 * mm, CONTENT_W - 104.0 * mm])
        story.append(prod_table)
    else:
        story.append(RTLText("در بازه انتخابی فروش محصولی ثبت نشده است.", font_size=8.5, color=INK_MUTED))
    story.append(Spacer(1, 5.5 * mm))
    section_no += 1

    # Section 6: Expense Categories
    story.append(CondPageBreak(36 * mm))
    story.append(_section_heading(to_persian_digits(str(section_no)), "تحلیل هزینه‌ها بر اساس دسته‌بندی"))
    story.append(Spacer(1, 2.0 * mm))
    exp_by_cat = expenses.get("by_category") or []
    if exp_by_cat:
        exp_rows = [
            [
                _hdr("مبلغ کل", align=TA_LEFT),
                _hdr("تعداد", align=TA_CENTER),
                _hdr("حوزه", align=TA_CENTER),
                _hdr("دسته‌بندی هزینه"),
            ]
        ]
        for row in exp_by_cat:
            exp_rows.append(
                [
                    _cell(format_toman_fa(row["total_toman"]), align=TA_LEFT, color=SEMANTIC_EXPENSE, bold=True),
                    _cell(to_persian_digits(str(row["count"])), align=TA_CENTER),
                    _cell(row["scope_label"], align=TA_CENTER, color=INK_SECONDARY),
                    _cell(row["category_name"], bold=True, color=INK_DARK),
                ]
            )
        exp_table = _editorial_table(exp_rows, col_widths=[44.0 * mm, 18.0 * mm, 24.0 * mm, CONTENT_W - 86.0 * mm])
        story.append(exp_table)
    else:
        story.append(RTLText("در بازه انتخابی هزینه فعالی ثبت نشده است.", font_size=8.5, color=INK_MUTED))
    story.append(Spacer(1, 5.5 * mm))
    section_no += 1

    # Section 7: Busy Sales Hours
    busy_hours = report.get("busy_hours") or []
    if busy_hours:
        hour_rows = [
            [
                _hdr("فروش خالص", align=TA_LEFT),
                _hdr("تعداد خرید", align=TA_CENTER),
                _hdr("بازه ساعتی (تهران)"),
            ]
        ]
        for h_row in busy_hours:
            hour_rows.append(
                [
                    _cell(format_toman_fa(h_row["net_sales_toman"]), align=TA_LEFT),
                    _cell(to_persian_digits(str(h_row["purchase_count"])), align=TA_CENTER),
                    _cell(h_row["label"], bold=True, color=INK_DARK),
                ]
            )
        hour_table = _editorial_table(hour_rows, col_widths=[56.0 * mm, 32.0 * mm, CONTENT_W - 88.0 * mm])
        story.append(
            KeepTogether(
                [
                    _section_heading(to_persian_digits(str(section_no)), "ساعات پرتردد فروش"),
                    Spacer(1, 2.0 * mm),
                    hour_table,
                    Spacer(1, 5.5 * mm),
                ]
            )
        )
        section_no += 1

    # Section 8: Daily Financial Ledger (multi-day reports)
    if len(daily_trend) >= 2:
        story.append(CondPageBreak(40 * mm))
        story.append(_section_heading(to_persian_digits(str(section_no)), "جزئیات روزانه فروش و هزینه‌ها"))
        story.append(Spacer(1, 2.0 * mm))
        day_rows = [
            [
                _hdr("تراز روزانه", align=TA_LEFT),
                _hdr("هزینه‌ها", align=TA_LEFT),
                _hdr("فروش خالص", align=TA_LEFT),
                _hdr("خریدها", align=TA_CENTER),
                _hdr("تاریخ (شمسی)", align=TA_CENTER),
            ]
        ]
        for row in daily_trend:
            day_bal = int(row["net_sales_toman"]) - int(row["expenses_toman"])
            d_color = SEMANTIC_POSITIVE if day_bal > 0 else (SEMANTIC_NEGATIVE if day_bal < 0 else INK_DARK)
            day_rows.append(
                [
                    _cell(format_toman_fa(day_bal), align=TA_LEFT, color=d_color, bold=True, size=8.2),
                    _cell(format_toman_fa(row["expenses_toman"]), align=TA_LEFT, color=SEMANTIC_EXPENSE, size=8.2),
                    _cell(format_toman_fa(row["net_sales_toman"]), align=TA_LEFT, color=SEMANTIC_SALES, size=8.2),
                    _cell(to_persian_digits(str(row["purchase_count"])), align=TA_CENTER, size=8.2),
                    _cell(row["date_jalali"], align=TA_CENTER, bold=True, color=INK_DARK, size=8.2),
                ]
            )
        day_table = _editorial_table(day_rows, col_widths=[40.0 * mm, 38.0 * mm, 40.0 * mm, 20.0 * mm, CONTENT_W - 138.0 * mm])
        story.append(day_table)

    doc.build(
        story,
        onFirstPage=_paint_ivory_background,
        onLaterPages=_paint_ivory_background,
        canvasmaker=lambda *args, **kwargs: SinadiaNumberedCanvas(
            *args,
            generated_jalali=generated_jalali,
            period_label=period_label,
            **kwargs,
        ),
    )
    return buffer.getvalue()
