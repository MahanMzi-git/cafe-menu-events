# Khane Cinadia

Khane Cinadia is a Persian RTL cafe, events, and jewelry gallery site. The active frontend is a React + Vite + TypeScript application with Tailwind CSS v4 and stable static HTML entry points for local hosting and GitHub Pages.

## 🌐 Live Demo

- **Main Website:** [Sinadia Café](https://mahanmzi-git.github.io/cafe-menu-events/)
- **Admin Panel:** [Sinadia Admin Panel](https://mahanmzi-git.github.io/cafe-menu-events/admin/)

> Note: The admin panel is currently a frontend demo using mock data. The repository has only a minimal Django/DRF health-check foundation; admin integration and secure authentication are planned for a future release.
>
## Website

![website](readme-pics/website-thumb.jpg)

## Admin panel

![admin panel](readme-pics/admin-panel-thumb.jpg)

## Routes

- `index.html` — cinematic cafe home, featured menu, events, story, and phone reservation coordination
- `menu.html` — full 54-item menu with nine category filters
- `events.html` — event catalog with hash-driven category navigation
- `events-curves.html` — preserved events alias route
- `shop.html` — editorial jewelry gallery with women/men categories, search, and contact links

## Development

```powershell
npm install
npm run dev
```

Open the Vite URL shown in the terminal. The app keeps the local `/index.html`, `/menu.html`, `/events.html`, `/events-curves.html`, and `/shop.html` URLs so the existing static links remain usable.

## Tech Stack

![Sinadia Tech Stack](readme-pics/tech-stack.JPG)

## Verification

```powershell
npm run typecheck
npm test
npm run build
npm run build:pages
npm run check:build -- dist /cafe-menu-events/
```

`npm run build:pages` emits the GitHub Pages variant with `/cafe-menu-events/` as its base path. Images and local fonts are resolved through the Vite base URL helper in `src/lib/assets.ts`.

For a root build, run `npm run build` followed by `npm run check:build`. The checker verifies all five generated pages, their script/style references, CSS font/media references, and every literal public media path in the React content and components, including lazy-loaded images.

## GitHub Pages deployment

The **Verify and deploy frontend** workflow in `.github/workflows/pages.yml` verifies pull requests and automatically deploys successful pushes to `main`. A manual dispatch on `main` can redeploy the current version. It installs the lockfile dependencies, runs typecheck and tests, builds the Pages variant, validates its assets, and uploads only `dist/`. Pull requests cannot deploy. The repository's Pages source must be **GitHub Actions**.

Each deployment publishes `deployment.json` with its commit SHA and Actions run ID, so the live version can be checked against the successful workflow. The base path is `/cafe-menu-events/`; change the build command and validation argument together if the repository path changes.

## Architecture

Shared chrome lives in `src/components/`, page experiences in `src/pages/`, domain types in `src/types/`, and typed local fixtures in `src/content/`. The local fixtures are intentionally shaped as future Django REST Framework data. The foundation in `backend/` currently provides health checks only; this repository does not yet implement an admin API, reservation persistence, inventory, cart, or checkout.

Layout, responsive breakpoints, typography, and interaction states use Tailwind utilities in the React markup, including the cinematic home scene and curved event masthead. `src/styles.css` is limited to Tailwind theme tokens, local font declarations, and document-wide accessibility defaults. Screenshot-specific restoration rules live in `src/styles/restoration.css`, scoped to the affected components. This covers the shared header, printed menu cards, café decorations, homepage sections and jewelry curves; `src/styles.css` remains limited to global defaults and tokens. Tailwind scans only `src/` and the five active HTML entries, excluding legacy references and build artifacts. `tests/styling.test.ts` guards this boundary.

See [docs/frontend-architecture.md](docs/frontend-architecture.md), [docs/frontend-migration-report.md](docs/frontend-migration-report.md), and [docs/frontend-migration-skills.md](docs/frontend-migration-skills.md) for the architecture record, verification report, and skill provenance.

The retained `cafe-menu-events-main/` folder and original assets remain available as reference material and attribution records. `docs/backend-admin-audit.md`, when present in a downstream checkout, remains the original discovery record and should not be removed.

## Reservations

The reservation form prepares a Persian request summary and provides copy controls plus the café’s existing phone link. The visitor must call the café; preparing or copying a request does not send it, save it on a server, or confirm availability. Requested dates and times are editable, including for event requests; the café confirms the program schedule and capacity by phone.

## Browser verification

Serve the production `dist/` build, then run `node scripts/verify-ui.mjs` with Playwright available locally or through `NODE_PATH`. Set `BASE` to the preview origin if it differs from `http://localhost:3100`, and optionally `BROWSER_CHANNEL` (default `msedge`). The script covers all five routes at seven viewport sizes with normal and reduced motion, every menu filter, every event tab, gallery collections and empty search, café navigation/search, hero scroll checkpoints, and reservation preparation. Machine results and screenshots are written to `.tmp-ui-qa/interaction/`. This is an explicit finite coverage matrix, not a claim of exhaustive testing across every browser and device.
