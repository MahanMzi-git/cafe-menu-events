# Visual restoration analysis

Audit date: November 30, 2026. Branch: `codex/deploy-react-migration`.

## Scope and evidence

Restore the supplied after-* screenshots, preserving React 19, Vite, TypeScript, Tailwind v4, routes and local data. Before-* images document regressions. All 27 images were opened in labeled comparison sheets; image dimensions below include browser chrome where present. Reference folder names differ from the brief: `firstpage (home)` and `jewelery-gallery(store)`. No dedicated events-page reference exists.

## Screenshot inventory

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

## Observed comparisons

| Section / pair | Before: observed current | After: observed target | Required correction |
|---|---|---|---|
| Header closed | Taller beige pill, small mark | Compact cream pill, larger blue mark, fine circular menu control | Restore dimensions, mark, white surface and icon alignment |
| Header open (opening/opened filenames paired by content) | Navigation stretches inside main pill | Independent centered capsule below main bar | Separate absolute layer; restore legacy directional scroll with 12px hysteresis |
| Landing actions | Bright footage, small bottom actions, support copy | Dark footage, centered title and adjacent red/blue pills | Correct scrim stacking and action placement; preserve playback logic |
| Home favorites | Full-width horizontal rows and left prices | Four compact upright linen cards with arched images, top-right prices, centered tabs | Share reusable printed menu card; retain all items and tab data |
| Home events | Four tall artwork cards on flat blue | Two columns of compact white horizontal notices over blue rug | Restore rug, image/date/text arrangement and heading alignment |
| Home story | Large unframed poster/video on right; short left copy | Gold-framed image on left, copy on right, red quotation | Reuse local gold frame and video; preserve wording and controls |
| Home reservation | Plain wine block, pale full-width fields on left | Inset double contour, form on right, copy on left, dark fields, cream action | Restore layout and styling while retaining phone-confirmation behavior |
| Menu background top | Plain paper, isolated musician | Linen, red upper-left rug, musician and cypress, blue clouds, red title | Reuse supplied decorative assets behind content |
| Menu item cards | Horizontal full-width rows | Five upright cream cards per desktop row with arch photos and top-right prices | Shared card component, five-column desktop layout |
| Menu bottom (target only) | No paired evidence | Blue cloud at left, red lower-right rug, red closing line | Restore known target decoration without inventing a before comparison |
| Gallery hero | Large navy rectangle, necklace on left, oversized copy on right, polygon crop | Paper surface, compact copy left, sapphire jewelry right, opposing curved corners, botanical at left | Reuse sapphire-hero.webp; restore asymmetric cubic curve, gold outline and navy corner |
| Gallery women | Rectangular images, search permanently above cards | Four arched cards, thin gold contours, navy foot labels; necklaces at left | Restore classical arch and original image order; keep search accessible on request |
| Gallery men | Three rectangles in four-column grid | Three centered arches with matched label bars | Three-column centered audience variant; shared curve |
| Gallery bottom | Split text and single wide image | Editorial composition with large right sapphire photo, staggered small ring/earring images left and copy | Restore composition while retaining existing category links and following sections |

## Component and cause mapping

| Area | Active files | Inspected evidence / cause |
|---|---|---|
| Shared header | src/components/SiteChrome.tsx; separate header in src/pages/ShopPage.tsx | max-height nav participates in grid, leaving closed-row gap; no directional scroll handler; duplicate gallery header |
| Menu cards | src/pages/MenuPage.tsx; src/pages/HomePage.tsx | grid-cols-[84px_1fr_auto], fixed 84px square image, full-width list: component structure and image clipping |
| Menu decorations | src/pages/MenuPage.tsx | Only musician rendered; legacy menu.css references rug, cloud, cypress and linen still present in public/assets/cafe/images/menu-art |
| Home events | src/pages/HomePage.tsx | bg-events-blue and grid-cols-4; legacy styles use events-persian-rug.jpg and compact notices |
| Home story / reservation | src/pages/HomePage.tsx; src/components/Reservation.tsx | Simplified unframed media, reordered split, pale fields; assets and original contour styles retained |
| Events route | src/pages/EventsPage.tsx | Existing wave hero, category tabs and rug preserved; compare against legacy events.html/events-curves-preview.css, no screenshot parity claim |
| Jewelry hero / grid / edit | src/pages/ShopPage.tsx | Wrong hero asset, navy surface, polygon clip, rectangle categories, missing staggered supporting photos |
| Tokens / build | src/styles.css; src/main.tsx; vite.config.ts | Tailwind v4 CSS-first configuration, no separate Tailwind config. Existing fonts Rakkas and Markazi Text are local. Keep global token stylesheet intact and add narrowly scoped component stylesheet |

## Safety and implementation plan

Initial working tree already contains modifications to DESIGN.md, README.md, legacy styles, migration report, SiteChrome and HomePage, plus untracked reservation and QA work. Preserve all of it. No branch switches, reset, deletion, backend or data changes.

Phases: (1) audit/document; (2) shared header; (3) menu/decorations; (4) home sections; (5) evidence-based events refinements; (6) jewelry hero/arches/editorial; (7) responsive/rendered corrections; (8) typecheck, tests, build and final report.

Visual system is reference-led: cafe paper #f4ead7, cream #fffdf7, red #a83a28, wine #642e38; gallery paper #f8f0e5, navy #102b4c and gold #c69a54. Reuse local fonts. Avoid replacing this established system with a new generated palette.

UI UX Pro Max reduced-motion/navigation query returned motion sensitivity and reduced-motion guidance. Frontend Design informs implementation craft within the screenshot direction. Impeccable context confirmed incumbent-scoped refinement is allowed without PRODUCT.md; polish and craft-floor were read. Screenshot-specific details override general aesthetic preferences.

Verification will cover 320, 390, 768, 1024, 1440px and desktop reference-like dimensions, all five static entry routes, filter/tab/search/category behavior, navigation direction and reduced motion. No lint script is configured.
