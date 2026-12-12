# Sinadia backend — PR01 foundation and PR02 data/import

The merged PR01 established Django/DRF, separated settings, PostgreSQL configuration and health checks. The existing PR02 branch `ali_02_data_models_and_import` adds catalog models, validated Jalali helpers, bounded weekly recurrence and a repeatable legacy import. Owner application acceptance is pending; no PR02 PR has been created.

PR02 has domain models/migrations and an import command. It contains **no public catalog API, authentication, sessions, Django admin, management API, upload infrastructure, Redis, Celery, reservation intake, commerce, or frontend integration**. Review [`../docs/backend-owner-decisions.md`](../docs/backend-owner-decisions.md) before later phases. The setup and health sections below preserve PR01 instructions; PR02 commands follow them.

## Selected foundation versions

- Python target: 3.14.7 locally (CI must pin an approved patch release).
- Django 5.2.20.
- Django REST Framework 3.18.3.
- psycopg 3.3.9 with the binary extra for the foundation's local installation.
- PostgreSQL target: the supported PostgreSQL 18 line. The existing Windows service was not used or modified by this PR.

## Local setup

Run these commands from the repository root in PowerShell:

```powershell
Set-Location backend
py -3.14 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --requirement requirements/local.txt
$env:DJANGO_SETTINGS_MODULE = "config.settings.local"
$env:DJANGO_SECRET_KEY = "local-only-pr01-not-for-production"
$env:DJANGO_DB_NAME = "sinadia_pr01_dev"
$env:DJANGO_DB_USER = "sinadia_pr01"
$env:DJANGO_DB_PASSWORD = "<local-secret>"
$env:DJANGO_DB_HOST = "127.0.0.1"
$env:DJANGO_DB_PORT = "55432"
python manage.py check
```

The database variables intentionally point at a dedicated loopback database/port. This PR never runs `migrate` automatically and does not connect to an existing developer service. Use an isolated temporary PostgreSQL cluster for readiness verification.

For tests, use a separate settings module and separate database variables. Test settings never read `DJANGO_DB_*`:

```powershell
$env:DJANGO_SETTINGS_MODULE = "config.settings.test"
$env:DJANGO_TEST_DB_NAME = "sinadia_pr01_test"
$env:DJANGO_TEST_DB_USER = "sinadia_pr01_test"
$env:DJANGO_TEST_DB_PASSWORD = "<test-only-secret>"
$env:DJANGO_TEST_DB_HOST = "127.0.0.1"
$env:DJANGO_TEST_DB_PORT = "55433"
python manage.py check
python manage.py test apps.health
```

If any `DJANGO_TEST_DB_*` variable is missing or invalid, test settings fail closed instead of falling back to production database variables.

## Health API

- `GET /api/v1/health/live/` returns `{"status":"ok"}` without touching the database.
- `GET /api/v1/health/` and `/api/v1/health/ready/` execute `SELECT 1`; they return the same body with HTTP 200 or a generic `{"status":"unavailable"}` with HTTP 503.
- Health responses use `Cache-Control: no-store`, JSON only, no authentication and no private connection details.
- All other API routes are absent and the DRF default permission is deny-by-default. Authentication is intentionally not configured until D03/D04.

## Settings safety

`config.settings.production` fails closed when the secret, explicit hosts or database variables are missing, blank, placeholder values or unsafe host patterns. Production requires a `DJANGO_SECRET_KEY` of at least 50 characters; local and test placeholder keys are rejected. Production settings enable secure cookies, TLS redirect, HSTS and content/frame hardening. HSTS preload, proxy trust, and CORS are not enabled without an approved deployment domain and topology.

## PR02 dependencies and tests

Use the existing project virtual environment, not a system Python installation target:

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m pip install -r requirements/local.txt
.\.venv\Scripts\python.exe -m pip check
```

`jdatetime==6.1.1` is the only new application dependency. The three foundation pins remain unchanged. Configure **all five** `DJANGO_TEST_DB_*` variables shown above to your own disposable PostgreSQL database. Test settings never fall back to `DJANGO_DB_*`. The test role must be able to create Django's separate `test_<name>` database; never supply production credentials or point at an existing valuable test database. Migration tests run forward/reverse only in that disposable runner database.

```powershell
$env:DJANGO_SETTINGS_MODULE = 'config.settings.test'
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py test apps.health apps.catalog --noinput --verbosity 2
```

Backend formatting/lint/type tools are not configured. No new tools or blanket formatting have been introduced. Existing frontend regression checks, from repository root: `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, `npm.cmd run check:build`.

