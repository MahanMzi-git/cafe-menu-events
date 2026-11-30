# Frontend architecture

## Framework decision

The migrated frontend uses React 19, Vite 7, TypeScript 5.9, React Router 7, and Tailwind CSS v4 through `@tailwindcss/vite`. React keeps the existing multi-page HTML entry points while allowing shared chrome and typed content components. Vite keeps the output static and deployable to GitHub Pages. TypeScript makes the local content contract explicit and ready to replace with Django REST Framework responses later.

Next.js was not selected because the current product is a static public content site and does not need server rendering, server actions, or a backend runtime. A vanilla rewrite was rejected because it would duplicate the shared navigation, search, and content rendering that the migration is intended to consolidate.

## Routing and deployment

The five HTML entry points remain stable: `index.html`, `menu.html`, `events.html`, `events-curves.html` (the canonical events alias), and `shop.html`. `src/app/routes.ts` is the central route map. Local development uses the root basename; `npm run build:pages` builds with `/cafe-menu-events/` for GitHub Pages. `src/lib/assets.ts` prefixes public media with Vite’s base URL so local and Pages assets resolve from the same React components. The Vite `legacyPages` plugin emits redirect aliases for the three nested cafe HTML paths retained by the original site, preserving query strings and fragments.

## Component and content boundaries

`src/components/` contains shared site chrome and footer behavior. `src/pages/` contains the four page experiences. `src/content/` is the single source of truth for menu items, events, and jewelry categories. `src/types/domain.ts` defines the domain shapes. `src/lib/assets.ts` and `src/app/routes.ts` keep deployment concerns out of page markup.

The content modules are local fixtures, not fake API responses. A future Django integration can implement a service that returns the existing `MenuItem`, `CafeEvent`, `JewelryCategory`, and cafe-profile shapes, then pass those values into the page components without changing the presentation layer.

## Styling system

Tailwind CSS v4 is loaded from `src/styles.css` with `@import "tailwindcss"` and a small `@theme` token set for paper, tea brown, saffron red, pistachio, event blue, and the local Markazi Text/Rakkas typography. Existing editorial CSS remains the visual authority: cream paper, Iranian cafe ephemera, red and blue event surfaces, local fonts, RTL layout, and cinematic media.

## Static deployment

Run `npm install`, `npm run dev`, `npm run typecheck`, `npm test`, and `npm run build` for local verification. Use `npm run build:pages` for the GitHub Pages base path. No backend, admin panel, database, reservation API, cart, checkout, or inventory system is included in this migration.

`scripts/check-build.mjs` validates emitted entry points, deployment-base URLs, CSS dependencies, and the public media references used by the active React source. Run `npm run check:build` for a root build or `npm run check:build -- dist /cafe-menu-events/` after a Pages build. The Pages workflow verifies pull requests, automatically deploys successful `main` pushes, and supports manual redeployment on `main`. It uploads only the generated `dist/` directory; retained legacy source and local tooling are not deployment artifacts. The deployed `deployment.json` identifies the source commit and Actions run.
