# Frontend verification follow-up — 2026-11-30

## Results

The production root build passed the explicit interaction matrix: **70/70 cases, 854 recorded states, zero assertion/runtime errors, 101 screenshots**. Machine totals are retained in `docs/frontend-qa-summary.json`. The repeatable runner is `scripts/verify-ui.mjs`.

| Dimension | Coverage |
| --- | --- |
| Routes | index, menu, events, events-curves alias, shop |
| Viewports | 320×800, 393×852, 768×1024, 1024×768, 1440×900, 2560×960, 3440×1440 |
| Motion | Normal and prefers-reduced-motion |
| Home | Dismiss intro, hero progress 0/28/50/72/100%, all top-level sections, event reservation preparation and stale-summary removal |
| Menu | All ten filter states, all 54 items restored by the all filter |
| Events and alias | All four category tabs with nonempty corresponding panels |
| Gallery | Both audiences, every collection, empty search and recovery |
| Café chrome | Navigation open/Escape, search results/Escape |
| Geometry and media | Document overflow checked at each recorded state; rendered broken-image and runtime-error checks |

Screenshots were captured from the production build, with local fonts loaded. Home captures dismiss the introduction first; the modal is not allowed to stand in for underlying page coverage. Mobile and desktop section contact sheets, hero scroll checkpoints, and the route/viewport hero overview were visually inspected for wrapping, cropping, composition, and overlap. The reservation handoff was also inspected at full phone screenshot size.

Local evidence is under `.tmp-ui-qa/final-interaction/`: `results.json` contains every case and its screenshot filenames; `summary.json` contains totals. Contact sheets are `.tmp-ui-qa/mobile-contact-sheet.jpg`, `.tmp-ui-qa/desktop-contact-sheet.jpg`, and `.tmp-ui-qa/matrix-contact-sheet.jpg`. These generated screenshots are intentionally outside tracked source.

## Verification scope

This replaces the earlier ad hoc interaction sampling with a complete run of the **defined matrix**. It does not claim every browser, physical device, OS accessibility setting, or frame of video was tested. Playwright used Chromium through installed Microsoft Edge. Full legacy pixel comparisons, real phone-call delivery, and actual café booking acceptance are outside these assertions. Telephone links were verified without placing a call.

An exploratory generic geometry scan is retained locally under `.tmp-ui-qa/`. Its raw flags are not a clean pass or a validated defect list: it scrolled underlying content while the introductory modal was open, included inert closed navigation and deliberately clipped `sr-only` live regions, and its preview build changed during the run. It was superseded by the uninterrupted production interaction run above. Raw counts from that exploratory scan must not be reported as confirmed findings or certification. The final runner checks the named assertions above; it is not a comprehensive accessibility conformance audit.

## Reservation changes verified

The form prepares a Persian summary with name, contact phone, program, requested date/time, and guest count. It focuses the summary and provides the café’s existing telephone link. Values are retained. A changed field removes the stale summary. Copy success and clipboard-denial/manual-selection paths are covered by component tests. Request preparation makes no network request and does not claim café confirmation. Event dates are editable visitor requests instead of historical display labels treated as availability. Guest radios have visible keyboard focus.

## Build checks

- TypeScript: passed.
- Vitest: all 29 tests passed across nine files.
- Production root build and asset validation: passed.
- GitHub Pages base build and asset validation: passed.
- No lint command is configured in this repository.

## Remaining external dependency

The eight missing item-specific images remain unresolved. vidIQ started zero images and charged nothing because 6 credits were available and each image required 12. The requested subjects and integration instructions are recorded in `docs/menu-image-generation.md`. Existing imagery has not been disguised as newly generated assets.