## PR02 data and import

`apps.catalog` contains menu categories/items, homepage favorites, event categories/series/schedule revisions/occurrence exceptions, gallery collections/items, editorial blocks and one public-settings row. Foreign keys use `PROTECT`; unique ordering/identifiers and date/price constraints are in the migrations. Gallery child publication/inheritance and destructive retention are still owner decisions, with no public or mutation endpoints exposing them.

From repository root:

```powershell
node backend/scripts/export_legacy_content.mjs --check
node backend/scripts/check_legacy_source_parity.mjs
```

The versioned JSON fixture retains original strings, stable IDs, source ordering and SHA-256 provenance. Export is deterministic; `--check` only compares it with the current public/admin sources. The archived-source parity script also checks retained nested menu/home/events/gallery content; it is source evidence, not browser evidence.

Against an explicitly configured disposable local/test PostgreSQL database, from `backend`:

```powershell
.\.venv\Scripts\python.exe manage.py migrate --plan
.\.venv\Scripts\python.exe manage.py migrate --noinput
$pr02ImportRun = 'docs/verification/pr02/local-runs/import-' + [guid]::NewGuid().ToString('N')
.\.venv\Scripts\python.exe manage.py import_legacy_content --dry-run --report "${pr02ImportRun}-dry-run.json"
.\.venv\Scripts\python.exe manage.py import_legacy_content --report "${pr02ImportRun}-first.json"
.\.venv\Scripts\python.exe manage.py import_legacy_content --report "${pr02ImportRun}-second.json"
.\.venv\Scripts\python.exe manage.py shell -c "from django.apps import apps; print({m.__name__: m.objects.count() for m in apps.get_app_config('catalog').get_models()})"
```

Report paths are repository-relative even when run from `backend`, restricted to JSON inside `docs/verification/`. The unique run prefix above preserves historical `import-first.json`/`import-second.json` and other prior evidence; report files are written at the supplied path, so never reuse an existing evidence filename. Import refuses production settings, remote hosts and production-named databases. These guards are not proof that every loopback database is disposable: choose the target explicitly. The entire import is atomic, preserves existing rows/owner edits, rejects invalid source/conflicts and reports rollback honestly. Repeated import is create-or-keep, not a content-sync/update command.

An empty database receives **102 records**: 9 menu categories, 54 menu items, 14 favorites, 3 event categories, 4 event series, 4 schedules, 7 gallery collections, 0 gallery children, 6 editorial blocks and 1 settings row; 0 occurrence exceptions. Second run creates 0 and keeps 102.

## Prices, calendar and recurrence boundary

`price_toman` stores exact integer **full Toman amounts**. The owner's explicit follow-up approval defines the historical shorthand conversion: source `۱۹۰` / `190` becomes stored `190000` Toman. The versioned legacy-import conversion is `owner-approved-legacy-toman-x1000-v1` with multiplier `1000`; original source strings remain unchanged in the fixture. This conversion applies at the legacy-import boundary only. Model writes and the literal digit parser accept full amounts without applying that multiplier; a new model value of `190000` remains `190000`. No rial conversion, rounding or automatic rescaling of arbitrary existing data is implemented. Zero is retained numerically without inventing free/unavailable semantics.

Historical import/database evidence produced before this approval records the former unscaled values; those JSON/log files remain historical evidence, not proof of the current approved conversion. Re-running the create-or-keep importer preserves existing rows and does not correct their prices. For an explicitly selected disposable local/test database containing the unchanged earlier import, inspect the correction first and review its per-item mapping before applying it:

```powershell
$pr02PriceRun = 'docs/verification/pr02/local-runs/price-' + [guid]::NewGuid().ToString('N')
.\.venv\Scripts\python.exe manage.py convert_legacy_prices --report "${pr02PriceRun}-dry-run.json"
.\.venv\Scripts\python.exe manage.py convert_legacy_prices --apply --report "${pr02PriceRun}-applied.json"
.\.venv\Scripts\python.exe manage.py convert_legacy_prices --report "${pr02PriceRun}-repeat.json"
```

