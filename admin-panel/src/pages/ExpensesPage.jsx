import FilterBar from '../components/FilterBar.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import PersianDatePicker from '../components/PersianDatePicker.jsx';
import SelectMenu from '../components/SelectMenu.jsx';
import { digits, formatPriceEN, formatTomanEN } from '../services/content.js';
import { getTodayIsoLocal, jalaliMonthLength } from '../services/jalali.js';

const EXPENSE_PAGE_SIZE = 10;

const SCOPE_OPTIONS = [
  { value: 'cafe', label: 'هزینه کافه' },
  { value: 'event', label: 'هزینه رویداد' },
];

const PAYMENT_OPTIONS = [
  { value: 'pos_terminal', label: 'کارت‌خوان (پوز)' },
  { value: 'cash', label: 'نقدی' },
  { value: 'card_to_card', label: 'کارت‌به‌کارت' },
  { value: 'bank_transfer', label: 'انتقال بانکی' },
];

const PAYMENT_LABELS = {
  cash: 'نقدی',
  pos_terminal: 'کارت‌خوان',
  card_to_card: 'کارت‌به‌کارت',
  bank_transfer: 'انتقال بانکی',
};

const SCOPE_LABELS = {
  cafe: 'کافه',
  event: 'رویداد',
  both: 'کافه و رویداد',
};

const STATUS_LABELS = {
  active: 'فعال',
  voided: 'باطل‌شده',
};

const AUDIT_ACTION_LABELS = {
  created: 'ثبت اولیه',
  updated: 'ویرایش',
  voided: 'ابطال',
};

function makeIdemKey(prefix = 'exp') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function parseTomanValue(raw) {
  const cleaned = digits(String(raw ?? '')).replace(/[^\d]/g, '');
  if (!cleaned) return 0;
  return Number.parseInt(cleaned, 10) || 0;
}

export function isValidExpenseDateInput(raw) {
  const cleaned = digits(String(raw ?? '').trim());
  const match = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (year >= 1300 && year <= 1599) {
    return day <= jalaliMonthLength(year, month);
  }
  if (year >= 2000 && year <= 2100) {
    const dt = new Date(Date.UTC(year, month - 1, day));
    return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
  }
  return false;
}

function getTodayIso() {
  return getTodayIsoLocal();
}

