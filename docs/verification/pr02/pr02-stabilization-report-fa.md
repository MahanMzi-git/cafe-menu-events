# گزارش پایدارسازی و رفع نقص‌های PR02 — گالری و کافهٔ سینادیا

**تاریخ:** ۱۴۰۵/۰۹/۲۱ (`2026-12-12`, Asia/Tehran)
**مخزن:** `MahanMzi-git/cafe-menu-events`
**مسیر Worktree:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr02`
**شاخهٔ هدف:** `ali_02_data_models_and_import`
**کامیت آغازین و پایانی HEAD:** `0e9f99a2c1004d56e0b7630ab37635c1b14f8458` (`0e9f99a` — ادغام PR #27؛ بدون هیچ کامیت جدید)

---

## ۱. خلاصهٔ مدیریتی

در این مرحله، اصلاحات و الزامات ابلاغ‌شدهٔ مالک روی Worktree فعال `cafe-menu-events-pr02` پیاده‌سازی و روی PostgreSQL 18.6 واقعی، مایگریشن‌های Django و مجموعه تست‌های فرانت‌اند/بک‌اند راستی‌آزمایی شد:

1. **رفع باگ چندنسخه‌ای `edit_entire_series` در `recurrence.py`:** جلوگیری از سرایت اشتباه `end_on` ثابت بین بازنگری‌های دارای `start_on` متفاوت (باگ ۱۵روزه و `ValidationError` گزارش‌شده در فاز ۰)، افزودن پشتیبانی کامل و تراکنشی کوتاه/بلند کردن سری (`recurrence_end_on`) با بازنشسته‌سازی امن بازنگری‌های آیندهٔ خارج از بازه و بازگشت کامل تراکنش در خطاها.
2. **اصلاح قید ترتیب منو (`MenuItem.position`):** تبدیل `menu_item_position_uniq` به `DEFERRABLE INITIALLY DEFERRED` در مدل و مایگریشن `0003_*`؛ جابه‌جایی درون‌دسته‌ای ترتیب در PostgreSQL بدون خطای موقت یکتایی انجام می‌شود و نقض یکتایی در پایان تراکنش (`COMMIT`) همچنان رد می‌گردد.
3. **نرمال‌سازی فارسی/عربی نام دسته‌بندی‌ها (`MenuCategory` و `EventCategory`):** افزودن کلاس انتزاعی `NormalizedNamedCategory` و ستون یکتای `normalized_name` (پشتیبانی از `ي/ى -> ی`، `ك -> ک`، نیم‌فاصله و اعراب، با حفظ متن نمایشی اصلی `name` و بدون تغییر واژگان معنادار).
4. **پیاده‌سازی بخش روشن `unstop` و مستندسازی تصمیم باز `restore`:** افزودن `EventSeries.is_stopped` و `unstop_future_occurrences` به‌صورت اتمیک و تکرارپذیر (`idempotent`) با اتکا به `stopped_after` موجود در مدل؛ در مقابل، بازگردانی یک جلسهٔ لغوشده (`restore_occurrence`) به‌دلیل ابهام سیاستی ثبت‌شده در `docs/backend-owner-decisions.md` عمداً پیاده‌سازی نشد و در انتظار تصمیم مالک ماند.
5. **حفظ داده‌های چهار رویداد قدیمی (`D03: preserve`) و پنهان‌سازی عمومی آن‌ها (`D04: hidden`):** افزودن حالت `EventSeries.Status.HIDDEN`، تفکیک `EventSeries.objects.public()` (مجهز به زیرپرس‌وجوی `Exists`/`~Exists` برای دفاع در عمق در برابر نوشتن مستقیم `save()`/`bulk_create()`) از `EventSeries.objects.administrative()`، افزودن `EventSchedule.Recurrence.UNCONFIRMED` و قید `CHECK` دیتابیس برای تمایز قطعی بین برنامهٔ تأییدنشده و رویداد تک‌جلسه‌ای واقعی، واردسازی چهار رویداد `program-*` در وضعیت `hidden` + `unconfirmed` بدون اختراع سال/تاریخ و پنهان‌سازی آن‌ها در رابط عمومی سایت (`src/`) بدون تغییر طراحی ظاهری.
6. **بازگردانی سند تخریب‌شدهٔ `docs/backend-admin-audit.md` و رفع یافته‌های ممیزی مستقل پیش‌از‌کامیت (`H-01`..`H-04`, `M-01`..`M-03`, `L-01`..`L-02`):** بازیابی نسخهٔ اصیل ۶۳۸خطی مورخ `2026-11-28` با حفظ دقیق SHA-256 از طریق `.gitattributes` یک‌خطی، ترمیم جدول شکستهٔ `docs/backend-owner-decisions.md`، رفع ترتیب `recurrence_end_on + end_on` هم‌زمان در `edit_entire_series`، تکمیل اعتبارسنجی `normalization.py`/`NormalizedNamedCategory` (`ۀ`، رشتهٔ تماماً نشانه‌ای، سرریز `max_length`)، همگام‌سازی `scripts/verify-pr02.mjs` با D04 و ذخیرهٔ خام تمام شواهد جدید در `docs/verification/pr02/2026-12-12/`.

---

## ۲. مسیر دقیق Worktree

- مسیر دقیق بررسی و تغییر: `C:\Users\FrsCo\Documents\ChatGPT\sinadia\cafe-menu-events-pr02`
- بررسی `git worktree list`:
  - `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-readiness-2026-12-02` (`10e951b [ali_01_backend_foundation]`) — بدون دست‌کاری باقی ماند.
  - `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr02` (`0e9f99a [ali_02_data_models_and_import]`) — Worktree هدف.
- هیچ تغییری روی `main` یا Worktree دیگر انجام نشد.

---

## ۳. نام شاخه و وضعیت HEAD آغازین/پایانی

- **شاخهٔ جاری:** `ali_02_data_models_and_import`
- **HEAD پیش از شروع کار:** `0e9f99a2c1004d56e0b7630ab37635c1b14f8458` (`0e9f99a`)
- **HEAD پس از پایان کار:** `0e9f99a2c1004d56e0b7630ab37635c1b14f8458` (`0e9f99a`) — هیچ کامیتی ایجاد نشد.
- کل کارهای پیشین PR02 (مدل‌های `catalog`، مبدل `TomanAmountField`، تقویم جلالی، اسکریپت‌های خروجی/هم‌ترازی و شواهد تأیید پیشین) کاملاً حفظ شدند.

---

## ۴. تصمیمات پیاده‌سازی‌شدهٔ مالک

| شناسه | تصمیم مالک | وضعیت پیاده‌سازی |
|---|---|---|
| **D01** | واحد تومان کامل (`۱۹۰` → `190000`) فقط در لبهٔ ایمپورت برای داده‌های تأییدشده، بدون گرد کردن/ریال و تکرارپذیر (`idempotent`) | حفظ و روی پایگاه داده PostgreSQL 18.6 تأیید شد (`190000` در اجرای اول و بدون ضرب مجدد در اجرای دوم). |
| **D02** | تقویم جلالی + منطقه زمانی `Asia/Tehran`؛ `start_on` الزامی برای رویداد زمان‌بندی‌شده، `start_time`/`end_on`/`end_time` اختیاری، تکرار هفتگی (با یا بدون پایان)، توقف آینده، ویرایش تک‌جلسه/این‌وآتی/کل‌سری، بدون تکرار ماهانه یا تولید نامحدود | تمام بخش‌ها حفظ و باگ `edit_entire_series` به همراه `unstop_future_occurrences` اصلاح/تکمیل شد. تکرار ماهانه همچنان افزوده نشد. |
| **D03** | حفظ داده‌های چهار رویداد قدیمی (`preserve`): نگهداری شناسه، عنوان، شرح، دسته، تصویر، متن جایگزین، برچسب تاریخ قدیمی و ساعت شروع بدون اختراع سال، تاریخ پایان، ساعت پایان یا تکرار هفتگی؛ تمایز واضح از رویداد تک‌جلسه‌ای تأییدشده | در `EventSeries`/`EventSchedule` (`recurrence="unconfirmed"`, `date_confirmation_required=True`, `start_on=None`)، فیکسچر و ایمپورتر تضمین شد. |
| **D04** | پنهان‌سازی عمومی چهار رویداد قدیمی (`hidden`) تا زمان اعلام تاریخ قطعی توسط مالک، همراه با دسترسی کامل در سمت مدیریت | در بک‌اند (`Status.HIDDEN`, `EventSeries.objects.public()` در برابر `administrative()`, قید `clean()`) و فرانت‌اند عمومی (`publicEvents` و `resolvePublicEvent`) با حفظ کامل طراحی پیاده‌سازی شد. |

---

## ۵. فایل‌های تغییریافته و افزوده‌شده و دلیل هر تغییر

### فایل‌های ردیابی‌شدهٔ اصلاح‌شده (Tracked)
- `docs/backend-admin-audit.md`: بازگردانی متن اصیل ۶۳۸خطی ممیزی `2026-11-28` (`d69681e`) به جای متن پرامپت فرانت‌اند.
- `docs/backend-owner-decisions.md`: افزودن دفتر ثبت تصمیمات و اصلاحات پایدارسازی مورخ `2026-12-12`.
- `backend/README.md`: به‌روزرسانی مستندات وضعیت D03/D04، `unstop_future_occurrences`، `Deferrable.DEFERRED` و نرمال‌سازی نام دسته‌بندی‌ها.
- `src/content/events.ts`: حفظ کامل ۴ رکورد تاریخی در `events` و افزودن `legacyUnconfirmedEventIds`، `publicEvents` و `resolvePublicEvent`.
- `src/pages/HomePage.tsx`: مصرف `publicEvents` در بخش `#events` و `<SiteHeader>` و `<Reservation>`، همراه با پیام وضعیت خالی هماهنگ با طراحی بخش در زمان نبود رویداد عمومی تأییدشده.
- `src/pages/EventsPage.tsx`: مصرف `publicEvents` و `<SiteHeader>` با حفظ کامل هیرو موج‌دار و ۴ تب دسته‌بندی و پیام وضعیت خالی در پنل بدون رویداد.
- `src/components/Reservation.tsx`: حذف رویدادهای پنهان تاریخی از لیست انتخاب `<select name="event">` و مسدودسازی انتخاب پیش‌فرض از طریق `?event=...` (گزینهٔ «فقط رزرو میز» و سایر رویدادهای عمومی واجد شرایط بدون تغییر کار می‌کنند).
- `src/components/SiteChrome.tsx`: محدود کردن نتایج جست‌وجوی سراسری هدر به رویدادهای عمومی مجاز (`publicEvents`) و منو.
- `tests/content.test.ts`، `tests/events.test.tsx`، `tests/reservation.test.tsx`: به‌روزرسانی و افزودن تست‌های انطباق D03/D04 (حفظ رکوردهای قدیمی، پنهان‌سازی در تمام نقاط عمومی، و نمایش عادی رویدادهای تاییدشدهٔ دیگر).

