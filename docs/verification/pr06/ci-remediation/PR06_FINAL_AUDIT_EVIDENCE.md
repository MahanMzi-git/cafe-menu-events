# PR06 â€” Final Independent Audit Evidence Package (PR #32)

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Existing PR:** https://github.com/MahanMzi-git/cafe-menu-events/pull/32
- **Branch:** `ali_06_backend_ci_and_media_ops`
- **Current `HEAD` (Unmodified):** `41b23fbd1e46db73313ad2b19e51ae586e78bafb`
- **Base (`origin/main` / `merge-base`):** `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
- **Preserved Report:** `docs/verification/pr06/ci-remediation/PR06_CI_FAILURE_REMEDIATION_REPORT.md` (unmodified)

---

## 1. Complete Untruncated Implementation Diffs (All 5 Files)

### 1.1 `git diff -- .github/workflows/backend-ci.yml`

```diff
diff --git a/.github/workflows/backend-ci.yml b/.github/workflows/backend-ci.yml
index 9a33ff3..71e095e 100644
--- a/.github/workflows/backend-ci.yml
+++ b/.github/workflows/backend-ci.yml
@@ -93,6 +93,7 @@ jobs:
         run: |
           npm ci
           node backend/scripts/check_legacy_source_parity.mjs
+          node backend/scripts/export_legacy_content.mjs --check

       - name: Build Admin Panel Mode B (same-origin /api/v1)
         env:
@@ -178,9 +179,12 @@ jobs:
           python backend/manage.py runserver 127.0.0.1:8016 --noreload > .tmp-playwright-results/django.log 2>&1 &
           DJANGO_PID=$!

-          VITE_ADMIN_API_BASE_URL=/api/v1 \
-          VITE_DEV_PROXY_TARGET=http://127.0.0.1:8016 \
-          npx --prefix admin-panel vite --configLoader runner --host 127.0.0.1 --port 5186 --strictPort > .tmp-playwright-results/admin-modeb.log 2>&1 &
+          (
+            cd admin-panel && \
+            VITE_ADMIN_API_BASE_URL=/api/v1 \
+            VITE_DEV_PROXY_TARGET=http://127.0.0.1:8016 \
+            npx vite --configLoader runner --host 127.0.0.1 --port 5186 --strictPort
+          ) > .tmp-playwright-results/admin-modeb.log 2>&1 &
           ADMIN_B_PID=$!

           VITE_API_BASE_URL=/api/v1 \
@@ -191,7 +195,10 @@ jobs:
           npx vite preview --configLoader runner --host 127.0.0.1 --port 5188 --strictPort > .tmp-playwright-results/public-modea.log 2>&1 &
           PUBLIC_A_PID=$!