These commands run from `backend` with the explicitly configured safe local/test environment above. The command requires all source-identified items to exist, locks them in one transaction, changes only unchanged pre-approval source rows, skips already-correct full amounts and refuses conflicting owner edits without changing any prices. It is an explicit correction command, not a migration or an automatic startup operation. Use fresh evidence filenames when running it again; do not overwrite historical reports to imply they used the new conversion.

The historical 2026-12-03 pre-stabilization continuation's preview correction is recorded separately in [`price-conversion.json`](../docs/verification/pr02/owner-visible/price-conversion.json): 54 corrected and zero conflicts. Its repeat corrects zero and recognizes 54 full amounts; [`database-verification.json`](../docs/verification/pr02/owner-visible/database-verification.json) checks every stored amount, preserved 102 identities, zero deletions/non-price changes, four incomplete dates and 14 favorite relationships. That pre-stabilization 2026-12-03 run passed 78 tests (historical report: [`pr02-verification-report-fa.md`](../docs/verification/pr02/pr02-verification-report-fa.md)). Fresh 2026-12-12 stabilization logs, PostgreSQL 18.6 rehearsal output, and build/test verification artifacts are stored separately in [`docs/verification/pr02/2026-12-12/`](../docs/verification/pr02/2026-12-12/) and summarized in [`pr02-stabilization-report-fa.md`](../docs/verification/pr02/pr02-stabilization-report-fa.md).

`parse_jalali_date('۱۴۰۵-۰۹-۱۲')` produces Gregorian `date(2026, 12, 3)`; `format_jalali_date` reverses it. Dates are typed PostgreSQL dates, not arbitrary Jalali strings. `start_time`/`end_time` are optional local wall times. `jalali_datetime_as_tehran` combines a canonical date and an existing clock value with `Asia/Tehran`; absent time stays absent. No API contract is exposed yet. Future PR03 should deliberately serialize canonical ISO dates/times with explicit nulls and timezone context, and use the Jalali helpers for the owner workflow.

Four legacy events have no exact date/year or confirmed recurrence rule. Under owner decisions D03 (`preserve`) and D04 (`hidden`), all four remain stored for administrators with original labels/times, `start_on=None`, `end_on=None`, `end_time=None`, `date_confirmation_required=True`, `recurrence='unconfirmed'`, and `EventSeries.status='hidden'`. They are excluded from `EventSeries.objects.public()` and `EventSeries.is_publicly_visible` (backed by `Exists`/`~Exists` checks against active schedules so direct `save()`/`bulk_create()` writes cannot accidentally leak an unconfirmed active schedule, while retired history does not block confirmed series) and hidden from public React listings until the owner confirms their exact schedules. Production static deployments **must serve the compiled `dist/` directory only** (never the raw repository root or `cafe-menu-events-main/` archival HTML files retained for legacy source-parity checks), because `dist/cafe-menu-events-main/*.html` redirects legacy entry URLs to the D04-filtered React routes. Validated new-event workflows require start dates. Django `save()`/raw SQL do not automatically run `full_clean()`; future writers must use validation/services and must not present incomplete imports as confirmed published dates.