### فایل‌های افزوده‌شده / اصلاح‌شدهٔ داخل دامنهٔ PR02
- `.gitattributes` *(جدید)*: تنظیم تک‌فایلی `docs/backend-admin-audit.md text eol=lf -whitespace` برای حفظ بایت‌به‌بایت SHA-256 سند تاریخی و سبز شدن `git diff --check` روی کل مخزن بدون سرکوب گستردهٔ فاصله‌ها.
- `backend/apps/catalog/normalization.py` *(جدید)*: تابع مشترک `normalize_category_name` برای حروف فارسی/عربی (`ي/ى/ی`، `ك/ک`، `ۀ/ه`)، نیم‌فاصله، اعراب و فاصله‌های اضافی.
- `backend/apps/catalog/models.py`: افزودن `NormalizedNamedCategory` (همراه با `_validate_normalized_category_name` برای رد رشته‌های خالی‌شده پس از نرمال‌سازی و سرریز بیش از ۲۰۰ نویسه و مستندسازی عدم پشتیبانی `bulk_create`/`bulk_update`) و `NormalizedCategoryQuerySet`؛ `Deferrable.DEFERRED` روی `menu_item_position_uniq`؛ `EventSeriesQuerySet` (`public()` با `Exists`/`~Exists` برای رد برنامهٔ فعال تأییدنشده حتی پس از `save()`/`bulk_create()` بدون پنهان‌سازی سری‌های تأییدشدهٔ دارای تاریخچهٔ `retired`، و `.administrative()`)، `Status.HIDDEN`، `is_stopped` و `is_publicly_visible`؛ و `EventSchedule.Recurrence.UNCONFIRMED` همراه با قید `CHECK` به‌روزشده و اعتبارسنجی.
- `backend/apps/catalog/recurrence.py`: اصلاح `edit_entire_series` برای پشتیبانی صحیح `recurrence_end_on`، اجرای `recurrence_end_on` پیش از `end_on` جهت پشتیبانی هم‌زمان از کوتاه‌سازی و تغییر `end_on` تک‌مبدأی، و مهار `end_on` بین‌نسخه‌ای؛ افزودن `unstop_future_occurrences`؛ حفاظت `UNCONFIRMED` در `_dates_for_schedule`.
- `backend/apps/catalog/management/commands/import_legacy_content.py`: واردسازی رویدادهای بدون سال با `status="hidden"` و `recurrence="unconfirmed"`؛ اعتبارسنجی تکراری نبودن نام نرمال‌سازی‌شدهٔ دسته‌بندی‌ها پیش از تراکنش.
- `backend/apps/catalog/migrations/0003_stabilize_constraints_normalization_and_visibility.py` *(جدید)*: مایگریشن برگشت‌پذیر برای ستون `normalized_name`، پر کردن داده‌های موجود و ارتقای امن رکوردهای تأییدنشده، تبدیل قید ترتیب منو به `DEFERRABLE INITIALLY DEFERRED` و اعمال قید جدید `event_recurrence_requires_date`.
- `backend/apps/catalog/fixtures/legacy_content_v1.json`: همگام‌سازی هش `source_provenance["src/content/events.ts"]` پس از تغییر فایل منبع (بدون تغییر محتوای ۱۰۲ رکورد یا فرمت داده‌ها).
- `backend/apps/catalog/tests/{test_recurrence.py, test_models.py, test_import.py, test_migrations.py}`: افزودن تست‌های رگرسیون کامل برای تمام اصلاحات روی PostgreSQL (از جمله آزمایش `M-01`، `M-02` و `L-01`).
- `scripts/verify-pr02.mjs`: همگام‌سازی کامل با D04 برای تأیید پنهان بودن ۴ رویداد در لیست رویدادها، جست‌وجوی سراسری، گزینه‌های رزرو و لینک عمیق `?event=program-reading#reserve`، اجازهٔ نمایش رویدادهای تأییدشدهٔ آتی و کنترل محدود بودن تغییرات `src/` به ۵ فایل D04.
- `docs/verification/pr02/2026-12-12/` *(جدید)*: پوشهٔ مستقل شواهد خام تاریخ `2026-12-12` شامل لاگ‌های بک‌اند، PostgreSQL، فرانت‌اند، بیلد و خروجی Playwright.
- `docs/verification/pr02/pr02-stabilization-report-fa.md` *(جدید)*: همین گزارش نهایی.

