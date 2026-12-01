# Café Sinadia — Visual restoration report

Date: November 30, 2026
Branch preserved: `codex/deploy-react-migration`

## Executive summary

Restored the principal screenshot-defined compositions in the existing React application: the sapphire jewelry hero and botanical, women's and men's arched category cards, gallery editorial image grouping, shared floating cream header and independently animated navigation, printed café menu cards, Persian menu decorations, and rug-backed compact homepage event notices. The story uses the existing video inside the original gold frame; reservations retain their request-preparation and phone-confirmation behavior within the restored wine/double-contour layout.

The React/Vite/TypeScript/Tailwind architecture, static routes, menu/event/category data, search, links, video lifecycle and reservation logic remain in place. Existing working-tree edits were preserved. No backend or new product functionality was added.

## Reference screenshot inventory

All 27 supplied images were visually inspected in labeled comparison sheets before application edits. `after-*` means target and `before-*` means regression evidence. The actual folders are `firstpage (home)`, `jewelery-gallery(store)` and `menu-page`.

| Folder | Filename | Role | Dimensions | Matching reference |
|---|---|---|---|---|
| firstpage (home) | `after-firstpage-latest-events.png` | Target | 1919 × 942 | before-firstpage-latest-events.png |
| firstpage (home) | `after-firstpage-reservation.png` | Target | 1920 × 1080 | before-firstpage-reservation.png |
| firstpage (home) | `after-firstpage-story.png` | Target | 1920 × 1080 | before-firstpage-story.png |
| firstpage (home) | `after-header-closed menu.png` | Target | 1788 × 128 | before-header-closed menu.png |
| firstpage (home) | `after-header-opened-menu.png` | Target | 1804 × 218 | before-header-opening menu.png |
| firstpage (home) | `after-landingpage-appearing-buttons.png` | Target | 1920 × 1080 | before-landingpage-appearing-buttons.png |
| firstpage (home) | `after-menu-first page-favorite items.png` | Target | 1530 × 828 | before-menu-first page-favorite items.png |
| firstpage (home) | `before-firstpage-latest-events.png` | Current | 1920 × 1080 | after-firstpage-latest-events.png |
| firstpage (home) | `before-firstpage-reservation.png` | Current | 1920 × 1080 | after-firstpage-reservation.png |
| firstpage (home) | `before-firstpage-story.png` | Current | 1920 × 1080 | after-firstpage-story.png |
| firstpage (home) | `before-header-closed menu.png` | Current | 1835 × 183 | after-header-closed menu.png |
| firstpage (home) | `before-header-opening menu.png` | Current | 1836 × 240 | after-header-opened-menu.png |
| firstpage (home) | `before-landingpage-appearing-buttons.png` | Current | 1920 × 1080 | after-landingpage-appearing-buttons.png |
| firstpage (home) | `before-menu-first page-favorite items.png` | Current | 1920 × 1080 | after-menu-first page-favorite items.png |
| jewelery-gallery(store) | `after-gallery-buttom-of-page.png` | Target | 1838 × 941 | before-gallery-buttom-of-page.png |
| jewelery-gallery(store) | `after-gallery-sections-men.png` | Target | 1920 × 1080 | before-gallery-sections-men.png |
| jewelery-gallery(store) | `after-gallery-sections-woman.png` | Target | 1919 × 947 | before-gallery-sections-woman.png |
| jewelery-gallery(store) | `after-gallerypage-hero.png` | Target | 1916 × 946 | before-gallerypage-hero.png |
| jewelery-gallery(store) | `before-gallery-buttom-of-page.png` | Current | 1920 × 1080 | after-gallery-buttom-of-page.png |
| jewelery-gallery(store) | `before-gallery-sections-men.png` | Current | 1920 × 1080 | after-gallery-sections-men.png |
| jewelery-gallery(store) | `before-gallery-sections-woman.png` | Current | 1920 × 1080 | after-gallery-sections-woman.png |
| jewelery-gallery(store) | `before-gallerypage-hero.png` | Current | 1920 × 1080 | after-gallerypage-hero.png |
| menu-page | `after-menu-page-background-buttom.png` | Target | 1919 × 946 | Unmatched target: no before image |
| menu-page | `after-menu-page-background.png` | Target | 1891 × 775 | before-menu-page-background.png |
| menu-page | `after-menu-page-item-cards.png` | Target | 1905 × 943 | before-menu-page-item-cards.png |
| menu-page | `before-menu-page-background.png` | Current | 1920 × 1080 | after-menu-page-background.png |
| menu-page | `before-menu-page-item-cards.png` | Current | 1920 × 1080 | after-menu-page-item-cards.png |


