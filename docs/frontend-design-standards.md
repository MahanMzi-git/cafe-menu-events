# Sinadia Admin — Frontend Design Standards

Mandatory UI/UX, visual identity, and responsive engineering reference for all Sinadia Admin Panel (`admin-panel/`) pages and future PRs. Derived from the official `frontend-design` skill (`anthropics/skills`, commit `41bbe19d`) and Sinadia's established brand identity.

---

## 1. Visual Identity & Brand Tokens

Shared tokens live in `admin-panel/src/styles/design-system.css` under the `--sn-*` namespace. Never hardcode arbitrary hex colors inside page CSS when a token exists.

| Role | Token | Value | Usage |
|---|---|---|---|
| Primary Brand (Royal Navy) | `--sn-navy` | `#16325b` | Primary actions, active tabs, key headings, chart sales series |
| Primary Hover (Cobalt) | `--sn-cobalt` | `#1f4a84` | Button hover, interactive links, secondary accents |
| Brand Tint | `--sn-navy-soft` | `#eef3f9` | Subtle active pill backgrounds, table headers |
| Warm Cream Canvas | `--sn-cream` | `#f6f1ea` | Page canvas & calm secondary summary bands |
| Elevated Surface | `--sn-surface` | `#ffffff` | Primary content cards, modals, drawers |
| Warm Surface Alt | `--sn-surface-warm` | `#fcfaf7` | Alternating table rows, subtle callouts |
| Restrained Gold Accent | `--sn-gold` | `#b58c44` | Restrained highlights, protected role badges, expense series accent |
| Wood-Inspired Border | `--sn-border` | `#e4dbd0` | Card outlines, hairline dividers |
| Text Primary | `--sn-ink` | `#1c2633` | Body copy, table values (contrast > 12:1 on white) |
| Text Muted | `--sn-muted` | `#5c6773` | Captions, helper text, secondary metadata (contrast > 4.8:1) |
| Positive / Success | `--sn-positive` | `#166534` | Positive deltas, active status |
| Danger / Critical | `--sn-danger` | `#991b1b` | Voided, destructive confirmation, critical permission risk |
| Warning / Amber | `--sn-warn` | `#92400e` | Disclaimers, forbidden notices |

### Brand Non-Negotiables
- Preserve the original Sinadia logo (`sinadia-logo-blue.png`) untouched — no glow, distortion, or redraw.
- Use Sinadia's `Markazi` Persian typography (`font-family: Markazi, serif`) with `line-height: 1.55` for body and `1.3` for headings.
- Never use generic SaaS dark gradients, loud multi-color card rainbows, or middle-dot-stuffed metadata eyebrows.

---

## 2. Spacing, Radii & Elevation

- **Spacing Scale**: `4px` (`--sn-s1`), `8px` (`--sn-s2`), `12px` (`--sn-s3`), `16px` (`--sn-s4`), `20px` (`--sn-s5`), `24px` (`--sn-s6`), `32px` (`--sn-s7`).
- **Radii**: `--sn-radius-sm: 8px` (inputs/chips), `--sn-radius-md: 12px` (buttons/banners), `--sn-radius-lg: 16px` (primary cards/modals).
- **Elevation**: Restrained single-layer shadow `--sn-shadow-sm: 0 1px 3px rgba(22, 50, 91, 0.06)` on elevated cards; `--sn-shadow-md` only on modals/drawers.

---

## 3. Page Architecture & Layout Rules

1. **Page Header (`.sn-page-header`)**: Clean white/cream surface with subtle royal-navy accent border (not a heavy dark banner competing with the sidebar). Contains: `<h1>` title, 1-line subtitle, active context pill (e.g., Jalali reporting period), and at most 1 primary CTA button.
2. **KPI Row (`.sn-kpi-grid`)**: Maximum **4 primary KPIs** in the top row (`4 cols` on desktop `>= 1100px`, `2 cols` on tablet `>= 600px`, `1 col` on mobile `< 600px`). Secondary metrics belong in dedicated lower sections.
3. **Compact Filters (`.sn-toolbar`)**: Keep primary controls (presets/search/date) in a single calm row; collapse secondary filters into an expandable `.sn-filter-drawer` (`aria-expanded`).
4. **Tables & Narrow Screens**:
   - Desktop/Tablet (`>= 768px`): Clean table inside `.sn-table-wrap` (`overflow-x: auto`).
   - Mobile (`< 768px`): Switch multi-column tables (`>= 4` columns) to `.sn-mobile-list` record cards so users never fight horizontal clipping.