---

## ۶. باگ تکرار `edit_entire_series(end_on=...)`: علت ریشه‌ای و اصلاح انجام‌شده

- **علت ریشه‌ای:** فیلد `EventSchedule.end_on` تاریخ پایانِ هر رخداد است که نسبت به `start_on` همان بازنگری سنجیده می‌شود (`duration = end_on - start_on`). حلقهٔ پیشین `edit_entire_series` در `recurrence.py:337-341` تاریخ ثابت `end_on` را عیناً روی تمام بازنگری‌های یک سری کپی می‌کرد؛ در نتیجه در سری‌های چندنسخه‌ایِ حاصل از `edit_selected_and_future` (مثلاً نسخهٔ ۱ از `Jan 1` و نسخهٔ ۲ از `Jan 15`) یا برای نسخهٔ پیشین مدت غلط ۱۵روزه می‌ساخت، یا اگر تاریخ متعلق به نسخهٔ ۱ بود روی نسخهٔ ۲ با `ValidationError` شکست می‌خورد. افزون بر این، فیلد `recurrence_end_on` (تاریخ پایان خود سری تکرارشونده) در `edit_entire_series` پشتیبانی نمی‌شد.
- **اصلاح انجام‌شده:**
  - کل عملیات درون `transaction.atomic()` همراه با قفل ردیفی `select_for_update()` روی `EventSeries` و همهٔ `EventSchedule`ها انجام می‌شود و در هر خطا تمام تغییرات را برمی‌گرداند.
  - برای `end_on`: اگر `None` باشد چندروزه بودن در تمام بازنگری‌ها پاک می‌شود؛ اگر تاریخ باشد، در صورت یکسان بودن مبدأ زمانی (`start_on`) بازنگری‌های فعال، `duration = end_on - anchor` محاسبه و به‌طور هم‌تراز روی بازنگری‌ها (و بازنگری‌های بازنشستهٔ تاریخی) اعمال می‌شود؛ اما در صورتی که چند بازنگری فعال دارای `start_on`های متمایز باشند، اعمال یک `end_on` ثابت مطلق با `ValidationError` روشن رد می‌شود تا دادهٔ هیچ بازنگری‌ای فاسد نشود (و از کاربر خواسته می‌شود از `edit_selected_and_future` یا `end_on=None` استفاده کند).
  - برای `recurrence_end_on` (تغییر تاریخ پایان سری تکرارشونده): فقط روی سری‌های هفتگی تأییدشده مجاز است؛ هنگام **تمدید** سری فقط آخرین بازنگری فعال را باز/به‌روزرسانی می‌کند تا با بازنگری‌های پیشین هم‌پوشانی رخداد ایجاد نشود؛ هنگام **کوتاه کردن** سری پیش از `start_on` بازنگری‌های آتی، آن بازنگری‌های آینده را ایمن به وضعیت `is_retired=True` می‌برد و `recurrence_end_on` آخرین بازنگری فعالِ باقی‌مانده را تنظیم می‌کند. تاریخ نامعتبر پیش از اولین رخداد، یا اعمال روی رویداد `once`/`unconfirmed` با `ValidationError` رد و تراکنش برگردانده می‌شود.
  - در پایان برای همهٔ بازنگری‌های تغییریافته `full_clean()` و `_validate_existing_exceptions()` اجرا می‌شود تا استثناهای تک‌جلسه‌ای موجود نقض نشوند.

