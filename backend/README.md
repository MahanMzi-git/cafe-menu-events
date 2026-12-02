# Sinadia backend foundation

This is PR 01 (`ali_01_backend_foundation`). It establishes a minimal Django/DRF process, environment-separated settings, PostgreSQL connection configuration, and public liveness/readiness checks.

It intentionally contains **no domain models, migrations, authentication, sessions, Django admin, management API, media storage, CORS policy, Redis, Celery, or import command**. Review [`../docs/backend-owner-decisions.md`](../docs/backend-owner-decisions.md) before later phases.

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