export default function ExpensesPage({
  events = [],
  apiClient,
  liveMode = false,
  currentUser = null,
  onNotify,
}) {
  const isManager = Boolean(
    currentUser?.is_expense_manager || currentUser?.is_manager || currentUser?.is_superuser
  );

  // Categories & Expenses list state
  const [categories, setCategories] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [summary, setSummary] = useState({
    active_count: 0,
    voided_count: 0,
    total_active_toman: 0,
    cafe_active_toman: 0,
    event_active_toman: 0,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    page_size: EXPENSE_PAGE_SIZE,
    total_filtered: 0,
    total_pages: 1,
  });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Filters
  const [filterScope, setFilterScope] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [page, setPage] = useState(1);

  // Create form state
  const [scope, setScope] = useState('cafe');
  const [categoryId, setCategoryId] = useState('');
  const [eventSeriesId, setEventSeriesId] = useState('');
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('pos_terminal');
  const [incurredOn, setIncurredOn] = useState(() => getTodayIso());
  const [vendorName, setVendorName] = useState('');
  const [note, setNote] = useState('');
  const [draftKey, setDraftKey] = useState(() => makeIdemKey('exp'));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catScope, setCatScope] = useState('both');
  const [catBusy, setCatBusy] = useState(false);
  const [catError, setCatError] = useState('');

  // Detail / Edit / Void modal state
  const [detailExpense, setDetailExpense] = useState(null);
  const [modalAction, setModalAction] = useState(null); // 'edit' | 'void' | null
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState('pos_terminal');
  const [editIncurredOn, setEditIncurredOn] = useState('');
  const [editVendor, setEditVendor] = useState('');
  const [editNote, setEditNote] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState('');

  const loadCategories = useCallback(async () => {
    if (!liveMode || !apiClient) return;
    try {
      const res = await apiClient.listExpenseCategories();
      const rows = Array.isArray(res?.categories) ? res.categories : [];
      setCategories(rows);
    } catch {
      // Handled via list error state
    }
  }, [liveMode, apiClient]);

  const expenseRequest = useRef(0);
  const loadExpenses = useCallback(async () => {
    if (!liveMode || !apiClient) return;
    setLoading(true);
    setLoadError('');
    const ticket = ++expenseRequest.current;
    try {
      const params = {
        page,
        page_size: EXPENSE_PAGE_SIZE,
      };
      if (filterScope !== 'all') params.scope = filterScope;
      if (filterCategory !== 'all') params.category = filterCategory;
      if (filterStatus !== 'all') params.status = filterStatus;
      if (filterDateFrom.trim()) params.date_from = filterDateFrom.trim();
      if (filterDateTo.trim()) params.date_to = filterDateTo.trim();
      if (filterQuery.trim()) params.q = filterQuery.trim();

      const res = await apiClient.listExpenses(params);
      if (ticket !== expenseRequest.current) return;
      setExpenses(Array.isArray(res?.expenses) ? res.expenses : []);
      if (res?.summary) setSummary(res.summary);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      if (ticket !== expenseRequest.current) return;
      setLoadError(err?.message || 'بارگذاری هزینه‌ها با خطا مواجه شد.');
    } finally {
      if (ticket === expenseRequest.current) setLoading(false);
    }
  }, [liveMode, apiClient, page, filterScope, filterCategory, filterStatus, filterDateFrom, filterDateTo, filterQuery]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const change = setter => value => { setPage(1); setter(value); };

  const compatibleCategories = useMemo(
    () => categories.filter((c) => c.is_active && (c.scope === 'both' || c.scope === scope)),
    [categories, scope]
  );

  useEffect(() => {
    if (compatibleCategories.length === 0) {
      setCategoryId('');
      return;
    }
    if (!compatibleCategories.some((c) => String(c.id) === String(categoryId))) {
      setCategoryId(String(compatibleCategories[0].id));
    }
  }, [compatibleCategories, categoryId]);

  useEffect(() => {
    if (scope === 'cafe') {
      setEventSeriesId('');
    }
  }, [scope]);

  const eventSeriesOptions = useMemo(() => {
    const base = [{ value: '', label: 'بدون اتصال به رویداد خاص' }];
    const seen = new Set();
    for (const ev of events || []) {
      const sid = ev?.seriesId ?? ev?.id;
      if (sid === undefined || sid === null || seen.has(String(sid))) continue;
      seen.add(String(sid));
      base.push({ value: String(sid), label: ev.title || `رویداد #${sid}` });
    }
    return base;
  }, [events]);

  async function handleCreateCategory(e) {
    e.preventDefault();
    if (!apiClient || !isManager) return;
    setCatError('');
    if (!catName.trim()) {
      setCatError('نام دسته‌بندی الزامی است.');
      return;
    }
    setCatBusy(true);
    try {
      const res = await apiClient.createExpenseCategory({
        name: catName.trim(),
        scope: catScope,
      });
      await loadCategories();
      if (res?.category?.id) {
        setCategoryId(String(res.category.id));
      }
      setCatName('');
      setCatModalOpen(false);
      onNotify?.('دسته‌بندی هزینه با موفقیت ثبت شد.');
    } catch (err) {
      setCatError(err?.message || 'ثبت دسته‌بندی ناموفق بود.');
    } finally {
      setCatBusy(false);
    }
  }

  async function handleCreateExpense(e) {
    e.preventDefault();
    if (!liveMode || !apiClient || !isManager) return;
    setFormError('');

    const parsedAmount = parseTomanValue(amountInput);
    if (!categoryId) {
      setFormError('ابتدا یک دسته‌بندی هزینه انتخاب یا ایجاد کنید.');
      return;
    }
    if (!title.trim()) {
      setFormError('عنوان هزینه الزامی است.');
      return;
    }
    if (parsedAmount < 1) {
      setFormError('مبلغ هزینه باید عدد صحیح و حداقل ۱ تومان باشد.');
      return;
    }
    if (!isValidExpenseDateInput(incurredOn)) {
      setFormError('تاریخ معتبر وارد کنید (مثلاً 1405-10-01 یا 2026-12-22).');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        category: Number(categoryId),
        scope,
        event_series: scope === 'event' && eventSeriesId ? Number(eventSeriesId) : null,
        title: title.trim(),
        amount_toman: parsedAmount,
        payment_method: paymentMethod,
        incurred_on: incurredOn.trim(),
        vendor_name: vendorName.trim(),
        note: note.trim(),
      };
      const res = await apiClient.createExpense(payload, { idempotencyKey: draftKey });
      setTitle('');
      setAmountInput('');
      setVendorName('');
      setNote('');
      setEventSeriesId('');
      setDraftKey(makeIdemKey('exp'));
      await loadExpenses();
      onNotify?.(
        res?.idempotent_replay
          ? 'هزینه تکراری شناسایی شد و رکورد قبلی نمایش داده شد.'
          : `هزینه ${res?.expense?.expense_code || ''} با موفقیت ثبت شد.`
      );
    } catch (err) {
      setFormError(err?.message || 'ثبت هزینه ناموفق بود.');
    } finally {
      setSubmitting(false);
    }
  }

  function openDetail(exp) {
    setDetailExpense(exp);
    setModalAction(null);
    setModalError('');
    setActionReason('');
    setEditTitle(exp.title || '');
    setEditAmount(formatPriceEN(exp.amount_toman));
    setEditPaymentMethod(exp.payment_method || 'pos_terminal');
    setEditIncurredOn(exp.incurred_on_jalali || exp.incurred_on || '');
    setEditVendor(exp.vendor_name || '');
    setEditNote(exp.note || '');
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!detailExpense || !apiClient || !isManager) return;
    setModalError('');
    const parsedAmount = parseTomanValue(editAmount);
    if (!actionReason.trim()) {
      setModalError('ذکر دلیل برای ویرایش هزینه الزامی است.');
      return;
    }
    if (!editTitle.trim() || parsedAmount < 1) {
      setModalError('عنوان معتبر و مبلغ حداقل ۱ تومان الزامی است.');
      return;
    }
    if (!isValidExpenseDateInput(editIncurredOn)) {
      setModalError('فرمت تاریخ معتبر نیست.');
      return;
    }
    setModalBusy(true);
    try {
      const res = await apiClient.updateExpense(detailExpense.id, {
        title: editTitle.trim(),
        amount_toman: parsedAmount,
        payment_method: editPaymentMethod,
        incurred_on: editIncurredOn.trim(),
        vendor_name: editVendor.trim(),
        note: editNote.trim(),
        reason: actionReason.trim(),
      });
      if (res?.expense) {
        setDetailExpense(res.expense);
      }
      setModalAction(null);
      setActionReason('');
      await loadExpenses();
      onNotify?.('ویرایش هزینه با ثبت سابقه ممیزی انجام شد.');
    } catch (err) {
      setModalError(err?.message || 'ویرایش هزینه ناموفق بود.');
    } finally {
      setModalBusy(false);
    }
  }

  async function handleConfirmVoid(e) {
    e.preventDefault();
    if (!detailExpense || !apiClient || !isManager) return;
    setModalError('');
    if (!actionReason.trim()) {
      setModalError('ذکر دلیل برای ابطال هزینه الزامی است.');
      return;
    }
    setModalBusy(true);
    try {
      const res = await apiClient.voidExpense(detailExpense.id, {
        reason: actionReason.trim(),
      });
      if (res?.expense) {
        setDetailExpense(res.expense);
      }
      setModalAction(null);
      setActionReason('');
      await loadExpenses();
      onNotify?.('هزینه با موفقیت باطل شد و در سابقه ممیزی ثبت گردید.');
    } catch (err) {
      setModalError(err?.message || 'ابطال هزینه ناموفق بود.');
    } finally {
      setModalBusy(false);
    }
  }

  if (!liveMode) {
    return (
      <section className="surface admin-status-banner" data-testid="expenses-mode-a-notice">
        <h2>هزینه‌های کافه و رویداد</h2>
        <p>ثبت و ممیزی هزینه‌ها فقط در حالت اتصال زنده به سرور (Mode B) فعال است.</p>
      </section>
    );
  }

  return (
    <section className="sn-page" data-testid="expenses-page">
      <header className="sn-page-header">
        <div className="sn-page-title-wrap">
          <h2 className="sn-page-title">مدیریت هزینه‌های کافه و رویداد</h2>
          <p className="sn-page-subtitle">ثبت، دسته‌بندی، فیلتر و ممیزی تغییرناپذیر هزینه‌های عملیاتی به تومان</p>
        </div>
        <div className="sn-page-actions">
          {isManager && (
            <button
              type="button"
              className="sn-btn sn-btn-primary"
              onClick={() => {
                setCatError('');
                setCatModalOpen(true);
              }}
              data-testid="expenses-new-category-btn"
            >
              <Icon name="plus" size={17} />
              <span>دسته‌بندی جدید</span>
            </button>
          )}
        </div>
      </header>

      {/* 4-Card Financial Summary Row */}
      {loading || loadError ? (
        <p role="status" className="empty-inline">
          {loading ? 'در حال دریافت جمع فیلترشده…' : 'جمع فیلترشده در دسترس نیست. از فهرست دوباره تلاش کنید.'}
        </p>
      ) : <div className="sn-kpi-grid" data-testid="expenses-summary-kpis">
        <article className="sn-kpi-card is-primary">
          <span className="sn-kpi-label">جمع هزینه‌های فعال (فیلترشده)</span>
          <strong className="sn-kpi-value">
            <bdi dir="ltr">{formatTomanEN(summary.total_active_toman)}</bdi> <span className="sn-kpi-unit">تومان</span>
          </strong>
        </article>
        <article className="sn-kpi-card">
          <span className="sn-kpi-label">هزینه‌های کافه</span>
          <strong className="sn-kpi-value">
            <bdi dir="ltr">{formatTomanEN(summary.cafe_active_toman)}</bdi> <span className="sn-kpi-unit">تومان</span>
          </strong>
        </article>
        <article className="sn-kpi-card is-gold">
          <span className="sn-kpi-label">هزینه‌های رویداد</span>
          <strong className="sn-kpi-value">
            <bdi dir="ltr">{formatTomanEN(summary.event_active_toman)}</bdi> <span className="sn-kpi-unit">تومان</span>
          </strong>
        </article>
        <article className="sn-kpi-card">
          <span className="sn-kpi-label">تعداد فعال / باطل‌شده</span>
          <strong className="sn-kpi-value">
            <bdi dir="ltr">{formatTomanEN(summary.active_count)} / {formatTomanEN(summary.voided_count)}</bdi>
          </strong>
        </article>
      </div>}

      <div className="exp-workspace">
        {/* Create Expense Card (Manager Only) */}
        <article className="sn-card">
          <div className="sn-card-header">
            <div>
              <h3 className="sn-card-title">ثبت هزینه جدید</h3>
              <p className="sn-card-subtitle">مبلغ به تومان و تاریخ شمسی یا میلادی</p>
            </div>
          </div>

          {!isManager ? (
            <div className="empty-inline" role="status" data-testid="expenses-staff-readonly-notice">
              ثبت، ویرایش و ابطال هزینه‌ها فقط برای مدیران مجاز است. شما دسترسی مشاهده دارید.
            </div>
          ) : (
            <form onSubmit={handleCreateExpense} className="sales-form-stack" noValidate data-testid="expenses-create-form">
              <div className="sales-form-grid">
                <label className="field">
                  نوع هزینه
                  <SelectMenu
                    ariaLabel="نوع هزینه"
                    value={scope}
                    onChange={setScope}
                    options={SCOPE_OPTIONS}
                    testId="expenses-scope-select"
                  />
                </label>

                <label className="field">
                  دسته‌بندی
                  <SelectMenu
                    ariaLabel="دسته‌بندی هزینه"
                    value={categoryId}
                    onChange={setCategoryId}
                    options={
                      compatibleCategories.length > 0
                        ? compatibleCategories.map((c) => ({ value: String(c.id), label: c.name }))
                        : [{ value: '', label: 'ابتدا دسته‌بندی بسازید' }]
                    }
                    testId="expenses-category-select"
                  />
                </label>
              </div>

              {scope === 'event' && (
                <label className="field">
                  اتصال به رویداد (اختیاری)
                  <SelectMenu
                    ariaLabel="انتخاب رویداد مرتبط"
                    value={eventSeriesId}
                    onChange={setEventSeriesId}
                    options={eventSeriesOptions}
                    testId="expenses-event-series-select"
                  />
                </label>
              )}

              <label className="field">
                عنوان هزینه *
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثلاً خرید دانه قهوه عربیکا"
                  maxLength={200}
                  data-testid="expenses-title-input"
                />
              </label>

              <div className="sales-form-grid">
                <label className="field">
                  مبلغ (تومان) *
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={amountInput}
                    onChange={(e) => setAmountInput(formatPriceEN(e.target.value))}
                    placeholder="250,000"
                    data-testid="expenses-amount-input"
                  />
                </label>

                <label className="field">
                  روش پرداخت
                  <SelectMenu
                    ariaLabel="روش پرداخت هزینه"
                    value={paymentMethod}
                    onChange={setPaymentMethod}
                    options={PAYMENT_OPTIONS}
                    testId="expenses-payment-method-select"
                  />
                </label>
              </div>

              <div className="sales-form-grid">
                <div className="field">
                  <span>تاریخ هزینه (شمسی) *</span>
                  <PersianDatePicker
                    ariaLabel="تاریخ هزینه"
                    value={incurredOn}
                    onChange={setIncurredOn}
                    clearable={false}
                    testId="expenses-date-picker"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={incurredOn}
                    onChange={(e) => setIncurredOn(e.target.value)}
                    placeholder="2026-12-23 یا 1405-10-01"
                    aria-label="ورود دستی تاریخ هزینه"
                    data-testid="expenses-date-input"
                    className="sr-only"
                    tabIndex={-1}
                  />
                </div>

                <label className="field">
                  تأمین‌کننده / فروشنده (اختیاری)
                  <input
                    type="text"
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    placeholder="مثلاً رستری سینا"
                    maxLength={160}
                    data-testid="expenses-vendor-input"
                  />
                </label>
              </div>

              <label className="field">
                توضیحات (اختیاری)
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="جزئیات فاکتور یا یادداشت…"
                  data-testid="expenses-note-input"
                />
              </label>

              {formError && (
                <p className="field-error" role="alert" data-testid="expenses-form-error">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                className="primary-button"
                disabled={submitting}
                data-testid="expenses-submit-btn"
              >
                {submitting ? 'در حال ثبت…' : 'ثبت هزینه'}
              </button>
            </form>
          )}
        </article>

        {/* Filtered Paginated Expense Ledger */}
        <article className="sn-card">
          <div className="sn-card-header">
            <div>
              <h3 className="sn-card-title">دفتر و لیست هزینه‌ها</h3>
              <p className="sn-card-subtitle">مشاهده، فیلتر، ویرایش با دلیل و بررسی سابقه ممیزی</p>
            </div>
            <span className="sn-badge">{formatTomanEN(pagination.total_filtered)} مورد</span>
          </div>

          <FilterBar name="فیلتر هزینه‌ها" search={<input
              type="search"
              value={filterQuery}
              onChange={e => change(setFilterQuery)(e.target.value)}
              placeholder="جستجو در عنوان، کد، فروشنده…"
              aria-label="جستجوی هزینه"
              data-testid="expenses-filter-query"
            />
            }
            query={filterQuery} onQuery={change(setFilterQuery)}
            dates={[filterDateFrom, filterDateTo, (from, to) => { setPage(1); setFilterDateFrom(from); setFilterDateTo(to); }]}
            items={[
              { label: 'نوع', value: { cafe: 'کافه', event: 'رویداد' }[filterScope], remove: () => change(setFilterScope)('all') },
              { label: 'دسته', value: categories.find(c => String(c.id) === filterCategory)?.name, remove: () => change(setFilterCategory)('all') },
              { label: 'وضعیت', value: { active: 'فعال', voided: 'باطل‌شده' }[filterStatus], remove: () => change(setFilterStatus)('all') },
            ]}
            onReset={() => { setFilterScope('all'); setFilterCategory('all'); setFilterStatus('all'); }}>
            <SelectMenu
              compact
              ariaLabel="فیلتر نوع هزینه"
              value={filterScope}
              onChange={change(setFilterScope)}
              options={[
                { value: 'all', label: 'همه نوع‌ها' },
                { value: 'cafe', label: 'کافه' },
                { value: 'event', label: 'رویداد' },
              ]}
              testId="expenses-filter-scope"
            />
            <SelectMenu
              compact
              ariaLabel="فیلتر دسته‌بندی هزینه"
              value={filterCategory}
              onChange={change(setFilterCategory)}
              options={[
                { value: 'all', label: 'همه دسته‌ها' },
                ...categories.map((c) => ({ value: String(c.id), label: c.name })),
              ]}
              testId="expenses-filter-category"
            />
            <SelectMenu
              compact
              ariaLabel="فیلتر وضعیت هزینه"
              value={filterStatus}
              onChange={change(setFilterStatus)}
              options={[
                { value: 'all', label: 'همه وضعیت‌ها' },
                { value: 'active', label: 'فعال' },
                { value: 'voided', label: 'باطل‌شده' },
              ]}
              testId="expenses-filter-status"
            />
            <PersianDatePicker
              ariaLabel="از تاریخ"
              value={filterDateFrom}
              onChange={change(setFilterDateFrom)}
              placeholder="از تاریخ (شمسی)…"
              testId="expenses-filter-date-from"
            />
            <PersianDatePicker
              ariaLabel="تا تاریخ"
              value={filterDateTo}
              onChange={change(setFilterDateTo)}
              placeholder="تا تاریخ (شمسی)…"
              testId="expenses-filter-date-to"
            />
          </FilterBar>

          {loading ? (
            <div className="sn-state" role="status"><p>در حال بارگذاری هزینه‌ها…</p></div>
          ) : loadError ? (
            <div className="sn-state error" role="alert">
              <p className="field-error">{loadError}</p>
              <button type="button" className="sn-btn" onClick={loadExpenses}>تلاش مجدد</button>
            </div>
          ) : expenses.length === 0 ? (
            <div className="sn-state" data-testid="expenses-empty-state">
              <p>هزینه‌ای با این فیلترها ثبت یا یافت نشده است.</p>
            </div>
          ) : (
            <>
              <div className="sales-history-list" data-testid="expenses-list">
                {expenses.map((exp) => (
                  <article key={exp.id} className="sales-purchase-card" data-testid={`expense-card-${exp.id}`}>
                    <div className="sales-purchase-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                        <span className="sales-receipt-num" dir="ltr">{exp.expense_code}</span>
                        <strong>{exp.title}</strong>
                      </div>
                      <span className={`sales-badge ${exp.status === 'voided' ? 'status-refunded' : 'status-paid'}`}>
                        {STATUS_LABELS[exp.status] || exp.status}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', fontSize: '0.82rem', color: '#5d554a' }}>
                      <span className="sales-badge">{SCOPE_LABELS[exp.scope] || exp.scope}</span>
                      <span className="sales-badge">{exp.category_name}</span>
                      <span className="sales-badge">{PAYMENT_LABELS[exp.payment_method] || exp.payment_method}</span>
                      <span className="sales-badge" dir="ltr">{exp.incurred_on_jalali}</span>
                      {exp.event_series_title && (
                        <span className="sales-badge">رویداد: {exp.event_series_title}</span>
                      )}
                    </div>

                    <div className="sales-card-footer">
                      <strong><span className="ltr-num">{formatTomanEN(exp.amount_toman)}</span> تومان</strong>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => openDetail(exp)}
                        data-testid={`expense-details-btn-${exp.id}`}
                      >
                        جزئیات و سابقه
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              <Pagination
                page={page}
                totalItems={pagination.total_filtered}
                pageSize={EXPENSE_PAGE_SIZE}
                onPageChange={setPage}
                label="صفحه‌بندی لیست هزینه‌ها"
              />
            </>
          )}
        </article>
      </div>

      {/* Category Creation Modal (Manager Only) */}
      {catModalOpen && isManager && (
        <Modal title="ایجاد دسته‌بندی هزینه" small onClose={() => setCatModalOpen(false)}>
          <form onSubmit={handleCreateCategory} className="sn-modal-form" noValidate>
            <div className="sn-modal-body">
              <label className="field">
              نام دسته‌بندی *
              <input
                type="text"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="مثلاً مواد اولیه کافه"
                maxLength={160}
                data-testid="expenses-cat-name-input"
              />
            </label>
            <label className="field">
              دامنه کاربرد
              <SelectMenu
                ariaLabel="دامنه دسته‌بندی"
                value={catScope}
                onChange={setCatScope}
                options={[
                  { value: 'both', label: 'کافه و رویداد' },
                  { value: 'cafe', label: 'فقط کافه' },
                  { value: 'event', label: 'فقط رویداد' },
                ]}
                testId="expenses-cat-scope-select"
              />
            </label>
            {catError && <p className="field-error" role="alert">{catError}</p>}
            </div>
            <div className="sn-modal-footer">
              <button type="submit" className="primary-button" disabled={catBusy} data-testid="expenses-cat-submit-btn">
                {catBusy ? 'در حال ثبت…' : 'ذخیره دسته‌بندی'}
              </button>
              <button type="button" className="secondary-button" onClick={() => setCatModalOpen(false)}>
                انصراف
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Expense Detail, Edit, Void & Audit Log Modal */}
      {detailExpense && (
        <Modal title={`جزئیات هزینه ${detailExpense.expense_code}`} onClose={() => setDetailExpense(null)}>
          <div className="detail-content" data-testid="expense-detail-modal">
            <dl>
              <div><dt>عنوان</dt><dd>{detailExpense.title}</dd></div>
              <div><dt>نوع / دسته‌بندی</dt><dd>{SCOPE_LABELS[detailExpense.scope]} · {detailExpense.category_name}</dd></div>
              {detailExpense.event_series_title && (
                <div><dt>رویداد مرتبط</dt><dd>{detailExpense.event_series_title}</dd></div>
              )}
              <div><dt>مبلغ</dt><dd><bdi>{formatTomanEN(detailExpense.amount_toman)} تومان</bdi></dd></div>
              <div><dt>روش پرداخت</dt><dd>{PAYMENT_LABELS[detailExpense.payment_method] || detailExpense.payment_method}</dd></div>
              <div><dt>تاریخ</dt><dd>{detailExpense.incurred_on_label} (<bdi>{detailExpense.incurred_on_jalali}</bdi>)</dd></div>
              {detailExpense.vendor_name && <div><dt>تأمین‌کننده</dt><dd>{detailExpense.vendor_name}</dd></div>}
              {detailExpense.note && <div><dt>یادداشت</dt><dd>{detailExpense.note}</dd></div>}
              <div><dt>وضعیت</dt><dd>{STATUS_LABELS[detailExpense.status]} (نسخه {detailExpense.current_revision})</dd></div>
            </dl>

            {isManager && detailExpense.status === 'active' && !modalAction && (
              <div className="form-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setModalAction('edit');
                    setModalError('');
                    setActionReason('');
                  }}
                  data-testid="expense-start-edit-btn"
                >
                  ویرایش هزینه
                </button>
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => {
                    setModalAction('void');
                    setModalError('');
                    setActionReason('');
                  }}
                  data-testid="expense-start-void-btn"
                >
                  ابطال هزینه
                </button>
              </div>
            )}

            {isManager && modalAction === 'edit' && (
              <form onSubmit={handleSaveEdit} className="sales-form-stack" noValidate data-testid="expense-edit-form">
                <h3>ویرایش هزینه (ثبت در سابقه ممیزی)</h3>
                <label className="field">
                  عنوان *
                  <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} data-testid="expense-edit-title" />
                </label>
                <div className="sales-form-grid">
                  <label className="field">
                    مبلغ (تومان) *
                    <input type="text" dir="ltr" value={editAmount} onChange={(e) => setEditAmount(formatPriceEN(e.target.value))} data-testid="expense-edit-amount" />
                  </label>
                  <div className="field">
                    <span>تاریخ *</span>
                    <PersianDatePicker
                      id="expense-edit-date-picker"
                      value={editIncurredOn}
                      onChange={setEditIncurredOn}
                      placeholder="انتخاب تاریخ هزینه"
                      ariaLabel="تاریخ ویرایش هزینه"
                      clearable={false}
                      testId="expense-edit-date"
                    />
                  </div>
                </div>
                <label className="field">
                  روش پرداخت
                  <SelectMenu ariaLabel="روش پرداخت ویرایش" value={editPaymentMethod} onChange={setEditPaymentMethod} options={PAYMENT_OPTIONS} />
                </label>
                <label className="field">
                  تأمین‌کننده
                  <input type="text" value={editVendor} onChange={(e) => setEditVendor(e.target.value)} />
                </label>
                <label className="field">
                  یادداشت
                  <textarea rows={2} value={editNote} onChange={(e) => setEditNote(e.target.value)} />
                </label>
                <label className="field">
                  دلیل ویرایش (الزامی) *
                  <input
                    type="text"
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="مثلاً اصلاح رقم فاکتور"
                    data-testid="expense-edit-reason"
                  />
                </label>
                {modalError && <p className="field-error" role="alert">{modalError}</p>}
                <div className="form-actions">
                  <button type="submit" className="primary-button" disabled={modalBusy} data-testid="expense-edit-submit">
                    {modalBusy ? 'در حال ذخیره…' : 'ذخیره ویرایش'}
                  </button>
                  <button type="button" className="secondary-button" onClick={() => setModalAction(null)}>انصراف</button>
                </div>
              </form>
            )}

            {isManager && modalAction === 'void' && (
              <form onSubmit={handleConfirmVoid} className="sales-form-stack" noValidate data-testid="expense-void-form">
                <h3>ابطال هزینه (غیرقابل برگشت)</h3>
                <label className="field">
                  دلیل ابطال (الزامی) *
                  <input
                    type="text"
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="مثلاً ثبت تکراری"
                    data-testid="expense-void-reason"
                  />
                </label>
                {modalError && <p className="field-error" role="alert">{modalError}</p>}
                <div className="form-actions">
                  <button type="submit" className="danger-button" disabled={modalBusy} data-testid="expense-void-submit">
                    {modalBusy ? 'در حال ابطال…' : 'تأیید ابطال'}
                  </button>
                  <button type="button" className="secondary-button" onClick={() => setModalAction(null)}>انصراف</button>
                </div>
              </form>
            )}

            {/* Immutable Audit Log History */}
            <div style={{ marginTop: '1rem' }} data-testid="expense-audit-history">
              <h3>سابقه ممیزی ({formatTomanEN((detailExpense.audit_logs || []).length)})</h3>
              <ul className="sales-audit-list">
                {(detailExpense.audit_logs || []).map((log) => (
                  <li key={log.id} className="sales-audit-item">
                    <div>
                      <strong>{AUDIT_ACTION_LABELS[log.action] || log.action}</strong>
                      {' · '}نسخه {log.revision_number}
                      {' · '}توسط <bdi>{log.actor_username}</bdi>
                    </div>
                    {log.reason && <p style={{ margin: '0.2rem 0' }}>دلیل: {log.reason}</p>}
                    <small dir="ltr">
                      تغییر مبلغ: {log.amount_delta_toman > 0 ? `+${formatTomanEN(log.amount_delta_toman)}` : formatTomanEN(log.amount_delta_toman)} تومان
                    </small>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