---

## ۷. قید ترتیب منو `MenuItem.position`: پیاده‌سازی و تأیید PostgreSQL

- قید `menu_item_position_uniq` در `MenuItem.Meta.constraints` (`backend/apps/catalog/models.py`) و مایگریشن `0003_*` با `deferrable=models.Deferrable.DEFERRED` بازتعریف شد.
- معنای یکتایی سراسری (`fields=("position",)` و `Meta.ordering = ("position", "pk")`) کاملاً حفظ شده و هیچ تضعیف دائمی یا به‌هم‌ریختگی ترتیب بین دسته‌ها رخ نداده است.
- روی PostgreSQL 18.6 واقعی هم از طریق جدول کاتالوگ `pg_constraint` (`condeferrable = true`, `condeferred = true`) و هم از طریق `TransactionTestCase` (`PostgreSQLDeferrableMenuOrderTests`) در کنار آزمایش زنده تأیید شد که چرخش/جابه‌جایی ترتیب چند آیتم درون یک دسته بدون نیاز به مقادیر موقت منفی در `COMMIT` موفق می‌شود، در حالی که باقی ماندن مقدار تکراری در سطح یک دسته یا بین دو دسته هنگام `COMMIT` با `IntegrityError` رد و تراکنش Rollback می‌شود.

