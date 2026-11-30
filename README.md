# Khane Cinadia

Khane Cinadia is a Persian RTL cafe, events, and jewelry gallery site. The active frontend is a React + Vite + TypeScript application with Tailwind CSS v4 and stable static HTML entry points for local hosting and GitHub Pages.

## Routes

- `index.html` — cinematic cafe home, featured menu, events, story, and reservation demo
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

Shared chrome lives in `src/components/`, page experiences in `src/pages/`, domain types in `src/types/`, and typed local fixtures in `src/content/`. The local fixtures are intentionally shaped as future Django REST Framework data, but this repository does not implement a backend, admin panel, reservation persistence, inventory, cart, or checkout.

Layout, responsive breakpoints, typography, and interaction states use Tailwind utilities in the React markup, including the cinematic home scene and curved event masthead. `src/styles.css` is limited to Tailwind theme tokens, local font declarations, and document-wide accessibility defaults. Semantic class names remain as navigation and test hooks; they do not own CSS rules. Tailwind scans only `src/` and the five active HTML entries, excluding legacy references and build artifacts. `tests/styling.test.ts` guards this boundary.

See [docs/frontend-architecture.md](docs/frontend-architecture.md), [docs/frontend-migration-report.md](docs/frontend-migration-report.md), and [docs/frontend-migration-skills.md](docs/frontend-migration-skills.md) for the architecture record, verification report, and skill provenance.

The retained `cafe-menu-events-main/` folder and original assets remain available as reference material and attribution records. `docs/backend-admin-audit.md`, when present in a downstream checkout, remains the original discovery record and should not be removed.
