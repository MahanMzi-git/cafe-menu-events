# Sinadia admin design

Image 1 (Sinadia Café RTL Dashboard Mockup) governs the visual direction. Other supplied images are inspiration only. This is a distinct admin surface, not a replacement of the public site's design.

Tokens: cream #F6F1EA, warm white #FCFAF7, olive #596B57, dark olive #344239, charcoal #292D30, dusty beige #DDD3C7 and soft brown #A78C77. Original local Markazi Text carries Persian UI; Rakkas supplies the quiet initial/avatar. Georgia supplies the existing English brand treatment.

Desktop: a charcoal sidebar on the right, warm content canvas, generous header, four content summary cards, a wide menu composition chart alongside a photographic event card, and a lower row of featured menu and content shortcuts. Typography and controls align to the start of RTL flow. The first card uses olive. No invented temporal trends, sales or customer metrics.

Mobile: compact brand/notification header, separate greeting, two-column summaries, full-width chart, full-width event photography, featured content and a fixed bottom navigation with safe-area spacing. More opens the remaining navigation. Editors use native modal dialogs for protected focus and stay within the dynamic viewport.

Chart values are calculated from current local menu state. Form states, source-unit price labels and unspecified event years remain explicit. Motion is limited to short hover feedback and respects reduced motion.

UI UX Pro Max was consulted for mobile, focus and contrast guidance. The broad generated showcase pattern did not fit an operational RTL dashboard; the approved visual reference and source-based scope take precedence. Frontend Design informs composition, and Impeccable informs rendered QA. No new design approval round replaces the already approved brief.

## Gallery-only blue accent

The gallery admin route now uses the existing public jewelry shop's navy #102B4C, with darker hover #0A2039 and pale-blue accents #E8EDF3. This is scoped to `.gallery-theme` on the collections route, including Women/Men collections, individual item screens, native editors, active navigation and feedback. The cream canvas and warm-white cards remain unchanged. Dashboard, events, content and settings retain their original olive/cream theme. The café menu uses its own scoped red accent (see below). Route transitions remove the gallery scope, preventing color leakage. No layout or application-data behavior was changed.

## Café-menu red accent

Only the café menu route uses #8B3023, copied from the public site's actual `.menu-page .filter-bar button[aria-pressed=true]` and menu headline rules in `src/styles/restoration.css`. Its hover uses the existing public-site dark red #7C2D22. Native item/category editors, primary actions, active navigation, focus, avatar, source prices and available-item tints inherit this route-specific palette. The cream canvas and warm-white cards stay unchanged; unavailable and destructive states retain their distinct labels/styles. Gallery remains navy #102B4C. Dashboard, events, content and settings remain olive/cream. Implementation is scoped to `.menu-theme` and `src/styles/menu.css`; it does not recolor the global root palette or alter data/interaction logic.