---

## ۸. نرمال‌سازی نام دسته‌بندی‌های فارسی/عربی: رفتار و تست‌ها

- ماژول `backend/apps/catalog/normalization.py` با تابع `normalize_category_name` ساخته شد که:
  - نگاشت Unicode NFC را اعمال می‌کند؛
  - حروف عربی `ي` و `ى` را به `ی` و `ك` را به `ک` تبدیل می‌کند؛
  - نیم‌فاصله (`\u200c`) را به فاصلهٔ استاندارد یکنواخت تبدیل و کاراکترهای تزیینی/اعراب (`\u200d`, `\u0640`, `\u064b-\u065f`, `\u0670`) را حذف می‌کند؛
  - فاصله‌های پیاپی را به یک فاصله فشرده و مقایسهٔ غیرحساس به بزرگی/کوچکی حروف انگلیسی (`casefold`) را انجام می‌دهد؛
  - کلمات معنادار را دست‌نخورده نگه می‌دارد (مثلاً «شیر عسل» با «شیرین عسل» و «آب» با «آبی» هرگز ادغام نمی‌شوند).
- مدل‌های `MenuCategory` و `EventCategory` از پایهٔ مشترک `NormalizedNamedCategory` ارث‌بری می‌کنند:
  - متن فارسی/اصلی ورودی کاربر عیناً در فیلد `name` ذخیره و نمایش داده می‌شود.
  - ستون `normalized_name` دارای قید `unique=True` در سطح پایگاه داده است و از طریق `clean()` (گزارش خطا روی فیلد `name`)، `save()` (حتی در صورت استفاده از `update_fields=("name",)`) و `NormalizedCategoryQuerySet.update()` به‌طور مداوم همگام نگه داشته می‌شود.
- علاوه بر این، `validate_snapshot` در `import_legacy_content.py` تکراری بودن نام نرمال‌سازی‌شدهٔ دسته‌بندی‌ها را پیش از باز کردن تراکنش بررسی می‌کند.

---

## ۹. رفتار `unstop` و `restore`: بخش پیاده‌سازی‌شده و تصمیم باز مالک

- **بخش پیاده‌سازی‌شده (`unstop` روی `EventSeries.stopped_after`):**
  - مدل `EventSeries` دارای فیلد `stopped_after` است که سری متوقف‌شده (`series.is_stopped == True`) را به‌وضوح از سری فعال (`series.is_stopped == False` و `stopped_after=None`) متمایز می‌کند.
  - تابع `unstop_future_occurrences(series)` درون `transaction.atomic()` با قفل ردیفی `stopped_after = None` را اعمال، تکرارپذیری (`idempotency`) را در فراخوانی‌های پیاپی حفظ، تاریخچهٔ بازنگری‌ها و لغوها/تغییرات پیشین را دست‌نخورده نگه داشته و رخدادهای آینده را با احترام به `recurrence_end_on` (بدون تولید ردیف تکراری یا نامحدود در دیتابیس) بازمی‌گرداند و رویدادهای تاریخی تأییدنشده را رد می‌کند.
  - همچنین با تست تأیید شد که `cancel_occurrence` فقط یک تاریخ را لغو می‌کند و هرگز `series.stopped_after` را تنظیم نمی‌کند.
- **بخش عمداً پیاده‌سازینشده (تصمیم باز مالک برای `restore` تک‌جلسه):**
  - بازگردانی یک جلسهٔ منفردِ لغوشده (`EventOccurrenceException.is_cancelled = True -> False`) همچنان طبق `docs/backend-owner-decisions.md:59` و خط ۲۲۶ `recurrence.py` نیازمند تصمیم صریح مالک است (که پس از بازگردانی، `overrides` پیشین آن جلسه حفظ شود یا پاک شود و بازگردانی جلسات گذشته چگونه محدود شود). بنابراین مطابق دستور، رفتار حدسی اختراع نشد و این بخش بدون پیاده‌سازی باقی ماند.

---

## ۱۰. شواهد بازگردانی `docs/backend-admin-audit.md`

