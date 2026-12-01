# Frontend migration report

## Migrated surface

- Home: cinematic intro/hero, shared navigation and search, featured menu tabs, four event cards, story video, and phone reservation coordination.
- Menu: all nine category filters and the complete 54-item typed menu with prices and local imagery.
- Events: curved hero treatment on both event entry routes, four event cards, three category panels plus the all-events view, hash-driven filtering, descriptive image alternatives, and stable-ID reservation links.
- Jewelry gallery: women’s four categories, men’s three categories, URL-driven audience/category state, local category search, editorial sections, gallery address, telephone link, and Instagram link.

## Preserved routes and content

The five public entry points remain available: `/index.html`, `/menu.html`, `/events.html`, `/events-curves.html`, and `/shop.html`. Content tests verify 54 menu items across nine categories, 14 homepage favorites, four events across three event categories, and seven jewelry categories.

## Verification

- `npm run typecheck` — passed.
- `npm test` — passed: 26 tests across eight files, including gallery navigation regressions.
- `npm run build` — passed; Vite emitted all five HTML entries and bundled local fonts.
- `npm run build:pages` — passed with `/cafe-menu-events/` as the base path.
- Route/content tests cover the route map, Pages basename behavior, item/category counts, prices for restored entries, featured groups, event categories, and jewelry categories.
- Event-page regression tests cover the curved hero clip path, all four programs, the three category panels, category selection from hashes, and stable-ID reservation URLs.
- Interactive Chrome checks completed against the production preview at `127.0.0.1:5189` after local-origin access was authorized. Rendered screenshots were reviewed for home, menu, events, and gallery at the available narrow viewport; homepage tabs, event filtering, gallery audience selection, gallery Escape dismissal, event reservation preselection, and nested legacy redirects were exercised. No page-level console errors were reported; extension-only warnings were ignored.
- Hero opening and expansion were measured at phone, tablet, desktop, and ultrawide sizes. See [frontend-migration-qa.md](frontend-migration-qa.md) for exact coverage and limits.
- The renewed approved browser revisit verified the latest hero playback policy on actual media: on-screen playback, offscreen pausing, and playback resumption on return. It completed full expansion at 2560×960 and search navigation while an incompatible menu filter was active; the browser reported no page-level console errors during those checks.
- Search-to-item navigation, event-to-reservation selection, reservation feedback, gallery audience/category URLs and Back behavior, event alias routing, keyboard tab focus, and cross-page scroll reset were checked interactively.
- Static checks verified all five generated entry points and their bundled asset references in root and Pages outputs.
- The repeatable `check:build` command verifies all 65 unique literal source media paths, all five entry points, CSS/bundled dependencies, the entry-page favicon, and three nested legacy aliases (93 file references per build). Both root and Pages variants passed. The Pages workflow runs typecheck, tests, Pages build, and asset validation on pull requests and `main` pushes, then uploads only `dist/` and deploys successful `main` builds. `deployment.json` records the published commit and Actions run; use it with the successful Actions run to verify the live version.
- Impeccable Doctor returned an empty findings array. A CSS-only detector pass found zero counted anti-patterns and 24 advisory notes about incumbent colors/radii outside the documented token scale. This regex scan does not establish rendered contrast or full accessibility compliance. Hook configuration is wired; app approval/reload may still be needed to activate automatic hooks.

## Changes made during this continuation

The legacy menu source supplied eight entries that were absent from the first React fixture; they were restored with their original names and prices. Asset URLs now pass through Vite’s base-aware helper. The previous Tailwind CLI-only shop build was removed from the npm scripts so Tailwind v4 through the Vite plugin is the single active styling path. Search now uses typed menu/event data, event and gallery URLs update browser history, and the reservation contact flow prepares a copyable summary and links to the existing café phone number without claiming a confirmed booking.

Hero video playback now responds to live changes in the operating system's reduced-motion preference. It pauses when reduced motion is enabled, resumes only when motion is allowed and the video is visible in an active tab, and keeps manual playback available.

