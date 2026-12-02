# Sinadia backend owner decision register

**Register created for:** `ali_01_backend_foundation`
**Date:** 2026-12-02 (Asia/Tehran)
**Status vocabulary:** `PENDING`, `APPROVED`, `REJECTED`, `DEFERRED`, `BLOCKING`.

This register separates decisions that affect the foundation from decisions that must be answered before domain models, public integration, authentication, media, or release work. Nothing marked pending has been treated as approved. PR 01 intentionally implements only configuration, dependency pinning, a minimal health API, and tests; it does not create identity, domain models, migrations, or management routes.

| ID | Status | Current evidence | Recommended option for owner review | Alternatives / consequence | Blocks |
|---|---|---|---|---|---|
| D01 | PENDING / BLOCKING for PR 02 | Source prices are Persian strings such as `۱۹۰`; public UI appends تومان without a canonical scale. | Approve exact integer/numeric amount, currency, display unit, rounding, and legacy-string preservation. | Keep source text only (no numeric sorting) or define a conversion ledger. Guessing corrupts prices. | PR 02 import/models; price filters and public API. |
| D02 | PENDING / BLOCKING for PR 02 | Four events have yearless labels, empty exact dates, Persian display times and no confirmed timezone/recurrence. | Approve occurrence semantics, year, start/end, timezone, calendar input/display, and recurring-program policy. | Keep programs explicitly undated until confirmed. Invented dates would mislead the public site. | PR 02 event schema/import; PR 03 schedule behavior. |
| D03 | PENDING / BLOCKING for PR 04 and deployment | Current Pages deployment is static; API hosting, proxy/domain, TLS and backup operator are unspecified. | Choose same-origin proxy/domain where practical, or document cross-origin cookie/CORS/CSRF policy and operator responsibilities. | Separate origins require explicit trusted origins and credential policy; no auth is implemented in PR 01. | PR 04 session topology and release. |
| D04 | PENDING / BLOCKING for identity/auth | Current admin has no identity or roles; the initial user model must be chosen before an identity migration. | Approve staff login identifier, roles, permissions, recovery, expiry and publication privilege. | Minimal staff-only model versus richer groups; no customer registration is proposed. | PR 02 identity migration if included; PR 04 auth; publication mutations. |
| D05 | DEFERRED / PENDING owner confirmation | Public reservation prepares a text summary, copies it and links to phone; zero network requests or inbox exist. | Keep contact-based coordination for the initial backend; revisit only with explicit product approval. | Real intake requires capacity, slots, confirmation, cancellation, consent, retention and abuse rules. | Optional PR 08 only; not PR 01–07. |
| D06 | PENDING / BLOCKING for gallery API/public read | Admin supports gallery children but seed has zero; public site currently shows seven editorial collections and no child items. | Decide whether children are public now, taxonomy, parent/child publication inheritance and audience rules. | Keep children management-only until a public presentation is approved; no products/commerce inferred. | PR 02/03/05 gallery contract. |
| D07 | PENDING / BLOCKING for destructive management operations | Audit recommends reference protection; no archive/history/delete policy is implemented. | Approve archive versus hard delete, published-record retention and change-history retention. | Hard delete is simpler but risks broken links; archive/history adds storage and policy. | PR 02 schema constraints; PR 05 delete endpoints; release. |
| D08 | PENDING / BLOCKING for media/release | Public assets include credit/provenance notes; one required credit is not discoverable and six images retain license-review notes. | Approve each asset for publication and the discoverable credit/provenance surface. | Keep unapproved/internal metadata outside deployment; do not infer legal approval. | PR 06 and release. |
| D09 | DEFERRED / PENDING owner confirmation | One business/store is evidenced; no branch/location workflow exists. | Defer branches and multi-tenancy; keep settings single-business in the first release. | Add Branch only when location-scoped hours/menu/content are real requirements. | Later scope; does not block PR 01–07 foundation. |
| D10 | PENDING / BLOCKING for PR 05/release | Ordering, conflict behavior, media retention and recovery targets are not operationally approved. | Approve conflict response, RPO/RTO, media retention/provider, backup ownership and release acceptance. | `409`/`412` conflict policy and restore rehearsal can be chosen during management/release phases. | PR 05 concurrency; PR 07 backups/release. |

## Foundation decisions made for this PR

These are engineering-scope decisions, not business approvals:

- Python 3.14.7 is the local execution target; the checkout also has Python 3.12.4. The selected Django/DRF versions support the planned Python range, but CI must pin and verify the exact patch version.
- Django 5.2.20, Django REST Framework 3.18.3, and psycopg 3.3.9 are pinned in `backend/requirements/base.txt`. Django 5.2 is the LTS line; DRF 3.18.3 avoids the known 3.18.0/3.18.1 advisory window; psycopg 3.3.9 is the current stable release observed during this task.
- PostgreSQL is configured through environment variables. Existing Windows PostgreSQL service state was inspected only; PR 01 does not connect to or modify it. An isolated temporary cluster is required for verification.
- No `django.contrib.auth`, sessions, admin, custom user, domain app, migrations, Redis, Celery, CORS policy, media storage, or management endpoint is included. D04/D03 remain open.
- Liveness does not query the database. Readiness executes `SELECT 1` and returns only a generic available/unavailable status.
- The only mounted public routes are the explicit health API. An unannotated DRF view is tested to use `IsAuthenticated` by default, so future management routes remain denied unless they add explicit approved permissions. This is a foundation safety boundary, not an approval of future roles.

## Findings carried forward

The readiness audit findings B01–B13 and S01–S07 remain open unless a later phase explicitly fixes them. PR 01 addresses configuration fail-closed behavior, dependency pinning, setup documentation, and health checks; it does not claim to fix frontend defects, dependency advisories, upload security, authentication, or publication provenance.

## Owner action

The owner should review D01–D10 before the phase that each row blocks. No answer is required to begin or review PR 01. Approving this PR does not approve any domain model, identity model, API resource, production host, or release.