1. بررسی نسخهٔ فعلی پیش از اصلاح نشان داد `cafe-menu-events-pr02/docs/backend-admin-audit.md` (`1267` خط، هش SHA-256: `FEF4D214FE7F82788246391A204BBC29FA9C0D96D2B2A8AA19BF45A20F2F5975`) با سرفصل `Khane Cinadia — Frontend Modernization & Framework Migration` حاوی متن پرامپت مهاجرت فرانت‌اند بود.
2. بررسی تاریخچهٔ محلی Git روی فایل (`git log --follow -- docs/backend-admin-audit.md`) نشان داد این فایل با کامیت `854f0d7d326b51824ffbf73bd475c14f6d0224c7` (`2026-12-02 12:47:03 +0330`، `Update README.md`) با متن پرامپت ۱۲۶۷خطی وارد مخزن شده بود، در حالی که نسخهٔ اصلی ممیزی پیشین به‌صورت فایل ثبت‌نشده از ممیزی `2026-11-28` در چک‌اوت مرجع `cafe-menu-events` (کامیت `d69681e`) باقی مانده بود که با فایل `cafe-menu-events/plans/handoffs/HANDOFF_backend-admin-discovery_2026-11-28.md` مطابقت کامل داشت.
3. نسخهٔ ۶۳۸خطی معتبر (`# Comprehensive Website Audit: Backend and Admin Panel Discovery`, `2026-11-28`, هش SHA-256: `2C618F37145A796DD7C5E75D1686F4E4ABD052CDE79E026E7DF847A06D90DBE1`) دقیقاً به `docs/backend-admin-audit.md` بازگردانده شد و با یکتایی هش تأیید گردید. هیچ سند نامرتبط دیگری بازنویسی نشد و با قانون تک‌فایلی `.gitattributes` خطای فاصله‌گذاری `git diff --check` بدون تغییر حتی یک بایت از سند حل شد.

---

## ۱۱. راستی‌آزمایی حفظ و پنهان‌سازی چهار رویداد قدیمی (`D03` و `D04`)

- در پایگاه داده (و فیکسچر `legacy_content_v1.json`) هر ۴ شناسهٔ `program-reading`، `program-painting`، `program-music` و `program-kids` با تمام عناوین، توضیحات، دسته‌ها، تصاویر، `alt`، `source_date_label` و `start_time` (`17:00`، `18:30`، `20:00`، `17:00`) حفظ شدند و فیلدهای `start_on=None`، `end_on=None`، `end_time=None`، `date_confirmation_required=True`، `recurrence='unconfirmed'` و `status='hidden'` را دارند.
- `EventSeries.objects.administrative()` تمام ۴ رکورد را در اختیار مدیریت قرار می‌دهد، در حالی که `EventSeries.objects.public()` پس از ورود دادهٔ قدیمی `0` رکورد و پس از افزودن یک رویداد زمان‌بندی‌شدهٔ تأییدشده و منتشرشده فقط همان `1` رویداد واجد شرایط را برمی‌گرداند. تلاش برای قرار دادن `status='published'` روی رویداد تأییدنشده با `ValidationError` رد می‌شود.
- در فرانت‌اند عمومی (`HomePage.tsx`، `EventsPage.tsx`، `Reservation.tsx`، `SiteChrome.tsx`) هر ۴ رویداد از کارت‌ها، جست‌وجو و لیست انتخاب رزرو حذف شدند؛ تست‌های Vitest هم پنهان ماندن آن‌ها و هم نمایش صحیح رویدادهای تأییدشدهٔ دیگر را تأیید می‌کنند و طراحی بصری سایت بدون تغییر مانده است.

---

## ۱۲. راستی‌آزمایی ورود داده و تبدیل قیمت D01

- اسکریپت‌های `export_legacy_content.mjs --check` و `check_legacy_source_parity.mjs` پس از همگام‌سازی هشت SHA-256 در `source_provenance` با وضعیت `PASS` و `0` مغایرت روی `54` قلم منو، `14` منتخب، `9` دستهٔ منو، `3` دستهٔ رویداد، `4` رویداد و `7` مجموعه گالری اجرا شدند.
- در تست‌ها و آزمایش زنده روی PostgreSQL 18.6، ایمپورت اول دقیقاً `102` رکورد ساخت (`created: 102, kept_existing: 0`)، مبلغ اسپرسو (`coffee-0`) را برابر `190000` تومان ذخیره کرد و ایمپورت دوم با `created: 0, kept_existing: 102` هیچ رکوردی را تکرار یا قیمت را مجدداً در ۱۰۰۰ ضرب نکرد.

---

## ۱۳ و ۱۴. نتایج تست‌های بک‌اند و PostgreSQL 18.6

تمامی آزمایش‌های بک‌اند روی خوشهٔ ایزولهٔ محلی **PostgreSQL 18.6** (`127.0.0.1:55434` در `.tmp-pr02-verification/pgdata` با `config.settings.test`) اجرا و خروجی خام آن‌ها در `docs/verification/pr02/2026-12-12/` ذخیره شد:

