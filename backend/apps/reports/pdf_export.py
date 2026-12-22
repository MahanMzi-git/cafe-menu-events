"""Persian RTL Heritage Editorial PDF financial report generator for Sinadia (PR10).

Art Direction: Traditional Persian x Refined Modern Editorial x Nostalgic Iranian Cafe
- Dominant Brand Colors: Royal Navy (#16325B) & Iranian Cobalt (#1F4A84)
- Paper & Surfaces: Warm Ivory Paper (#FAF6EE), Cream Stationery (#F5EDE0),
  Soft Lapis Ledger Header (#E6EEF7), Crisp White (#FFFFFF)
- Restrained Accents: Antique Gold (#B58C44) hairlines, stepped Iranian tilework corners,
  and subtle Persian diamond medallions
- Typography: Bundled Vazirmatn TTF (Regular / SemiBold / Bold) with 100% Arabic Presentation
  Forms coverage (0 missing Persian glyphs), arabic-reshaper + python-bidi, and logical-first
  multi-line RTL wrapping so multi-line paragraphs never reverse line order.
- Brand Mark: Exact original sinadia-logo-blue.png (1:1 aspect ratio, unedited).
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
# Sinadia Heritage Editorial Color Tokens (aligned with design-system.css)
# ---------------------------------------------------------------------------

ROYAL_NAVY = colors.HexColor("#16325B")
COBALT = colors.HexColor("#1F4A84")
LAPIS_HEADER = colors.HexColor("#E6EEF7")
LAPIS_TINT = colors.HexColor("#EEF4FA")
IVORY_PAPER = colors.HexColor("#FAF6EE")
CREAM_STATIONERY = colors.HexColor("#F5EDE0")
CREAM_PANEL = colors.HexColor("#F3EBDC")
CREAM_ROW = colors.HexColor("#F8F3E9")
SURFACE_WHITE = colors.HexColor("#FFFFFF")
ANTIQUE_GOLD = colors.HexColor("#B58C44")
GOLD_HAIRLINE = colors.HexColor("#D6C098")
WOOD_BORDER = colors.HexColor("#DFD3BF")
INK_DARK = colors.HexColor("#1C2633")
INK_MUTED = colors.HexColor("#5A6573")
BURGUNDY_MUTED = colors.HexColor("#8C2D2D")

PAGE_W, PAGE_H = A4
MARGIN_X = 17.5 * mm
MARGIN_TOP = 20.5 * mm
MARGIN_BOTTOM = 20.5 * mm
CONTENT_W = PAGE_W - (2 * MARGIN_X)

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
        font_size: float = 9.2,
        leading: float | None = None,
        color=INK_DARK,
        align: int = TA_RIGHT,
        space_after: float = 0,
    ) -> None:
        super().__init__()
        self.text = str(text or "")
        self.font_name = font_name
        self.font_size = font_size
        self.leading = leading if leading is not None else round(font_size * 1.46, 2)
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


# ---------------------------------------------------------------------------
# Restrained Persian Geometric Vector Ornaments
# ---------------------------------------------------------------------------


def _draw_diamond(c: rl_canvas.Canvas, cx: float, cy: float, r: float, *, fill=ANTIQUE_GOLD, stroke=ROYAL_NAVY, lw: float = 0.45) -> None:
    path = c.beginPath()
    path.moveTo(cx, cy + r)
    path.lineTo(cx + r, cy)
    path.lineTo(cx, cy - r)
    path.lineTo(cx - r, cy)
    path.close()
    c.setFillColor(fill)
    c.setStrokeColor(stroke)
    c.setLineWidth(lw)
    c.drawPath(path, fill=1, stroke=1 if lw > 0 else 0)


class OrnamentalDivider(Flowable):
    """Iranian cobalt & antique gold editorial rule with a delicate central tilework medallion."""

    def __init__(self, width: float = CONTENT_W, *, double: bool = True) -> None:
        super().__init__()
        self._width = width
        self._double = double
        self.height = 5.6 * mm if double else 3.2 * mm

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        self._width = min(self._width, availWidth)
        return (self._width, self.height)

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        mid_x = self._width / 2.0
        mid_y = self.height / 2.0
        gap = 7.2 * mm

        # Outer cobalt rule
        c.setStrokeColor(COBALT)
        c.setLineWidth(0.85 if self._double else 0.55)
        y_top = mid_y + (0.65 * mm if self._double else 0)
        c.line(0, y_top, mid_x - gap, y_top)
        c.line(mid_x + gap, y_top, self._width, y_top)

        # Secondary antique gold rule
        if self._double:
            c.setStrokeColor(ANTIQUE_GOLD)
            c.setLineWidth(0.5)
            y_bot = mid_y - 0.65 * mm
            c.line(0, y_bot, mid_x - gap, y_bot)
            c.line(mid_x + gap, y_bot, self._width, y_bot)

        # Central delicate Persian 3-diamond tilework motif
        _draw_diamond(c, mid_x, mid_y, 1.85 * mm, fill=ANTIQUE_GOLD, stroke=ROYAL_NAVY, lw=0.5)
        _draw_diamond(c, mid_x, mid_y, 0.72 * mm, fill=IVORY_PAPER, stroke=ROYAL_NAVY, lw=0.0)
        _draw_diamond(c, mid_x - 3.9 * mm, mid_y, 0.95 * mm, fill=COBALT, stroke=COBALT, lw=0.0)
        _draw_diamond(c, mid_x + 3.9 * mm, mid_y, 0.95 * mm, fill=COBALT, stroke=COBALT, lw=0.0)
        c.setFillColor(ANTIQUE_GOLD)
        c.circle(mid_x - 6.0 * mm, mid_y, 0.45 * mm, fill=1, stroke=0)
        c.circle(mid_x + 6.0 * mm, mid_y, 0.45 * mm, fill=1, stroke=0)
        c.restoreState()


class SectionMedallion(Flowable):
    """Miniature Persian geometric diamond emblem anchoring each heritage section heading."""

    def __init__(self) -> None:
        super().__init__()
        self.width = 4.6 * mm
        self.height = 4.6 * mm

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        cx, cy = self.width / 2.0, self.height / 2.0
        _draw_diamond(c, cx, cy, 1.95 * mm, fill=COBALT, stroke=ROYAL_NAVY, lw=0.45)
        _draw_diamond(c, cx, cy, 0.95 * mm, fill=ANTIQUE_GOLD, stroke=ANTIQUE_GOLD, lw=0.0)
        c.restoreState()


class EndColophon(Flowable):
    """Restrained printed-ledger closing ornament at the end of the report."""

    def __init__(self, width: float = CONTENT_W) -> None:
        super().__init__()
        self._width = width
        self.height = 8.5 * mm

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        self._width = min(self._width, availWidth)
        return (self._width, self.height)

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        mid_x = self._width / 2.0
        mid_y = self.height / 2.0
        label = fa_rtl("خانه سینادیا  ·  پایان دفتر گزارش مالی")
        text_w = pdfmetrics.stringWidth(label, FONT_REGULAR, 7.8)
        half_gap = text_w / 2.0 + 7.0 * mm

        c.setStrokeColor(GOLD_HAIRLINE)
        c.setLineWidth(0.55)
        c.line(18 * mm, mid_y, mid_x - half_gap, mid_y)
        c.line(mid_x + half_gap, mid_y, self._width - 18 * mm, mid_y)

        _draw_diamond(c, mid_x - half_gap + 2.2 * mm, mid_y, 1.0 * mm, fill=ANTIQUE_GOLD, stroke=ROYAL_NAVY, lw=0.35)
        _draw_diamond(c, mid_x + half_gap - 2.2 * mm, mid_y, 1.0 * mm, fill=ANTIQUE_GOLD, stroke=ROYAL_NAVY, lw=0.35)

        c.setFont(FONT_REGULAR, 7.8)
        c.setFillColor(INK_MUTED)
        c.drawCentredString(mid_x, mid_y - 0.95 * mm, label)
        c.restoreState()


class ShareBar(Flowable):
    """Minimalist cobalt horizontal share indicator bar for payment breakdown cells."""

    def __init__(self, percent: float, width: float = 24 * mm, height: float = 3.2 * mm) -> None:
        super().__init__()
        self.percent = max(0.0, min(100.0, float(percent)))
        self.width = width
        self.height = height

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setFillColor(CREAM_PANEL)
        c.setStrokeColor(GOLD_HAIRLINE)
        c.setLineWidth(0.4)
        c.roundRect(0, 0.4 * mm, self.width, self.height - 0.8 * mm, 1.2 * mm, fill=1, stroke=1)
        fill_w = (self.width * self.percent) / 100.0
        if fill_w > 0.6 * mm:
            c.setFillColor(COBALT)
            c.roundRect(self.width - fill_w, 0.4 * mm, fill_w, self.height - 0.8 * mm, 1.2 * mm, fill=1, stroke=0)
        c.restoreState()


# ---------------------------------------------------------------------------
# Two-Pass Heritage Canvas (Ivory Paper, Tilework Corners, Mini Logo, X of Y)
# ---------------------------------------------------------------------------


def _draw_persian_corner(c: rl_canvas.Canvas, x: float, y: float, sx: int, sy: int) -> None:
    """Draw a delicate multi-stepped Iranian tilework corner motif in cobalt & antique gold."""
    arm_outer = 8.0 * mm
    step1 = 2.6 * mm
    step2 = 4.5 * mm

    # Outer stepped cobalt frame notch
    c.setStrokeColor(COBALT)
    c.setLineWidth(0.95)
    p = c.beginPath()
    p.moveTo(x, y + sy * arm_outer)
    p.lineTo(x, y + sy * step1)
    p.lineTo(x + sx * step1, y + sy * step1)
    p.lineTo(x + sx * step1, y)
    p.lineTo(x + sx * arm_outer, y)
    c.drawPath(p, fill=0, stroke=1)

    # Inner antique-gold filigree echo
    c.setStrokeColor(ANTIQUE_GOLD)
    c.setLineWidth(0.55)
    p2 = c.beginPath()
    p2.moveTo(x + sx * 1.4 * mm, y + sy * (arm_outer - 1.2 * mm))
    p2.lineTo(x + sx * 1.4 * mm, y + sy * step2)
    p2.lineTo(x + sx * step2, y + sy * step2)
    p2.lineTo(x + sx * step2, y + sy * 1.4 * mm)
    p2.lineTo(x + sx * (arm_outer - 1.2 * mm), y + sy * 1.4 * mm)
    c.drawPath(p2, fill=0, stroke=1)

    # Miniature antique-gold diamond star nested inside the corner tile
    cx = x + sx * (step1 * 0.5)
    cy = y + sy * (step1 * 0.5)
    _draw_diamond(c, cx, cy, 0.95 * mm, fill=ANTIQUE_GOLD, stroke=ROYAL_NAVY, lw=0.3)

    # Subtle cobalt corner pinpoint
    c.setFillColor(COBALT)
    c.circle(x + sx * (step2 - 0.85 * mm), y + sy * (step2 - 0.85 * mm), 0.38 * mm, fill=1, stroke=0)


class SinadiaNumberedCanvas(rl_canvas.Canvas):
    """Two-pass heritage canvas with warm ivory paper, Persian tilework frame, mini logo header, and X of Y footer."""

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

        # Subtle outer cobalt & inner antique gold page border
        inset_outer = 9.0 * mm
        inset_inner = 11.2 * mm

        self.setStrokeColor(COBALT)
        self.setLineWidth(0.75)
        self.rect(inset_outer, inset_outer, PAGE_W - 2 * inset_outer, PAGE_H - 2 * inset_outer, fill=0, stroke=1)

        self.setStrokeColor(GOLD_HAIRLINE)
        self.setLineWidth(0.45)
        self.rect(inset_inner, inset_inner, PAGE_W - 2 * inset_inner, PAGE_H - 2 * inset_inner, fill=0, stroke=1)

        # Delicate Persian tilework corner ornaments on all 4 corners
        _draw_persian_corner(self, inset_outer, inset_outer, 1, 1)
        _draw_persian_corner(self, PAGE_W - inset_outer, inset_outer, -1, 1)
        _draw_persian_corner(self, inset_outer, PAGE_H - inset_outer, 1, -1)
        _draw_persian_corner(self, PAGE_W - inset_outer, PAGE_H - inset_outer, -1, -1)

        # Compact, visually connected continuation header on pages 2+
        if self._pageNumber > 1:
            hdr_line_y = PAGE_H - 18.2 * mm
            hdr_text_y = PAGE_H - 15.6 * mm
            # Subtle cobalt + antique gold double hairline
            self.setStrokeColor(COBALT)
            self.setLineWidth(0.55)
            self.line(MARGIN_X, hdr_line_y + 0.45 * mm, PAGE_W - MARGIN_X, hdr_line_y + 0.45 * mm)
            self.setStrokeColor(GOLD_HAIRLINE)
            self.setLineWidth(0.45)
            self.line(MARGIN_X, hdr_line_y, PAGE_W - MARGIN_X, hdr_line_y)
            _draw_diamond(self, PAGE_W / 2.0, hdr_line_y + 0.2 * mm, 1.0 * mm, fill=ANTIQUE_GOLD, stroke=ROYAL_NAVY, lw=0.35)

            # Miniature original Sinadia logo on top-right
            right_text_x = PAGE_W - MARGIN_X
            if LOGO_PATH.is_file():
                logo_sz = 5.4 * mm
                self.drawImage(
                    str(LOGO_PATH),
                    PAGE_W - MARGIN_X - logo_sz,
                    hdr_line_y + 1.1 * mm,
                    width=logo_sz,
                    height=logo_sz,
                    mask="auto",
                )
                right_text_x = PAGE_W - MARGIN_X - logo_sz - 2.2 * mm

            self.setFont(FONT_SEMIBOLD, 8.2)
            self.setFillColor(ROYAL_NAVY)
            self.drawRightString(right_text_x, hdr_text_y, fa_rtl("خانه سینادیا  ·  دفتر گزارش مدیریتی مالی"))

            self.setFont(FONT_REGULAR, 7.9)
            self.setFillColor(INK_MUTED)
            self.drawString(MARGIN_X, hdr_text_y, fa_rtl(self._period_label))

        # Consistent heritage footer on every page
        ftr_line_y = 16.6 * mm
        ftr_text_y = 13.1 * mm
        self.setStrokeColor(GOLD_HAIRLINE)
        self.setLineWidth(0.55)
        self.line(MARGIN_X, ftr_line_y, PAGE_W - MARGIN_X, ftr_line_y)
        _draw_diamond(self, PAGE_W / 2.0, ftr_line_y, 0.9 * mm, fill=ANTIQUE_GOLD, stroke=ROYAL_NAVY, lw=0.3)

        self.setFont(FONT_REGULAR, 7.9)
        self.setFillColor(INK_MUTED)
        footer_right = fa_rtl(f"خانه سینادیا  ·  گزارش مدیریتی مالی  ·  تاریخ تهیه: {self._generated_jalali}")
        footer_left = fa_rtl(
            f"صفحه {to_persian_digits(str(self._pageNumber))} از {to_persian_digits(str(total_pages))}"
        )
        self.drawRightString(PAGE_W - MARGIN_X, ftr_text_y, footer_right)
        self.drawString(MARGIN_X, ftr_text_y, footer_left)

        self.restoreState()


def _paint_ivory_background(c: rl_canvas.Canvas, doc) -> None:
    """Paint warm ivory cafe journal paper background BEFORE story flowables are drawn."""
    c.saveState()
    c.setFillColor(IVORY_PAPER)
    c.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
    c.restoreState()


# ---------------------------------------------------------------------------
# Heritage Editorial Component Builders
# ---------------------------------------------------------------------------


def _section_heading(number_fa: str, title: str, subtitle: str = "") -> Flowable:
    """Heritage-inspired section title with subtle cream band, Persian diamond medallion, and gold rule."""
    title_block: list[Flowable] = [
        RTLText(
            f"{number_fa}. {title}",
            font_name=FONT_BOLD,
            font_size=10.8,
            leading=15.0,
            color=ROYAL_NAVY,
        )
    ]
    if subtitle:
        title_block.append(
            RTLText(
                subtitle,
                font_name=FONT_REGULAR,
                font_size=8.0,
                leading=11.5,
                color=INK_MUTED,
            )
        )

    tbl = Table(
        [[title_block, SectionMedallion()]],
        colWidths=[CONTENT_W - 7.5 * mm, 7.5 * mm],
    )
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), CREAM_STATIONERY),
                ("LINEBELOW", (0, 0), (-1, -1), 0.75, ANTIQUE_GOLD),
                ("LINEABOVE", (0, 0), (-1, -1), 0.35, GOLD_HAIRLINE),
                ("TOPPADDING", (0, 0), (-1, -1), 3.2),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.4),
                ("RIGHTPADDING", (0, 0), (0, 0), 3),
                ("LEFTPADDING", (0, 0), (0, 0), 6),
                ("RIGHTPADDING", (1, 0), (1, 0), 3),
                ("LEFTPADDING", (1, 0), (1, 0), 1),
                ("ALIGN", (1, 0), (1, 0), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    tbl.keepWithNext = True
    return tbl


def _build_masthead(report: dict) -> list[Flowable]:
    """Page 1 nostalgic cafe stationery masthead featuring the exact original Sinadia logo."""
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
        filter_parts.append(f"حوزه هزینه: {scope_fa}")

    # Left metadata ledger stamp
    meta_rows = [
        [RTLText("بازه گزارش", font_name=FONT_SEMIBOLD, font_size=7.8, leading=11.0, color=ANTIQUE_GOLD)],
        [RTLText(period_line, font_name=FONT_BOLD, font_size=8.9, leading=12.8, color=ROYAL_NAVY)],
        [RTLText(f"تاریخ تهیه: {generated_jalali}", font_name=FONT_REGULAR, font_size=8.0, leading=11.5, color=INK_MUTED)],
    ]
    if filter_parts:
        meta_rows.append(
            [RTLText("فیلترها: " + " · ".join(filter_parts), font_name=FONT_REGULAR, font_size=7.6, leading=10.8, color=COBALT)]
        )
    meta_box = Table(meta_rows, colWidths=[62 * mm])
    meta_box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SURFACE_WHITE),
                ("BOX", (0, 0), (-1, -1), 0.55, GOLD_HAIRLINE),
                ("LINEABOVE", (0, 0), (-1, 0), 1.4, ANTIQUE_GOLD),
                ("TOPPADDING", (0, 0), (-1, -1), 2.6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2.6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 6.5),
            ]
        )
    )

    # Center-right brand identity typography
    title_col = [
        RTLText("دفتر گزارش مدیریتی و مالی", font_name=FONT_SEMIBOLD, font_size=8.3, leading=11.8, color=ANTIQUE_GOLD),
        RTLText("خانه سینادیا", font_name=FONT_BOLD, font_size=17.5, leading=23.0, color=ROYAL_NAVY),
        RTLText(
            "گزارش جامع فروش کافه، هزینه‌های عملیاتی و عملکرد دوره‌ای",
            font_name=FONT_REGULAR,
            font_size=8.8,
            leading=12.8,
            color=INK_MUTED,
        ),
    ]

    # Exact original Sinadia logo (500x500 -> 21mm x 21mm, 1:1 proportional, untouched)
    logo_flowable: Flowable
    if LOGO_PATH.is_file():
        logo_flowable = RLImage(str(LOGO_PATH), width=21 * mm, height=21 * mm, kind="proportional", mask="auto")
    else:
        logo_flowable = Spacer(21 * mm, 21 * mm)

    # Stationery cartouche framing the masthead
    masthead = Table(
        [[meta_box, title_col, logo_flowable]],
        colWidths=[64 * mm, CONTENT_W - 64 * mm - 24 * mm, 24 * mm],
    )
    masthead.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), CREAM_STATIONERY),
                ("BOX", (0, 0), (-1, -1), 0.65, GOLD_HAIRLINE),
                ("LINEABOVE", (0, 0), (-1, 0), 1.6, ROYAL_NAVY),
                ("LINEBELOW", (0, 0), (-1, -1), 0.85, ANTIQUE_GOLD),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (2, 0), (2, 0), "CENTER"),
                ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                ("LEFTPADDING", (0, 0), (0, 0), 6),
                ("RIGHTPADDING", (0, 0), (0, 0), 4),
                ("RIGHTPADDING", (1, 0), (1, 0), 5),
                ("LEFTPADDING", (1, 0), (1, 0), 4),
                ("RIGHTPADDING", (2, 0), (2, 0), 5),
                ("LEFTPADDING", (2, 0), (2, 0), 2),
            ]
        )
    )

    return [masthead, Spacer(1, 2.2 * mm), OrnamentalDivider(CONTENT_W, double=True), Spacer(1, 3.0 * mm)]


def _kpi_card(label: str, value: str, subtext: str, *, accent=COBALT, bg=SURFACE_WHITE, value_color=ROYAL_NAVY) -> Table:
    card = Table(
        [
            [RTLText(label, font_name=FONT_SEMIBOLD, font_size=8.2, leading=11.6, color=INK_MUTED)],
            [RTLText(value, font_name=FONT_BOLD, font_size=12.0, leading=16.4, color=value_color)],
            [RTLText(subtext, font_name=FONT_REGULAR, font_size=7.6, leading=10.8, color=INK_MUTED)],
        ],
        colWidths=[(CONTENT_W - 3.6 * mm) / 2.0],
    )
    card.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), bg),
                ("BOX", (0, 0), (-1, -1), 0.55, GOLD_HAIRLINE),
                ("LINEABOVE", (0, 0), (-1, 0), 1.9, accent),
                ("TOPPADDING", (0, 0), (-1, 0), 4.5),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 0.8),
                ("TOPPADDING", (0, 1), (-1, 1), 0.8),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 0.8),
                ("TOPPADDING", (0, 2), (-1, 2), 0.8),
                ("BOTTOMPADDING", (0, 2), (-1, 2), 4.8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    return card


def _build_executive_kpis(report: dict) -> list[Flowable]:
    sales = report["sales"]
    expenses = report["expenses"]
    overview = report["operating_overview"]
    comparison = report["comparison"]

    net_delta_pct = comparison.get("net_sales_delta_percent")
    if net_delta_pct is not None and net_delta_pct != 0:
        direction = "رشد" if net_delta_pct > 0 else "کاهش"
        pct_str = to_persian_digits(str(abs(net_delta_pct)))
        sales_sub = f"نسبت به دوره قبل: {pct_str}٪ {direction} ({format_signed_toman_fa(comparison['net_sales_delta_toman'])})"
    else:
        sales_sub = f"تغییر نسبت به دوره قبل: {format_signed_toman_fa(comparison['net_sales_delta_toman'])}"

    purchases_sub = f"میانگین هر فاکتور: {format_toman_fa(sales['average_purchase_toman'])}"
    expenses_sub = f"کافه: {format_toman_fa(expenses['cafe_expenses_toman'])} · رویداد: {format_toman_fa(expenses['event_expenses_toman'])}"

    balance_val = overview["approximate_operating_balance_toman"]
    balance_color = BURGUNDY_MUTED if balance_val < 0 else ROYAL_NAVY
    balance_sub = "فروش خالص وصول‌شده منهای هزینه‌های فعال (تقریبی)"

    col_w = (CONTENT_W - 3.6 * mm) / 2.0
    grid = Table(
        [
            [
                _kpi_card(
                    "تعداد خریدهای فعال",
                    f"{to_persian_digits(str(sales['active_purchase_count']))} فاکتور",
                    purchases_sub,
                    accent=COBALT,
                ),
                _kpi_card(
                    "فروش خالص وصول‌شده",
                    format_toman_fa(sales["net_sales_toman"]),
                    sales_sub,
                    accent=ROYAL_NAVY,
                ),
            ],
            [
                _kpi_card(
                    "تراز عملیاتی تقریبی",
                    format_toman_fa(balance_val),
                    balance_sub,
                    accent=ANTIQUE_GOLD,
                    bg=CREAM_STATIONERY,
                    value_color=balance_color,
                ),
                _kpi_card(
                    "جمع کل هزینه‌های فعال",
                    format_toman_fa(expenses["total_expenses_toman"]),
                    expenses_sub,
                    accent=ANTIQUE_GOLD,
                ),
            ],
        ],
        colWidths=[col_w, col_w],
    )
    grid.setStyle(
        TableStyle(
            [
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (0, -1), 1.8 * mm),
                ("LEFTPADDING", (1, 0), (1, -1), 1.8 * mm),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 2.4 * mm),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 0),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )

    disclaimer = Table(
        [
            [
                RTLText(
                    f"توضیح شفافیت مالی: {overview['disclaimer']}",
                    font_name=FONT_REGULAR,
                    font_size=7.8,
                    leading=11.8,
                    color=INK_MUTED,
                )
            ]
        ],
        colWidths=[CONTENT_W],
    )
    disclaimer.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), CREAM_PANEL),
                ("BOX", (0, 0), (-1, -1), 0.5, GOLD_HAIRLINE),
                ("LINEAFTER", (0, 0), (0, 0), 2.2, ANTIQUE_GOLD),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 7.5),
            ]
        )
    )

    return [grid, Spacer(1, 2.4 * mm), disclaimer, Spacer(1, 3.8 * mm)]


def _editorial_table(
    rows: list[list[Flowable]],
    col_widths: list[float],
    *,
    highlight_rows: list[int] | None = None,
) -> Table:
    """Refined Iranian cafe ledger table with soft lapis-ivory header (no heavy corporate dark blocks)."""
    tbl = Table(rows, colWidths=col_widths, repeatRows=1, splitByRow=1)
    style_cmds: list[tuple] = [
        ("BACKGROUND", (0, 0), (-1, 0), LAPIS_HEADER),
        ("LINEABOVE", (0, 0), (-1, 0), 1.5, ROYAL_NAVY),
        ("LINEBELOW", (0, 0), (-1, 0), 0.95, ANTIQUE_GOLD),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [SURFACE_WHITE, CREAM_ROW]),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, WOOD_BORDER),
        ("BOX", (0, 0), (-1, -1), 0.55, GOLD_HAIRLINE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, 0), 5.0),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 5.0),
        ("TOPPADDING", (0, 1), (-1, -1), 4.0),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 4.0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6.0),
        ("LEFTPADDING", (0, 0), (-1, -1), 6.0),
    ]
    for r_idx in highlight_rows or []:
        style_cmds.append(("BACKGROUND", (0, r_idx), (-1, r_idx), CREAM_STATIONERY))
        style_cmds.append(("LINEABOVE", (0, r_idx), (-1, r_idx), 0.55, ANTIQUE_GOLD))
        style_cmds.append(("LINEBELOW", (0, r_idx), (-1, r_idx), 0.55, ANTIQUE_GOLD))
    tbl.setStyle(TableStyle(style_cmds))
    return tbl


def _hdr(text: str, align: int = TA_RIGHT) -> RTLText:
    return RTLText(text, font_name=FONT_BOLD, font_size=8.4, leading=12.0, color=ROYAL_NAVY, align=align)


def _cell(text: str, *, bold: bool = False, color=INK_DARK, align: int = TA_RIGHT, size: float = 8.4) -> RTLText:
    return RTLText(
        text,
        font_name=FONT_SEMIBOLD if bold else FONT_REGULAR,
        font_size=size,
        leading=round(size * 1.42, 2),
        color=color,
        align=align,
    )


def _build_trend_chart(daily_trend: list[dict]) -> Drawing:
    """Restrained vector bar chart of Sales (Royal Navy) vs Expenses (Antique Gold)."""
    width = CONTENT_W
    height = 54 * mm
    d = Drawing(width, height)

    # Chart card container with fine cobalt top accent
    d.add(Rect(0, 0, width, height, fillColor=SURFACE_WHITE, strokeColor=GOLD_HAIRLINE, strokeWidth=0.6))
    d.add(Line(0, height, width, height, strokeColor=ROYAL_NAVY, strokeWidth=1.2))

    # Legend at top-right
    legend_y = height - 7.2 * mm
    d.add(Rect(width - 10 * mm, legend_y, 3.2 * mm, 2.7 * mm, fillColor=ROYAL_NAVY, strokeWidth=0))
    d.add(
        String(
            width - 12 * mm,
            legend_y + 0.35 * mm,
            fa_rtl("فروش خالص"),
            fontName=FONT_SEMIBOLD,
            fontSize=7.8,
            fillColor=ROYAL_NAVY,
            textAnchor="end",
        )
    )
    d.add(Rect(width - 34 * mm, legend_y, 3.2 * mm, 2.7 * mm, fillColor=ANTIQUE_GOLD, strokeWidth=0))
    d.add(
        String(
            width - 36 * mm,
            legend_y + 0.35 * mm,
            fa_rtl("هزینه‌های فعال"),
            fontName=FONT_SEMIBOLD,
            fontSize=7.8,
            fillColor=INK_MUTED,
            textAnchor="end",
        )
    )

    plot_left = 15 * mm
    plot_right = width - 6 * mm
    plot_bottom = 10.5 * mm
    plot_top = height - 12.0 * mm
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
                strokeColor=WOOD_BORDER if step > 0 else GOLD_HAIRLINE,
                strokeWidth=0.45 if step > 0 else 0.7,
            )
        )
        val = round(max_val * frac)
        d.add(
            String(
                plot_left - 2 * mm,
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
    pair_w = min(slot_w * 0.74, 7.2 * mm)
    bar_w = max(pair_w * 0.46, 1.1 * mm)
    gap_w = max(pair_w * 0.08, 0.35 * mm)
    tick_every = max(1, (n + 5) // 6)

    for idx, row in enumerate(daily_trend):
        center_x = plot_left + (idx + 0.5) * slot_w
        sales_h = (max(0, int(row["net_sales_toman"])) / max_val) * plot_h
        exp_h = (max(0, int(row["expenses_toman"])) / max_val) * plot_h

        if sales_h > 0.3:
            d.add(Rect(center_x - bar_w - gap_w / 2, plot_bottom, bar_w, sales_h, fillColor=ROYAL_NAVY, strokeWidth=0))
        if exp_h > 0.3:
            d.add(Rect(center_x + gap_w / 2, plot_bottom, bar_w, exp_h, fillColor=ANTIQUE_GOLD, strokeWidth=0))

        if idx % tick_every == 0 or idx == n - 1:
            short_date = row["date_jalali"][5:] if len(row["date_jalali"]) >= 10 else row["date_jalali"]
            d.add(
                String(
                    center_x,
                    plot_bottom - 4.3 * mm,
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
    """Render the financial dashboard report dict as a Sinadia heritage editorial Persian RTL A4 PDF."""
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

    # 1. Stationery Masthead & Executive KPI Summary
    story.extend(_build_masthead(report))
    story.extend(_build_executive_kpis(report))

    # 2. Section 1: Detailed Financial Summary & Period Comparison
    summary_rows = [
        [_hdr("مبلغ / مقدار", align=TA_LEFT), _hdr("شرح شاخص مالی")],
        [_cell(format_toman_fa(sales["subtotal_toman"]), align=TA_LEFT), _cell("جمع کل ناخالص فروش")],
        [_cell(format_toman_fa(sales["total_discount_toman"]), align=TA_LEFT), _cell("مجموع تخفیف‌ها (محصول و فاکتور)")],
        [_cell(format_toman_fa(sales["paid_amount_toman"]), align=TA_LEFT), _cell("مبلغ وصول‌شده از خریدها")],
        [
            _cell(
                format_toman_fa(sales["refunded_amount_toman"]),
                color=BURGUNDY_MUTED if sales["refunded_amount_toman"] > 0 else INK_DARK,
                align=TA_LEFT,
            ),
            _cell(
                f"مجموع استردادها ({to_persian_digits(str(refunds.get('full_refund_count', 0)))} کامل · "
                f"{to_persian_digits(str(refunds.get('partial_refund_count', 0)))} جزئی)"
            ),
        ],
        [_cell(format_toman_fa(sales["net_sales_toman"]), bold=True, color=ROYAL_NAVY, align=TA_LEFT), _cell("فروش خالص وصول‌شده", bold=True, color=ROYAL_NAVY)],
        [_cell(format_toman_fa(expenses["cafe_expenses_toman"]), align=TA_LEFT), _cell(f"هزینه‌های فعال کافه ({to_persian_digits(str(expenses.get('cafe_expenses_count', 0)))} مورد)")],
        [_cell(format_toman_fa(expenses["event_expenses_toman"]), align=TA_LEFT), _cell(f"هزینه‌های فعال رویدادها ({to_persian_digits(str(expenses.get('event_expenses_count', 0)))} مورد)")],
        [_cell(format_toman_fa(expenses["total_expenses_toman"]), bold=True, color=ROYAL_NAVY, align=TA_LEFT), _cell("جمع کل هزینه‌های فعال", bold=True, color=ROYAL_NAVY)],
        [
            _cell(
                format_toman_fa(overview["approximate_operating_balance_toman"]),
                bold=True,
                color=BURGUNDY_MUTED if overview["approximate_operating_balance_toman"] < 0 else ROYAL_NAVY,
                align=TA_LEFT,
            ),
            _cell("تراز عملیاتی تقریبی (فروش خالص منهای هزینه‌ها)", bold=True, color=ROYAL_NAVY),
        ],
        [
            _cell(
                f"{format_toman_fa(comparison['previous_net_sales_toman'])}  ({format_signed_toman_fa(comparison['net_sales_delta_toman'])})",
                align=TA_LEFT,
            ),
            _cell(f"مقایسه فروش خالص با دوره قبل ({comparison['previous_date_from_jalali']} تا {comparison['previous_date_to_jalali']})"),
        ],
    ]
    summary_table = _editorial_table(summary_rows, col_widths=[68 * mm, CONTENT_W - 68 * mm], highlight_rows=[5, 9])
    story.append(
        KeepTogether(
            [
                _section_heading("۱", "خلاصه فروش، هزینه‌ها و مقایسه دوره‌ای"),
                Spacer(1, 2.0 * mm),
                summary_table,
                Spacer(1, 4.2 * mm),
            ]
        )
    )

    # 3. Section 2: Payment Method Breakdown (naturally completes Page 1 on BOTH 1-day and 1-month reports!)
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
                _cell(item["label"], bold=True, color=ROYAL_NAVY),
            ]
        )
    pay_table = _editorial_table(
        pay_rows,
        col_widths=[28 * mm, 19 * mm, 18 * mm, 52 * mm, CONTENT_W - 117 * mm],
    )
    pay_notes: list[Flowable] = []
    mixed_count = int(report.get("mixed_purchase_count", 0))
    peak_hour = report.get("peak_hour")
    note_parts = []
    if mixed_count > 0:
        note_parts.append(f"تعداد فاکتورهای با پرداخت ترکیبی: {to_persian_digits(str(mixed_count))} فاکتور")
    if peak_hour:
        note_parts.append(
            f"ساعت اوج فروش: {peak_hour['label']} ({to_persian_digits(str(peak_hour['purchase_count']))} خرید · {format_toman_fa(peak_hour['net_sales_toman'])})"
        )
    if note_parts:
        pay_notes.append(Spacer(1, 1.6 * mm))
        pay_notes.append(RTLText("  |  ".join(note_parts), font_name=FONT_REGULAR, font_size=7.9, color=INK_MUTED))

    story.append(
        KeepTogether(
            [
                _section_heading("۲", "تفکیک روش‌های پرداخت"),
                Spacer(1, 2.0 * mm),
                pay_table,
                *pay_notes,
                Spacer(1, 4.5 * mm),
            ]
        )
    )

    section_no = 3

    # 4. Daily Sales vs. Expenses Trend Chart (when multi-day series exists)
    daily_trend = report.get("daily_trend") or []
    if len(daily_trend) >= 2:
        story.append(
            KeepTogether(
                [
                    _section_heading(
                        to_persian_digits(str(section_no)),
                        "نمودار روند روزانه فروش و هزینه‌ها",
                        "مقایسه روزبه‌روز فروش خالص وصول‌شده در برابر هزینه‌های فعال ثبت‌شده",
                    ),
                    Spacer(1, 2.0 * mm),
                    _build_trend_chart(daily_trend),
                    Spacer(1, 4.5 * mm),
                ]
            )
        )
        section_no += 1

    # 5. Top Categories (when available)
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
                    _cell(cat["category_name"], bold=True, color=ROYAL_NAVY),
                ]
            )
        cat_table = _editorial_table(cat_rows, col_widths=[48 * mm, 26 * mm, 24 * mm, CONTENT_W - 98 * mm])
        story.append(
            KeepTogether(
                [
                    _section_heading(to_persian_digits(str(section_no)), "عملکرد دسته‌بندی‌های منو"),
                    Spacer(1, 2.0 * mm),
                    cat_table,
                    Spacer(1, 4.5 * mm),
                ]
            )
        )
        section_no += 1

    # 6. Top-Selling Products (repeatable header across pages; never orphan heading)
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
                    _cell(prod["product_name"], bold=True, color=ROYAL_NAVY),
                ]
            )
        prod_table = _editorial_table(prod_rows, col_widths=[42 * mm, 18 * mm, 44 * mm, CONTENT_W - 104 * mm])
        story.append(prod_table)
    else:
        story.append(RTLText("در بازه انتخابی هیچ فروش محصولی ثبت نشده است.", font_size=8.4, color=INK_MUTED))
    story.append(Spacer(1, 4.5 * mm))
    section_no += 1

    # 7. Expenses Breakdown by Category (never orphan heading)
    story.append(CondPageBreak(36 * mm))
    story.append(_section_heading(to_persian_digits(str(section_no)), "تفکیک هزینه‌های فعال بر اساس دسته‌بندی"))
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
                    _cell(format_toman_fa(row["total_toman"]), align=TA_LEFT),
                    _cell(to_persian_digits(str(row["count"])), align=TA_CENTER),
                    _cell(row["scope_label"], align=TA_CENTER, color=COBALT if row["scope"] == "cafe" else ANTIQUE_GOLD, bold=True),
                    _cell(row["category_name"], bold=True, color=ROYAL_NAVY),
                ]
            )
        exp_table = _editorial_table(exp_rows, col_widths=[44 * mm, 18 * mm, 24 * mm, CONTENT_W - 86 * mm])
        story.append(exp_table)
    else:
        story.append(RTLText("در بازه انتخابی هیچ هزینه فعالی ثبت نشده است.", font_size=8.4, color=INK_MUTED))
    story.append(Spacer(1, 4.5 * mm))
    section_no += 1

    # 8. Busy Sales Hours (actual Asia/Tehran hourly demand already computed by services.py)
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
                    _cell(h_row["label"], bold=True, color=ROYAL_NAVY),
                ]
            )
        hour_table = _editorial_table(hour_rows, col_widths=[56 * mm, 32 * mm, CONTENT_W - 88 * mm])
        story.append(
            KeepTogether(
                [
                    _section_heading(to_persian_digits(str(section_no)), "ساعات پرتردد فروش"),
                    Spacer(1, 2.0 * mm),
                    hour_table,
                    Spacer(1, 4.5 * mm),
                ]
            )
        )
        section_no += 1

    # 9. Daily Sales & Expenses Ledger Table (multi-day reports; never orphan heading)
    if len(daily_trend) >= 2:
        story.append(CondPageBreak(42 * mm))
        story.append(
            _section_heading(
                to_persian_digits(str(section_no)),
                "دفتر روزانه فروش و هزینه‌ها",
                "جزئیات روزانه فروش خالص، هزینه‌های فعال و تراز روزانه در بازه گزارش",
            )
        )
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
            day_rows.append(
                [
                    _cell(
                        format_toman_fa(day_bal),
                        align=TA_LEFT,
                        color=BURGUNDY_MUTED if day_bal < 0 else ROYAL_NAVY,
                        bold=True,
                        size=8.1,
                    ),
                    _cell(format_toman_fa(row["expenses_toman"]), align=TA_LEFT, size=8.1),
                    _cell(format_toman_fa(row["net_sales_toman"]), align=TA_LEFT, size=8.1),
                    _cell(to_persian_digits(str(row["purchase_count"])), align=TA_CENTER, size=8.1),
                    _cell(row["date_jalali"], align=TA_CENTER, bold=True, color=ROYAL_NAVY, size=8.1),
                ]
            )
        day_table = _editorial_table(day_rows, col_widths=[40 * mm, 38 * mm, 40 * mm, 20 * mm, CONTENT_W - 138 * mm])
        story.append(day_table)
        story.append(Spacer(1, 4.0 * mm))

    # Closing heritage ledger colophon
    story.append(EndColophon(CONTENT_W))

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
