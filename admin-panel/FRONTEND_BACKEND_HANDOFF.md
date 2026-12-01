# Sinadia frontend / backend handoff

## Boundary

This is a self-contained React/Vite frontend demo. There are **no API calls, backend services, database connections, auth flows, server-side code or public-site writes**. All mutations happen in `App.jsx` React state. Reload restores `seed.json`. Image uploads use browser FileReader for an in-memory data-URL preview; no file is uploaded or stored remotely. Local storage is not used.

The backend team owns persistence, identity, permissions, media storage, validation, public-site delivery and all eventual integration. The operations below describe requirements for future agreement, not implemented endpoints.

## Pages and operations

| Page | Demo operations | Future integration boundary |
|---|---|---|
| Dashboard | Derived content counts, per-category menu counts, source event and featured items | Content summaries and approved featured-selection policy |
| Menu | List/search/filter, create/update/delete items, toggle availability/featured, reorder | Menu and category repository; media service |
| Categories | Create/rename/reorder; delete only when empty | Reference integrity and atomic ordering |
| Events | List/filter/search, create/update/delete, image, date/time, publication status, reorder | Event repository with explicit schedule semantics |
| Collections | Women/Men sections; collection create/update/delete, image, description, publication status and ordering; open child items | Gallery collection repository and one-to-many item relationship |
| Gallery items | Per-collection create/update/delete, images, publication state, search/filter, sibling reorder, transfer to another collection | Individual gallery content repository; no pricing, inventory or checkout |
| Content | Edit six source editorial blocks | Named content-block repository |
| Settings | Edit existing public contact/profile fields | Public-site settings repository |
| Search | In-memory search across menu/events/collections/content | Agreed search service or bounded client data set |
| Notifications | Two static source-data reminders; mark read in memory | Only connect if an approved notification system is specified |

## Common models

All future entities need a stable opaque `id`. UI creation currently uses `crypto.randomUUID()` with a module prefix. Backend-assigned IDs must replace demo IDs on successful creation. Referential fields must use stable IDs, not display titles.

```js
MenuCategory = { id, name, sortOrder }
EventCategory = { id, name, sortOrder }
MenuItem = {
  id, name, category, description, price, image,
  available, featured, sortOrder
}
CafeEvent = {
  id, category, title, description, dateLabel,
  date, time, image, alt, status, sortOrder
}
GalleryCollection = {
  id, category, audience, name, title, description,
  image, alt, width, height, position, status, sortOrder
}
GalleryItem = { id, collectionId, name, description, image, status, sortOrder }
ContentBlock = { id, title, text }
SiteSettings = { name, phone, address, hours, instagram }
```

Current ordering is represented by array position; original menu and collection snapshots also include sortOrder. A future adapter must normalize all orderable lists to an explicit stable `sortOrder`. The UI should wait for successful reorder responses or provide recoverable rollback.

Menu `category` points to a category ID. Source categories: coffee, hot, cold, shakes, syrups, tea, herbal, desserts, kids. New local categories use generated IDs. Initial event categories: arts, music, kids. Event categories are now editable records in `eventCategories`, and CafeEvent.category references their stable IDs; do not enforce the initial three IDs as an exhaustive enum. Collection `audience`: women or men. Source jewelry category keys: necklaces, rings, bracelets, earrings. New demo collection category is custom; agree an explicit extensible taxonomy before integration. Collection IDs combine audience/category in the original snapshot.

## Source limitations that must be resolved

### Prices

The source stores Persian strings such as `۱۹۰` and displays تومان without establishing a reliable numeric scale. The admin preserves them verbatim and labels them «قیمت منبع». Do not convert to rial, toman, hundreds or thousands by inference. Agree a canonical numeric amount, currency code, display unit, rounding and conversion policy. The demo only verifies that the entered numeric string is greater than zero.

### Event scheduling

The four source date labels have no year. `date` therefore starts empty; `time` and `dateLabel` preserve the source. The dashboard says «رویداد منتخب», not upcoming. Native date controls accept Gregorian ISO dates, and Persian formatting generates a label only when the operator leaves the source label empty. Before integration agree: timezone (likely Asia/Tehran, must be confirmed), calendar input/display, ISO start/end values, duration, date-label generation, scheduling and publication policies. Require authoritative dates before any future upcoming-event calculation.

### Demo-only fields

`available: true` and `featured` states in the menu are local demonstration controls, with featured selection initially copied from the source's 14 homepage favorites. Events and collections default to published because they currently appear in the public static content. These are not queried backend statuses. Draft, sort order and editable content state are proposed frontend contract fields.

### Gallery