| دستور اجراشده | محیط | تعداد Pass | تعداد Fail | تعداد Skip | مسیر مدرک خام (`2026-12-12`) |
|---|---|---:|---:|---:|---|
| `.\.venv\Scripts\python.exe manage.py check` | Python 3.14.7 / Django 5.2.20 / `config.settings.test` | `0 issues` | 0 | 0 | `docs/verification/pr02/2026-12-12/backend-check.log` ✅ |
| `.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run` | PostgreSQL 18.6 (`No changes detected`) | PASS | 0 | 0 | `docs/verification/pr02/2026-12-12/makemigrations-check.log` ✅ |
| `.\.venv\Scripts\python.exe manage.py test apps.health apps.catalog --noinput --verbosity 2` | PostgreSQL 18.6 (`test_sinadia_pr02_stabilization_test`, `9.917s`) | **86** | **0** | **0** | `docs/verification/pr02/2026-12-12/backend-tests-postgresql.log` ✅ |
| اجرای عملی `migrate` (`0001 -> 0002 -> 0003`) + ۲ بار `import_legacy_content` + `EventSeries.objects.public()/administrative()` + `pg_constraint` + swap اتمیک ترتیب منو | PostgreSQL 18.6 (`sinadia_pr02_stabilization_rehearsal`، سپس حذف دیتابیس موقت) | کل بررسی‌ها PASS | 0 | 0 | `docs/verification/pr02/2026-12-12/pg-rehearsal-migration-import.log` ✅ |

---

## ۱۵ و ۱۶. نتایج تست‌ها، بیلد و Playwright و مقایسه با خط مبنا

| دستور اجراشده | محیط | تعداد Pass | تعداد Fail | تعداد Skip | مسیر مدرک خام (`2026-12-12`) |
|---|---|---:|---:|---:|---|
| `npm.cmd run typecheck` (`tsc --noEmit`) | Node.js | PASS | 0 | 0 | `docs/verification/pr02/2026-12-12/frontend-typecheck.log` ✅ |
| `npm.cmd test -- --run` (Vitest v3.2.4) | jsdom / Vitest (۹ فایل، `5.14s`) | **32** | **0** | **0** | `docs/verification/pr02/2026-12-12/frontend-vitest.log` ✅ |
| `npm.cmd run build:pages` و `npm.cmd run build` | Vite v7.1.12 | PASS | 0 | 0 | `docs/verification/pr02/2026-12-12/frontend-build-pages.log` و `frontend-build.log` ✅ |
| `npm.cmd run check:build -- dist /cafe-menu-events/` | Node script (۵ مسیر + ۳ ریدایرکت، ۷۵ دارایی، ۱۰۹ ارجاع) | PASS | 0 | 0 | `docs/verification/pr02/2026-12-12/frontend-build-check.log` ✅ |
| `node backend/scripts/export_legacy_content.mjs --check` | Node.js (`102` رکورد فیکسچر) | PASS | 0 | 0 | `docs/verification/pr02/2026-12-12/legacy-export-check.log` ✅ |
| `node backend/scripts/check_legacy_source_parity.mjs` | Node / JSDOM | PASS (`0` مغایرت) | 0 | 0 | `docs/verification/pr02/2026-12-12/legacy-source-parity.json` ✅ |
| `node scripts/verify-pr02.mjs` روی `vite preview` (`dist/`) با `PR02_QA_HEADLESS=1` | Playwright `1.65.1` (`NODE_PATH` از نصب محلی ماشین) / MS Edge `159.0.4402.55` | **16** | **2** *(باگ پیش‌زمینهٔ Escape گالری)* | 0 | `docs/verification/pr02/2026-12-12/playwright-run.log` و `docs/verification/pr02/2026-12-12/playwright/playwright-results.json` ✅ |

- **مقایسه با شکست‌های پایهٔ پیشین در برابر شکست‌های جدید:** هیچ شکست جدیدی در تست‌های بک‌اند (`86/86 PASS`)، تست‌های فرانت‌اند (`32/32 PASS`)، بیلد یا بررسی‌های جدید D04 مرورگر رخ نداد. در اجرای زندهٔ Playwright روی `dist/` (۱۵۹ وضعیت رندر و ۲۴۳ تصویر بررسی‌شده با ۰ خطای کنسول/JS و ۰ خطای HTTP)، هر ۲ شکست ثبت‌شده دقیقاً همان باگ پیش‌زمینهٔ پایه در `ShopPage` (`desktop/shop` و `tablet/shop`: بازماندن منوی گالری پس از `Escape`) هستند و تمام مسیرهای صفحه اصلی، منو، رویدادها (هر دو مسیر)، ناوبری اصلی و `mobile/shop` با تأیید پنهان‌ماندگی D04 با موفقیت گذشتند. (ارزیابی بصری در محیط headless با اسکرین‌شات‌های `docs/verification/pr02/2026-12-12/playwright/` انجام شد؛ مشاهدهٔ مستقیم توسط مالک در پنجرهٔ جدید و نصب مستقیم `playwright` در `package.json` خارج از دامنه بود.)

---

## ۱۷. بررسی امنیتی، استقرار و مایگریشن‌ها

