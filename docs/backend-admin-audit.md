# Comprehensive Website Audit: Backend and Admin Panel Discovery

**Project:** Khane Cinadia / خانه سینادیا  
**Repository:** MahanMzi-git/cafe-menu-events  
**Audit date:** 2026-11-28  
**Audited revision:** main at d69681e  
**Scope:** Discovery and documentation only. No application code, styles, content, or configuration were changed.

## Evidence and status conventions

- **IMPLEMENTED** — Present in source and/or verified in the rendered site.
- **PARTIALLY IMPLEMENTED** — Some interface behavior exists, but a meaningful part is absent or incomplete.
- **DEMO ONLY** — The interface simulates a result without real processing or persistence.
- **NOT IMPLEMENTED** — No current implementation was found.
- **INFERRED** — A recommendation derived from current product behavior, not an existing feature.
- **NEEDS VERIFICATION** — Repository evidence does not establish the answer.

Priority: **P0** is essential for a usable and safe first backend release; **P1** is needed for a complete first release; **P2** is a useful secondary capability; **P3** is optional future scope.

Evidence references use repository-relative paths and one-based line numbers. Local Chromium checks are identified as such; they do not establish production-host behavior.

## 1. Executive Summary

Khane Cinadia is a Persian, right-to-left static website for a cafe, cultural events, and a jewelry-gallery entry point. The public experience has four distinct routes: home, full menu, events, and jewelry gallery. A fifth root HTML file, events-curves.html, duplicates the events experience as a retained preview/sample route. Three more HTML files under cafe-menu-events-main are path-adjusted standalone cafe-page entries, not additional product routes.

The current public site is implemented with HTML, CSS, and vanilla JavaScript. Menu and event content is hardcoded in HTML; jewelry category data is in a JavaScript object. No application backend, database schema, API, admin interface, login, server-side form processing, or reservation persistence was found in the tracked repository.

The most consequential business flow, reservation, is explicitly **DEMO ONLY**. The homepage form validates required browser fields, displays local confirmation text, and resets; it does not transmit or store a request. The menu contains 54 priced entries in nine categories, 14 of them featured on the homepage. Event pages show four hardcoded programs in three category panels. The jewelry route presents seven audience/category entries as editorial browsing and sends visitors to Instagram; it has no product inventory, prices, cart, checkout, or order flow.

Four primary root routes were rendered locally in Chromium and checked at 320, 390, 768, 1024, and 1440 CSS-pixel widths. No horizontal document overflow was found at those widths. Menu filters, event category links, jewelry audience selection/search, site search, mobile-navigation Escape behavior, keyboard movement among homepage menu tabs, and the reservation demo flow were exercised. Lighthouse mobile navigation audits reported accessibility scores of 100 for home, events, and shop, and 96 for the full menu. The menu audit flagged invalid description-list structure; automated runs also flagged accessible-name/visible-label mismatches. These results do not replace assistive-technology or physical-device testing.

**Repository-specific limitation:** Running the nested standalone menu from the nested directory, as its README directs, produces 404s for menu images stored in the parent assets tree; the nested header also links to the parent jewelry shop. Running from the repository root resolves those assets. This does not affect the root preview tested on port 8000, but the nested build is not self-contained under its documented server root.

Key evidence: README.md:13-18,30-51,59-78; package.json:1-12; index.html:18-75,105-191; menu.html:34-343; events.html:40-41; shop.html:59-131,136-229; cafe-menu-events-main/script.js:55-70; cafe-menu-events-main/shop-data.js:1-68.

### Audit counts

| Measure | Count and definition |
|---|---:|
| Distinct public routes | 4: home, menu, events, jewelry shop |
| Root HTML entry paths | 5, counting the events preview/sample alias |
| Tracked HTML files | 8: five root entries and three nested cafe entries |
| Primary content regions | 25: 24 main sections across the four routes plus the events hero figure |
| Feature groups inventoried | 23, identified as F01–F23 in Section 6 |
| Menu categories and items | 9 categories; 54 items |
| Homepage featured menu items | 14 |
| Event cards/programs | 4 across 3 event panels |
| Actual HTML forms | 2: reservation demo and local shop category search |
| Additional search widgets | 1 site-wide search input without form markup |
| Backend capability groups | 9 in Section 12 |
| Tracked repository files | 303 at the audited revision |

## 2. Project Overview

The root README identifies the project as a static Persian RTL cafe site and names the GitHub Pages URL https://mahanmzi-git.github.io/cafe-menu-events/. Repository metadata identifies main as the default branch. The README names root index.html as the production entry and cafe-menu-events-main pages as standalone entries. There is no deployment workflow or server implementation in the tracked project tree that independently proves how the live host is configured.

The app is a single-cafe experience: a cinematic introduction and home page, featured and complete menus, cultural event discovery, a reservation request demo, and a jewelry-gallery route. The site’s content and behavior are implemented client-side. package.json contains only Tailwind CLI build/watch scripts for the jewelry stylesheet; there is no application runtime, backend dependency, or test script.

The root homepage and nested homepage are closely related but have path-specific markup and asset references. The root shop route uses nested JavaScript/CSS assets, but no nested shop.html exists.

Evidence: README.md:1-18,30-51,55-80; package.json:1-12; index.html:12-15,209-211; shop.html:10-16,250-251.

## 3. Repository Structure

The tracked tree contains 303 files: 8 HTML, 8 CSS, 8 JavaScript, 55 JPEG, 180 WebP, 11 PNG, 2 MP4, 3 TTF, 3 WOFF2, 8 JSON, 1 CSV, 12 Markdown, and package/ignore files.

| Area | Contents | Audit interpretation |
|---|---|---|
| Root pages | index.html, menu.html, events.html, events-curves.html, shop.html | Main user-facing routes and one retained events preview route |
| Root styles/scripts | styles.css, script.js | Earlier reference implementation; root public pages do not load these files |
| cafe-menu-events-main | Three cafe HTML entries; shared CSS/JS; menu, search, shop, and font code | Active shared implementation files and a parallel standalone cafe build |
| assets/images/menu | Eight item-image category folders, responsive variants, originals, and image-generation/provenance/report files | Public menu photos plus editorial/planning metadata |
| cafe-menu-events-main/assets/images and media | Events, story/hero, menu artwork, logo, 2 video files | Active local cafe/event artwork and video |
| assets/jewelry | 16 local WebP files and provenance notes | Editorial jewelry imagery; not a product inventory |
| Project docs | README.md, DESIGN.md, PERFORMANCE.md, SHOP-DESIGN.md, nested README, .impeccable/menu-surface.md, image/font provenance and credits | Product, performance, and asset notes; some statements are stale |
| Build config | package.json and package-lock.json | Tailwind build for shop.css only; no backend tooling |
| Tests/deployment | No tracked test suite or deployment workflow found | Production hosting details need verification |

A complete path listing was inspected. Image/video/font files were inventoried by extension and directory; they were not individually color-graded or license-audited as publication approval.

Evidence: git ls-files inventory; package.json:1-12; README.md:37-51; cafe-menu-events-main/README.md:18-30; assets/images/menu/image-report.md:1-24; assets/images/menu/CREDITS.md:1-14.

## 4. Active and Legacy Files