The header open pair is matched by content: `before-header-opening menu.png` and `after-header-opened-menu.png`. The menu-bottom target has no before pair. No dedicated events-page screenshot was supplied; that route was checked against the retained implementation, assets and shared visual language, rather than claiming screenshot equivalence.

## Changes by page and section

### Main header and navigation

One shared React header now serves the café routes and gallery. Restored cream capsule, blue mark, circular hamburger/close control, aligned icons and a separate centered navigation capsule. The tray no longer expands the main header's grid or leaves a closed-row gap. Desktop scroll-up reveals it and scroll-down hides it after 12px of directional movement, following the retained legacy behavior. A passive listener schedules one animation frame, and the tray uses transform/opacity without document-flow shifts. Keyboard focus within navigation remains protected. Escape, outside clicks, route changes and gallery focus return remain supported. Mobile uses the established compact dropdown. The home header is transparent over its cinematic scene and becomes cream over later sections.

### Homepage and popular menu

Home favorites and the full menu share `MenuCard`, with original typed items and prices. Restored upright linen surfaces, arched 4:5 image frames, top-corner prices, centered featured tabs, four-column featured layout and a full-menu action. All featured groups remain reachable. Corrected video scrim stacking and restored the blue/red action treatment without changing playback, intro dismissal or reduced-motion logic.

### Homepage events

Restored the supplied blue Persian rug behind two columns of compact white horizontal notices. Images, prominent day/month, title, existing date/time and description remain together. Circular reservation links retain their accessible names and existing destinations. On phones, notices stack into one column with the original textual date still visible.

### Homepage story and reservation

Retained the playable story video and existing wording; placed the original gold frame around its opening and returned the media-left/copy-right desktop composition. Restored the red quotation surface. Wine reservation section now has inset double contours, form-right/copy-left desktop layout, dark fields and a cream submit action. Mobile stacks naturally. The existing phone-confirmation explanation and editable event/date/time/guest fields remain intact.

### Menu page

Restored linen, upper-left red textile, musician, cypress and cloud composition with the red title. Category filters remain functional. Desktop uses five upright cards; tablet and phone grids adapt without overflow. The closing section restores the blue cloud and lower-right red textile from the unmatched target.

### Events page

Preserved the existing curved photographic hero, wave outline, rug, category tabs, event information and reservation links. The shared header now matches the other routes. Applied limited card-corner/image-focal-point refinements based on the retained implementation. No dedicated screenshot restoration is claimed for this route.

### Jewelry hero, categories and editorial

Replaced the incorrect necklace hero with the original sapphire hero image, using its baked-in gold contours and navy corner rather than clipping away those details. Restored left copy/right imagery, paper ground, botanical decoration and category action. Category images retain their source data and focal points. The shared classical arch uses elliptical border geometry, an inset gold contour, clipped image and navy label. Four women's or three centered men's cards appear on desktop; tablet and phone use two columns, centering the final men's card. Category help text remains below the cards. Gallery search remains available from the shared search action and opens its labeled field on demand, preserving filtering and the empty state while matching the reference's clean category section. Restored the large sapphire editorial image and staggered ring/earring images, retaining collection links and all later gallery sections.

## Files modified in this task

| File | Purpose |
|---|---|
| `src/components/SiteChrome.tsx` | Shared header, directional navigation, gallery search hook and preserved focus behavior |
| `src/components/MenuCard.tsx` | Reusable printed item card using existing typed content |
| `src/pages/HomePage.tsx` | Shared cards, event day grouping, header placement, scrim and framed story media |
| `src/pages/MenuPage.tsx` | Original decorative assets, shared cards and closing decoration |
| `src/pages/ShopPage.tsx` | Shared header, sapphire composition, arched categories, on-demand search and editorial grouping |
| `src/styles/restoration.css` | Scoped, reference-specific component geometry and responsive styles |
| `src/main.tsx` | Load the scoped restoration stylesheet after global tokens |
| `README.md` | Clarify the component-stylesheet boundary without replacing earlier documentation edits |
| `scripts/verify-restoration.mjs` | Repeatable production-browser checks and screenshots |
| `docs/visual-restoration-analysis.md` | Pre-implementation inventory, observations and source mapping |
| `docs/visual-restoration-report.md` | This implementation and verification record |

The pre-existing changes to DESIGN.md, migration/QA documents, legacy sources, reservation/contact files and other untracked work were not reset or removed. `src/components/Reservation.tsx` was not edited by this task; its appearance is scoped through the restoration stylesheet.

## Technical decisions