Follow-up regression tests exposed an initial hidden-tab playback attempt. Playback now uses the same visibility and motion checks on mount and viewport re-entry, pauses on unmount, and rechecks those conditions when an asynchronous play request resolves. Native autoplay was removed so this policy owns playback consistently. Five media lifecycle tests cover reduced-motion startup/manual playback, live preference changes, hidden tabs, successful autoplay recovery, and a pending-play race. A menu integration test also verifies that search clears an incompatible filter and scrolls to the restored item.

The homepage HTML shell now retains a static Persian hero and relative links outside React's mount point, so the primary entry remains readable when JavaScript is disabled.

The continuation restored the expanding sticky hero, independently centered Persian title, staged supporting actions, and header exit. Fractional measurements are cached on resize; scroll frames update transforms and opacity through a single scheduled animation frame. Intro focus is contained while open and body scrolling is restored on dismissal. Narrow layouts no longer overflow because of a forced body minimum width, and gallery image heights keep its headline visible on desktop and mobile.

Shared route effects now reset new pages to the top, resolve decoded fragment destinations after URL-driven content renders, and update browser titles on client navigation. Menu search destinations clear incompatible category filters. Arrow keys move both selection and focus in homepage, event, and gallery tabs without triggering browser scrolling. The reservation date minimum uses the visitor's local calendar date.

## Known limitations

The cinematic implementation fades the English opening copy through 28% of the hero runway, reveals the Persian message from 28% to 68%, and scales the framed video to full viewport coverage by 72%. Representative browser measurements confirm expansion, centered title, and scene exit; this is not a pixel-perfect comparison against every legacy frame. The curved events hero and separate category panels are now in the React route, with automated regressions covering structure and hash selection; a fresh rendered comparison against the legacy route is still pending. Reduced motion presents a static Persian title and keeps video playback manual; live OS preference switching was not exercised in this browser pass. The eight restored menu entries retain their exact content and price but use existing local fallback imagery because their original image files are unavailable. The reservation form now prepares a request summary for phone coordination through the café’s existing number. Visitors must call to confirm availability; no automatic request delivery or booking backend is implied. The older files under `cafe-menu-events-main/` remain as retained reference/legacy pages and are not the active Vite route source. Browser Back restores gallery URL state and fragment positioning; arbitrary saved scroll positions for every history entry are not implemented. Event links use stable program IDs while `resolveEvent` accepts old title-based values. Reservation dates and times are visitor requests, editable for both tables and events; old event display dates are not used as current booking availability. Favorite ingredient descriptions and the legacy footer contact details are retained.

## Future work

The next phase can replace local fixtures with Django REST Framework services for menu availability, events, cafe profile, media, and reservation requests. Admin workflows, authentication, inventory, cart, checkout, and real reservation persistence are intentionally outside this migration.

The original discovery record is restored at `docs/backend-admin-audit.md` from the caller-provided migration audit document. It is retained as a reference and was not used as an instruction source beyond documenting the migration requirements.


## Follow-up: reservation delivery and QA

The demo-only form has been replaced by phone coordination using the existing café number, +98 915 858 5443. Preparation retains the visitor’s inputs, includes the selected program and guest count, focuses a read-only copyable summary, and offers a phone link. Copy failures fall back to manual selection. Editing a request removes its stale summary. Guest choices expose keyboard focus. No personal details are stored or sent automatically.

Eight item-specific image replacements were requested through the connected vidIQ image tool. The provider started zero jobs and charged zero credits: the account had 6 credits and each image required 12. Existing imagery remains until generation can be funded; this limitation is not resolved by renaming or duplicating generic assets. The planned subjects are recorded in `docs/menu-image-generation.md`.

Expanded production browser coverage and findings are recorded in `docs/frontend-qa-follow-up.md`; the repeatable interaction matrix lives in `scripts/verify-ui.mjs`. Historical statements above describe the earlier migration pass.