| File or group | Current role | Status and evidence |
|---|---|---|
| Root index.html | Main homepage/production-style root entry | **IMPLEMENTED.** Loads nested styles, fonts, shared header, home script and site search: index.html:12-15,209-211. Root README identifies it as production entry: README.md:37-51. |
| Root menu.html | Full cafe menu route | **IMPLEMENTED.** Loads nested styles/scripts and root menu item assets: menu.html:3-4,33-39,343-344. |
| Root events.html | Canonical events route | **IMPLEMENTED.** Loads nested shared code and events-curve CSS: events.html:8-12,40-41. Recent commit 98a3c4d promotes the curved version to canonical. |
| Root shop.html | Jewelry-gallery route | **IMPLEMENTED.** Markup is root-level; it loads generated nested shop CSS and nested shop JS/data: shop.html:10-16,250-251. |
| Root events-curves.html | Retained duplicate/sample of the events route | **PARTIALLY IMPLEMENTED** as an alternate URL, not a separate feature. It has the sample title and substantially the same event UI; not linked as normal nav. |
| cafe-menu-events-main/index.html, menu.html, events.html | Standalone path-adjusted cafe entry points | **IMPLEMENTED** as parallel copies/variants, not new unique routes. The nested folder has no shop.html. Markup and asset paths differ from root entries. |
| cafe-menu-events-main/styles.css, script.js | Main cafe visual system and behavior | **IMPLEMENTED.** Loaded by root public routes. Relevant logic includes reservation and media handling in cafe-menu-events-main/script.js:5-70,72-352,435-482. |
| cafe-menu-events-main/shared-header.css/js | Common responsive navigation | **IMPLEMENTED.** Used on cafe, events, menu, and shop routes; behavior in cafe-menu-events-main/shared-header.js:8-139. |
| cafe-menu-events-main/menu.css/js | Full-menu presentation and local category filtering | **IMPLEMENTED.** cafe-menu-events-main/menu.js:1-35; stylesheet has responsive/reduced-motion rules. |
| cafe-menu-events-main/site-search.js | Static-page search | **IMPLEMENTED.** It fetches menu.html and events.html from the same origin and renders local matches: cafe-menu-events-main/site-search.js:56-127. |
| cafe-menu-events-main/shop.js, shop-data.js, shop-header.js, shop.tailwind.css, shop.css | Shop category renderer, hardcoded category content, search and compiled CSS | **IMPLEMENTED.** Data in cafe-menu-events-main/shop-data.js:1-68; URL/render behavior in cafe-menu-events-main/shop.js:20-124; category search in cafe-menu-events-main/shop-header.js:19-60. |
| Root styles.css and script.js | Earlier/reference implementation | **NOT ACTIVE** on public root pages. README labels them earlier files retained for reference: README.md:47-51. Root styles.css still has old Google Fonts imports; do not treat them as production network dependencies without a page loading that file. |
| assets/images/menu/*.json, CSV, contact sheets, image reports | Image research, matching, generation and attribution notes | **NOT RUNTIME DATA** based on source-reference search. Website does not load these as menu JSON/API data. |
| shop.css | Generated, committed runtime stylesheet | **IMPLEMENTED.** Build source and output are described in SHOP-DESIGN.md and package.json. No build was run during this read-only audit because it rewrites shop.css. |

### Documentation mismatches

- README.md:30 says images are loaded from Unsplash, while production asset paths are local and image provenance files mention other sources/AI imagery. Treat this line as stale.
- README.md:30 says no build step is required, but package.json:6-9 defines a Tailwind build/watch for the shop stylesheet. Visitors need no build; contributors changing shop styles do.
- README.md:59 describes exactly four shop categories; current cafe-menu-events-main/shop-data.js:46-68 exposes four women’s and three men’s categories.
- README.md:13 says 14 featured menu entries and the full menu route; source confirms 14 homepage entries and 54 total menu items.
- DESIGN.md:43 describes an English opening hero line absent from the current homepage, which contains a Persian couplet and headline: index.html:58-60.
- SHOP-DESIGN.md:47 says shop-mobile-test.html remains available; no such tracked HTML file exists.
- cafe-menu-events-main/README.md:20 calls the site static/no-build, while package.json adds the shop build step. More materially, its run instructions at lines 22-30 instruct serving from the nested directory; that server root cannot resolve ../assets/images/menu files or the parent shop route. See Section 18 and Section 24.

## 5. Website Pages and Sections

The count groups principal content regions, not navigation/footer elements or small nested interface panels.

| Route | Principal content regions | Purpose/content | Interactive or linked behavior |
|---|---:|---|---|
| / or /index.html | 5 | Intro/video and cinematic hero; featured menu; weekly event cards; cafe story/video; reservation form. Evidence: index.html:18-75,105-191. | Intro destinations/Escape, scroll/video controls, nav/search, 3 featured-menu tabs, 4 event-to-reservation actions, reservation form, phone/Instagram. |
| /menu.html | 10 | Illustrated welcome header plus 9 category sections containing 54 named/priced rows. Evidence: menu.html:33-35,99,144,194,231,253,288,313,327,342. | 10 category-filter buttons including “all”; updates rows/sections and live result count; empty state and reset button. |
| /events.html | 4 | Curved events hero figure plus 3 event-category panels: children, arts, music. Evidence: events.html:40. | Hash-based category tabs, lazy category images, event links to a preselected reservation on home. |
| /shop.html | 6 | Shop hero; audience/category selection; selected collection panel; gallery editorial; blue-story feature; visit/address/contact. Evidence: shop.html:73-131,136-229. | Women/men selection; category deep links; local category search; Instagram/tel links; browser history. No transaction flow. |
| /events-curves.html | Duplicate of events | Sample/preview title for the canonical events design. | Same event categories, cards and links; not a separate product experience. |
| Nested cafe entries | 3 parallel page files | Standalone home, menu and events variants with folder-relative assets. | Similar behavior to root, but root-parent assets and shop links require repository-root serving. |

The header appears on public routes and contains brand/home link, search, home control, menu button, and five shared nav destinations: menu, events, shop, story, and reservation. The footer/contact areas expose address, hours on home, phone, and Instagram.

## 6. Complete Feature Inventory

The table contains 23 feature groups, F01–F23. “Manageable” means content/behavior a cafe owner would reasonably need to change without code; suggested admin controls are not existing features.

| ID | Feature and current behavior | Status | Evidence | Backend/admin implication |
|---|---|---|---|---|
| F01 | Full-screen intro overlay with muted video/poster and destinations: enter home, menu, jewelry shop. | IMPLEMENTED | index.html:18-46; cafe-menu-events-main/script.js:72-176,286-332 | Hero intro copy/media/destination visibility should be editable; P1. |
| F02 | Escape closes the intro; keyboard focus is constrained/restored by the intro controller. | IMPLEMENTED | cafe-menu-events-main/script.js:286-304 | Preserve in later frontend integration; no backend needed. |
| F03 | Scroll-driven cinematic hero reuses intro video, overlays Persian headline/actions, and exposes a playback control/status fallback. | IMPLEMENTED | index.html:50-75; cafe-menu-events-main/script.js:72-352 | Headline, CTA links, video/poster and reduced-motion fallback are admin-managed content/settings; P1. |
| F04 | Shared header/brand and responsive navigation link to menu, events, shop, story and reservations; mobile menu supports Escape/outside dismissal and resize. | IMPLEMENTED | index.html:77-103; cafe-menu-events-main/shared-header.js:8-139 | Navigation labels/visibility are site settings; P1. Behavior remains frontend. |
| F05 | Site search fetches static menu and events pages and displays matching local results. It does not search shop categories. | IMPLEMENTED | cafe-menu-events-main/site-search.js:56-127 | A future API/search index can replace static extraction; P1. |
| F06 | Home featured menu has 3 tabs and 14 items with names, short ingredient descriptions, prices and thumbnail imagery. | IMPLEMENTED | index.html:105; cafe-menu-events-main/script.js:354-380 | Manage featured flag, descriptions, price and order via menu admin; P0/P1. |
| F07 | Full menu has 9 categories and 54 item rows with category, item name, price and local image/fallback. Individual full-menu rows generally have no description or availability field. | IMPLEMENTED | menu.html:34-342 | Category/item CRUD, price, availability, featured status, sort and image are core admin records; P0. |
| F08 | Full-menu category filters hide unrelated items/sections and announce result counts; “all” and empty-state reset work. | IMPLEMENTED | menu.html:34,342; cafe-menu-events-main/menu.js:1-35 | Backend not needed for current static list; retain client filter or use query parameters later. |
| F09 | Four weekly event cards show date, time, title, image, and a reservation-selection button. | IMPLEMENTED | index.html:107-154 | Event title/time/date/status/image and home ordering need admin control; P0. |
| F10 | Dedicated events page groups four event cards into kids, arts and music panels; category selection updates URL hash and loads active images. | IMPLEMENTED | events.html:40-41; cafe-menu-events-main/script.js:382-434 | Event/category/status/scheduling fields are admin-managed; P0. |
| F11 | Event-card links preselect the matching event on the home reservation form. | IMPLEMENTED | events.html:40; cafe-menu-events-main/script.js:37-42,44-53 | Use stable event ID rather than event-name strings in a future API; P0. |
| F12 | About/story section contains cafe narrative, quote, and a lazy-loaded muted story video that pauses outside view/for reduced motion. | IMPLEMENTED | index.html:156-168; cafe-menu-events-main/script.js:435-482 | About copy and story media should be editable; P1. |
| F13 | Reservation form supports table or event request, name, phone, date, time, and 1–6 guests; event choice auto-fills display-only schedule. | DEMO ONLY | index.html:170-191; cafe-menu-events-main/script.js:5-70 | Create and store a reservation request, then provide an authorized admin inbox/status workflow; P0. |
| F14 | Reservation submit displays an explicit demo-only result and resets fields; no fetch, external service or local persistence. | DEMO ONLY | cafe-menu-events-main/script.js:55-70; README.md:76-78 | Do not describe as booked/confirmed. Add server validation, success/error states and privacy policy before launch. |
| F15 | Shop audience switch displays 4 women’s or 3 men’s categories and maintains query/history state. | IMPLEMENTED | shop.html:99-124; cafe-menu-events-main/shop-data.js:1-68; cafe-menu-events-main/shop.js:52-124 | Current category names/images are editable editorial content; ordinary CRUD may be P2 unless gallery asks for it. |
| F16 | Shop category cards open a selected category/collection panel through bookmarkable URL parameters and hashes. | IMPLEMENTED | shop.html:114-131; cafe-menu-events-main/shop.js:20-92 | No product records are implied. Do not create inventory/order entities without confirmed business scope. |
| F17 | Shop search filters the currently selected audience’s category names in the browser. | IMPLEMENTED | shop.html:59-68; cafe-menu-events-main/shop-header.js:19-60 | Current search has no backend dependency; extend only if product search becomes a real catalog. |
| F18 | Shop editorial gallery and blue-story links navigate to category/story sections, not product-detail pages. | IMPLEMENTED | shop.html:136-198 | Editorial images/copy and links are manageable content; P1/P2. |
| F19 | Shop contact/address/phone and Instagram links provide an offsite/telephone exit. | IMPLEMENTED | shop.html:199-229 | Manage shared business identity/contact data in profile settings; P1. |
| F20 | Home footer exposes address, working hours, phone and gallery Instagram account. | IMPLEMENTED | index.html:194-207 | Business profile settings; P1. Hours appear in footer, but no automated open/closed state exists. |
| F21 | Local responsive images use WebP/srcset/lazy loading and local fonts; videos have local sources/posters and fallback copy. | IMPLEMENTED | menu.html:39-40; events.html:40; cafe-menu-events-main/index.html:20-35,158; cafe-menu-events-main/fonts.css:2-21 | Admin media library/storage is a future content workflow, not present. P1. |
| F22 | Reduced-motion rules exist for site motion/video and shop transitions; keyboard behavior exists for header and tab controls. | IMPLEMENTED | cafe-menu-events-main/script.js:82-176,286-332,354-380,435-482; cafe-menu-events-main/shared-header.js:117-135; CSS motion media rules | Preserve and regression-test with later API-driven rendering. No backend requirement. |
| F23 | External navigation includes Instagram contact and image-source/attribution links for event artwork. | IMPLEMENTED | index.html:153,204-205; events.html:40 | Maintain source/license attribution during CMS/media migration; P1 compliance/content task. |

## 7. User Journey

A visitor can enter at home, bypass the intro by Escape or choose a destination, browse featured/full menu or events, and reach the jewelry gallery. Event reservations return to home with the selected event in the URL; table requests use manual date/time. Every apparent reservation presently ends in a demo message.

~~~mermaid
flowchart TD
  A[Visitor opens home] --> B{Intro destination}
  B -->|Escape or enter home| C[Home hero]
  B -->|Menu| D[Full menu]
  B -->|Store| J[Jewelry gallery]
  C --> E[Featured menu tabs]
  E --> D
  C --> F[Weekly event cards]
  F -->|Select event| I[Home form with event preselected]
  C --> G[Events page]
  G -->|Choose category| G
  G -->|Reserve program| I
  D -->|Category filter or site search| D
  D -->|Events nav| G
  D -->|Store nav| J
  J --> K{Audience}
  K -->|Women or men| L[Browse category cards]
  L --> M[Selected editorial collection]
  M -->|Current models/contact| N[Instagram gallery]
  J -->|Phone| O[Telephone contact]
  I -->|Submit valid fields| P[Local demo confirmation then reset]
  P --> Q[No request stored or sent]
~~~

Current exit points include Instagram and telephone links from shop/home, internal home/menu/events routes, and browser navigation. The store’s Instagram link is how visitors inquire about models/availability; there is no online purchase or ordering step.

## 8. Interaction and Form Audit

| Interaction | Current behavior | Validation/error/fallback behavior | Persistence/backend |
|---|---|---|---|
| Intro | Destination links/buttons; Escape closes; focus returns to target. Video is muted and best-effort. | Poster and status copy if media fails; reduced motion changes playback behavior. | None. |
| Shared navigation | On narrow widths menu opens/closes as a dropdown; Escape and outside click close it and restore focus. At desktop widths the menu button toggles the nav row; scrolling may hide/reveal it. | aria-expanded, inert and labels are synchronized. | None. |
| Site search | Opens panel and locally fetches menu.html/events.html, then filters extracted text. | Live status, no-results message, load-failure text; Escape closes. | Static same-origin reads only, not a search API. |
| Home featured menu | Three tab buttons switch associated tab panels; Arrow keys/Home/End behavior is implemented. | No backend loading/empty state required. | Static markup. |
| Full menu | Ten category buttons filter 54 rows and update live count; empty/reset UI exists. | Explicit empty-state text and “view all” reset. | Static markup and JS. |
| Events page | Four category links use URL hashes and keyboard arrows; active panel images are hydrated. | Images include noscript fallbacks. | Static markup; no server event query. |
| Event reservation action | Internal URL selects event; homepage script also updates date/time display. | Only event strings matching existing options are selected. | Static selection only. |
| Shop audience/category | Women/men switch, category links, query/hash, and popstate restore selected content. | Unknown/absent categories resolve to an overview/fallback in shop.js. | Static data object. |
| Shop search | Filters current audience category names and returns local links. | Live status and no-result copy. | Browser-only. |
| External links | Instagram uses new-tab links with noopener/noreferrer in shop; phone uses tel:. | Device/browser handles external target. | No data exchange in site code. |

### Reservation form

| Field | Current requirement/type | Behavior |
|---|---|---|
| Event | Optional select; defaults to table-only | Select a listed event to hide/disable date/time inputs and populate read-only schedule labels. |
| Name | Required text, autocomplete name | Trimmed for local feedback. No length rule is specified in markup. |
| Phone | Required tel, inputmode tel, autocomplete tel | Browser required validation; no explicit pattern/normalization rule found. |
| Date | Required date for table-only request | JS sets minimum to local current date. Hidden/disabled when event is selected. |
| Time | Required time for table-only request | Hidden/disabled and filled from selected event when applicable. |
| Guests | Required radio group, values 1–6, 1 selected by default | Demo output includes guest count. |
| Submission | Native constraint validation then JS submit listener | Success is a local status message that explicitly says a real booking was not made; the form resets. No backend error response exists. |

Evidence: index.html:175-188; cafe-menu-events-main/script.js:10-42,44-70. Browser test: empty form failed native validation; valid table input displayed demo text and reset. No reservation POST/API handler exists. Event dates in the dropdown are fixed display text/data attributes, not year-qualified event IDs.

### Shop search form and global search widget

The shop search form is a search form, but shop-header.js prevents submission and renders local category results from cafe-menu-events-main/shop-data.js: shop.html:59-68; cafe-menu-events-main/shop-header.js:19-60. The site-wide search creates an input/panel dynamically and is not an HTML form: cafe-menu-events-main/site-search.js:12-24,56-127. It searches only menu/event pages, not store items.

## 9. Content Inventory

All current public content is embedded in HTML or a JavaScript data object. No repository JSON file is a runtime menu/event API source. These numbers are visible UI data, not a validation that prices, recipes, dates, or availability are operationally current.

### Menu categories and items

Every full-menu row has a Persian item name and displayed price in T/Toman. Individual full-menu cards do not have descriptions; the homepage’s featured subset has short ingredient descriptions for most items. No current menu row has live availability, variants/options, item SKU or allergen data.

| Category | Count | Persian item names and prices |
|---|---:|---|
| نوشیدنی‌های گرم بر پایه اسپرسو | 12 | اسپرسو ۱۹۰; آمریکانو ۱۹۵; لاته ۲۵۵; کاپوچینو ۲۴۵; موکا ۳۰۵; سینامون لاته ۳۲۰; کارامل ماکیاتو ۲۹۵; کورتادو ۲۲۵; آفوگاتو ۳۲۰; نسکافه ۲۲۰; قهوه ترک ۲۱۰; سیروپ ۴۰ |
| نوشیدنی‌های گرم | 8 | هات چاکلت ۲۲۰; چای کرک ۲۶۰; چای ماسالا ۲۱۰; شیر عسل دارچین ۲۱۰; ماسالا زعفرانی ۲۴۵; نات چاکلت ۲۹۰; هات لوتوس ۲۴۵; چای لته سیب دارچین ۲۷۰ |
| نوشیدنی‌های سرد | 9 | آیس اسپرسو ۱۹۰; آیس آمریکانو ۱۹۵; آیس لته ۲۵۵; آیس موکا ۳۰۵; آیس کارامل ماکیاتو ۲۹۵; آیس لته توت‌فرنگی ۲۹۰; آیس لته نارگیل ۲۹۰; شیر نارگیل ۲۱۰; آیس چاکلت ۲۲۰ |
| شیک‌ها | 7 | شیک موز شکلات ۳۵۰; شیک توت فرنگی ۳۳۰; شیک لوتوس ۳۵۰; شیک شکلات ۳۲۰; شیک بادام زمینی ۳۲۵; شیک وانیل ۳۰۰; شیک قهوه ۳۳۰ |
| شربت‌های ایرانی | 4 | شربت راوی سبز ۲۵۰; شربت غزل نوش ۲۷۰; شربت زرین نوش ۲۵۰; شربت راز ارغوانی ۲۴۰ |
| چای | 6 | چای لیوانی ۱۵۰; چای لیوانی هل یا دارچین ۱۶۰; چای مخصوص ۲۶۰; چای زعفران ۱۸۰; چای سبز ۲۰۰; چای مراکشی ۲۲۰ |
| دمنوش‌های ایرانی | 4 | دمنوش مخصوص سینادیا ۲۸۰; دمنوش آرامش ۲۴۰; دمنوش سیب دارچین ۲۶۰; دمنوش سلامت ۲۳۰ |
| بستنی و کیک | 2 | دو اسکوپ بستنی وانیلی ۲۴۰; کیک زعفرانی ۱۸۰ |
| بخش کودکانه | 2 | یک ساعت بازی در کلبه برای یک کودک زیر نظر مربی ۲۵۰; یک ساعت بازی در کلبه به‌صورت عمومی زیر نظر مربی ۲۰۰ |
| **Total** | **54** | Prices are hardcoded in menu.html, not dynamically calculated or loaded. |

Evidence: menu.html:35-342. Category totals were confirmed in the rendered DOM and by testing each filter: 12, 8, 9, 7, 4, 6, 4, 2, and 2.

### Homepage featured menu

The 14 homepage featured entries are displayed in three tabs. قهوه: آمریکانو ۱۹۵ (اسپرسو، آب داغ), لاته ۲۵۵ (اسپرسو، شیر، فوم شیر), موکا ۳۰۵ (اسپرسو، شیر، شکلات), سینامون لاته ۳۲۰ (اسپرسو، شیر، دارچین، عسل). خنک و شیرین: آیس موکا ۳۰۵ (اسپرسو، شیر، شکلات، یخ), آیس لته نارگیل ۲۹۰ (اسپرسو، شیر، نارگیل، یخ), شربت راز ارغوانی ۲۴۰ (no description), شیک موز شکلات ۳۵۰ (موز، شکلات، شیر، بستنی), شیک لوتوس ۳۵۰ (بیسکویت لوتوس، شیر، بستنی). چای و دمنوش: هات چاکلت ۲۲۰ (شیر، شکلات), چای ماسالا ۲۱۰ (چای، شیر، ادویه‌های ماسالا), چای لیوانی هل یا دارچین ۱۶۰ (یک استکان چای، هل یا دارچین، ترافل، نبات زعفرانی), چای سبز ۲۰۰ (برگ چای سبز، آب داغ), دمنوش مخصوص سینادیا ۲۸۰ (چای ترش، ریزمیوه‌های استوایی، نبات گل گاوزبان). Evidence: index.html:105.

### Events

| Event | Category | Displayed date/time | Description/action | Status/data caveat |
|---|---|---|---|---|
| نقاشی با کودک | خانه کودک | ۳۰ آبان، شنبه عصر؛ ۱۷:۰۰ | تجربهٔ رنگ و نقاشی در کنار کودک؛ reservation link | Static date/time, no year or timezone |
| نمایشنامه خوانی | ایونت‌های هنری | ۲۷ آبان، عصر چهارشنبه؛ ۱۷:۰۰ | خواندن نمایشنامه و همراه شدن با جهان شخصیت‌ها، در جمع خانه؛ reservation link | Static date/time, no year or timezone |
| نقاشی بزرگسالان | ایونت‌های هنری | ۲۷ آبان، عصر چهارشنبه؛ ۱۸:۳۰ | فرصتی برای کنار هم نقاشی کردن و تجربهٔ رنگ و تصویر؛ reservation link | Static date/time, no year or timezone |
| موسیقی سنتی | ایونت‌های موسیقی | ۲۹ آبان، جمعه شب؛ ۲۰:۰۰ | شبی با نوای موسیقی سنتی و لحظه‌هایی برای شنیدن؛ reservation link | Static date/time, no year or timezone |

Event cards are repeated on home and events pages. There is no year-aware upcoming/past status, capacity, enrollment list, paid registration, waitlist, or event ID in the content source. Evidence: index.html:107-154; events.html:40.

### Cafe and gallery information

- Name: خانه سینادیا / Khane Cinadia.
- Story: founded around Sina and Nadia as a creative home for coffee, reading, music, painting and cultural gatherings. Full Persian narrative and a quote are on the home story section.
- Address: مشهد، بلوار احمدآباد، پاستور، پاستور ۹، پلاک ۴، محلهٔ بهشت.
- Home footer opening hours: ۹ تا ۲۳:۱۵. No weekday schedule or open/closed status exists.
- Telephone: ۰۹۱۵۸۵۸۵۴۴۳ / tel:+989158585443.
- Instagram: @sinadia_artgallery, used for gallery contact and jewelry availability.
- Jewelry gallery currently displays 4 women’s categories and 3 men’s categories: necklaces, rings, bracelets, plus women’s earrings. Category data includes name, title, image, dimensions, focal point, and alt copy. It does not include saleable item IDs, SKU, price, quantity, material certification, shipping, or order state.
- No email, social account other than Instagram, or contact form was found.

Evidence: index.html:156-168,194-207; shop.html:199-229; cafe-menu-events-main/shop-data.js:1-68.

## 10. Media and Asset Inventory

| Asset group | Inventory and runtime role |
|---|---|
| Menu photos | Root assets/images/menu contains 8 category folders: hot coffee, hot drinks, cold drinks, milkshakes, syrups/special drinks, tea, desserts, and kids. Many have 160/320/480 WebP variants and source JPEG/WebP files. Runtime HTML points at local files with responsive srcset/lazy loading. |
| Event photos | Local images under cafe-menu-events-main/assets/images; 4 event-card families plus responsive event-hero sizes. The events page defers inactive category images and includes noscript copies. |
| Cafe artwork | Local menu paper/rug/artwork, logo, story-frame files, and event background/rug/border assets under nested assets/images. |
| Video | 2 local MP4s: cinadia-hero.mp4 and landingpage-video.mp4. Local posters cinadia-poster.webp and cinadia-story-poster.webp. Intro/hero share a video element; story video source is deferred until near view. |
| Fonts | Local Markazi Text, Rakkas, Noto Nastaliq Urdu WOFF2, plus source TTF/license notices. fonts.css declares local faces and font-display: swap. |
| Jewelry imagery | 16 root assets/jewelry files, including store hero, category/editorial images, and men’s imagery; PROVENANCE.md records source limitations. These are illustrative gallery/editorial assets, not inventory evidence. |
| Provenance/planning files | menu-item-map.json, research-ledger.json, image-report.json/md, generation queues, CSV source data, and contact sheets are not referenced by runtime page scripts in this repository. |

Eight menu rows have data-menu-image with data-image-status="pending": apple cinnamon tea latte, iced caramel macchiato, strawberry iced latte, coconut iced latte, Zarrin Nosh sherbet, Purple Mystery sherbet, Moroccan tea, and apple cinnamon herbal tea. These attributes are planning metadata, not a live loader. Rows currently use existing fallback imagery or text-only cards; the referenced pending filenames should not be treated as requests currently failing in the browser. Evidence: menu.html:137,167-177,243-247,281,301. The asset image report separately says 14 menu images are missing, but its list conflicts with files now present; treat that report as needing refresh before relying on it.

assets/images/menu/CREDITS.md:3-12 says iced-americano.jpg requires CC BY 4.0 attribution, and the image is resized. No corresponding BudgetPixel credit string was found in current site HTML; confirm attribution placement before production publication. Source metadata also warns that generated/stock photos may not match actual cafe servings. Event artwork has source-credit links in the event/home interface.

The root README’s Unsplash statement is not an accurate description of local production asset paths. A Google Fonts import remains in inactive root styles.css; active entries load local font files.

## 11. Admin Panel Requirements

The admin is a future requirement. Nothing in this table currently exists as an admin control.

| Admin capability | Existing website feature that motivates it | Data/control needed | Priority | Classification |
|---|---|---|---|---|
| Secure admin sign-in and session | Reservation and content management expose personal and business data | Admin account, session lifecycle, identity provider, role checks | P0 | INFERRED, required foundation |
| Reservation inbox | Homepage form and 4 event reservation actions | Request details, event/table type, date/time, guest count, status, timestamps | P0 | INFERRED from DEMO ONLY flow |
| Reservation status updates | Staff cannot currently acknowledge requests | New, contacted/confirmed, declined/cancelled; internal note only if staff asks for it | P0 | INFERRED |
| Menu category management | Nine visible categories and category filtering | Add/edit/archive, Persian display name, slug, order, publication | P0 | INFERRED from current menu |
| Menu item management | 54 hardcoded names/prices/images and 14 featured rows | Name, optional description, price/unit, category, image, featured, availability, order, publication | P0 | INFERRED from current menu |
| Event management | Four scheduled cards repeated on home and events page | Title, description, category, full start date/time/timezone, image, publication/status, booking enabled | P0 | INFERRED from current static schedule |
| Cafe profile/contact settings | Name/story/address/hours/phone/Instagram appear on home and shop | Business profile, contact/hours, story copy/video, social links | P1 | INFERRED from repeated content |
| Hero/story media controls | Intro and story video/posters, menu/event images | Media selection, alt text, source/license record, replacement/fallback | P1 | INFERRED from active media |
| Media upload/library | Existing local images and videos are hand-managed files | File type/size/dimensions, storage path, alt text, credit/provenance, usage references | P1 | INFERRED; upload is not present |
| SEO/publication settings | Pages have titles/descriptions; content has no publish workflow | Page metadata, published/draft state, preview, canonical/OG fields | P1/P2 | INFERRED; scope depends on public SEO needs |
| Basic dashboard | Staff need incoming requests and content shortcuts | Counts of pending requests, upcoming events, quick menu status | P2 | INFERRED, useful if it shortens daily operations |
| Audit trail | Staff may change prices/schedules or reservation status | Admin actor, action, resource, timestamp, redacted before/after summary | P2 | INFERRED, accountability |
| Shop catalog/inventory/cart/checkout | Current shop exposes categories and Instagram contact only | No product data or ordering behavior exists | P3 / defer pending confirmation | OPTIONAL FUTURE ENHANCEMENT, not implied by current site |

For ordinary edits without code, menu items/categories, events, business profile/contact, hero/story media, and event/menu images must ultimately be manageable. Draft/publish is useful if edits need review; it is not an existing user journey.

## 12. Backend Capability Requirements

All entries below are **NOT IMPLEMENTED** as backend services in the current repository. Priorities describe future work needed to turn current/static interfaces into an operational site.

| Capability group | Frontend relation and backend responsibility | Data/validation/auth | Success/error states | First release |
|---|---|---|---|---|
| 1. Public content reads | Serve cafe profile, published menu/categories and published events to public pages. Replace hardcoded markup/data or provide static build feed. | Public GET; filter/order/visibility; sanitize rich text. | Loading, empty list, stale/unavailable content, 5xx fallback; do not blank the whole page. | P0 |
| 2. Menu administration | Create/update/archive categories and items; manage price, image, availability, featured flag and order. | Authenticated admin; unique stable slug; nonnegative integer money amount/unit; valid category/media references. | 201 create, 200/204 update/archive, 400/422 validation, 401/403 permission, 404 missing, 409 duplicate slug. | P0 |
| 3. Event administration | Schedule/edit/publish/cancel/archive events and provide full date/time to both pages. | Authenticated admin; timezone-aware start, category, publication/status, image, booking flag. | Validate date/category/state; handle conflict and stale content clearly. | P0 |
| 4. Public reservation create | Accept table/event request and persist it; return truthful “request received” result, not “confirmed” unless capacity logic exists. | Anonymous POST with name, phone, guest count, requested slot or event ID; server validation, event availability, rate/abuse controls. | 201 request ID; field-level 400/422, 409 closed/invalid event, 429 spam limit, safe 5xx retry message. | P0 |
| 5. Reservation inbox/status | Allow authorized staff to view, search/filter and update reservation state. | Admin session + role permission; request/event relationship; minimal PII; timestamp/status constraints. | Empty inbox, pending counts, 403, 404, conflict if event/status changed. | P0 |
| 6. Authentication/authorization | Protect all admin content and writes; public read and reservation submit remain separate permissions. | Admin identity/session; least-privilege owner/editor/reservation role only if more than one staff role is confirmed. | 401 unauthenticated, 403 unauthorized; secure session renewal/revocation. | P0 |
| 7. Media storage/metadata | Admin uploads/removes/selects images and videos used by hero, story, menu and events. | Authenticated uploads; type, dimensions and size checks; safe storage; alt/source/license metadata. | Upload progress; invalid type/oversize; orphan cleanup; recoverable storage error. | P1 |
| 8. Cafe profile/site settings | Keep address, phone, hours, story, social links, homepage hero media and SEO fields consistent. | Admin-only writes; safe URL/phone validation; public reads. | Fallback when optional social/media is blank; invalid URLs rejected. | P1 |
| 9. Audit/content lifecycle | Optional change history, draft/preview/scheduled publication and operational audit. | Actor/resource/timestamp; immutable log; drafts only if editorial approval is required. | Clear current vs published version; restore/history errors. | P2 |

No payment, online ordering, shop inventory, visitor accounts, ticketing or capacity reservation is supported by the current UI. Do not implement these until scope is confirmed.

## 13. API Resource Inventory

Endpoint names below are illustrative REST shapes, not commitments to a framework or final contract. The current repo has no API routes.

| Resource | Purpose/relationships | Example operations | Auth/priority |
|---|---|---|---|
| Cafe profile | Single cafe’s public identity, story, address, hours, social links and hero/story media refs | GET /api/v1/cafe-profile; PATCH /api/v1/admin/cafe-profile | Public read; admin write; P1 |
| Menu categories | Nine existing categories, order and publish state; one-to-many menu items | GET /api/v1/menu-categories; POST/PATCH/DELETE /api/v1/admin/menu-categories | Public read/admin write; P0 |
| Menu items | Name, description, price/unit, category, image, featured/availability/order | GET /api/v1/menu-items?category=coffee&featured=true; admin CRUD | Public read/admin write; P0 |
| Events | Four cards/panels; category and full scheduled start; linked to optional event reservations | GET /api/v1/events?status=published; admin CRUD/status | Public read/admin write; P0 |
| Reservations | Optional event relationship or table date/time; admin list/status updates | POST /api/v1/reservations; GET /api/v1/admin/reservations; PATCH /api/v1/admin/reservations/{id} | Public create with abuse controls; admin reads/writes; P0 |
| Admin sessions/users | Sign-in/session lifecycle and authorized role assignment | POST/GET/DELETE /api/v1/admin/session; admin users only if multi-user is needed | Admin authentication; P0 |
| Media assets | Upload metadata and select/reuse files for profile, menu items and events | POST/GET/DELETE /api/v1/admin/media | Admin only; P1 |
| Site metadata/settings | Page titles/descriptions/social metadata and publish settings if editor-managed | GET /api/v1/site-settings; PATCH /api/v1/admin/site-settings | Public subset/admin write; P1/P2 |
| Audit log | Trace consequential content and reservation changes | GET /api/v1/admin/audit-log | Owner/admin only; P2 |

For a first REST contract, use resource nouns, meaningful status codes, field-level validation errors, and pagination on admin lists. Do not expose admin resources through public query endpoints. Use safe generic errors for visitors and detailed redacted diagnostics in server logs.

### Architecture alternatives

1. **Generated/static public site plus hosted CMS/headless API:** low operational burden and a simple public read path; depends on provider features, cost, account access, media limits and reservation workflow fit.
2. **Small custom API plus database and object storage:** full reservation/admin control; requires hosting, security operations, backups, migrations, monitoring and ongoing maintenance.
3. **Static JSON files edited through a private workflow:** least initial infrastructure, but reservations still need a secure receiving/persistence service and content changes may require deploys. It does not satisfy live reservation management by itself.

The repository does not establish which option, framework, database, hosting provider, or identity provider should be chosen. Confirm operating constraints first.

~~~mermaid
flowchart LR
  V[Visitor] --> P[Public website]
  P -. future content requests .-> API[Backend API]
  A[Admin user] --> UI[Admin panel]
  UI -->|authenticated admin actions| API
  API --> DB[(Database)]
  API --> M[(Media storage)]
  P -->|external contact| IG[Instagram]
~~~

The solid path from visitor to existing site is implemented. Admin UI, API, database, and media storage are future components. Instagram remains an external contact destination.

## 14. Conceptual Database Entities

No schema, migration, database client, or persistent model exists in the repo. The proposed baseline is derived from actual public content/admin needs and is intentionally small.

| Entity | Purpose and candidate fields | Required/optional and constraints | Relationships/status |
|---|---|---|---|
| CafeProfile | Cafe name, story, address, phone, opening hours, Instagram URL, hero/story media IDs, updated_at | Required name/contact policy fields to confirm; singleton profile for this one cafe. | One profile; not currently stored in a DB. |
| MenuCategory | id, slug, name, sort_order, published, created_at, updated_at | Unique slug; nonnegative order; preserve category if historical records later refer to it. | 1 category → many MenuItems. New backend requirement. |
| MenuItem | id, category_id, name, description, price_amount, price_unit/currency, image_media_id, featured, available, sort_order, published, timestamps, optional archived_at | Required category/name/price; amount must be nonnegative integer in displayed Toman unit unless owner confirms another base unit; unique slug only if public item routes need one. | Many items → one category; optional media ref. New backend requirement. |
| Event | id, title, description, category_key, starts_at, timezone, image_media_id, status, booking_enabled, timestamps | Full year/date/time and timezone required to replace yearless Aban labels; valid status/category; capacity is optional future scope. | Event may have many ReservationRequests. New backend requirement. |
| ReservationRequest | id, name, phone, guest_count, event_id nullable, requested_at nullable for event selection, status, created_at, updated_at | Name/phone/guest count required; guest count 1–6 mirrors UI; require either event_id or requested_at, not both; validate event still accepts requests. | Optional many-to-one Event. Contains personal data; retention/access policy required. |
| AdminUser | id, email/identity_provider_id, password_hash only if local passwords are chosen, role, active, created_at, last_login_at | Unique login identity; never store plaintext passwords. Keep roles minimal until staff needs are confirmed. | Performs audit records. New backend requirement. |
| MediaAsset | id, storage_key, original_name, mime_type, byte_size, width, height, alt_text, credit/source, uploaded_by, created_at | Allowlisted content types and size/dimension limits; public URL/path must not expose private storage credentials. | Optional references from menu items/events; cafe profile may hold named hero/story refs. New media workflow. |
| AuditLog | id, actor_admin_id, action, resource_type, resource_id, timestamp, redacted_change_summary | Append-only; do not log reservation phone/name unnecessarily. | Many records → one AdminUser. P2 recommendation, not required until operations need history. |

Money should be stored as an integer amount plus explicit unit/currency, not binary floating point. Event times should use timezone-aware semantics and render Persian calendar labels in the frontend if desired. Menu ordering needs an explicit sort field. Soft deletion/archive is safer for events/categories with historical reservations; item archive is preferable to losing references. No price history, inventory, customer account, order, cart, or jewelry product entity is justified by current UI evidence.

## 15. Conceptual ERD

~~~mermaid
erDiagram
  CAFE_PROFILE {
    id singleton_key PK
    display_name string
    address string
    phone string
    opening_hours string
    instagram_url string
    story_text text
  }
  MENU_CATEGORY {
    id string PK
    slug string UK
    name string
    sort_order int
    published boolean
  }
  MENU_ITEM {
    id string PK
    category_id string FK
    name string
    description text
    price_amount int
    price_unit string
    media_id string FK
    featured boolean
    available boolean
    sort_order int
    published boolean
  }
  EVENT {
    id string PK
    title string
    category_key string
    starts_at timestamptz
    timezone string
    status string
    media_id string FK
    booking_enabled boolean
  }
  RESERVATION_REQUEST {
    id string PK
    event_id string FK
    name string
    phone string
    guest_count int
    requested_at timestamptz
    status string
    created_at timestamptz
  }
  MEDIA_ASSET {
    id string PK
    storage_key string
    mime_type string
    byte_size int
    width int
    height int
    alt_text string
    credit text
  }
  ADMIN_USER {
    id string PK
    login_identity string UK
    role string
    active boolean
  }
  AUDIT_LOG {
    id string PK
    actor_admin_id string FK
    action string
    resource_type string
    resource_id string
    created_at timestamptz
  }
  MENU_CATEGORY ||--o{ MENU_ITEM : contains
  EVENT o|--o{ RESERVATION_REQUEST : selected_for
  MEDIA_ASSET o|--o{ MENU_ITEM : illustrates
  MEDIA_ASSET o|--o{ EVENT : illustrates
  ADMIN_USER ||--o{ AUDIT_LOG : performs
~~~

CafeProfile media can be represented by named optional hero/story media foreign keys. AuditLog is optional. No jewelry product relationship is shown because the current route has no products, stock or sales.

## 16. Authentication and Authorization Requirements

- Public menu/events/profile reads can be anonymous and read-only.
- Reservation creation must be public but validated, rate-limited/abuse-resistant, and unable to read or update other visitors’ requests.
- All admin routes, reservation inbox data, media writes and content writes require an authenticated admin session.
- Apply server-side authorization for each write/read; hiding controls in the browser is not authorization.
- Start with one owner role if there is one operator. Add editor/reservation-manager roles only after staff division of duties is confirmed.
- If password authentication is selected, use a managed password hashing/auth provider; never store plaintext passwords. Prefer secure, HttpOnly, Secure, SameSite cookies for web sessions when supported by the selected architecture.
- Protect cookie-authenticated state changes against CSRF; use origin checks and an appropriate CSRF strategy. Set CORS to actual public/admin origins if cross-origin.
- Provide session revocation, password/identity recovery, and admin-user disablement before production.
- Keep login errors generic; log security events without credentials, tokens, or unnecessary reservation PII.

Current status: **NOT IMPLEMENTED**. No login screen, admin route, session store, role, or auth dependency appears in the repository.

## 17. Security and Privacy Findings

### Current frontend

| Finding | Status/impact | Priority | Evidence/recommendation |
|---|---|---|---|
| Reservation fields collect name/phone/date/time in browser but submit only to a local status handler | DEMO ONLY; no request is transmitted/stored in page code. Avoid operational language suggesting a confirmed reservation. | P0 before real booking | index.html:175-188; cafe-menu-events-main/script.js:55-70 |
| No server-side validation, persistence, authorization or abuse controls exist | NOT IMPLEMENTED. Browser validation can be bypassed. | P0 for backend release | No API/server files in tracked tree |
| Current static search and shop query parameters are client inputs | Reviewed code uses fixed page sources/category data and textContent for results; no current reservation/API sink was found. This is not a security guarantee for future CMS content. | P1 during integration | cafe-menu-events-main/site-search.js:56-95; cafe-menu-events-main/shop-header.js:19-35; cafe-menu-events-main/shop.js:20-48 |
| Admin, database, storage, backup and secrets handling are absent | NOT IMPLEMENTED; future service must establish secure defaults. | P0 | Repo inventory/package.json |
| Uploaded media is not supported | NOT IMPLEMENTED; future upload needs file type/size/dimension checks, safe naming/storage, and script-capable format policy. | P1 | No upload endpoint/input found |
| Reservation PII retention/access policy is absent | NEEDS VERIFICATION; name and phone are form fields but no disclosure, retention period or deletion process is specified. | P0 before real storage | index.html:179-181 |
| Asset provenance/licensing may be incomplete on public pages | NEEDS VERIFICATION; CREDITS.md requires attribution for iced-americano.jpg and identifies illustrative images. Confirm publication credits/source terms. | P1 | assets/images/menu/CREDITS.md:3-14 |
| External Instagram/Wikimedia navigation exists | IMPLEMENTED; shop new-tab links use rel=noopener/noreferrer. | P2 | index.html:153,204-205; shop.html:57,131,209 |

### Required future controls

Use TLS, least-privilege access, secure session cookies, server-side request schemas, rate limits for public reservations/login/upload, anti-spam controls, safe error responses, redacted logs, database backups/restore drills, and object-storage policies. If admin content supports rich text, sanitize/allowlist rendered markup. Restrict uploads to necessary formats, verify content rather than trusting extensions, set size limits, and avoid executable HTML/SVG unless a safe sanitization pipeline is explicit. Do not claim the current demo is secure simply because it has no backend.

## 18. Accessibility and Responsive Design Findings

### Browser inspection

The root home, menu, events, and shop routes were rendered at 320, 390, 768, 1024, and 1440 CSS-pixel widths. At each width, document scroll width equaled the viewport; no horizontal overflow was measured. Mobile navigation opened and Escape closed it with focus returned to its button. ArrowRight moved the homepage featured tabs. Menu category filters updated row counts/visibility, event links changed the category hash, men’s shop categories rendered, and shop search returned a category result.

Nested home/menu/events pages were also rendered under repository-root serving. The nested menu works at this root; it fails when the nested directory itself is the static server root (see below).

### Accessibility and UX findings

| Finding | Evidence/impact | Severity and recommendation |
|---|---|---|
| Persian document language and RTL layout are set; semantic headings, nav, main, form labels, fieldset/legend, status regions and button controls are present | index.html, menu.html, events.html, shop.html | Positive baseline. Preserve language and semantics as dynamic content is added. |
| Homepage and full-menu item photos mostly use empty alt text even when depicting named products | index.html:105; menu.html:38 onward. Item names are adjacent, but image descriptions are not available. | P2: confirm whether decorative; add useful concise alt when imagery conveys distinct content, otherwise retain empty alt intentionally. |
| Lighthouse flags malformed description-list semantics in menu rows: each dl contains div rows with img children beside dt/dd groups | menu.html:37-40 and repeated blocks; menu accessibility score 96 | P1/P2: use a valid list/card structure or ensure each description-list group contains only permitted dt/dd content. |
| Lighthouse flags visible-label/accessibility-name mismatch on brand links; shop editorial link also overrides visible wording | Shared brand markup in menu/events/shop; shop.html:146 | P2: make accessible names include visible text and keep icon-only labels descriptive. |
| Home intro uses role=dialog/aria-modal and keyboard handling; video has aria-label/status/fallback | index.html:18-46; cafe-menu-events-main/script.js:286-332 | Verify focus behavior with keyboard and screen readers after modal changes. |
| Menu/event controls expose tab/tabpanel state; home tabs support Arrow/Home/End | index.html:105; cafe-menu-events-main/script.js:354-380,382-434; menu.html:34 | Preserve focus/selected-state behavior in a CMS-driven version; automated audit is not a full AT test. |
| Reduced-motion CSS and JS paths exist | cafe-menu-events-main/styles.css reduced-motion rules; cafe-menu-events-main/script.js:82-176,435-482; shop.css reduced-motion rules | Positive. Test with real OS/browser setting after future changes. |
| Touch targets/focus styles are authored, especially shop controls and nav | shop.html:40-64; shop CSS; shared-header CSS | Verify all controls at zoom and touch on physical devices; no complete target-size measurement was made. |
| Contrast and Persian line wrapping were not independently ratio-measured | Design tokens are described in DESIGN.md; viewport checks found no page overflow | NEEDS VERIFICATION: test text over imagery, overlays, footer and selected tabs. |
| Local browser requests show /favicon.ico 404 on menu/events (and nested menu) | Browser network list; pages without explicit favicon request it automatically. Home has inline data favicon at index.html:9. | P2: provide a consistent favicon/link on each standalone page or confirm host-level favicon. |
| Home emits Chromium warning that video preload link has an unsupported as value | index.html:10; browser console | P2: use supported media preload or remove unnecessary video preload after performance validation. |
| Lighthouse navigation audits: home accessibility 100; menu 96; events 100; shop 100. Best practices: home/shop 100, menu/events 96. SEO: 100 on all four | Local Chromium runs, 2026-11-28 | Diagnostic only, not WCAG conformance. Menu fails description-list structure; automated checks also flag visible-label/name mismatch; browser reported favicon 404. |
| No physical phone, screen reader, or deployed production origin was tested | Environment limitation | NEEDS VERIFICATION before launch. |

### Responsive run limitation

These were Chromium emulated viewports against a local static server, not five separate physical devices. Repository docs record historic checks at other widths; those statements were not treated as this audit’s evidence. No fresh Lighthouse performance/Core Web Vitals score was run.

## 19. Technical Debt and Existing Issues

| Issue | Impact | Evidence and recommended next step |
|---|---|---|
| Content is duplicated between homepage featured markup, full-menu markup, repeated home/events cards, and nested/root copies | Price/date/content edits can drift and require multiple manual edits. | index.html:105-154; menu.html:35-342; events.html:40; nested equivalents. Normalize into one source/API when planning backend. |
| Root pages depend on active files in a nested folder, while menu photos/jewelry data remain in root | Source ownership is split and easy to break when moving paths. | index.html:12-15,209-211; shop.html:10-16,250-251; menu.html:39. Document deployment root/source ownership. |
| Nested “standalone” build references parent assets and shop route | Running its README server command from cafe-menu-events-main gives menu WebP 404s; shop URL points to parent route unavailable under that server root. | cafe-menu-events-main/README.md:22-30; nested menu.html:39 and nav at :28; verified on localhost:8001. Serve from repo root or make dependencies self-contained. |
| Reservation success is a client-side demonstration only | No staff receives or acts on requests; page says real booking is not recorded. | cafe-menu-events-main/script.js:55-70; README.md:76-78. |
| Event dates omit year/timezone and do not age out | Old event cards can remain labelled as this week; future code cannot determine upcoming status reliably. | index.html:107-154; events.html:40. Confirm calendar/timezone and use full date/time. |
| Eight menu items have pending image metadata; some use generic fallback or no item-specific image | Publication quality/content accuracy may be misleading; image report conflicts with current files. | menu.html pending markers; assets/images/menu/image-report.md:17-31. Approve recipe/image match and refresh provenance. |
| Asset credits and provenance require review | One source explicitly requires CC BY attribution; generated/stock images may not match actual cafe servings. | assets/images/menu/CREDITS.md:3-14; assets/images/menu/image-report.md:1-24. Confirm visible credit and content approval. |
| Full menu dt/dd rows are nested with image children and fail automated definition-list check | Assistive technology may parse the menu list inconsistently. | menu.html:37-40; Lighthouse menu result. |
| Stale docs describe Unsplash, no build step, nonexistent shop-mobile-test, and English hero overlay | Maintainers may follow behavior/assets that are not current. | README.md:30,59; SHOP-DESIGN.md:47; DESIGN.md:43; package.json:6-9. |
| No admin/backend/test/deployment architecture exists | Next stage must make explicit infrastructure decisions rather than extending a current server. | Repo tree, package.json; no migrations/tests/workflow. |
| Root styles.css/script.js remain as reference files and can be mistaken for active source | Fixes may target unused code. | README.md:47-51; root entries load nested paths. |
| Shop visuals/category assets do not prove stocked products | Visitor expectations could exceed supplied data; no product prices or availability exist. | SHOP-DESIGN.md:1-13; cafe-menu-events-main/shop-data.js:1-68. Keep editorial until commerce is confirmed. |

## 20. Prioritized Implementation Requirements

| Priority | Requirement | Reason grounded in project |
|---|---|---|
| P0 | Persist reservation requests; return an honest request-received state; provide staff an inbox/status updates | Homepage currently accepts details but loses the request after local demo feedback. |
| P0 | Secure admin authentication and server-side authorization | Reservation/contact data and content writes need a protected staff boundary. |
| P0 | Manage/publish existing 9 menu categories, 54 items and 4 events without code | Primary business content is hardcoded/repeated. |
| P0 | Validate reservation date/event/guest count and event publication/booking status server-side | Browser checks can be bypassed; schedule is static and yearless. |
| P0 | Define reservation PII access/retention and error states before storage | Form collects personal contact data; no policy is present. |
| P1 | Manage cafe profile, hours, contact/social links, home story, featured content and page metadata | Public values are repeated across files. |
| P1 | Add secure media upload/selection, alt text, provenance/credit and fallback handling | Media paths are files; some content metadata is pending and licensing is explicit. |
| P1 | Preserve responsive, RTL, keyboard, reduced-motion, search and empty/error behavior with dynamic content | Existing UX depends on these details. |
| P1 | Replace event-name URL coupling with stable event IDs and full timezone-aware schedule | Event links currently depend on matching Persian string values. |
| P2 | Draft/preview/scheduled publication and audit history | Helpful if owner/editor review is needed; no current workflow proves it is mandatory. |
| P2 | Basic dashboard with pending requests/upcoming events | Useful operational entry point after reservation management exists. |
| P3 | Product catalog, stock variants, cart, checkout, payment, shipping, refunds | Not supported by current gallery UI/data; requires separate confirmation. |

## 21. Recommended Development Phases

1. **Confirm operating rules:** who manages requests, response SLA, hours/timezone, event calendar, menu price unit/accuracy, privacy retention, image rights, jewelry scope.
2. **Select architecture:** choose CMS vs custom API, hosting, database, identity/session approach, object storage, recovery/monitoring. Document tradeoffs first.
3. **Model content and reservation contract:** finalize CafeProfile, MenuCategory, MenuItem, Event, ReservationRequest, AdminUser, MediaAsset fields; use stable IDs and date/time validation.
4. **Build secure backend foundation:** migrations, public read endpoints, admin auth/authorization, safe validation/errors, reservation creation, rate limits, backups.
5. **Build essential admin operations:** reservation inbox/status, event CRUD/scheduling, category/item CRUD and sort/availability, profile/settings; include audit/history only if needed.
6. **Add media workflow:** uploads, fallback, alt text, attribution/provenance, previews; approve which existing imagery is valid for public menu use.
7. **Integrate public frontend:** fetch content with loading/empty/error states while preserving fallback/cached content, Persian/RTL layout, deep links, search, reduced motion and keyboard behavior.
8. **Validate and launch:** desktop/mobile browser coverage, keyboard/screen-reader review, server security tests, staging reservation E2E, backup restore, production smoke test and publishing checks.

## 22. Open Questions and Unverified Assumptions

1. Who should receive reservation requests, through what channel, and who can confirm/decline?
2. Is a reservation only a request, or should the system enforce capacity and prevent double-booking?
3. What calendar/timezone should be stored/displayed? Current Aban dates have no year.
4. Is 1–6 guests permanent? Are note, contact preference or cancellation workflow needed?
5. What is the retention/deletion policy for names and phone numbers?
6. Are menu prices current, and should backend store Toman integers or another base unit? Does “T” always mean Toman?
7. Are descriptions and images approved representations of actual offerings? Which pending images need commissioning/review?
8. How should required iced-Americano image credit appear on the live site?
9. Are hours, phone, address, and Instagram current? Are hours daily or weekday-specific?
10. Is this one cafe only, or are multiple branches expected?
11. Is jewelry meant to remain a category intro to Instagram, or should a product catalog/commerce flow be scoped separately?
12. Which staff roles are actually needed: one owner, editors, reservation managers?
13. Which backend/database/hosting/auth provider is preferred, and who maintains backups/deployments?
14. Is content publication immediate, or does the owner want draft/preview approval?
15. Was the intended production host tested from current main? No live production URL was opened in this audit.

## 23. Recommended Relevant Skills

The current audit applied repository/source review manually, browser rendering/interaction checks, accessibility checklist, design-critique dimensions (usability/hierarchy/consistency), architecture/data/API/security checklists, browser QA, and technical-documentation guidance. The installed repo-scan entry is only an external installer/bootstrap; it was read but not installed because external tool installation was not needed for this static repository audit.

| Work area | Skill | Use and project fit | Required/optional | When |
|---|---|---|---|---|
| Backend architecture | engineering:system-design | Compare CMS, custom API and static options; map data flow, operations and failure states without premature framework choice. | Required | Before planning is finalized |
| Backend architecture | engineering:architecture | Record chosen architecture and tradeoffs as a reviewable decision. | Required if committing to a choice | After constraints are confirmed |
| Database design | ecc:postgres-patterns | Apply types, constraints, indexes, foreign keys, migrations and RLS if PostgreSQL is selected. | Conditional; required if PostgreSQL chosen | Schema and migration design |
| API design | ecc:api-design | Define resources, status codes, validation errors, pagination and versioning for menu/events/reservations/admin. | Required | Before endpoint implementation |
| Admin panel development | ecc:frontend-patterns | Component/state/form/fetch patterns if selected UI is React/Next.js or similar; adapt to chosen stack. | Optional/stack-dependent | After frontend stack is chosen |
| Admin panel development | Find an admin-panel-specific skill after stack selection | No dedicated admin/CMS implementation skill was identified; choose only after framework/auth provider are known. | Optional, find later | Before admin UI implementation |
| Frontend integration | ecc:accessibility and design:accessibility-review | Preserve Persian RTL semantics, labels, focus, keyboard, reduced motion and validation messages. | Required | During each integration phase |
| Frontend integration | design:design-critique | Review task flow, hierarchy and consistency without redesigning unless separately requested. | Optional | Integration checkpoints |
| Security | codex-security:security-review | Review auth, reservation PII, uploads, API permissions, logs and release hardening. | Required | Before staging and production |
| Security | codex-security:threat-model | Trace public submission, admin sessions, content writes, upload and data-store boundaries. | Required | During design and architecture changes |
| Testing | ecc:browser-qa | Browser checks across pages/sizes/forms/console/network/accessibility after integration. | Required | Staging and significant UI changes |
| Testing | ecc:e2e-testing | E2E coverage for admin auth, CRUD, reservation submit/status and event deep links. | Required | When workflows exist |
| Documentation | engineering:documentation | Keep API runbook, admin workflow, retention, deployment and recovery docs aligned. | Required | Alongside implementation/release |

## 24. Final Completeness Checklist

- [x] Enumerated the tracked repository and nested directories; recorded 303 tracked files and all 8 HTML entries.
- [x] Identified root active entries, nested shared implementation, reference-only root CSS/JS and events preview copy.
- [x] Read project README, nested README, DESIGN, PERFORMANCE, SHOP-DESIGN, package scripts and relevant asset/provenance notes; documented stale claims.
- [x] Inspected all 8 HTML files and compared root vs nested entry paths.
- [x] Searched all JS handlers, fetches, form handlers, URL/hash interactions, storage and DOM rendering; reviewed full shared-header and reservation logic.
- [x] Inventoried all CSS files, responsive breakpoints, reduced-motion rules, font declarations, generated shop stylesheet and Tailwind source.
- [x] Counted all 54 menu items across 9 categories and 14 homepage featured entries; extracted prices/categories and noted missing full-menu descriptions.
- [x] Counted all 4 events and documented descriptions, date/time text, categories, links and missing year/timezone.
- [x] Documented navigation, filters/search, event reservation handoff, video/keyboard behavior, contacts and shop URL/category interactions.
- [x] Checked the two HTML forms and separate site-search widget; confirmed reservation remains local/demo-only.
- [x] Rendered 4 primary root routes at 320, 390, 768, 1024 and 1440 CSS-pixel widths; no horizontal overflow measured.
- [x] Rendered 3 nested standalone routes under repository-root serving and compared their role/paths.
- [x] Reproduced nested standalone menu 404s when serving from the nested directory as its README instructs.
- [x] Ran local Lighthouse navigation audits and documented accessibility/name/definition-list findings and limits.
- [x] Created user-journey, ERD and frontend/backend/admin relationship Mermaid diagrams.
- [x] Distinguished implementation from demo behavior and recommendations; assigned P0–P3 priorities.
- [x] Kept unknown backend/database/framework choices open; did not invent product catalog/order data.
- [x] No backend, admin panel, redesign/refactor, or application changes were made.
- [ ] Before future implementation, resolve reservation workflow/privacy, event calendar/timezone, price unit, image credits, hosting, and shop-scope questions in Section 22.