- Retain Tailwind v4 and its CSS-first source configuration. Keep global tokens/defaults in `src/styles.css`; use the explicitly permitted component-specific stylesheet for custom shapes and artwork. No dependency was added.
- Recover the legacy scroll threshold and directional behavior, while keeping React state authoritative and navigation outside layout flow.
- Use actual source assets, including their native contour details. No images were generated, replaced by placeholders or duplicated into public assets.
- Keep menu-card rendering reusable and preserve the full 54-item dataset, rather than copying content for the visual layout.
- Use bounded responsive grids, focal points and reduced-motion overrides. Preserve the gallery's approved mobile split composition and use two-column arches below the desktop breakpoint.
- Preserve current copy and existing functional controls where reference copy differs; this is a restoration of visual structure, not a content rewrite.

## Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | Passed: 29 tests in 9 files |
| `npm run build` | Passed after final CSS correction |
| `npm run check:build` | Passed: 5 routes, 3 nested aliases, 76 unique source media assets, 109 file references |
| `npm run build:pages` | Passed for `/cafe-menu-events/` |
| `npm run check:build -- dist /cafe-menu-events/` | Passed |
| Lint | Not run: no lint script is configured |
| Production-browser matrix | 31 cases, 201 recorded states, zero detected errors |
| Final tablet-boundary checks | 768, 900, 1023 and 1024px; correct women's/men's column counts and no overflow |
| Captures | 81 matrix screenshots plus 8 final tablet captures |
| `git diff --check` | Passed following EOF cleanup |

Browser checks used headless Microsoft Edge against the built root preview at `http://127.0.0.1:3102`. The main widths were 320, 390, 768, 1024, 1440 and 1920px, with a separate 390px reduced-motion case. All five entry routes were exercised. Checks cover menu counts/filters, featured tabs, both events routes and all category tabs, gallery audiences/collection navigation/search/empty state, main navigation open/Escape and desktop scroll direction, café search, reservation preparation and stale-summary reset. They found no JavaScript page errors, broken visible images or horizontal document overflow in that matrix.

Rendered screenshots were inspected at desktop, tablet and mobile sizes and compared to the supplied targets for composition, curves, asset selection, spacing, backgrounds and typography. Review caught and corrected story-frame leakage into the expanded hero, video/frame fitting, a clipped navy hero corner, missing prominent event dates and the tablet gallery column count. This is a visual comparison, not a zero-pixel-difference assertion. Screenshot crops, browser chrome, live video frames and retained copy vary from the references.

Evidence is in `.tmp-restoration/rendered/results.json`, `.tmp-restoration/rendered/tablet-final.json`, and the PNGs in the same ignored local folder. The main repeatable check is `node scripts/verify-restoration.mjs` with Playwright installed or available through `NODE_PATH`; set `BASE` for the preview origin.

## Remaining issues and evidence limits

- No dedicated events-page target exists. Its original composition and behavior were preserved and checked, with only limited evidence-based refinements.
- Some reference screenshots have browser chrome, different crop heights or different copy. Exact pixel equality is not asserted; existing wording, links and functional controls were retained.
- Several supplied jewelry images are low resolution. They were reused as requested, so large desktop views retain source softness.
- The local Vite development server failed while optimizing dependencies because of sandboxed dependency-resolution access. Production builds succeeded; all visual checks were performed against the built production preview instead. This did not require changing dependencies or permissions.
- Verification covers the finite Edge viewport/state matrix above. It does not certify every browser, device or assistive technology.

## Follow-up: supplied menu PNG artwork

Replaced the menu's musician, cypress, cloud and carpet artwork with the four transparent PNGs supplied from `Downloads/cinadia/`. Trimmed only empty alpha margins and retained the original pixel content in lossless PNG format; see `public/assets/cafe/images/menu-art/SUPPLIED-ARTWORK.md` for hashes and crop bounds. The same carpet is used at both corners, rotated 180 degrees at the bottom right. Enlarged both carpet corners, with a bounded mobile scale, and added a second smaller cloud to the upper-right hero area. No menu content, filter logic or shared card styling changed.

Verified the rebuilt production page at 320, 483, 768 and 1440px: both hero clouds are present, all four hero images load, all 54 menu items remain, and no horizontal overflow or page errors were detected. Inspected top and bottom captures. TypeScript, production build and build asset validation passed. Evidence: `.tmp-restoration/menu-art-results.json` and `menu-art-*-top/bottom.png`.

## Follow-up: mobile carpet scale and single-row categories

Reduced only the mobile upper-left carpet to 62vw (maximum 460px), anchoring it in the corner without spanning the phone width. The lower-right and desktop carpet sizes are retained. Menu category buttons now remain in one row at every width, scrolling horizontally when needed with RTL ordering, non-shrinking labels and native keyboard focus scrolling. Verified at 320, 390, 483, 768 and 1440px: one category row, no document overflow, phone carpet narrower than 65% of the viewport, last category reachable by scrolling, and all 54 items restored by the first category button. Production build, asset validation and whitespace checks passed. Evidence: `.tmp-restoration/menu-mobile-fix-results.json` and corresponding PNG captures.