`enumerate_occurrences(series, starts_on, ends_on)` accepts at most a 366-day difference and at most 500 results. It evaluates dates without creating infinite future rows. `cancel_occurrence`, `edit_occurrence`, `edit_selected_and_future`, `edit_entire_series`, `stop_future_occurrences`, and `unstop_future_occurrences` provide internal transactional operations. Stop/end dates are inclusive. One-off overrides and cancellations remain traceable; single cancelled-occurrence `restore` remains intentionally unimplemented pending explicit owner policy. Whole-series edits support `recurrence_end_on` shortening/extending across active revisions, handle combined `recurrence_end_on` shortening + single-anchor `end_on` updates atomically, preserve historical date anchors, and reject ambiguous fixed `end_on` dates across distinct revision anchors or conflicting exception overrides atomically. Whether `edit_entire_series` should update retired revisions (`is_retired=True`) and whether shortening `recurrence_end_on` before `stopped_after` should preserve or clear `stopped_after` remain unchanged pending owner policy confirmation. Monthly rules are absent. Weekday-change anchor semantics remain pending owner confirmation before management integration. Menu category (`MenuCategory`) and event category (`EventCategory`) names normalize Persian/Arabic variants (`ي/ى` -> `ی`, `ك` -> `ک`, `ۀ` -> `ه`, diacritics/ZWNJ/whitespace) into `normalized_name` via `clean()`, `save()`, and `QuerySet.update()` while retaining display strings and rejecting empty/overlong normalized keys (`bulk_create`/`bulk_update` are intentionally unsupported without explicit caller normalization). `MenuItem.position` uses a PostgreSQL `DEFERRABLE INITIALLY DEFERRED` unique constraint.

## Owner testing on this Windows machine

See [`../docs/verification/pr02/owner-acceptance-fa.md`](../docs/verification/pr02/owner-acceptance-fa.md) for the historical 2026-12-03 Persian checklist, live-session access instructions and technical recovery appendix *(historical pre-D04 context; post-stabilization verification lives in `docs/verification/pr02/2026-12-12/`)*. Codex must start and verify the application for owner acceptance; the owner is not expected to start servers or configure a database. This session uses a disposable PostgreSQL **18.6** cluster at `127.0.0.1:55434` in ignored `.tmp-pr02-verification/pgdata`, with a random local credential kept only in that ignored folder. The system service on port 5432 is not used or changed. The machine-local `env.ps1` and `local-env.ps1` are convenience files, not portable production configuration and not checked into Git.

Frontend: `http://127.0.0.1:5174/index.html`. Backend health: `http://127.0.0.1:8000/api/v1/health/ready/`. These are reachable only on this development machine. The existing public UI reads static TypeScript data; imported PostgreSQL data and recurrence are tested through backend tests/database inspection until later approved integration.

The historical 2026-12-03 regression run used `node scripts/verify-pr02.mjs` from repository root, with `NODE_PATH` pointing to an existing Playwright bundle when it was not a project dependency. `scripts/verify-pr02.mjs` has been updated for D04 compliance (verifying the four unconfirmed legacy events are excluded from `#events`, `.event-panel`, global search, and reservation `<select>` while allowing confirmed future events and unchanged menu/gallery/navigation checks), and accepts a bundled Playwright installation via `NODE_PATH` without changing application dependencies.

During the historical 2026-12-03 continuation (prior to D04 hiding), real installed Edge was launched with `headless: false` and the native window title was found. Computer Use initially stopped because it could not verify whether the current browser URL was allowed; no further action used that blocked tool. The owner then explicitly confirmed that the actual Edge window was visible and they were ready to watch. Supported 2026-12-03 Playwright testing ran against that pre-D04 build: the [complete visible run](../docs/verification/pr02/owner-visible/playwright-visible-results.json) passed 18 distinct pre-D04 cases; [supplemental exact menu tests](../docs/verification/pr02/owner-visible/supplemental-menu-results.json) separately passed all three viewports. Post-stabilization 2026-12-12 verification results are recorded separately in `docs/verification/pr02/2026-12-12/`.

Initial harness failures and a Vite watcher crash during browser-profile setup remain recorded, with successful final retests. The browser was restored as an independent native process using a temporary profile outside the repository; the [session status](../docs/verification/pr02/owner-visible/session-status.json) records four actual application tabs parked in its persistent default context, with the temporary client disconnected afterward. Temporary mobile/tablet test contexts are distinct from those final persistent tabs. A timed-out optional attempt to close a browser-owned startup tab was abandoned without authentication interaction or test-result impact. [Final service checks](../docs/verification/pr02/owner-visible/service-access.json) confirmed HTTP 200 for the frontend and both health endpoints and the native browser still running. The owner can use Alt+Tab to select Edge and inspect the application without starting servers. No application dependency/lockfile was changed to run these checks. Owner access confirmation is separate from confirmation that they watched every step or accepted the result. Explicit owner inspection/approval remain pending; do not create or merge PR02 or start PR03 during that wait.
