# Sinadia Admin Panel

Independent Persian RTL content-management **frontend demonstration**. Uses React 19.1.1, React DOM 19.1.1, Vite 7.1.12, JavaScript, JSX and plain CSS. No backend, API adapter, database, authentication or public-site synchronization is implemented.

## Run

From this directory, with Node 20.19+ or 22.12+:

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5178`. This folder has its own package manifest, lockfile, Vite configuration, entry point, fonts and copied image assets. It does not import the public site's source. In the supplied checkout, the existing parent dependencies also resolve without another installation.

```sh
npm run build
npm run preview
```

The independent production output is `admin-panel/dist/`. Relative asset URLs and hash navigation allow hosting beneath a subdirectory without route rewrite rules. No deployment settings or existing workflows were changed. Vite's runner config loader avoids the existing Windows environment's config-bundling path issue.

## Screens and behavior

- `#/dashboard`: live content counts, menu category composition, a source event, featured menu items and content-edit shortcuts.
- `#/menu`: 54 source items, nine categories, search/filter, item create/edit/delete, availability, featured selection, image preview, item and category ordering, and guarded category deletion.
- `#/events`: four source events, dynamic event-category management, search/category filtering, create/edit/delete, image preview, display status, date/time and ordering. Both Menu and Events expose Categories → Add category. Event categories support create/rename/reorder and guarded deletion; new categories appear immediately in event forms and filters.
- `#/collections`: Women/Men sections → source collections → multiple individual gallery items per collection. Item lists support add/edit/delete, image previews, publication state, search/status filters, sibling ordering and moving an item to another collection. Collection counts update from local state. A collection containing items cannot be deleted. The seven source collections start with empty item lists because no actual individual catalog was supplied. No prices, stock counts or commerce flow are introduced.
- `#/content`: editing of six existing homepage/gallery/menu/reservation content blocks.
- `#/settings`: validated local editing of the existing name, phone, address, opening hours and Instagram handle.

Header search spans source modules. Notifications are source-data reminders, not invented live activity. Native dialogs provide focus containment and Escape dismissal. Mobile navigation includes dashboard, menu, events and More. All changes use React state, reset on reload, and never update the public website.

## Source and data boundaries

`src/data/seed.json` is a snapshot of `src/content/menu.ts`, `events.ts`, `jewelry.ts`, and existing page/contact copy, taken during implementation. All images and fonts were copied read-only from existing `public/assets/` files. No public-site file is needed at runtime.

Availability, publication status and sort order are explicitly local demo fields. Source menu price strings remain unchanged because their monetary scale is unconfirmed. Source event date labels lack years, so no upcoming-event claim is made. Exact dates are optional until confirmed. No sales, revenue, payment, order or customer data is included.

## Layout and checks

Image 1 is authoritative: warm cream, olive summaries, right charcoal sidebar, restrained cards and image-led events. The dashboard's source-based content replaces unsupported business metrics. Mobile receives two-column summaries, full-width sections, safe-area spacing and fixed navigation.

Browser verification uses Playwright supplied by the host or installed separately. It is tooling, not an application dependency:

```sh
npm run build
# Make Playwright resolvable, and install/choose a browser channel.
npm run verify
npm run verify:boundaries
```

Set `NODE_PATH` to a host-provided Playwright module directory if needed. The default installed browser channel is `msedge`; override with `BROWSER_CHANNEL`. The test starts and stops Vite preview itself. Machine results and screenshots are in `verification/`; scope and limitations are in `verification/REPORT.md`.

`tools/check-boundaries.cjs` hashes the original files against the recorded baseline without using Git. It excludes `.git`, dependency directories and this new admin folder. It is a turn-specific preservation check, not a replacement for version control.

## Folder structure

```text
admin-panel/
  public/assets/       self-contained source photography and fonts
  src/
    components/        icons, native modal, shared record editor
    layouts/           desktop/mobile shell, search, notifications
    pages/             dashboard, management, editorial and settings screens
    data/seed.json     independent content snapshot
    hooks/             hash navigation
    services/          pure formatting and asset helpers; no network client
    styles/app.css     responsive scoped app styling
    App.jsx
    main.jsx
  tools/               browser and file-boundary verification
  verification/        results, report and screenshots
  PRODUCT.md
  DESIGN.md
  FRONTEND_BACKEND_HANDOFF.md
  index.html
  package.json
  package-lock.json
  vite.config.js
```

## Known integration decisions

Confirm price scale, event year/timezone/calendar semantics and canonical display-status rules with the backend team. Local data changes are intentionally temporary. No login screen implies authentication. See `FRONTEND_BACKEND_HANDOFF.md` for the future contract; nothing in that document is implemented as a backend.

## Interface language

The header has one flag toggle, with EN on the left and فا on the right. The recessed neutral track carries one round flag thumb: slide left for English and the UK flag, or right for Persian and the supplied Iran tricolor. Clicking, tapping, Space and Enter toggle languages; Left/Home select English and Right/End select Persian, independently of the page direction. The control exposes its state to assistive technology and respects reduced motion. Header controls and branding retain the same physical positions in both languages; translating the content does not mirror the header.

It switches the entire administration interface between Persian (RTL, the default) and English (LTR), including navigation, forms, validation, notifications, chart labels and numeric counts. The language preference alone is saved locally as `sinadia-admin-language`; switching still works if browser storage is unavailable. Changing language preserves current in-memory edits and the active route. Reloading continues to reset content, as before.

Catalog names, editorial text, contact information, source dates and source prices remain in their original language and are never rewritten by the language control. Translations live in `src/i18n/en.json`; Persian interface strings serve as message keys.

With the local preview running and Playwright available (as for the other browser checks), run `npm run verify:language`. Set `BASE` to a different preview URL if needed. The suite checks all six routes in both languages at five viewport widths, keyboard switching, preference persistence, content preservation, validation and disabled-storage behavior. Results and screenshots go to the ignored `.tmp-language-qa/` folder.