## Follow-up: flush carpet behind the mobile header

Moved the upper carpet decoration from the padded main element to an isolated page-level pseudo-element at top: 0. This fills the former cream strip above the header while keeping the decoration behind the header. Reduced mobile carpet width from 62vw to 52vw (maximum 360px), proportionally reducing its height. Desktop and lower-right decoration sizing remain unchanged. Checked 320, 390, 483, 768 and 1440px: carpet top is 0, mobile carpet is within 53% of the viewport, categories remain one scrollable row and all 54 items remain reachable. Production build, asset validation and whitespace checks passed. Evidence: `.tmp-restoration/menu-carpet-header-results.json` and corresponding PNGs.

## Follow-up: 30% larger mobile carpet and compact categories

Scaled the mobile top-left carpet from 52vw/max 360px to 67.6vw/max 468px, exactly 1.3 times the previous width and proportional height, while retaining top: 0 behind the header. Reduced mobile category-strip vertical padding from 10px to 3px: measured height changed from 66px to 52px, preserving 44px button touch targets. Reduced the hero's trailing space so the strip moves 20px upward. Checked 320, 390, 483, 767 and 1440px against pre-change measurements: 30% mobile carpet scale, single-row filters, correct last/all filter behavior and no horizontal overflow; desktop measurements unchanged. Production build and asset validation passed (validation was rechecked successfully after a transient missing-output result). Evidence: `.tmp-restoration/menu-compact-before.json`, `menu-compact-results.json` and `menu-compact-*.png`.

## Follow-up: shorter mobile menu hero

Reduced the mobile menu hero from 280px to 250px by trimming trailing space, retaining artwork dimensions and the established 30% larger carpet. Shifted the smaller cloud upward by 8px to maintain clearance. Verified at 320, 390, 483 and 767px: text and art fit, all 54 items remain, the category strip stays one row and moves upward by 30px, with no horizontal overflow. Desktop remains 410px. Production build and asset validation passed. Evidence: `.tmp-restoration/menu-short-hero-results.json` and associated screenshots.

## Follow-up: contextual header home icon

Changed only the shared header's home-icon destination: menu returns to `/index.html#menu` (homepage favorites); events and its alias return to `/index.html#events` (homepage latest events). Brand/logo and gallery home destinations remain `/index.html`. Reused the existing hash navigation and intro-dismissal behavior. Verified real icon clicks on both mobile (390px) and desktop (1440px) from all three routes: correct hash, destination at approximately 80px below the viewport top, no intro dialog and no page errors. Confirmed gallery home remains unchanged. TypeScript, all 31 current tests, production build and asset validation passed. Evidence: `.tmp-restoration/context-home-results.json` and `context-home-*.png`.

## Follow-up: three-column mobile favorites and capsule tabs

Homepage favorites now use three cards per row below 768px, with scoped card spacing and type sizing to keep names, descriptions and prices inside the narrower cards. Larger screens retain the four-column layout. Grouped the three category tabs inside a single navy capsule with a cream selected pill, subtle hover state and visible keyboard focus, matching the user-supplied reference. All existing items, images, labels, prices and tab behavior are retained. Verified at 320, 390, 483, 767, 768 and 1440px: expected column counts, one tab row, no internal/document overflow, 44px minimum tab targets, all three categories populated, and arrow-key selection functioning. Production build and asset validation passed. Evidence: `.tmp-restoration/home-favorites-results.json` and `home-favorites-*.png`.

### Local preview isolation

The shared `dist/` directory was subsequently replaced by a GitHub Pages build using `/cafe-menu-events/`, which broke the already-open root preview. Rebuilt the local preview separately with `npm run build -- --base=/ --outDir .tmp-restoration/preview-dist` and validated it with `npm run check:build -- .tmp-restoration/preview-dist /`. Restarted only the existing local Node preview on port 3102 to serve this isolated output. Repeated the six-viewport favorites checks against that preview successfully. Later local preview edits must rebuild this isolated output; deployment builds may continue using `dist/` independently.

### Homepage favorite card spacing and prices — November 30, 2026
- Reduced photo inset padding and desktop card spacing by 20%, with a tighter mobile top inset and no forced card height.
- Added an optional showDescription prop (true by default); homepage favorites alone hide ingredient text.
- Placed larger prices beneath item names in a dedicated area with a subtle divider.
- Verified all three tabs at 320, 390, 483, 767, 768 and 1440px, keyboard tab switching, loaded images, no overflow or price collisions, and preserved full-menu descriptions. Typecheck and root-base isolated preview build/check pass.
