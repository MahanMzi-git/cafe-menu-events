# گزارش پیاده‌سازی و راستی‌آزمایی PR03 — Public API & Frontend Integration

**تاریخ:** ۱۴۰۵/۰۹/۲۲ (`2026-12-13`, Asia/Tehran)
**مخزن:** `MahanMzi-git/cafe-menu-events`
**Worktree:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr03`
**شاخه:** `ali_03_public_api_and_frontend_integration`
**کامیت پایه (`origin/main`):** `fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d`

---

## ۱. خلاصهٔ پیاده‌سازی

در PR03 چهار endpoint خواندنی عمومی (`GET`/`HEAD`/`OPTIONS` با `AllowAny` صریح و حفظ `IsAuthenticated` پیش‌فرض DRF) به `apps.catalog` افزوده شد و فرانت‌اند عمومی با حفظ کامل طراحی موجود و دو حالت کاری صریح (**Mode A: Static / GitHub Pages** و **Mode B: Live Public API**) به آن‌ها متصل شد. هیچ مایگریشن جدیدی ایجاد نشد و هیچ تغییری در `src/styles*`, `admin-panel/`, `public/assets/` یا شواهد PR01/PR02 داده نشد.

---

## ۲. قراردادهای API عمومی

تمام مسیرها زیر `/api/v1/public/` مانت شده‌اند و روش‌های `POST`, `PUT`, `PATCH`, `DELETE` با کد `405 Method Not Allowed` رد می‌شوند:

1. **`GET /api/v1/public/menu/`**
   - خروجی: `{ currency: "toman", categories: [{ id, name, position }], items: [{ id, name, category, description, price_toman, image, is_available, position }], favorites: { coffee: [], cold: [], tea: [] } }`
   - قوانین: فقط `MenuItem`های `is_available=True`؛ قیمت ذخیره و ارسال‌شده در API عدد صحیح کامل تومان (`190000`) است؛ تنها ۳ کوئری به دیتابیس (بدون N+1).
2. **`GET /api/v1/public/events/`**
   - پارامترهای اختیاری: `from=YYYY-MM-DD` (پیش‌فرض امروز به وقت `Asia/Tehran`)، `days` (`1..366`، پیش‌فرض `90`)، `category`.
   - خروجی: `{ timezone: "Asia/Tehran", window: { starts_on, ends_on, days }, categories: [{ id, name, position }], events: [{ id, series_id, category, title, description, date_label, time, occurrence_on, jalali_date, start_time, end_on, end_time, image, alt }] }`
   - قوانین: استفاده از `EventSeries.objects.public()` و `enumerate_occurrences` موجود؛ حذف قطعی رویدادهای `hidden`, `draft`, `unconfirmed` (چهار رویداد قدیمی `program-*`) و رخدادهای `cancelled=True`.
3. **`GET /api/v1/public/gallery/`**
   - خروجی: `{ collections: [{ id, category, audience, name, title, description, image, alt, width, height, position, sort_order }] }`
   - قوانین: فقط `GalleryCollection`های `status="published"`؛ بدون هیچ افشایی از `GalleryItem` (طبق `D06`). تنها ۱ کوئری.
4. **`GET /api/v1/public/site/`**
   - خروجی: `{ settings: { name, phone, phone_href, address, hours, instagram, instagram_url } | null, editorial_blocks: { [block_key]: { title, text } } }`
   - قوانین: تنها ۲ کوئری؛ در دیتابیس خالی `settings: null` و `editorial_blocks: {}` با HTTP `200`.

---

## ۳. معماری اتصال فرانت‌اند و متغیرهای محیطی

- **متغیر محیطی:** `VITE_API_BASE_URL`
  - **Mode A (تنظیم‌نشده / خالی — پیش‌فرض GitHub Pages):** هیچ درخواست شبکه‌ای به `/api/` ارسال نمی‌شود و سایت عیناً از محتوای ایستای `src/content/*` و `BASE_URL` استفاده می‌کند.
  - **Mode B (تنظیم‌شده — مثلاً `/api/v1` برای same-origin یا `https://api.example.com/api/v1`):** کانتکست متمرکز `CatalogProvider` (`src/lib/catalog.tsx`) و کلاینت `src/lib/api.ts` داده‌ها را صرفاً از API می‌گیرند؛ در صورت خطا پیام صریح و دکمهٔ `تلاش مجدد` (`ApiStateNotice`) نمایش داده می‌شود و هرگز به‌صورت خاموش به دادهٔ استاتیک بازگشت نمی‌کند.
- **پراکسی توسعه:** در `vite.config.ts` فقط برای `vite dev` پراکسی `/api -> http://127.0.0.1:8000` افزوده شده است.
- **تفکیک قیمت ذخیره‌شده و نمایشی (`D01`):** تابع `formatMenuCardPrice` در `src/lib/price.ts` مقدار صحیح `190000` دریافتی از API را فقط در لایهٔ نمایش کارت منو به `۱۹۰` تبدیل می‌کند تا ظاهر `۱۹۰ تومان` بدون تغییر باقی بماند.
- **مدیریت URL تصاویر (`src/lib/assets.ts`):** مسیرهای `/assets/...` با `BASE_URL`، نشانی‌های مطلق `http(s)://...` بدون تغییر، و مسیرهای آیندهٔ `/media/...` روی دامنهٔ API یا ریشه بدون شکستن `BASE_URL` پیجز حل می‌شوند.

---

## ۴. خلاصهٔ نتایج راستی‌آزمایی

- **بک‌اند (PostgreSQL 18.6 ایزوله):**
  - `manage.py check`: `System check identified no issues (0 silenced).` (`docs/verification/pr03/backend-check.log`)
  - `manage.py makemigrations --check --dry-run`: `No changes detected` (`docs/verification/pr03/makemigrations-check.log`)
  - `manage.py test apps.health apps.catalog --noinput --verbosity 2`: **`93/93` PASS** در `11.985s` (`docs/verification/pr03/backend-tests-postgresql.log`)
- **فرانت‌اند:**
  - `npm run typecheck`: **PASS** (`docs/verification/pr03/frontend-typecheck.log`)
  - `npm test` (Vitest): **`10` فایل، `38/38` PASS** (`docs/verification/pr03/frontend-vitest.log`)
  - `npm run build` + `check:build -- dist /`: **PASS** (`75` دارایی رسانه، `109` ارجاع؛ `frontend-build.log`, `frontend-build-check-root.log`)
  - `npm run build:pages` + `check:build -- dist /cafe-menu-events/`: **PASS** (`frontend-build-pages.log`, `frontend-build-check-pages.log`)
  - `admin-panel` build: **PASS** بدون تغییر در هیچ فایل ردیابی‌شدهٔ `admin-panel/` (`admin-panel-build.log`)
  - `check_legacy_source_parity.mjs`: **PASS** (`mismatches: []`; `legacy-source-parity.json`)
- **Playwright (Edge 159، دسکتاپ `1440x900`، تبلت `768x1024`، موبایل `375x812`):**
  - **Mode B (متصل به Django + PostgreSQL 18.6 زنده):** `12/12` PASS (`apiCalls: 4` با کد `200` در هر صفحه، `overflow: false`, `brokenImages: 0`, صفر خطای کنسول و شبکه؛ `playwright/playwright-api-results.json` و ۱۲ اسکرین‌شات در `docs/verification/pr03/playwright/`).
  - **Mode A (حالت ایستای GitHub Pages):** `12/12` PASS (`apiCalls: 0` در تمام صفحات، `overflow: false`, `brokenImages: 0`؛ `playwright/playwright-static-results.json`).
  - **باگ خط پایه `ShopPage Escape`:** روی دسکتاپ و تبلت بدون تغییر بازتولید شد (`shopEscapeClosed=false`) و روی موبایل همچنان سالم (`true`) است؛ طبق محدودهٔ PR03 دست‌کاری نشد.

---

## ۵. محدودیت‌های شناخته‌شده

- `node backend/scripts/export_legacy_content.mjs --check` در چک‌اوت ویندوز به دلیل CRLF شدن فایل `legacy_content_v1.json` هنگام `git worktree add` تفاوت پایان‌خط گزارش می‌دهد، در حالی که تست پایتونی `test_actual_snapshot_validates_and_source_digests_match` روی تمام ۱۰۰٪ رکوردها و هش‌ها پاس شده و هیچ فایل فیکسچری در PR03 تغییر داده نشده است.
- نمایش `GalleryItem` (`D06`), احراز هویت/مدیریت (`PR04/PR05`), ثبت دیتابیسی رزرو (`D05`) و تاریخ قطعی ۴ رویداد قدیمی (`D03/D04`) طبق تصمیم مالک بیرون از PR03 باقی مانده‌اند.