5. **States**: Every data view must implement `.sn-state` for **Loading** (`role="status"`), **Empty** (actionable guidance), **Error** (`role="alert"` + Retry), and **Forbidden** (`403` in-page notice, never silent logout).
6. **RTL & Numeric Discipline**:
   - Use CSS logical properties (`margin-inline`, `padding-inline`, `text-align: start`) wherever practical.
   - Wrap formatted Toman amounts and dates in `<bdi>` or `dir="ltr"` with `unicode-bidi: isolate` so minus signs and thousands separators never invert in RTL.

---

## 4. Responsive Breakpoints (Mandatory 320px–1920px Verification)

Every new or redesigned page MUST be verified with Playwright at:
- `320×720` (Small mobile)
- `375×812` (Standard mobile)
- `430×932` (Large mobile)
- `768×1024` (Tablet portrait)
- `1024×768` (Tablet landscape)
- `1366×768` (Laptop)
- `1440×900` (Desktop)
- `1920×1080` (Large desktop)

**Zero-Overflow Invariant**: `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1` at every viewport.

---

## 5. Overlay, Modal, Drawer & Toast Layering Standards

Every overlay in Sinadia Admin MUST follow this single z-index hierarchy (defined in `admin-panel/src/styles/design-system.css`):

| Layer | Token | Value | Components |
|---|---|---|---|
| Sticky Headers | `--sn-z-sticky` | `10` | `.modal-heading`, sticky table headers |
| Mobile Bottom Nav | `--sn-z-nav` | `30` | `.bottom-nav` |
| Drawer Scrim | `--sn-z-scrim` | `35` | `.drawer-scrim` |
| Slide Drawers | `--sn-z-drawer` | `40` | `.more-nav`, side drawers |
| Popovers & Menus | `--sn-z-popover` | `50` | `.custom-select-popover`, header search/notification panels |
| Toast Notifications | `--sn-z-toast` | `70` | `.toast` (corner on desktop, top-safe on mobile `< 1024px`) |
| Modal Dialogs | Browser Top-Layer | `dialog.showModal()` | `Modal.jsx` (always above all page z-indices) |

### Mandatory Popup Rules
1. **Viewport Fit & Internal Scroll**: Every modal form uses `.sn-modal-form` with padded `.sn-modal-body` (`padding: 18px 22px; overflow-y: auto`) and pinned `.sn-modal-footer` (`border-top: 1px solid var(--sn-border)`). Never place unpadded `.sn-page` directly inside `Modal`.
2. **Focus & Keyboard**: `Modal.jsx` must set `aria-modal="true"`, unique `useId()` `aria-labelledby`, trap `Tab`/`Shift+Tab`, close on `Escape` and backdrop click, lock `document.body.style.overflow`, and restore focus to the triggering element on close.
3. **Non-Obstructive Toasts**: Toasts anchor at bottom-end on desktop and top-center on mobile so they never obscure bottom navigation or modal footer actions.
4. **Sensitive Action Confirmation**: Any destructive or high-privilege permission change must show a clear in-dialog confirmation warning and require an explicit audit reason.

---

## 6. Pre-Merge UI Checklist for Future PRs

- [ ] Uses `--sn-*` tokens from `design-system.css` (no rogue palettes).
- [ ] Top KPI grid has at most 4 primary KPIs.
- [ ] Filter bar is compact; advanced filters collapse on mobile.
- [ ] All interactive controls have `min-height: 44px`, visible `:focus-visible` rings, and accessible labels.
- [ ] Tables adapt cleanly below `768px` (mobile cards or contained scroll, zero page horizontal overflow).
- [ ] Loading, empty, error, and 403 forbidden states are implemented and tested.
- [ ] Real-browser Playwright screenshots captured at desktop (`1440×900`) and mobile (`375×812`) against live Django + PostgreSQL.
- [ ] Public website files (`src/`, `public/`, `index.html`, `.github/workflows/pages.yml`) remain untouched.
