"""Sinadia Approved Executive Editorial Persian RTL PDF Generator (PR10).

Faithful 1:1 ReportLab implementation of the user-approved A4 visual prototype:
- Palette: Warm Ivory (#FAF7F1), White (#FFFFFF), Sinadia Royal Navy (#16325B),
  Cobalt (#1F4A84), Restrained Antique Gold (#B58C44), Semantic Forest Green (#1B5E3A),
  Warm Amber (#9A5B13), Muted Crimson (#9B2C2C), Neutral Slate (#334155).
- Brand Mark: Exact original sinadia-logo-blue.png (1:1 aspect ratio, unedited).
- Iconography: Crisp vector Lucide icons (1.85 stroke weight equivalent, pure ReportLab paths).
- Typography: Bundled Vazirmatn TTF (0 missing Persian glyphs) + logical-first multi-line RTL.
- Strict Grid: A4 Portrait, 13.5 mm horizontal margins, exact 183.0 mm content rail across
  all headers, 4-column equal KPI cards, side-by-side panels, charts, tables, and footers.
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
    PageBreak,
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
# Approved Prototype Design Tokens
# ---------------------------------------------------------------------------

PAPER = colors.HexColor("#FAF7F1")
SURFACE = colors.HexColor("#FFFFFF")
SURFACE_WARM = colors.HexColor("#F5F0E6")
ZEBRA_ROW = colors.HexColor("#FCFBF8")
NAVY = colors.HexColor("#16325B")
COBALT = colors.HexColor("#1F4A84")
GOLD = colors.HexColor("#B58C44")
GOLD_CHART = colors.HexColor("#C28D42")
GOLD_SOFT = colors.HexColor("#DFCFAF")
BORDER = colors.HexColor("#E5DEC9")
BORDER_LIGHT = colors.HexColor("#EDE7DA")

INK = colors.HexColor("#1B2430")
INK_SECONDARY = colors.HexColor("#4B5563")
INK_MUTED = colors.HexColor("#6B7280")

# Semantic Signals (always paired with explicit Persian labels)
SALES_COLOR = colors.HexColor("#1F4A84")
SALES_SOFT = colors.HexColor("#EEF4FA")
EXPENSE_COLOR = colors.HexColor("#9A5B13")
EXPENSE_SOFT = colors.HexColor("#FBF3E6")
POSITIVE_COLOR = colors.HexColor("#1B5E3A")
POSITIVE_SOFT = colors.HexColor("#EDF5EF")
POSITIVE_BADGE = colors.HexColor("#DCECE0")
POSITIVE_BORDER = colors.HexColor("#C4DCC9")
NEGATIVE_COLOR = colors.HexColor("#9B2C2C")
NEGATIVE_SOFT = colors.HexColor("#FBF2F2")
NEGATIVE_BADGE = colors.HexColor("#F2DADA")
NEGATIVE_BORDER = colors.HexColor("#E3C2C2")
NEUTRAL_COLOR = colors.HexColor("#334155")
NEUTRAL_ACCENT = colors.HexColor("#94A3B8")
NEUTRAL_SOFT = colors.HexColor("#F1F3F6")

# Strict A4 Grid Constants (matching 794x1123 prototype with 50px horizontal padding)
PAGE_W, PAGE_H = A4
MARGIN_X = 13.5 * mm
MARGIN_TOP = 13.5 * mm
MARGIN_BOTTOM = 13.0 * mm
CONTENT_W = PAGE_W - (2.0 * MARGIN_X)  # Exact 183.0 mm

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


def format_number_fa(amount: int) -> str:
    value = int(amount)
    formatted = to_persian_digits(f"{abs(value):,}")
    return f"-{formatted}" if value < 0 else formatted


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
        font_size: float = 8.4,
        leading: float | None = None,
        color=INK,
        align: int = TA_RIGHT,
        space_after: float = 0,
    ) -> None:
        super().__init__()
        self.text = str(text or "")
        self.font_name = font_name
        self.font_size = font_size
        self.leading = leading if leading is not None else round(font_size * 1.44, 2)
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
# Crisp Vector Lucide Icon Renderer (24x24 Lucide coordinate system)
# ---------------------------------------------------------------------------


def _draw_lucide_icon(c: rl_canvas.Canvas, name: str, x: float, y: float, size: float, color) -> None:
    """Draw clean Lucide-style vector stroke icons (24x24 viewBox, inverted Y to match SVG)."""
    c.saveState()
    c.translate(x, y + size)
    scale = size / 24.0
    c.scale(scale, -scale)
    c.setStrokeColor(color)
    c.setFillColor(color)
    c.setLineWidth(1.9)
    c.setLineCap(1)
    c.setLineJoin(1)

    if name == "chart-combined":
        # Vertical bars + upward polyline
        for bx, by in [(4, 18), (8, 14), (12, 16), (16, 14), (20, 10)]:
            c.line(bx, by, bx, 21)
        p = c.beginPath()
        p.moveTo(2, 15)
        p.lineTo(9, 8)
        p.lineTo(13, 12)
        p.lineTo(22, 3)
        c.drawPath(p, fill=0, stroke=1)
    elif name == "trending-up":
        p = c.beginPath()
        p.moveTo(2, 17)
        p.lineTo(8.5, 10.5)
        p.lineTo(13.5, 15.5)
        p.lineTo(22, 7)
        c.drawPath(p, fill=0, stroke=1)
        p2 = c.beginPath()
        p2.moveTo(16, 7)
        p2.lineTo(22, 7)
        p2.lineTo(22, 13)
        c.drawPath(p2, fill=0, stroke=1)
    elif name == "receipt":
        c.roundRect(4, 3, 16, 18, 2, fill=0, stroke=1)
        c.line(8, 8.5, 16, 8.5)
        c.line(8, 12.5, 16, 12.5)
        c.line(8, 16.5, 13, 16.5)
    elif name == "file-text":
        p = c.beginPath()
        p.moveTo(6, 2)
        p.lineTo(14, 2)
        p.lineTo(20, 8)
        p.lineTo(20, 20)
        p.lineTo(6, 20)
        p.close()
        c.drawPath(p, fill=0, stroke=1)
        p2 = c.beginPath()
        p2.moveTo(14, 2)
        p2.lineTo(14, 8)
        p2.lineTo(20, 8)
        c.drawPath(p2, fill=0, stroke=1)
        c.line(9, 12, 16, 12)
        c.line(9, 16, 16, 16)
    elif name == "calendar":
        c.roundRect(3, 4, 18, 17, 2, fill=0, stroke=1)
        c.line(8, 2, 8, 6)
        c.line(16, 2, 16, 6)
        c.line(3, 10, 21, 10)
    elif name == "wallet":
        c.roundRect(3, 6, 18, 14, 2, fill=0, stroke=1)
        c.line(3, 6, 18, 3)
        c.roundRect(15, 11, 6, 4, 1, fill=0, stroke=1)
    elif name == "bar-chart":
        p = c.beginPath()
        p.moveTo(3, 3)
        p.lineTo(3, 21)
        p.lineTo(21, 21)
        c.drawPath(p, fill=0, stroke=1)
        c.line(8, 17, 8, 13)
        c.line(13, 17, 13, 6)
        c.line(18, 17, 18, 10)
    elif name == "credit-card":
        c.roundRect(2, 5, 20, 14, 2, fill=0, stroke=1)
        c.line(2, 10, 22, 10)
        c.line(6, 15, 10, 15)
    elif name == "coffee":
        c.roundRect(3, 8, 13, 11, 2.5, fill=0, stroke=1)
        c.roundRect(16, 9.5, 4, 6, 1.8, fill=0, stroke=1)
        c.line(6, 3, 6, 5.5)
        c.line(10, 3, 10, 5.5)
        c.line(14, 3, 14, 5.5)
    elif name == "tags":
        p = c.beginPath()
        p.moveTo(3, 4)
        p.lineTo(11, 4)
        p.lineTo(20, 13)
        p.lineTo(12, 21)
        p.lineTo(3, 12)
        p.close()
        c.drawPath(p, fill=0, stroke=1)
        c.circle(7.5, 8.5, 1.2, fill=1, stroke=0)
    elif name == "calendar-clock":
        c.roundRect(3, 4, 17, 16, 2, fill=0, stroke=1)
        c.line(8, 2, 8, 6)
        c.line(15, 2, 15, 6)
        c.line(3, 10, 20, 10)
        c.circle(16, 16, 4.5, fill=0, stroke=1)
        c.line(16, 13.8, 16, 16)
        c.line(16, 16, 17.8, 17.2)

    c.restoreState()


# ---------------------------------------------------------------------------
# Approved Prototype Vector Flowables (KPI Cards, Pills, Bars, Section Heads)
# ---------------------------------------------------------------------------


class MastheadRule(Flowable):
    """Subtle gold masthead underline with a 30 mm Royal Navy anchor bar on the right (matching prototype)."""

    def __init__(self, width: float = CONTENT_W) -> None:
        super().__init__()
        self._width = width
        self.height = 2.0 * mm

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        self._width = min(self._width, availWidth)
        return (self._width, self.height)

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setStrokeColor(GOLD_SOFT)
        c.setLineWidth(1.1)
        c.line(0, 0.8 * mm, self._width, 0.8 * mm)
        c.setStrokeColor(NAVY)
        c.setLineWidth(2.0)
        c.line(self._width - 30 * mm, 0.8 * mm, self._width, 0.8 * mm)
        c.restoreState()


class PrototypeKPICard(Flowable):
    """Exact 1:1 vector reproduction of the approved 4-column equal-dimension KPI card."""

    def __init__(
        self,
        *,
        label: str,
        value: str,
        unit: str,
        sub_right: str = "",
        status_pill: str = "",
        icon_name: str,
        bg_color,
        border_color,
        top_accent,
        top_accent_w: float = 2.0,
        badge_bg,
        accent_color,
        width: float,
        height: float = 27.0 * mm,
        value_size: float = 13.4,
    ) -> None:
        super().__init__()
        self.label = label
        self.value = value
        self.unit = unit
        self.sub_right = sub_right
        self.status_pill = status_pill
        self.icon_name = icon_name
        self.bg_color = bg_color
        self.border_color = border_color
        self.top_accent = top_accent
        self.top_accent_w = top_accent_w
        self.badge_bg = badge_bg
        self.accent_color = accent_color
        self.width = width
        self.height = height
        self.value_size = value_size

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        r = 2.5 * mm
        pad_x = 3.6 * mm

        # Card surface + subtle border
        c.setFillColor(self.bg_color)
        c.setStrokeColor(self.border_color)
        c.setLineWidth(0.65)
        c.roundRect(0, 0, self.width, self.height, r, fill=1, stroke=1)

        # Clean top semantic accent bar (inset slightly to follow top curve gracefully)
        c.setStrokeColor(self.top_accent)
        c.setLineWidth(self.top_accent_w)
        c.line(r * 0.75, self.height, self.width - r * 0.75, self.height)

        # Top row: Label (right) + Rounded Lucide Icon Badge (left)
        badge_sz = 6.2 * mm
        badge_x = pad_x
        badge_y = self.height - 3.3 * mm - badge_sz
        c.setFillColor(self.badge_bg)
        c.roundRect(badge_x, badge_y, badge_sz, badge_sz, 1.5 * mm, fill=1, stroke=0)
        _draw_lucide_icon(c, self.icon_name, badge_x + 1.15 * mm, badge_y + 1.15 * mm, 3.9 * mm, self.accent_color)

        c.setFont(FONT_SEMIBOLD, 7.9)
        c.setFillColor(INK_SECONDARY)
        c.drawRightString(self.width - pad_x, self.height - 7.5 * mm, fa_rtl(self.label))

        # Middle row: Primary financial value (right-aligned, auto-scaled cleanly if very wide)
        val_rtl = fa_rtl(self.value)
        fs = self.value_size
        max_w = self.width - 2 * pad_x
        while fs > 9.5 and pdfmetrics.stringWidth(val_rtl, FONT_BOLD, fs) > max_w:
            fs -= 0.4
        c.setFont(FONT_BOLD, fs)
        c.setFillColor(self.accent_color)
        c.drawRightString(self.width - pad_x, 9.6 * mm, val_rtl)

        # Bottom row: Unit (right) + Status Pill or Subtext (left)
        c.setFont(FONT_REGULAR, 7.2)
        c.setFillColor(INK_MUTED)
        c.drawRightString(self.width - pad_x, 3.4 * mm, fa_rtl(self.unit))

        if self.status_pill:
            pill_rtl = fa_rtl(self.status_pill)
            pw = pdfmetrics.stringWidth(pill_rtl, FONT_SEMIBOLD, 6.8) + 4.4 * mm
            ph = 3.8 * mm
            c.setFillColor(self.badge_bg)
            c.roundRect(pad_x, 2.5 * mm, pw, ph, ph / 2.0, fill=1, stroke=0)
            c.setFont(FONT_SEMIBOLD, 6.8)
            c.setFillColor(self.accent_color)
            c.drawCentredString(pad_x + pw / 2.0, 3.5 * mm, pill_rtl)
        elif self.sub_right:
            c.setFont(FONT_REGULAR, 7.1)
            c.setFillColor(INK_MUTED)
            c.drawString(pad_x, 3.4 * mm, fa_rtl(self.sub_right))

        c.restoreState()


class SectionHeadRow(Flowable):
    """Consistent section heading with Lucide icon on right, optional meta on left, and light bottom border."""

    def __init__(self, title: str, icon_name: str, *, width: float, meta: str = "", icon_color=COBALT) -> None:
        super().__init__()
        self.title = title
        self.icon_name = icon_name
        self.width = width
        self.meta = meta
        self.icon_color = icon_color
        self.height = 6.8 * mm

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        # Bottom border
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.6)
        c.line(0, 0.5 * mm, self.width, 0.5 * mm)

        # Right icon + title
        ico_sz = 4.0 * mm
        _draw_lucide_icon(c, self.icon_name, self.width - ico_sz, 2.1 * mm, ico_sz, self.icon_color)
        c.setFont(FONT_BOLD, 9.5)
        c.setFillColor(NAVY)
        c.drawRightString(self.width - ico_sz - 1.8 * mm, 2.6 * mm, fa_rtl(self.title))

        # Optional left metadata
        if self.meta:
            c.setFont(FONT_REGULAR, 7.4)
            c.setFillColor(INK_MUTED)
            c.drawString(0, 2.7 * mm, fa_rtl(self.meta))
        c.restoreState()


class ScopePill(Flowable):
    """Clean rounded semantic pill for کافه / رویداد scope badges."""

    def __init__(self, label: str, *, is_cafe: bool) -> None:
        super().__init__()
        self.label = label
        self.is_cafe = is_cafe
        self.width = 13.0 * mm
        self.height = 4.2 * mm

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setFillColor(SALES_SOFT if self.is_cafe else EXPENSE_SOFT)
        c.roundRect(0, 0, self.width, self.height, self.height / 2.0, fill=1, stroke=0)
        c.setFont(FONT_SEMIBOLD, 7.1)
        c.setFillColor(SALES_COLOR if self.is_cafe else EXPENSE_COLOR)
        c.drawCentredString(self.width / 2.0, 1.15 * mm, fa_rtl(self.label))
        c.restoreState()


class ShareBarCell(Flowable):
    """Inline horizontal proportion bar + percentage label matching approved prototype."""

    def __init__(self, percent: float, width: float = 21.0 * mm) -> None:
        super().__init__()
        self.percent = max(0.0, min(100.0, float(percent)))
        self.width = width
        self.height = 4.0 * mm

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        bar_w = 12.0 * mm
        bar_h = 1.65 * mm
        bar_x = self.width - bar_w
        bar_y = 1.2 * mm

        # Track
        c.setFillColor(SURFACE_WARM)
        c.roundRect(bar_x, bar_y, bar_w, bar_h, bar_h / 2.0, fill=1, stroke=0)
        # Fill from right (RTL)
        fill_w = max(0.0, (bar_w * self.percent) / 100.0)
        if fill_w > 0.4 * mm:
            c.setFillColor(COBALT)
            c.roundRect(bar_x + (bar_w - fill_w), bar_y, fill_w, bar_h, bar_h / 2.0, fill=1, stroke=0)

        # Percent text on left
        pct_txt = fa_rtl(f"{to_persian_digits(str(self.percent))}٪")
        c.setFont(FONT_REGULAR, 7.4)
        c.setFillColor(INK_MUTED)
        c.drawString(0, 1.0 * mm, pct_txt)
        c.restoreState()


class RoundedCardWrapper(Flowable):
    """Wraps any inner flowable inside a crisp white rounded card (radius 2.6 mm, 0.65 pt warm border)."""

    def __init__(self, inner: Flowable, *, width: float, pad_x: float = 4.0 * mm, pad_y: float = 3.6 * mm, min_height: float = 0.0) -> None:
        super().__init__()
        self.inner = inner
        self.card_w = width
        self.pad_x = pad_x
        self.pad_y = pad_y
        self.min_height = min_height
        self._inner_w = width - 2 * pad_x
        self._inner_h = 0.0
        self.width = width
        self.height = 0.0

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        _, ih = self.inner.wrap(self._inner_w, availHeight - 2 * self.pad_y)
        self._inner_h = ih
        self.height = max(self.min_height, ih + 2 * self.pad_y)
        return (self.card_w, self.height)

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setFillColor(SURFACE)
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.65)
        c.roundRect(0, 0, self.card_w, self.height, 2.6 * mm, fill=1, stroke=1)
        # Draw inner content anchored cleanly from top padding
        self.inner.drawOn(c, self.pad_x, self.height - self.pad_y - self._inner_h)
        c.restoreState()


# ---------------------------------------------------------------------------
# Two-Pass Canvas (Warm Ivory Paper, Top Brand Edge, Compact Continuation Header)
# ---------------------------------------------------------------------------


class SinadiaNumberedCanvas(rl_canvas.Canvas):
    """Two-pass canvas faithfully reproducing the approved A4 prototype chrome."""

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

        # Page 1 single restrained Sinadia signature top bar (Navy + Gold)
        if self._pageNumber == 1:
            self.setFillColor(NAVY)
            self.rect(0, PAGE_H - 1.6 * mm, PAGE_W, 1.6 * mm, fill=1, stroke=0)
            self.setFillColor(GOLD)
            self.rect(0, PAGE_H - 2.2 * mm, PAGE_W, 0.6 * mm, fill=1, stroke=0)

        # Page 2+ compact continuation header matching approved prototype
        if self._pageNumber > 1:
            hdr_line_y = PAGE_H - 11.8 * mm
            hdr_text_y = PAGE_H - 9.0 * mm
            self.setStrokeColor(GOLD_SOFT)
            self.setLineWidth(0.65)
            self.line(MARGIN_X, hdr_line_y, PAGE_W - MARGIN_X, hdr_line_y)

            right_x = PAGE_W - MARGIN_X
            if LOGO_PATH.is_file():
                lsz = 5.4 * mm
                self.drawImage(
                    str(LOGO_PATH),
                    PAGE_W - MARGIN_X - lsz,
                    hdr_line_y + 1.2 * mm,
                    width=lsz,
                    height=lsz,
                    mask="auto",
                )
                right_x = PAGE_W - MARGIN_X - lsz - 2.0 * mm

            self.setFont(FONT_BOLD, 8.8)
            self.setFillColor(NAVY)
            self.drawRightString(right_x, hdr_text_y, fa_rtl("گزارش مالی سینادیا"))

            _draw_lucide_icon(self, "calendar", MARGIN_X, hdr_line_y + 2.0 * mm, 3.4 * mm, GOLD)
            self.setFont(FONT_REGULAR, 7.8)
            self.setFillColor(INK_MUTED)
            self.drawString(MARGIN_X + 4.4 * mm, hdr_text_y, fa_rtl(self._period_label))

        # Calm consistent footer on every page
        ftr_line_y = 10.6 * mm
        ftr_text_y = 6.8 * mm
        self.setStrokeColor(BORDER)
        self.setLineWidth(0.55)
        self.line(MARGIN_X, ftr_line_y, PAGE_W - MARGIN_X, ftr_line_y)

        self.setFont(FONT_SEMIBOLD, 7.6)
        self.setFillColor(NAVY)
        self.drawRightString(PAGE_W - MARGIN_X, ftr_text_y, fa_rtl("خانه سینادیا · گزارش مالی مدیریتی"))

        self.setFont(FONT_REGULAR, 7.6)
        self.setFillColor(INK_MUTED)
        self.drawString(
            MARGIN_X,
            ftr_text_y,
            fa_rtl(f"صفحه {to_persian_digits(str(self._pageNumber))} از {to_persian_digits(str(total_pages))}"),
        )
        self.restoreState()


def _paint_ivory_background(c: rl_canvas.Canvas, doc) -> None:
    c.saveState()
    c.setFillColor(PAPER)
    c.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
    c.restoreState()


# ---------------------------------------------------------------------------
# Prototype Section Builders
# ---------------------------------------------------------------------------


def _build_masthead(report: dict) -> list[Flowable]:
    filters = report["filters"]
    generated_jalali = report.get("generated_at_jalali", "")
    span_days = int(filters["span_days"])
    period_str = f"{filters['date_from_jalali']} تا {filters['date_to_jalali']} ({to_persian_digits(str(span_days))} روز)"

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
        filter_parts.append(f"هزینه: {'کافه' if filters['expense_scope'] == 'cafe' else 'رویداد'}")

    class MetaPeriodLine(Flowable):
        def __init__(self, text: str, width: float) -> None:
            super().__init__()
            self.text = text
            self.width = width
            self.height = 4.6 * mm

        def draw(self) -> None:
            c = self.canv
            c.saveState()
            _draw_lucide_icon(c, "calendar", 0, 0.7 * mm, 3.4 * mm, GOLD)
            c.setFont(FONT_SEMIBOLD, 8.4)
            c.setFillColor(NAVY)
            c.drawString(4.6 * mm, 1.2 * mm, fa_rtl(self.text))
            c.restoreState()

    meta_col: list[Flowable] = [
        MetaPeriodLine(period_str, 66 * mm),
        RTLText(f"تاریخ تهیه گزارش: {generated_jalali}", font_name=FONT_REGULAR, font_size=7.8, leading=11.0, color=INK_MUTED, align=TA_LEFT),
    ]
    if filter_parts:
        meta_col.append(RTLText(" · ".join(filter_parts), font_name=FONT_REGULAR, font_size=7.4, leading=10.2, color=COBALT, align=TA_LEFT))

    title_col: list[Flowable] = [
        RTLText("گزارش مالی سینادیا", font_name=FONT_BOLD, font_size=16.5, leading=21.5, color=NAVY),
        RTLText("خلاصه عملکرد مدیریتی · فروش، هزینه‌ها و مانده عملیاتی", font_name=FONT_REGULAR, font_size=8.6, leading=12.4, color=INK_SECONDARY),
    ]

    logo: Flowable = (
        RLImage(str(LOGO_PATH), width=15.5 * mm, height=15.5 * mm, kind="proportional", mask="auto")
        if LOGO_PATH.is_file()
        else Spacer(15.5 * mm, 15.5 * mm)
    )

    hdr = Table(
        [[meta_col, title_col, logo]],
        colWidths=[68.0 * mm, CONTENT_W - 68.0 * mm - 18.0 * mm, 18.0 * mm],
    )
    hdr.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (2, 0), (2, 0), "RIGHT"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (1, 0), (1, 0), 3.5 * mm),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5 * mm),
            ]
        )
    )
    return [hdr, MastheadRule(CONTENT_W), Spacer(1, 4.5 * mm)]


def _build_kpi_grid(report: dict) -> Table:
    sales = report["sales"]
    expenses = report["expenses"]
    overview = report["operating_overview"]
    comparison = report["comparison"]

    balance = int(overview["approximate_operating_balance_toman"])
    if balance > 0:
        b_bg, b_bdr, b_top, b_badge, b_col, b_pill = POSITIVE_SOFT, POSITIVE_BORDER, POSITIVE_COLOR, POSITIVE_BADGE, POSITIVE_COLOR, "مثبت"
    elif balance < 0:
        b_bg, b_bdr, b_top, b_badge, b_col, b_pill = NEGATIVE_SOFT, NEGATIVE_BORDER, NEGATIVE_COLOR, NEGATIVE_BADGE, NEGATIVE_COLOR, "منفی"
    else:
        b_bg, b_bdr, b_top, b_badge, b_col, b_pill = SURFACE, BORDER, NAVY, NEUTRAL_SOFT, NAVY, "متعادل"

    net_pct = comparison.get("net_sales_delta_percent")
    if net_pct is not None and net_pct != 0:
        sales_sub = f"{to_persian_digits(str(abs(net_pct)))}٪ {'رشد' if net_pct > 0 else 'کاهش'}"
    else:
        sales_sub = ""

    exp_sub = f"{to_persian_digits(str(expenses.get('total_expenses_count', 0)))} ثبت فعال"
    inv_sub = f"میانگین {format_number_fa(sales['average_purchase_toman'])}"

    gutter = 3.2 * mm
    card_w = (CONTENT_W - 3.0 * gutter) / 4.0  # Exact 43.35 mm
    card_h = 27.0 * mm

    # RTL order (Right -> Left): Operating Balance | Net Sales | Total Expenses | Invoices
    card_inv = PrototypeKPICard(
        label="تعداد فاکتورها",
        value=to_persian_digits(str(sales["active_purchase_count"])),
        unit="فاکتور فعال",
        sub_right=inv_sub,
        icon_name="file-text",
        bg_color=SURFACE,
        border_color=BORDER,
        top_accent=NEUTRAL_ACCENT,
        top_accent_w=1.8,
        badge_bg=NEUTRAL_SOFT,
        accent_color=NEUTRAL_COLOR,
        width=card_w,
        height=card_h,
    )
    card_exp = PrototypeKPICard(
        label="هزینه کل",
        value=format_number_fa(expenses["total_expenses_toman"]),
        unit="تومان",
        sub_right=exp_sub,
        icon_name="receipt",
        bg_color=SURFACE,
        border_color=BORDER,
        top_accent=EXPENSE_COLOR,
        top_accent_w=2.0,
        badge_bg=EXPENSE_SOFT,
        accent_color=EXPENSE_COLOR,
        width=card_w,
        height=card_h,
    )
    card_sales = PrototypeKPICard(
        label="فروش خالص",
        value=format_number_fa(sales["net_sales_toman"]),
        unit="تومان",
        sub_right=sales_sub,
        icon_name="trending-up",
        bg_color=SURFACE,
        border_color=BORDER,
        top_accent=SALES_COLOR,
        top_accent_w=2.0,
        badge_bg=SALES_SOFT,
        accent_color=SALES_COLOR,
        width=card_w,
        height=card_h,
    )
    card_bal = PrototypeKPICard(
        label="مانده عملیاتی تقریبی",
        value=format_number_fa(balance),
        unit="تومان",
        status_pill=b_pill,
        icon_name="chart-combined",
        bg_color=b_bg,
        border_color=b_bdr,
        top_accent=b_top,
        top_accent_w=2.5,
        badge_bg=b_badge,
        accent_color=b_col,
        width=card_w,
        height=card_h,
        value_size=14.0,
    )

    grid = Table(
        [[card_inv, "", card_exp, "", card_sales, "", card_bal]],
        colWidths=[card_w, gutter, card_w, gutter, card_w, gutter, card_w],
    )
    grid.setStyle(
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
    return grid


def _build_summary_card(report: dict, card_w: float, min_h: float) -> RoundedCardWrapper:
    inner_w = card_w - 8.0 * mm
    sales = report["sales"]
    expenses = report["expenses"]
    refunds = sales.get("refunds_and_cancellations", {})
    refund_cnt = int(refunds.get("full_refund_count", 0)) + int(refunds.get("partial_refund_count", 0))
    balance = int(report["operating_overview"]["approximate_operating_balance_toman"])
    bal_col = POSITIVE_COLOR if balance > 0 else (NEGATIVE_COLOR if balance < 0 else NAVY)
    bal_bg = POSITIVE_SOFT if balance > 0 else (NEGATIVE_SOFT if balance < 0 else SURFACE_WARM)

    rows = [
        [RTLText(format_toman_fa(sales["subtotal_toman"]), font_name=FONT_SEMIBOLD, font_size=8.2, color=INK, align=TA_LEFT), RTLText("فروش ناخالص", font_size=8.2, color=INK_SECONDARY)],
        [RTLText(format_toman_fa(sales["total_discount_toman"]), font_name=FONT_REGULAR, font_size=8.2, color=INK_MUTED, align=TA_LEFT), RTLText("تخفیف‌ها", font_size=8.2, color=INK_SECONDARY)],
        [
            RTLText(format_toman_fa(sales["refunded_amount_toman"]), font_name=FONT_SEMIBOLD, font_size=8.2, color=NEGATIVE_COLOR if sales["refunded_amount_toman"] > 0 else INK_MUTED, align=TA_LEFT),
            RTLText(f"استردادها ({to_persian_digits(str(refund_cnt))} مورد)", font_size=8.2, color=INK_SECONDARY),
        ],
        [RTLText(format_toman_fa(sales["net_sales_toman"]), font_name=FONT_SEMIBOLD, font_size=8.2, color=SALES_COLOR, align=TA_LEFT), RTLText("فروش خالص وصول‌شده", font_size=8.2, color=INK_SECONDARY)],
        [RTLText(format_toman_fa(expenses["total_expenses_toman"]), font_name=FONT_SEMIBOLD, font_size=8.2, color=EXPENSE_COLOR, align=TA_LEFT), RTLText("هزینه‌های فعال", font_size=8.2, color=INK_SECONDARY)],
        [RTLText(format_toman_fa(balance), font_name=FONT_BOLD, font_size=8.6, color=bal_col, align=TA_LEFT), RTLText("مانده عملیاتی تقریبی", font_name=FONT_BOLD, font_size=8.5, color=bal_col)],
    ]
    tbl = Table(rows, colWidths=[inner_w * 0.44, inner_w * 0.56])
    tbl.setStyle(
        TableStyle(
            [
                ("LINEBELOW", (0, 0), (-1, 4), 0.45, BORDER_LIGHT),
                ("BACKGROUND", (0, 5), (-1, 5), bal_bg),
                ("TOPPADDING", (0, 0), (-1, 4), 4.6),
                ("BOTTOMPADDING", (0, 0), (-1, 4), 4.6),
                ("TOPPADDING", (0, 5), (-1, 5), 6.0),
                ("BOTTOMPADDING", (0, 5), (-1, 5), 6.0),
                ("LEFTPADDING", (0, 0), (-1, 4), 0),
                ("RIGHTPADDING", (0, 0), (-1, 4), 0),
                ("LEFTPADDING", (0, 5), (-1, 5), 4),
                ("RIGHTPADDING", (0, 5), (-1, 5), 4),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )

    inner = Table(
        [[SectionHeadRow("خلاصه وضعیت مالی", "wallet", width=inner_w)], [Spacer(1, 2.0 * mm)], [tbl]],
        colWidths=[inner_w],
    )
    inner.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
    return RoundedCardWrapper(inner, width=card_w, min_height=min_h)


def _build_trend_card(report: dict, card_w: float, min_h: float) -> RoundedCardWrapper:
    inner_w = card_w - 8.0 * mm
    daily_trend = report.get("daily_trend") or []
    busy_hours = report.get("busy_hours") or []

    if len(daily_trend) >= 2:
        title = "روند روزانه فروش و هزینه‌ها"
        # Cap visual bar pairs at 16 evenly sampled points if 30-day range so bars stay crisp and airy
        src = daily_trend
        if len(src) > 16:
            step = (len(src) - 1) / 15.0
            src = [src[round(i * step)] for i in range(16)]
        series = [
            (r["date_jalali"][5:] if len(r["date_jalali"]) >= 10 else r["date_jalali"], max(0, int(r["net_sales_toman"])), max(0, int(r["expenses_toman"])))
            for r in src
        ]
        dual = True
    elif busy_hours:
        title = "روند فروش ساعتی (تهران)"
        series = [(to_persian_digits(f"{int(r['hour']):02d}:00"), max(0, int(r["net_sales_toman"])), 0) for r in busy_hours]
        dual = False
    else:
        title = "مقایسه فروش و هزینه‌ها"
        series = [("فروش خالص", max(0, int(report["sales"]["net_sales_toman"])), max(0, int(report["expenses"]["total_expenses_toman"])))]
        dual = True

    chart_h = min_h - 16.0 * mm
    d = Drawing(inner_w, chart_h)

    # Subtle legend at top-left
    if dual:
        ly = chart_h - 2.6 * mm
        d.add(Rect(0, ly, 2.3 * mm, 2.3 * mm, rx=0.5 * mm, ry=0.5 * mm, fillColor=GOLD_CHART, strokeColor=None, strokeWidth=0))
        d.add(String(3.5 * mm, ly + 0.3 * mm, fa_rtl("هزینه‌ها"), fontName=FONT_REGULAR, fontSize=7.1, fillColor=INK_SECONDARY))
        d.add(Rect(17.5 * mm, ly, 2.3 * mm, 2.3 * mm, rx=0.5 * mm, ry=0.5 * mm, fillColor=NAVY, strokeColor=None, strokeWidth=0))
        d.add(String(21.0 * mm, ly + 0.3 * mm, fa_rtl("فروش خالص"), fontName=FONT_REGULAR, fontSize=7.1, fillColor=INK_SECONDARY))

    pL = 10.5 * mm
    pR = inner_w - 1.5 * mm
    pB = 6.2 * mm
    pT = chart_h - (6.0 * mm if dual else 2.5 * mm)
    plot_w = pR - pL
    plot_h = pT - pB

    max_val = max([max(s, e) for _, s, e in series] + [1])
    for idx in range(4):
        frac = idx / 3.0
        y = pB + frac * plot_h
        ln = Line(pL, y, pR, y, strokeColor=GOLD_SOFT if idx == 0 else BORDER_LIGHT, strokeWidth=0.75 if idx == 0 else 0.5)
        if idx > 0:
            ln.strokeDashArray = [2.2, 2.2]
        d.add(ln)
        val = round(max_val * frac)
        d.add(String(pL - 1.6 * mm, y - 0.9 * mm, fa_rtl(_format_compact_toman_axis(val)), fontName=FONT_REGULAR, fontSize=6.7, fillColor=INK_MUTED, textAnchor="end"))

    n = len(series)
    slot = plot_w / max(n, 1)
    bar_w = min(slot * (0.36 if dual else 0.45), 2.5 * mm if dual else 5.5 * mm)
    tick_every = max(1, (n + 4) // 5)

    for i, (lbl, s_val, e_val) in enumerate(series):
        cx = pL + (i + 0.5) * slot
        s_h = (s_val / max_val) * plot_h
        e_h = (e_val / max_val) * plot_h
        if dual:
            if s_h > 0.4:
                d.add(Rect(cx - bar_w - 0.35 * mm, pB, bar_w, s_h, rx=0.5 * mm, ry=0.5 * mm, fillColor=NAVY, strokeColor=None, strokeWidth=0))
            if e_h > 0.4:
                d.add(Rect(cx + 0.35 * mm, pB, bar_w * 0.88, e_h, rx=0.5 * mm, ry=0.5 * mm, fillColor=GOLD_CHART, strokeColor=None, strokeWidth=0))
        else:
            if s_h > 0.4:
                d.add(Rect(cx - bar_w / 2.0, pB, bar_w, s_h, rx=0.6 * mm, ry=0.6 * mm, fillColor=NAVY, strokeColor=None, strokeWidth=0))

        if i % tick_every == 0 or i == n - 1:
            d.add(String(cx, pB - 3.9 * mm, fa_rtl(lbl), fontName=FONT_REGULAR, fontSize=6.6, fillColor=INK_MUTED, textAnchor="middle"))

    inner = Table(
        [[SectionHeadRow(title, "bar-chart", width=inner_w)], [Spacer(1, 2.0 * mm)], [d]],
        colWidths=[inner_w],
    )
    inner.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
    return RoundedCardWrapper(inner, width=card_w, min_height=min_h)


def _open_table(headers: list[tuple[str, int]], rows: list[list[Flowable]], col_widths: list[float], *, repeat: bool = False) -> Table:
    all_rows = [
        [RTLText(lbl, font_name=FONT_SEMIBOLD, font_size=7.6, leading=10.8, color=INK_MUTED, align=al) for lbl, al in headers]
    ] + rows
    tbl = Table(all_rows, colWidths=col_widths, repeatRows=1 if repeat else 0, splitByRow=1)
    tbl.setStyle(
        TableStyle(
            [
                ("LINEBELOW", (0, 0), (-1, 0), 0.95, NAVY),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [SURFACE, ZEBRA_ROW]),
                ("LINEBELOW", (0, 1), (-1, -2), 0.4, BORDER_LIGHT),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, 0), 2.5),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 4.5),
                ("TOPPADDING", (0, 1), (-1, -1), 4.8),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 4.8),
                ("LEFTPADDING", (0, 0), (-1, -1), 2.5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 2.5),
            ]
        )
    )
    return tbl


def _build_payments_card(report: dict, card_w: float, min_h: float) -> RoundedCardWrapper:
    inner_w = card_w - 8.0 * mm
    mixed_cnt = int(report.get("mixed_purchase_count", 0))
    meta = f"{to_persian_digits(str(mixed_cnt))} فاکتور ترکیبی" if mixed_cnt > 0 else ""

    rows: list[list[Flowable]] = []
    for item in report.get("payment_breakdown", []):
        rows.append(
            [
                RTLText(format_number_fa(item["amount_toman"]), font_name=FONT_SEMIBOLD, font_size=8.0, color=INK, align=TA_LEFT),
                RTLText(to_persian_digits(str(item["entry_count"])), font_size=7.8, color=INK_MUTED, align=TA_CENTER),
                ShareBarCell(item["share_percent"], width=21.0 * mm),
                RTLText(item["label"], font_name=FONT_BOLD, font_size=8.0, color=INK),
            ]
        )

    peak = report.get("peak_hour")
    if peak:
        rows.append(
            [
                RTLText(format_number_fa(peak["net_sales_toman"]), font_name=FONT_SEMIBOLD, font_size=8.0, color=SALES_COLOR, align=TA_LEFT),
                RTLText(f"{to_persian_digits(str(peak['purchase_count']))} خرید", font_size=7.6, color=INK_MUTED, align=TA_CENTER),
                RTLText(peak["label"], font_size=7.4, color=INK_MUTED, align=TA_CENTER),
                RTLText("ساعت اوج", font_size=7.8, color=INK_MUTED),
            ]
        )

    tbl = _open_table(
        [("مبلغ (تومان)", TA_LEFT), ("تعداد", TA_CENTER), ("سهم", TA_CENTER), ("روش پرداخت", TA_RIGHT)],
        rows,
        [24.0 * mm, 13.0 * mm, 23.0 * mm, inner_w - 60.0 * mm],
    )
    inner = Table(
        [[SectionHeadRow("روش‌های پرداخت", "credit-card", width=inner_w, meta=meta)], [Spacer(1, 1.8 * mm)], [tbl]],
        colWidths=[inner_w],
    )
    inner.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
    return RoundedCardWrapper(inner, width=card_w, min_height=min_h)


def _build_products_card(report: dict, card_w: float, min_h: float) -> RoundedCardWrapper:
    inner_w = card_w - 8.0 * mm
    top_products = report.get("top_products") or []
    rows = [
        [
            RTLText(format_number_fa(p["net_toman"]), font_name=FONT_SEMIBOLD, font_size=8.0, color=INK, align=TA_LEFT),
            RTLText(to_persian_digits(str(p["quantity_sold"])), font_size=7.8, color=INK_MUTED, align=TA_CENTER),
            RTLText(p["product_name"], font_name=FONT_BOLD, font_size=8.0, color=INK),
        ]
        for p in top_products[:5]
    ]
    if not rows:
        rows = [[RTLText("فروش محصولی ثبت نشده است.", font_size=8.0, color=INK_MUTED, align=TA_CENTER), "", ""]]

    tbl = _open_table(
        [("فروش خالص (تومان)", TA_LEFT), ("تعداد", TA_CENTER), ("نام محصول", TA_RIGHT)],
        rows,
        [25.0 * mm, 12.0 * mm, inner_w - 37.0 * mm],
    )
    inner = Table(
        [[SectionHeadRow("پرفروش‌ترین محصولات", "coffee", width=inner_w, meta="۵ محصول برتر")], [Spacer(1, 1.8 * mm)], [tbl]],
        colWidths=[inner_w],
    )
    inner.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
    return RoundedCardWrapper(inner, width=card_w, min_height=min_h)


def _build_transparency_note(disclaimer: str) -> Table:
    box = Table(
        [[RTLText(f"شفافیت مالی: {disclaimer}", font_name=FONT_REGULAR, font_size=7.6, leading=11.4, color=INK_MUTED)]],
        colWidths=[CONTENT_W],
    )
    box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SURFACE_WARM),
                ("LINEAFTER", (0, 0), (0, 0), 2.2, GOLD),
                ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 9),
            ]
        )
    )
    return box


# ---------------------------------------------------------------------------
# Main Public Renderer
# ---------------------------------------------------------------------------


def render_financial_report_pdf(report: dict) -> bytes:
    """Render the financial dashboard report dict as the approved Sinadia A4 Persian RTL PDF."""
    _ensure_fonts()
    buffer = BytesIO()

    filters = report["filters"]
    expenses = report["expenses"]
    overview = report["operating_overview"]

    period_label = f"{filters['date_from_jalali']} تا {filters['date_to_jalali']}"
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

    # =======================================================================
    # PAGE 1 — EXECUTIVE OVERVIEW (Exact 1:1 Approved Prototype)
    # =======================================================================
    story.extend(_build_masthead(report))
    story.append(_build_kpi_grid(report))
    story.append(Spacer(1, 4.8 * mm))

    # Row 2: Sales/Expenses Trend Chart (Left 111.5 mm) + Financial Summary (Right 67.5 mm)
    r2_gap = 4.0 * mm
    sum_w = 67.5 * mm
    chart_w = CONTENT_W - sum_w - r2_gap  # 111.5 mm
    r2_h = 66.0 * mm
    row2 = Table(
        [[_build_trend_card(report, chart_w, r2_h), "", _build_summary_card(report, sum_w, r2_h)]],
        colWidths=[chart_w, r2_gap, sum_w],
    )
    row2.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(row2)
    story.append(Spacer(1, 4.8 * mm))

    # Row 3: Top Products (Left 89.5 mm) + Payment Methods (Right 89.5 mm)
    r3_gap = 4.0 * mm
    half_w = (CONTENT_W - r3_gap) / 2.0  # 89.5 mm
    r3_h = 59.0 * mm
    row3 = Table(
        [[_build_products_card(report, half_w, r3_h), "", _build_payments_card(report, half_w, r3_h)]],
        colWidths=[half_w, r3_gap, half_w],
    )
    row3.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(row3)
    story.append(Spacer(1, 4.8 * mm))

    # Transparent Financial Clarification Note
    story.append(_build_transparency_note(overview["disclaimer"]))

    # =======================================================================
    # PAGE 2+ — CONTINUATION PAGES (Expense Categories, Categories & Daily Ledger)
    # =======================================================================
    exp_by_cat = expenses.get("by_category") or []
    daily_trend = report.get("daily_trend") or []
    top_categories = report.get("top_categories") or []
    top_products = report.get("top_products") or []

    if exp_by_cat or len(daily_trend) >= 2 or top_categories:
        story.append(PageBreak())
        story.append(Spacer(1, 1.5 * mm))

        # 1. Expense Categories Card
        if exp_by_cat:
            inner_w = CONTENT_W - 8.0 * mm
            total_exp = max(1, int(expenses.get("total_expenses_toman", 0)))
            meta = (
                f"مجموع: {format_toman_fa(expenses['total_expenses_toman'])} "
                f"(کافه {format_number_fa(expenses['cafe_expenses_toman'])} · رویداد {format_number_fa(expenses['event_expenses_toman'])})"
            )
            exp_rows = []
            for row in exp_by_cat:
                share = round((int(row["total_toman"]) / total_exp) * 100.0, 1) if expenses.get("total_expenses_toman", 0) > 0 else 0.0
                exp_rows.append(
                    [
                        RTLText(format_number_fa(row["total_toman"]), font_name=FONT_SEMIBOLD, font_size=8.2, color=EXPENSE_COLOR, align=TA_LEFT),
                        RTLText(f"{to_persian_digits(str(share))}٪", font_size=8.0, color=INK_MUTED, align=TA_CENTER),
                        RTLText(to_persian_digits(str(row["count"])), font_size=8.0, color=INK_MUTED, align=TA_CENTER),
                        ScopePill(row["scope_label"], is_cafe=(row["scope"] == "cafe")),
                        RTLText(row["category_name"], font_name=FONT_BOLD, font_size=8.2, color=INK),
                    ]
                )
            exp_tbl = _open_table(
                [("مبلغ کل (تومان)", TA_LEFT), ("سهم", TA_CENTER), ("تعداد", TA_CENTER), ("حوزه", TA_CENTER), ("دسته‌بندی هزینه", TA_RIGHT)],
                exp_rows,
                [30.0 * mm, 16.0 * mm, 14.0 * mm, 18.0 * mm, inner_w - 78.0 * mm],
            )
            exp_inner = Table(
                [[SectionHeadRow("دسته‌بندی هزینه‌های فعال", "tags", width=inner_w, meta=meta)], [Spacer(1, 2.0 * mm)], [exp_tbl]],
                colWidths=[inner_w],
            )
            exp_inner.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
            story.append(RoundedCardWrapper(exp_inner, width=CONTENT_W))
            story.append(Spacer(1, 5.0 * mm))

        # 2. Menu Category Performance (compact card)
        if top_categories:
            inner_w = CONTENT_W - 8.0 * mm
            cat_rows = [
                [
                    RTLText(format_number_fa(c["net_toman"]), font_name=FONT_SEMIBOLD, font_size=8.2, color=SALES_COLOR, align=TA_LEFT),
                    RTLText(to_persian_digits(str(c["order_count"])), font_size=8.0, color=INK_MUTED, align=TA_CENTER),
                    RTLText(to_persian_digits(str(c["quantity_sold"])), font_size=8.0, color=INK_MUTED, align=TA_CENTER),
                    RTLText(c["category_name"], font_name=FONT_BOLD, font_size=8.2, color=INK),
                ]
                for c in top_categories
            ]
            cat_tbl = _open_table(
                [("فروش خالص (تومان)", TA_LEFT), ("تعداد فاکتور", TA_CENTER), ("تعداد قلم", TA_CENTER), ("دسته‌بندی منو", TA_RIGHT)],
                cat_rows,
                [36.0 * mm, 22.0 * mm, 20.0 * mm, inner_w - 78.0 * mm],
            )
            cat_inner = Table(
                [[SectionHeadRow("عملکرد دسته‌بندی‌های منو", "coffee", width=inner_w)], [Spacer(1, 2.0 * mm)], [cat_tbl]],
                colWidths=[inner_w],
            )
            cat_inner.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
            story.append(KeepTogether([RoundedCardWrapper(cat_inner, width=CONTENT_W), Spacer(1, 5.0 * mm)]))

        # 3. Full Remaining Top Products (when more than 5 exist)
        if len(top_products) > 5:
            inner_w = CONTENT_W - 8.0 * mm
            full_p_rows = [
                [
                    RTLText(format_number_fa(p["net_toman"]), font_name=FONT_SEMIBOLD, font_size=8.1, color=INK, align=TA_LEFT),
                    RTLText(to_persian_digits(str(p["quantity_sold"])), font_size=8.0, color=INK_MUTED, align=TA_CENTER),
                    RTLText(p["category_name"], font_size=8.0, color=INK_MUTED),
                    RTLText(p["product_name"], font_name=FONT_BOLD, font_size=8.1, color=INK),
                ]
                for p in top_products
            ]
            fp_tbl = _open_table(
                [("فروش خالص (تومان)", TA_LEFT), ("تعداد", TA_CENTER), ("دسته‌بندی", TA_RIGHT), ("نام محصول", TA_RIGHT)],
                full_p_rows,
                [34.0 * mm, 16.0 * mm, 42.0 * mm, inner_w - 92.0 * mm],
            )
            fp_inner = Table(
                [[SectionHeadRow("فهرست کامل پرفروش‌ترین محصولات", "coffee", width=inner_w)], [Spacer(1, 2.0 * mm)], [fp_tbl]],
                colWidths=[inner_w],
            )
            fp_inner.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
            story.append(KeepTogether([RoundedCardWrapper(fp_inner, width=CONTENT_W), Spacer(1, 5.0 * mm)]))

        # 4. Daily Sales & Expenses Ledger (multi-day reports — repeatable header across pages)
        if len(daily_trend) >= 2:
            story.append(CondPageBreak(44 * mm))
            story.append(SectionHeadRow("دفتر روزانه فروش و هزینه‌ها", "calendar-clock", width=CONTENT_W, meta="تمام مبالغ به تومان"))
            story.append(Spacer(1, 2.2 * mm))
            day_rows = []
            for row in daily_trend:
                day_bal = int(row["net_sales_toman"]) - int(row["expenses_toman"])
                d_col = POSITIVE_COLOR if day_bal > 0 else (NEGATIVE_COLOR if day_bal < 0 else INK)
                day_rows.append(
                    [
                        RTLText(format_number_fa(day_bal), font_name=FONT_SEMIBOLD, font_size=8.1, color=d_col, align=TA_LEFT),
                        RTLText(format_number_fa(row["expenses_toman"]), font_name=FONT_SEMIBOLD, font_size=8.1, color=EXPENSE_COLOR, align=TA_LEFT),
                        RTLText(format_number_fa(row["net_sales_toman"]), font_name=FONT_SEMIBOLD, font_size=8.1, color=SALES_COLOR, align=TA_LEFT),
                        RTLText(to_persian_digits(str(row["purchase_count"])), font_size=8.0, color=INK_MUTED, align=TA_CENTER),
                        RTLText(row["date_jalali"], font_name=FONT_BOLD, font_size=8.1, color=INK),
                    ]
                )
            day_tbl = _open_table(
                [("مانده روزانه", TA_LEFT), ("هزینه‌ها", TA_LEFT), ("فروش خالص", TA_LEFT), ("تعداد خرید", TA_CENTER), ("تاریخ (شمسی)", TA_RIGHT)],
                day_rows,
                [40.0 * mm, 38.0 * mm, 40.0 * mm, 24.0 * mm, CONTENT_W - 142.0 * mm],
                repeat=True,
            )
            story.append(day_tbl)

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