-          npx --prefix admin-panel vite preview --configLoader runner --host 127.0.0.1 --port 5189 --strictPort > .tmp-playwright-results/admin-modea.log 2>&1 &
+          (
+            cd admin-panel && \
+            npx vite preview --configLoader runner --host 127.0.0.1 --port 5189 --strictPort
+          ) > .tmp-playwright-results/admin-modea.log 2>&1 &
           ADMIN_A_PID=$!

           cleanup() {
@@ -218,6 +225,16 @@ jobs:
             done
           done

+          for admin_url in \
+            "http://127.0.0.1:5186/cafe-menu-events/admin/" \
+            "http://127.0.0.1:5189/cafe-menu-events/admin/"; do
+            if ! curl -fsS "$admin_url" | grep -q "Ù…Ø¯ÛŒØ±ÛŒØª Ø®Ø§Ù†Ù‡ Ø³ÛŒÙ†Ø§Ø¯ÛŒØ§"; then
+              echo "Admin origin $admin_url did not serve admin-panel/index.html"
+              curl -fsS "$admin_url" | head -n 20 || true
+              exit 1
+            fi
+          done
+
           npm run test:e2e

       - name: Upload Playwright report and screenshots
```

### 1.2 `git diff -- backend/apps/catalog/management/commands/import_legacy_content.py`

```diff
diff --git a/backend/apps/catalog/management/commands/import_legacy_content.py b/backend/apps/catalog/management/commands/import_legacy_content.py
index f721c96..fc39761 100644
--- a/backend/apps/catalog/management/commands/import_legacy_content.py
+++ b/backend/apps/catalog/management/commands/import_legacy_content.py
@@ -1,3 +1,4 @@
+import hashlib
 import json
 import os
 import re
@@ -27,6 +28,25 @@ from apps.catalog.models import (
 BACKEND_DIR = Path(__file__).resolve().parents[4]
 REPOSITORY_ROOT = BACKEND_DIR.parent
 SNAPSHOT_PATH = Path(__file__).resolve().parents[2] / "fixtures" / "legacy_content_v1.json"
+
+
+def canonical_source_sha256(content: bytes | str) -> str:
+    """Return the cross-platform SHA-256 hex digest of a legacy source file.
+
+    Line endings are normalized from CRLF (``\\r\\n``) to LF (``\\n``) prior to
+    hashing so provenance digests remain identical across Windows CRLF and
+    Linux LF Git checkouts without weakening content-change detection.
+    """
+
+    raw = content.encode("utf-8") if isinstance(content, str) else content
+    normalized = raw.replace(b"\r\n", b"\n")
+    return hashlib.sha256(normalized).hexdigest()
+
+
+def canonical_source_file_sha256(path: Path) -> str:
+    """Read ``path`` and return its canonical LF-normalized SHA-256 hex digest."""
+
+    return canonical_source_sha256(path.read_bytes())
 LEGACY_PRICE_CONVERSION = {
     "version": "owner-approved-legacy-toman-x1000-v1",
     "source_unit": "legacy_toman_thousands",
```

### 1.3 `git diff -- backend/apps/catalog/tests/test_import.py`

```diff
diff --git a/backend/apps/catalog/tests/test_import.py b/backend/apps/catalog/tests/test_import.py
index c6e09d2..e08371a 100644
--- a/backend/apps/catalog/tests/test_import.py
+++ b/backend/apps/catalog/tests/test_import.py
@@ -46,8 +46,44 @@ class SnapshotTests(SimpleTestCase):
         self.assertEqual(importer.validate_snapshot(data), [])
         for relative_path, expected in data["source_provenance"].items():
             with self.subTest(path=relative_path):
-                source = (importer.REPOSITORY_ROOT / relative_path).read_bytes()
-                self.assertEqual(hashlib.sha256(source).hexdigest(), expected)
+                actual = importer.canonical_source_file_sha256(importer.REPOSITORY_ROOT / relative_path)
+                self.assertEqual(actual, expected)
+
+    def test_canonical_source_sha256_normalizes_crlf_and_lf_identically(self):
+        lf_bytes = b'{\n  "title": "\xd8\xb3\xdb\x8c\xd9\x86\xd8\xa7\xd8\xaf\xdb\x8c\xd8\xa7",\n  "price": 190\n}\n'
+        crlf_bytes = lf_bytes.replace(b"\n", b"\r\n")
+        self.assertEqual(
+            importer.canonical_source_sha256(lf_bytes),
+            importer.canonical_source_sha256(crlf_bytes),
+        )
+        self.assertEqual(
+            importer.canonical_source_sha256(lf_bytes.decode("utf-8")),
+            importer.canonical_source_sha256(crlf_bytes.decode("utf-8")),
+        )
+        self.assertEqual(
+            importer.canonical_source_sha256(crlf_bytes),
+            hashlib.sha256(lf_bytes).hexdigest(),
+        )
+
+    def test_canonical_source_sha256_detects_real_content_changes(self):
+        original = b'export const price = 190;\n'
+        modified = b'export const price = 195;\n'
+        self.assertNotEqual(
+            importer.canonical_source_sha256(original),
+            importer.canonical_source_sha256(modified),
+        )
+
+    def test_snapshot_source_validation_detects_genuinely_modified_source(self):
+        data = snapshot()
+        relative_path, expected = next(iter(data["source_provenance"].items()))
+        real_bytes = (importer.REPOSITORY_ROOT / relative_path).read_bytes()
+        with tempfile.TemporaryDirectory() as tmpdir:
+            tampered_path = Path(tmpdir) / "tampered.source"
+            tampered_path.write_bytes(real_bytes + b"\n// tampered\n")
+            self.assertNotEqual(
+                importer.canonical_source_file_sha256(tampered_path),
+                expected,
+            )

     def test_source_digit_parser_preserves_exact_values_without_scaling_or_rounding(self):
         for value, expected in (("Û±Û¹Û°", 190), ("Ù¡Ù©Ù ", 190), ("Û±Û¹Û°Ù¬Û°Û°Û°", 190000), ("190,000", 190000), (0, 0)):
```

### 1.4 `git diff -- backend/apps/catalog/fixtures/legacy_content_v1.json`

```diff
diff --git a/backend/apps/catalog/fixtures/legacy_content_v1.json b/backend/apps/catalog/fixtures/legacy_content_v1.json
index d53b19b..e790c88 100644
--- a/backend/apps/catalog/fixtures/legacy_content_v1.json
+++ b/backend/apps/catalog/fixtures/legacy_content_v1.json
@@ -7,10 +7,10 @@
     "multiplier": 1000
   },
   "source_provenance": {
-    "admin-panel/src/data/seed.json": "55c371cc6f5c01496189c1ab2633ba441f75f4249fd80fbca7d69e33d0b0e7cf",
-    "src/content/menu.ts": "9d827639d74123fb9c4a31a57748fce52a6c72c45789c583af30ab6bedd0042a",
-    "src/content/events.ts": "07c45b840d86fe59940ea3c078b7959c8c7b445a7fc1e9d2ee0ae5183eeb2c0e",
-    "src/content/jewelry.ts": "39771a62c69740e988e0c271de73d7a8814af58e4afa6e390a400710af7dbadb"
+    "admin-panel/src/data/seed.json": "fec6e001c7f4ccbcf35c411615a2544b62338412c557eb13ac0b928a08800849",
+    "src/content/menu.ts": "a3052580674351e1308a8c8ecc38bbc8abf17186d2cf77bc1c4afcbd34df12dd",
+    "src/content/events.ts": "2b1b301e35923ca859723470ece20c2b7afe299ebe7cf3762e0c5dd6b582904c",
+    "src/content/jewelry.ts": "ab78d640e56e5b3265c16dbe36a18b04035065f9aa31809abb5f8b504a6dc1f6"
   },
   "menu_categories": [
     {
```

### 1.5 `git diff -- backend/scripts/export_legacy_content.mjs`

```diff
diff --git a/backend/scripts/export_legacy_content.mjs b/backend/scripts/export_legacy_content.mjs
index a5ff533..2bfd0be 100644
--- a/backend/scripts/export_legacy_content.mjs
+++ b/backend/scripts/export_legacy_content.mjs
@@ -20,6 +20,16 @@ async function readSource(relativePath) {
   return await readFile(resolve(repositoryRoot, relativePath), "utf8");
 }

+/**
+ * Compute the canonical cross-platform SHA-256 hex digest for a legacy source
+ * file by normalizing CRLF (`\r\n`) line endings to LF (`\n`) prior to hashing.
+ * Must stay identical to `canonical_source_sha256()` in `import_legacy_content.py`.
+ */
+function canonicalSourceSha256(content) {
+  const normalized = content.replace(/\r\n/g, "\n");
+  return createHash("sha256").update(normalized, "utf8").digest("hex");
+}
+
 async function importTypeScript(relativePath) {
   const source = await readSource(relativePath);
   const output = ts.transpileModule(source, {
@@ -119,7 +129,7 @@ async function main() {
     },
     source_provenance: Object.fromEntries(await Promise.all(sourcePaths.map(async (path, index) => [
       path,
-      createHash("sha256").update([seedSource, menuSource, eventSource, jewelrySource][index]).digest("hex"),
+      canonicalSourceSha256([seedSource, menuSource, eventSource, jewelrySource][index]),
     ]))),
     menu_categories: seed.categories.map((category, position) => ({ ...category, position })),
     menu_items: menuItems,
@@ -134,7 +144,8 @@ async function main() {

   const serialized = `${JSON.stringify(snapshot, null, 2)}\n`;
   if (process.argv.includes("--check")) {
-    assert(await readFile(fixturePath, "utf8") === serialized, "Legacy snapshot differs from the current public/admin sources; inspect before regenerating");
+    const existing = (await readFile(fixturePath, "utf8")).replace(/\r\n/g, "\n");
+    assert(existing === serialized, "Legacy snapshot differs from the current public/admin sources; inspect before regenerating");
   } else {
     await writeFile(fixturePath, serialized, "utf8");
   }
```

---

## 2. Canonical Hashing Cross-Runtime Equivalence Proof

Direct execution of Python (`import_legacy_content.canonical_source_sha256` / `canonical_source_file_sha256`) and Node.js (`canonicalSourceSha256`) against identical synthetic inputs and all four live source files:

```text
PY_LF_EQ_CRLF: True 911169ddaaf146aff539f58c26c489af3b892dff0fe283c1c264c65ae5aa59a2
JS_LF_EQ_CRLF: true 911169ddaaf146aff539f58c26c489af3b892dff0fe283c1c264c65ae5aa59a2

PY_DIFF_CONTENT: True
JS_DIFF_CONTENT: true

PY_FILE admin-panel/src/data/seed.json fec6e001c7f4ccbcf35c411615a2544b62338412c557eb13ac0b928a08800849 MATCH=True
JS_FILE admin-panel/src/data/seed.json fec6e001c7f4ccbcf35c411615a2544b62338412c557eb13ac0b928a08800849 MATCH=true

PY_FILE src/content/menu.ts a3052580674351e1308a8c8ecc38bbc8abf17186d2cf77bc1c4afcbd34df12dd MATCH=True
JS_FILE src/content/menu.ts a3052580674351e1308a8c8ecc38bbc8abf17186d2cf77bc1c4afcbd34df12dd MATCH=true

PY_FILE src/content/events.ts 2b1b301e35923ca859723470ece20c2b7afe299ebe7cf3762e0c5dd6b582904c MATCH=True
JS_FILE src/content/events.ts 2b1b301e35923ca859723470ece20c2b7afe299ebe7cf3762e0c5dd6b582904c MATCH=true

PY_FILE src/content/jewelry.ts ab78d640e56e5b3265c16dbe36a18b04035065f9aa31809abb5f8b504a6dc1f6 MATCH=True
JS_FILE src/content/jewelry.ts ab78d640e56e5b3265c16dbe36a18b04035065f9aa31809abb5f8b504a6dc1f6 MATCH=true
```

---

## 3. Vite Workflow Correctness Verification (`.github/workflows/backend-ci.yml`)

- **Admin Mode B dev server (`5186`):** Runs inside `(cd admin-panel && VITE_ADMIN_API_BASE_URL=/api/v1 VITE_DEV_PROXY_TARGET=http://127.0.0.1:8016 npx vite --configLoader runner --host 127.0.0.1 --port 5186 --strictPort)` â€” working directory is explicitly `admin-panel/`, preserving `base: '/cafe-menu-events/admin/'` and `/api` + `/media` proxy to `127.0.0.1:8016`.
- **Public Mode B dev server (`5187`):** Unchanged (`VITE_API_BASE_URL=/api/v1 VITE_DEV_PROXY_TARGET=http://127.0.0.1:8016 npx vite --configLoader runner --host 127.0.0.1 --port 5187 --strictPort` in repo root).
- **Public Mode A build & preview (`5188`):** Unchanged (`npm run build` + `npx vite preview --configLoader runner --host 127.0.0.1 --port 5188 --strictPort` in repo root).
- **Admin Mode A build & preview (`5189`):** Built via `npm run build --prefix admin-panel` into `admin-panel/dist/` and served inside `(cd admin-panel && npx vite preview --configLoader runner --host 127.0.0.1 --port 5189 --strictPort)` â€” working directory is explicitly `admin-panel/`.
- **HTML assertion:** Verifies `curl -fsS "$admin_url" | grep -q "Ù…Ø¯ÛŒØ±ÛŒØª Ø®Ø§Ù†Ù‡ Ø³ÛŒÙ†Ø§Ø¯ÛŒØ§"` for both `5186` and `5189`, failing fast if either Admin origin serves public `index.html` (`Ø®Ø§Ù†Ù‡ Ø³ÛŒÙ†Ø§Ø¯ÛŒØ§`).

---

## 4. Test Evidence Excerpts (Zero Skipped or Weakened Tests)

### 4.1 Python `3.14.7` Full Django Suite (`docs/verification/pr06/ci-remediation/django-pg18-py314-tests.log`)
```text
Found 167 test(s).
test_actual_snapshot_validates_and_source_digests_match ... ok
test_canonical_source_sha256_detects_real_content_changes ... ok
test_canonical_source_sha256_normalizes_crlf_and_lf_identically ... ok
test_snapshot_source_validation_detects_genuinely_modified_source ... ok
Ran 167 tests in 96.367s
OK
```
- `manage.py check`: `System check identified no issues (0 silenced).` (exit `0`)
- `manage.py makemigrations --check --dry-run`: `No changes detected` (exit `0`)
- `manage.py check --deploy --fail-level ERROR`: exit `0` (only expected `security.W021`)

### 4.2 Python `3.12.4` Full Django Suite (`docs/verification/pr06/ci-remediation/django-pg18-py312-tests.log`)
```text
Found 167 test(s).
test_actual_snapshot_validates_and_source_digests_match ... ok
test_canonical_source_sha256_detects_real_content_changes ... ok
test_canonical_source_sha256_normalizes_crlf_and_lf_identically ... ok
test_snapshot_source_validation_detects_genuinely_modified_source ... ok
Ran 167 tests in 166.979s
OK
```
- `manage.py check`: `System check identified no issues (0 silenced).` (exit `0`)
- `manage.py makemigrations --check --dry-run`: `No changes detected` (exit `0`)
- `manage.py check --deploy --fail-level ERROR`: exit `0` (only expected `security.W021`)

### 4.3 Live Playwright E2E (`docs/verification/pr06/ci-remediation/playwright-live-e2e.log`)
```text
Running 7 tests using 1 worker

  ok 1 e2e\pr06-live-e2e.spec.ts:61:3 ... 0. Pre-flight: live Django + PostgreSQL 18 backend is ready behind same-origin proxy (113ms)
  ok 2 e2e\pr06-live-e2e.spec.ts:72:3 ... 1. Admin authentication, invalid credential rejection, access restrictions, and logout (1.9s)
  ok 3 e2e\pr06-live-e2e.spec.ts:112:3 ... 2. Live Mode B media upload (JPEG/PNG/WebP), reload persistence, and live Public Mode B rendering (6.5s)
  ok 4 e2e\pr06-live-e2e.spec.ts:216:3 ... 3. Rejects invalid file types (.svg client-side & spoofed .jpg server-side 400) and oversized uploads (client & server 413) (2.2s)
  ok 5 e2e\pr06-live-e2e.spec.ts:300:3 ... 4. Upload error handling preserves unsaved edits and recovers cleanly on retry (1.8s)
  ok 6 e2e\pr06-live-e2e.spec.ts:352:3 ... 5. Admin regressions (Mode B mobile 375px + filters + language toggle & Mode A offline zero-API) (1.6s)
  ok 7 e2e\pr06-live-e2e.spec.ts:390:3 ... 6. Public website visual & functional regressions (Mode A & Mode B, Desktop 1440px & Mobile 375px) (2.0s)

  7 passed (17.1s)
```
Exit code: `0`.

### 4.4 Frontend, Parity & Builds
- `node backend/scripts/check_legacy_source_parity.mjs`: `"status": "PASS"`, `"mismatches": []`, exit `0`
- `node backend/scripts/export_legacy_content.mjs --check`: `"mode": "verified_without_writing"`, exit `0`
- `npx tsc --noEmit`: exit `0`
- `npm test` (Vitest): `Test Files 11 passed (11)`, `Tests 59 passed (59)` in `6.12s`, exit `0`
- Public Mode B build (`VITE_API_BASE_URL=/api/v1`): `âœ“ built in 2.01s`, exit `0`
- Public Mode A build: `âœ“ built in 2.22s`, exit `0`
- Admin Mode B build (`VITE_ADMIN_API_BASE_URL=/api/v1`): `âœ“ built in 1.35s`, exit `0`
- Admin Mode A build: `âœ“ built in 1.25s`, exit `0`

---

## 5. Git Scope & Preservation Audit

```text
$ git status --short --branch
## ali_06_backend_ci_and_media_ops...origin/ali_06_backend_ci_and_media_ops
 M .github/workflows/backend-ci.yml
 M backend/apps/catalog/fixtures/legacy_content_v1.json
 M backend/apps/catalog/management/commands/import_legacy_content.py
 M backend/apps/catalog/tests/test_import.py
 M backend/scripts/export_legacy_content.mjs
?? docs/verification/pr06/ci-remediation/

$ git diff --name-status
M	.github/workflows/backend-ci.yml
M	backend/apps/catalog/fixtures/legacy_content_v1.json
M	backend/apps/catalog/management/commands/import_legacy_content.py
M	backend/apps/catalog/tests/test_import.py
M	backend/scripts/export_legacy_content.mjs

$ git diff --stat
 .github/workflows/backend-ci.yml                   | 25 +++++++++++---
 .../apps/catalog/fixtures/legacy_content_v1.json   |  8 ++---
 .../management/commands/import_legacy_content.py   | 20 +++++++++++
 backend/apps/catalog/tests/test_import.py          | 40 ++++++++++++++++++++--
 backend/scripts/export_legacy_content.mjs          | 15 ++++++--
 5 files changed, 96 insertions(+), 12 deletions(-)

$ git diff --check
(empty â€” exit code 0)

$ git diff --cached --name-status
(empty â€” 0 staged files)

$ git rev-parse HEAD
41b23fbd1e46db73313ad2b19e51ae586e78bafb

$ git rev-parse origin/main
dc65733f9daf40d81a158e0f63041c4a71bfb2ea

$ git merge-base HEAD origin/main
dc65733f9daf40d81a158e0f63041c4a71bfb2ea
```

- **Modified tracked files:** Exactly `5` (`+96 / -12`).
- **New remediation evidence files:** `13` prior to this evidence package + `1` (`PR06_FINAL_AUDIT_EVIDENCE.md`) = `14` total under `docs/verification/pr06/ci-remediation/`.
- **Staged files:** `0`.
- **Untouched:** `main`, `plans/`, all protected paths (`src/`, `public/`, `admin-panel/`, `models.py`, `migrations/`, `serializers.py`, `views.py`, `.github/workflows/pages.yml`), all PR01â€“PR05 and prior PR06 reports/logs/screenshots, and commit `41b23fbd1e46db73313ad2b19e51ae586e78bafb`.