- **مایگریشن `0003`:** دارای `RunPython` با تابع معکوس (`reverse_stabilize_rows`) است و در تست `CatalogMigrationTests` به‌طور واقعی روی PostgreSQL در مسیرهای رفت (`0001 -> 0002 -> 0003`) و برگشت (`0003 -> 0002`) همراه با حفظ داده‌های موجود آزمایش و تأیید شد.
- **الزام استقرار استاتیک (`M-03`):** فایل‌های قدیمی بایگانی در `cafe-menu-events-main/` در ریشهٔ مخزن فقط برای تست هم‌ترازی منبع باقی مانده‌اند و استقرار واقعی **الزاماً** باید خروجی ساخته‌شدهٔ `dist/` را سرو کند تا ریدایرکت‌های `dist/cafe-menu-events-main/*.html` به صفحات React فیلترشدهٔ D04 عمل کنند.
- **مرزهای اعتبارسنجی و امنیت:** کنترل دسترسی پیش‌فرض Fail-closed در DRF دست‌نخورده باقی مانده؛ هیچ نقطهٔ پایانی یا فرم ادمین جدید باز نشده؛ هیچ رمز عبور یا متغیر محرمانه‌ای وارد مخزن یا گزارش نشده؛ و ترفندهای موقت باگ یا اجرای دستورات پرخطر اضافه نگشتند.

---

## ۱۸. موانع و تصمیمات باقی‌ماندهٔ نیازمند تأیید مالک

1. **تاریخ دقیق جلالی و تکرار چهار رویداد تاریخی (`program-reading`, `program-painting`, `program-music`, `program-kids`):** تا پیش از اعلام مالک در حالت `hidden` و `unconfirmed` باقی می‌مانند.
2. **سیاست بازگردانی یک جلسهٔ لغوشده (`restore` برای `EventOccurrenceException.is_cancelled`):** حفظ یا پاک کردن `overrides` قبلی هنگام بازگردانی و محدودیت بازگردانی تاریخ‌های گذشته.
3. **سیاست `edit_entire_series` روی بازنگری‌های بازنشسته (`is_retired=True`) و رفتار `stopped_after` هنگام کوتاه شدن `recurrence_end_on` قبل از تاریخ توقف**، سیاست تغییر مدت چندروزه در سری‌های چندمبدأی، و تغییر روز هفته (`weekday`) با استثناهای آینده، به همراه تصمیم‌های باز `D03–D10` برای PR03 و بعد.
4. **مرز `git status` و Allowlist پیشنهادی PR02:** فایل‌های غیرمرتبط موجود در درخت کاری (`docs/verification/phase-0/`، `docs/verification/full-repository-audit*.md`، `plans/` و اسکرین‌شات‌ها/لاگ‌های حاشیه‌ای `2026-12-03`) نباید با `git add .` وارد کامیت PR02 شوند و پیش از کامیت فقط فایل‌های Allowlist مشخص PR02 stage گردند.

---

## ۱۹. خلاصهٔ دقیق وضعیت Git و Diff و فهرست Allowlist پیشنهادی PR02

- وضعیت `git diff --check`: روی کل مخزن با کد خروج `0` بدون هیچ خطای فاصله‌گذاری می‌گذرد (به‌واسطهٔ قانون تک‌فایلی `.gitattributes` برای حفظ SHA-256 نسخهٔ تاریخی `2026-11-28` در `docs/backend-admin-audit.md`).
- **موارد پیشنهادی برای کامیت PR02 (Allowlist):** `.gitignore`، `.gitattributes`، `backend/README.md`، `backend/config/settings/base.py`، `backend/requirements/base.txt`، `backend/apps/catalog/**`، `backend/scripts/**`، `docs/backend-admin-audit.md`، `docs/backend-owner-decisions.md`، `docs/verification/pr02/pr02-stabilization-report-fa.md`، `docs/verification/pr02/2026-12-12/**` (شواهد و لاگ‌های متنی؛ در صورت پرهیز از باینری PNG می‌توان فقط JSON/logها را نگه داشت)، `scripts/verify-pr02.mjs`، `src/{content/events.ts,pages/HomePage.tsx,pages/EventsPage.tsx,components/Reservation.tsx,components/SiteChrome.tsx}` و `tests/{content.test.ts,events.test.tsx,reservation.test.tsx}`.
- **موارد خارج از PR02 (باید دست‌نخورده بمانند یا خارج از استیج شوند):** `docs/verification/phase-0/`، `docs/verification/full-repository-audit*.md`، `plans/` و آرشیوهای موقت/قدیمی غیرلازم.

---

## ۲۰. تأیید رعایت محدودیت‌ها

- **تأیید رسمی:** در جریان این کار **هیچ** `git commit`، `git push`، `git add`/staging، ایجاد/ویرایش/ادغام PR، تغییر روی `main`، تغییر در دیگر Worktreeها، استقرار در سرور یا حذف داده‌های تاریخی انجام نشده است و تمام تغییرات به‌صورت منظم درون Worktree `cafe-menu-events-pr02` (`ali_02_data_models_and_import`) برای بررسی مالک قرار دارند.