The public gallery contains seven audience/category entries rather than individual sellable products. It directs users to phone/Instagram for models and availability. There are no product SKUs, inventory counts, product prices, carts or checkout. Existing `width`, `height`, `position` and `alt` fields describe source image presentation. Preserve them when replacing media. The frontend editor changes collection name, editorial title, audience, description, image and status. For a new collection, a blank editorial title defaults to its entered name.

## Content block IDs

- `home-story`: existing café story paragraph.
- `home-message`: existing home title.
- `menu-intro`: existing menu introduction.
- `gallery-intro`: existing gallery introduction.
- `gallery-story`: existing blue-jewelry editorial paragraph.
- `reservation-help`: existing phone-coordination explanation.

Public settings originate from existing contact and page/footer source. No fictitious administrator identity is stored. The avatar uses a Sinadia initial.

## Expected future repository contract

Provide an adapter with operations such as `list`, `create`, `update`, `remove`, and `reorder` for each approved entity, plus `getSettings`, `updateSettings`, and a media-upload operation. These names describe integration functions, not HTTP routes. Agree transport paths, request/response envelopes, permissions and pagination separately.

Expected list capabilities: query, category/audience/status filters, pagination when needed, stable ordering, total counts. Mutation responses should return the canonical updated entity, stable ID and revision/version metadata. Category deletion must reject referenced categories. Concurrent writes should provide conflict detection, preserving unsaved user input.

Errors should carry a safe display message, a stable code, optional field-level errors and retry guidance. The frontend will need request/loading/submission states, retry, failed-upload recovery and mutation rollback only once an asynchronous adapter exists. No artificial network delay or fabricated loading is included in the synchronous demo.

Media responses should supply a durable URL, dimensions, content type and optional focal point/alt text. Validate file signature, limits and permissions on the backend. The demo accepts browser previews of JPEG/PNG/WebP up to 2 MiB; backend policy remains to be agreed. Do not persist the demo's data URLs as production media.

## Integration points in this frontend

- `src/data/seed.json`: replace initialization with approved source loading.
- `src/App.jsx`: current create/update/delete/toggle/reorder state boundary.
- `src/components/RecordEditor.jsx`: field validation and image preview; map future field errors here.
- `src/pages/Settings.jsx`: current settings validation and save callback.
- `src/services/content.js`: pure helpers only; add an approved adapter as a separate module later.
- `src/layouts/Shell.jsx`: in-memory cross-module search and static content reminders.
- `src/pages/Dashboard.jsx`: summary counts and chart derive directly from current state.

## Out of scope

Orders, payments, revenue, customer management, sales analytics, authentication, user permissions administration, reservation inboxes, jewelry product inventory, API implementation, deployment/infrastructure configuration and public-site synchronization were not approved and were not created. A reservation summary in the public site is neither a persisted booking nor a confirmed reservation.

## Verification evidence

See `verification/REPORT.md`, `results.json`, screenshots and `boundaries.json`. They describe finite frontend coverage and original-file preservation. They are not security certification, backend readiness or real-device testing.

## Approved gallery expansion

The user clarified that each audience/category collection will contain multiple individual items, e.g. Women → Necklaces → 10 items and Men → Rings → 15 items. Those quantities are examples, not existing catalog records. This clarification authorizes the nested frontend item-management capability. Initial `galleryItems` is empty; the seven existing source collections remain intact. No fictional item names, prices or stock counts are seeded.

Relationship: Audience (women/men) → GalleryCollection → GalleryItem[]. Each item has exactly one required `collectionId`. Audience is derived from the parent collection; it is not duplicated on the item. No hard-coded item limit is imposed. UI counts are derived from actual local child records.

Gallery item fields: stable `id`, required `collectionId`, required `name`, optional `description` and `image`, `status` (draft/published), and sibling `sortOrder`. Upload previews follow the existing in-memory image rules. The backend must reject orphan item references. Deleting a collection containing items must be rejected until its children are moved or deleted; no implicit cascade is approved. Editing the parent audience moves the entire collection and all its child items to that audience. Publication of a draft parent should suppress its children on any future public delivery, regardless of child display status; public visibility policy still requires backend agreement.

Reordering is scoped to siblings in the same collection, and collection ordering is scoped to audience. The frontend uses array order; a future adapter must persist explicit sibling order. Editing an item's collection selects its new parent and updates counts in both parents. Future integration operations must include list/create/update/delete/reorder items, validated transfer, and child counts. Deep links use `#/collections?audience=women&collection=<id>`; browser Back returns through the hierarchy. Header search includes individual items and opens their parent collection context.

New implementation entry: `src/pages/Gallery.jsx`. The shared `RecordEditor.jsx` handles individual item forms, `App.jsx` owns state and relationship guards, and `src/styles/gallery.css` contains scoped presentation. The public website has not been extended or synchronized by this change. Pricing, stock accounting, carts, orders, payments and authentication remain out of scope.
