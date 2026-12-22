import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { formatTomanEN } from '../services/content.js';

const DEMO_REPORT = {
  generated_at_jalali: '۱۴۰۵-۱۰-۰۱',
  filters: {
    date_from: '2026-11-23',
    date_to: '2026-12-22',
    date_from_jalali: '۱۴۰۵-۰۹-۰۲',
    date_to_jalali: '۱۴۰۵-۱۰-۰۱',
    span_days: 30,
    category_id: null,
    category_name: '',
    product_id: null,
    product_name: '',
    payment_method: '',
    expense_scope: 'all',
  },
  headline: {
    tehran_today: '2026-12-22',
    tehran_today_jalali: '۱۴۰۵-۱۰-۰۱',
    tehran_today_label: '۱ دی · سه‌شنبه',
    today_sales_toman: 1450000,
    today_purchase_count: 9,
    weekly_sales_toman: 8920000,
    weekly_purchase_count: 54,
    monthly_sales_toman: 32400000,
    monthly_purchase_count: 198,
  },
  sales: {
    total_purchase_count: 198,
    active_purchase_count: 192,
    subtotal_toman: 34800000,
    item_discount_toman: 1100000,
    purchase_discount_toman: 800000,
    total_discount_toman: 1900000,
    final_payable_toman: 32900000,
    paid_amount_toman: 32750000,
    refunded_amount_toman: 350000,
    net_sales_toman: 32400000,
    remaining_balance_toman: 150000,
    average_purchase_toman: 168750,
    refunds_and_cancellations: {
      full_refund_count: 3,
      full_refund_toman: 260000,
      partial_refund_count: 2,
      partial_refund_toman: 90000,
      total_refunded_toman: 350000,
      unpaid_count: 1,
      unpaid_toman: 150000,
      partially_paid_count: 0,
    },
  },
  expenses: {
    cafe_expenses_toman: 9400000,
    cafe_expenses_count: 18,
    event_expenses_toman: 3600000,
    event_expenses_count: 6,
    total_expenses_toman: 13000000,
    total_expenses_count: 24,
    voided_expenses_toman: 450000,
    voided_expenses_count: 1,
    by_category: [
      { category_id: 1, category_name: 'مواد اولیه کافه', scope: 'cafe', scope_label: 'کافه', total_toman: 6400000, count: 11 },
      { category_id: 2, category_name: 'تدارکات رویداد', scope: 'event', scope_label: 'رویداد', total_toman: 3600000, count: 6 },
      { category_id: 3, category_name: 'قبوض و نگهداری', scope: 'cafe', scope_label: 'کافه', total_toman: 3000000, count: 7 },
    ],
  },
  operating_overview: {
    net_sales_toman: 32400000,
    cafe_expenses_toman: 9400000,
    event_expenses_toman: 3600000,
    total_expenses_toman: 13000000,
    approximate_operating_balance_toman: 19400000,
    is_formal_accounting_profit: false,
    disclaimer:
      'تراز عملیاتی تقریبی صرفاً حاصل کسر هزینه‌های فعال ثبت‌شده (کافه و رویداد) از فروش خالص وصول‌شده (مبلغ پرداختی منهای استردادها در بازه انتخابی) است و شامل موجودی انبار، استهلاک، مالیات، بدهی‌های تسویه‌نشده یا سود و زیان حسابداری رسمی نمی‌شود.',
  },
  comparison: {
    previous_date_from_jalali: '۱۴۰۵-۰۸-۰۲',
    previous_date_to_jalali: '۱۴۰۵-۰۹-۰۱',
    previous_net_sales_toman: 29100000,
    net_sales_delta_toman: 3300000,
    net_sales_delta_percent: 11.3,
    previous_purchase_count: 175,
    purchase_count_delta: 17,
    previous_expenses_toman: 12100000,
    expenses_delta_toman: 900000,
    expenses_delta_percent: 7.4,
    previous_operating_balance_toman: 17000000,
    operating_balance_delta_toman: 2400000,
  },
  payment_breakdown: [
    { method: 'pos_terminal', label: 'کارت‌خوان', amount_toman: 21800000, entry_count: 138, purchase_count: 134, share_percent: 66.6 },
    { method: 'card_to_card', label: 'کارت‌به‌کارت', amount_toman: 6750000, entry_count: 42, purchase_count: 41, share_percent: 20.6 },
    { method: 'cash', label: 'نقدی', amount_toman: 4200000, entry_count: 30, purchase_count: 29, share_percent: 12.8 },
  ],
  mixed_purchase_count: 12,
  top_products: [
    { product_name: 'لاته سینادیا', category_name: 'قهوه تخصصی', quantity_sold: 64, net_toman: 7680000 },
    { product_name: 'کیک هویج خانگی', category_name: 'شیرینی', quantity_sold: 48, net_toman: 4560000 },
    { product_name: 'موکا گرم', category_name: 'قهوه تخصصی', quantity_sold: 35, net_toman: 4200000 },
  ],
  top_categories: [
    { category_name: 'قهوه تخصصی', quantity_sold: 142, order_count: 110, net_toman: 18400000 },
    { category_name: 'شیرینی', quantity_sold: 95, order_count: 72, net_toman: 9200000 },
    { category_name: 'دمنوش و چای', quantity_sold: 56, order_count: 44, net_toman: 4800000 },
  ],
  busy_hours: [
    { hour: 10, label: '۱۰:۰۰ تا ۱۱:۰۰', purchase_count: 18, net_sales_toman: 2800000 },
    { hour: 17, label: '۱۷:۰۰ تا ۱۸:۰۰', purchase_count: 44, net_sales_toman: 7650000 },
    { hour: 19, label: '۱۹:۰۰ تا ۲۰:۰۰', purchase_count: 58, net_sales_toman: 9850000 },
  ],
  peak_hour: { hour: 19, label: '۱۹:۰۰ تا ۲۰:۰۰', purchase_count: 58, net_sales_toman: 9850000 },
  daily_trend: [
    { date: '2026-12-18', date_jalali: '۱۴۰۵-۰۹-۲۷', net_sales_toman: 1240000, expenses_toman: 420000, purchase_count: 8 },
    { date: '2026-12-19', date_jalali: '۱۴۰۵-۰۹-۲۸', net_sales_toman: 1620000, expenses_toman: 510000, purchase_count: 11 },
    { date: '2026-12-20', date_jalali: '۱۴۰۵-۰۹-۲۹', net_sales_toman: 1380000, expenses_toman: 350000, purchase_count: 9 },
    { date: '2026-12-21', date_jalali: '۱۴۰۵-۰۹-۳۰', net_sales_toman: 1890000, expenses_toman: 600000, purchase_count: 12 },
    { date: '2026-12-22', date_jalali: '۱۴۰۵-۱۰-۰۱', net_sales_toman: 1450000, expenses_toman: 280000, purchase_count: 9 },
  ],
};

function isoOffsetDays(daysBack) {
  const d = new Date();
  d.setDate(d.getDate() - daysBack);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function ReportsPage({ apiClient, liveMode, currentUser, onNotify }) {
  const [filters, setFilters] = useState({
    date_from: '',
    date_to: '',
    category: '',
    product: '',
    payment_method: '',
    expense_scope: 'all',
  });
  const [appliedFilters, setAppliedFilters] = useState({
    date_from: '',
    date_to: '',
    category: '',
    product: '',
    payment_method: '',
    expense_scope: 'all',
  });

  const [report, setReport] = useState(liveMode ? null : DEMO_REPORT);
  const [options, setOptions] = useState({
    categories: [],
    products: [],
    payment_methods: [
      { value: '', label: 'همه روش‌های پرداخت' },
      { value: 'pos_terminal', label: 'کارت‌خوان' },
      { value: 'cash', label: 'نقدی' },
      { value: 'card_to_card', label: 'کارت‌به‌کارت' },
      { value: 'mixed', label: 'ترکیبی' },
      { value: 'unpaid', label: 'پرداخت‌نشده' },
    ],
    expense_scopes: [
      { value: 'all', label: 'همه هزینه‌ها (کافه و رویداد)' },
      { value: 'cafe', label: 'فقط هزینه‌های کافه' },
      { value: 'event', label: 'فقط هزینه‌های رویداد' },
    ],
  });
  const [loading, setLoading] = useState(Boolean(liveMode));
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const canViewReports = !liveMode || Boolean(
    currentUser?.can_view_reports ||
    currentUser?.is_manager ||
    currentUser?.is_expense_manager ||
    currentUser?.is_superuser
  );

  const loadFilterOptions = useCallback(async () => {
    if (!liveMode || !apiClient) return;
    try {
      const opts = await apiClient.getFinancialReportFilterOptions();
      if (opts) setOptions(opts);
    } catch (err) {
      if (err?.status === 403) {
        setForbidden(true);
      }
    }
  }, [apiClient, liveMode]);

  const loadReport = useCallback(async (queryParams) => {
    if (!liveMode || !apiClient) {
      setReport(DEMO_REPORT);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const data = await apiClient.getFinancialReport(queryParams);
      setReport(data);
    } catch (err) {
      if (err?.status === 403) {
        setForbidden(true);
        setReport(null);
      } else {
        setError(err?.message || 'خطا در دریافت گزارش مالی.');
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient, liveMode]);

  useEffect(() => {
    loadFilterOptions();
  }, [loadFilterOptions]);

  useEffect(() => {
    loadReport(appliedFilters);
  }, [appliedFilters, loadReport]);

  const handleApplyFilters = (e) => {
    e.preventDefault();
    setAppliedFilters({ ...filters });
  };

  const handleResetFilters = () => {
    const empty = {
      date_from: '',
      date_to: '',
      category: '',
      product: '',
      payment_method: '',
      expense_scope: 'all',
    };
    setFilters(empty);
    setAppliedFilters(empty);
  };

  const applyPreset = (daysBack) => {
    const next = {
      ...filters,
      date_from: isoOffsetDays(daysBack),
      date_to: isoOffsetDays(0),
    };
    setFilters(next);
    setAppliedFilters(next);
  };

  const handleExportPdf = async () => {
    if (!liveMode || !apiClient) {
      onNotify?.('خروجی PDF فارسی در حالت اتصال به سرور فعال است.');
      return;
    }
    setExportingPdf(true);
    setError('');
    try {
      const { blob, filename } = await apiClient.downloadFinancialReportPdf(appliedFilters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify?.('فایل PDF گزارش مالی با موفقیت دریافت شد.');
    } catch (err) {
      if (err?.status === 403) {
        setForbidden(true);
      } else {
        setError(err?.message || 'خطا در تولید فایل PDF گزارش.');
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const maxDailyValue = useMemo(() => {
    if (!report?.daily_trend?.length) return 1;
    return Math.max(
      1,
      ...report.daily_trend.map((d) => Math.max(d.net_sales_toman || 0, d.expenses_toman || 0))
    );
  }, [report]);

  const maxHourCount = useMemo(() => {
    if (!report?.busy_hours?.length) return 1;
    return Math.max(1, ...report.busy_hours.map((h) => h.purchase_count || 0));
  }, [report]);

  if (forbidden || (liveMode && !canViewReports)) {
    return (
      <section className="reports-page" aria-labelledby="reports-heading">
        <div className="reports-state-box forbidden" role="alert" data-testid="reports-forbidden">
          <Icon name="chart" size={32} />
          <h1 id="reports-heading">دسترسی محدود به مدیران</h1>
          <p>
            مشاهده داشبورد مالی، تراز عملیاتی تقریبی و دریافت خروجی PDF گزارش‌ها فقط برای مدیران مجاز (فروش، هزینه یا دارای مجوز گزارش‌گیری) امکان‌پذیر است.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="reports-page" aria-labelledby="reports-heading">
      <header className="reports-header">
        <div>
          <h1 id="reports-heading">داشبورد گزارش‌های مالی و عملیاتی</h1>
          <p>
            {report
              ? `بازه فعال: ${report.filters.date_from_jalali} تا ${report.filters.date_to_jalali} (منطقه زمانی تهران)`
              : 'تحلیل فروش، تخفیف‌ها، استردادها، هزینه‌های کافه و رویداد'}
          </p>
        </div>
        <div className="reports-header-actions">
          <button
            type="button"
            className="reports-pdf-btn"
            onClick={handleExportPdf}
            disabled={loading || exportingPdf}
            data-testid="reports-export-pdf-btn"
          >
            <Icon name="download" size={18} />
            <span>{exportingPdf ? 'در حال تولید PDF…' : 'دانلود گزارش PDF فارسی'}</span>
          </button>
        </div>
      </header>

      {!liveMode && (
        <div className="reports-disclaimer" role="note">
          حالت پیش‌نمایش محلی (Mode A): داده‌های نمایشی نمونه هستند. در حالت اتصال به سرور، گزارش‌ها مستقیماً از تراکنش‌ها و هزینه‌های واقعی محاسبه می‌شوند.
        </div>
      )}

      {/* Filters */}
      <form className="reports-filter-card" onSubmit={handleApplyFilters} aria-label="فیلترهای گزارش مالی">
        <div className="reports-filter-presets">
          <span className="reports-kpi-label">بازه‌های سریع:</span>
          <button type="button" className="reports-preset-btn" onClick={() => applyPreset(0)}>امروز</button>
          <button type="button" className="reports-preset-btn" onClick={() => applyPreset(6)}>۷ روز اخیر</button>
          <button type="button" className="reports-preset-btn" onClick={() => applyPreset(29)}>۳۰ روز اخیر</button>
        </div>

        <div className="reports-filter-grid">
          <div className="reports-field">
            <label htmlFor="report-date-from">از تاریخ (شمسی یا میلادی)</label>
            <input
              id="report-date-from"
              type="text"
              placeholder="مثلاً 1405-09-01"
              value={filters.date_from}
              onChange={(e) => setFilters((prev) => ({ ...prev, date_from: e.target.value }))}
            />
          </div>
          <div className="reports-field">
            <label htmlFor="report-date-to">تا تاریخ (شمسی یا میلادی)</label>
            <input
              id="report-date-to"
              type="text"
              placeholder="مثلاً 1405-10-01"
              value={filters.date_to}
              onChange={(e) => setFilters((prev) => ({ ...prev, date_to: e.target.value }))}
            />
          </div>
          <div className="reports-field">
            <label htmlFor="report-category">دسته‌بندی محصول</label>
            <select
              id="report-category"
              value={filters.category}
              onChange={(e) => setFilters((prev) => ({ ...prev, category: e.target.value }))}
            >
              <option value="">همه دسته‌بندی‌ها</option>
              {(options.categories || []).map((c) => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="reports-field">
            <label htmlFor="report-product">محصول</label>
            <select
              id="report-product"
              value={filters.product}
              onChange={(e) => setFilters((prev) => ({ ...prev, product: e.target.value }))}
            >
              <option value="">همه محصولات</option>
              {(options.products || []).map((p) => (
                <option key={p.id} value={String(p.id)}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="reports-field">
            <label htmlFor="report-payment-method">روش پرداخت</label>
            <select
              id="report-payment-method"
              value={filters.payment_method}
              onChange={(e) => setFilters((prev) => ({ ...prev, payment_method: e.target.value }))}
            >
              {(options.payment_methods || []).map((pm) => (
                <option key={pm.value || 'all'} value={pm.value}>{pm.label}</option>
              ))}
            </select>
          </div>
          <div className="reports-field">
            <label htmlFor="report-expense-scope">حوزه هزینه</label>
            <select
              id="report-expense-scope"
              value={filters.expense_scope}
              onChange={(e) => setFilters((prev) => ({ ...prev, expense_scope: e.target.value }))}
            >
              {(options.expense_scopes || []).map((sc) => (
                <option key={sc.value} value={sc.value}>{sc.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="reports-filter-actions">
          <button type="submit" className="primary-button" disabled={loading} data-testid="reports-apply-filters">
            اعمال فیلتر
          </button>
          <button type="button" className="secondary-button" onClick={handleResetFilters} disabled={loading} data-testid="reports-reset-filters">
            پاک‌سازی فیلترها
          </button>
        </div>
      </form>

      {loading && (
        <div className="reports-state-box" role="status" aria-live="polite" data-testid="reports-loading">
          <p>در حال محاسبه گزارش مالی و تجمیع داده‌ها…</p>
        </div>
      )}

      {!loading && error && (
        <div className="reports-state-box error" role="alert" data-testid="reports-error">
          <p>{error}</p>
          <button type="button" className="secondary-button" onClick={() => loadReport(appliedFilters)}>
            تلاش مجدد
          </button>
        </div>
      )}

      {!loading && !error && report && (
        <>
          {/* Rolling Headline KPIs */}
          <div className="reports-kpi-grid" aria-label="خلاصه فروش روزانه، هفتگی و ماهانه">
            <article className="reports-kpi-card">
              <span className="reports-kpi-label">فروش خالص امروز ({report.headline.tehran_today_label})</span>
              <strong className="reports-kpi-value" data-testid="kpi-today-sales">
                {formatTomanEN(report.headline.today_sales_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">{report.headline.today_purchase_count} خرید فعال</span>
            </article>
            <article className="reports-kpi-card">
              <span className="reports-kpi-label">فروش خالص ۷ روز اخیر</span>
              <strong className="reports-kpi-value" data-testid="kpi-weekly-sales">
                {formatTomanEN(report.headline.weekly_sales_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">{report.headline.weekly_purchase_count} خرید فعال</span>
            </article>
            <article className="reports-kpi-card">
              <span className="reports-kpi-label">فروش خالص ماه جاری شمسی</span>
              <strong className="reports-kpi-value" data-testid="kpi-monthly-sales">
                {formatTomanEN(report.headline.monthly_sales_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">{report.headline.monthly_purchase_count} خرید فعال</span>
            </article>
            <article className="reports-kpi-card">
              <span className="reports-kpi-label">میانگین هر خرید (بازه انتخابی)</span>
              <strong className="reports-kpi-value" data-testid="kpi-avg-purchase">
                {formatTomanEN(report.sales.average_purchase_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">
                از {report.sales.active_purchase_count} خرید فعال (کل: {report.sales.total_purchase_count})
              </span>
            </article>
          </div>

          {/* Operating Balance Overview */}
          <div className="reports-kpi-grid" aria-label="فروش در برابر هزینه‌ها و تراز عملیاتی تقریبی">
            <article className="reports-kpi-card">
              <span className="reports-kpi-label">فروش خالص بازه انتخابی</span>
              <strong className="reports-kpi-value" data-testid="period-net-sales">
                {formatTomanEN(report.operating_overview.net_sales_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">
                مقایسه با دوره قبل: {report.comparison.net_sales_delta_toman >= 0 ? '+' : ''}
                {formatTomanEN(report.comparison.net_sales_delta_toman)} تومان
                {report.comparison.net_sales_delta_percent !== null
                  ? ` (${report.comparison.net_sales_delta_percent}%)`
                  : ''}
              </span>
            </article>
            <article className="reports-kpi-card">
              <span className="reports-kpi-label">هزینه‌های فعال کافه</span>
              <strong className="reports-kpi-value" data-testid="period-cafe-expenses">
                {formatTomanEN(report.expenses.cafe_expenses_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">{report.expenses.cafe_expenses_count} سند هزینه فعال</span>
            </article>
            <article className="reports-kpi-card">
              <span className="reports-kpi-label">هزینه‌های فعال رویدادها</span>
              <strong className="reports-kpi-value" data-testid="period-event-expenses">
                {formatTomanEN(report.expenses.event_expenses_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">{report.expenses.event_expenses_count} سند هزینه فعال</span>
            </article>
            <article className="reports-kpi-card highlight">
              <span className="reports-kpi-label">تراز عملیاتی تقریبی</span>
              <strong
                className={`reports-kpi-value ${report.operating_overview.approximate_operating_balance_toman >= 0 ? 'positive' : 'negative'}`}
                data-testid="period-operating-balance"
              >
                {formatTomanEN(report.operating_overview.approximate_operating_balance_toman)} تومان
              </strong>
              <span className="reports-kpi-meta">
                تخفیف‌ها: {formatTomanEN(report.sales.total_discount_toman)} | استردادها: {formatTomanEN(report.sales.refunded_amount_toman)}
              </span>
            </article>
          </div>

          <div className="reports-disclaimer" role="note" data-testid="operating-balance-disclaimer">
            <strong>توضیح شفاف تراز عملیاتی تقریبی:</strong> {report.operating_overview.disclaimer}
          </div>

          {/* Empty state notice if both sales & expenses are 0 */}
          {report.sales.total_purchase_count === 0 && report.expenses.total_expenses_count === 0 && (
            <div className="reports-state-box" data-testid="reports-empty">
              <p>در بازه و فیلترهای انتخاب‌شده هیچ تراکنش فروش یا هزینه فعالی ثبت نشده است.</p>
            </div>
          )}

          {/* Charts & Breakdowns Row 1 */}
          <div className="reports-two-col">
            <article className="reports-panel">
              <h2>روند روزانه فروش در برابر هزینه‌ها</h2>
              <div className="reports-legend">
                <span className="reports-legend-item">
                  <span className="reports-legend-dot" style={{ background: '#1c456b' }} />
                  فروش خالص
                </span>
                <span className="reports-legend-item">
                  <span className="reports-legend-dot" style={{ background: '#b45309' }} />
                  هزینه‌های فعال
                </span>
              </div>
              {report.daily_trend.length === 0 ? (
                <p className="reports-kpi-meta">داده‌ای برای نمایش روند روزانه وجود ندارد.</p>
              ) : (
                <div className="reports-bar-list">
                  {report.daily_trend.slice(-10).map((day) => (
                    <div key={day.date} className="reports-bar-row">
                      <div className="reports-bar-header">
                        <strong>{day.date_jalali}</strong>
                        <span>
                          فروش: {formatTomanEN(day.net_sales_toman)} | هزینه: {formatTomanEN(day.expenses_toman)}
                        </span>
                      </div>
                      <div className="reports-bar-track" title={`فروش: ${formatTomanEN(day.net_sales_toman)} تومان`}>
                        <div
                          className="reports-bar-fill"
                          style={{ width: `${Math.min(100, Math.round((day.net_sales_toman / maxDailyValue) * 100))}%` }}
                        />
                      </div>
                      <div className="reports-bar-track" title={`هزینه: ${formatTomanEN(day.expenses_toman)} تومان`}>
                        <div
                          className="reports-bar-fill expense"
                          style={{ width: `${Math.min(100, Math.round((day.expenses_toman / maxDailyValue) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="reports-panel">
              <h2>تفکیک روش‌های پرداخت و استردادها</h2>
              <div className="reports-bar-list">
                {report.payment_breakdown.map((pm) => (
                  <div key={pm.method} className="reports-bar-row">
                    <div className="reports-bar-header">
                      <strong>{pm.label}</strong>
                      <span>
                        {formatTomanEN(pm.amount_toman)} تومان ({pm.share_percent}%) · {pm.entry_count} تراکنش
                      </span>
                    </div>
                    <div className="reports-bar-track">
                      <div className="reports-bar-fill accent" style={{ width: `${Math.min(100, pm.share_percent)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="reports-kpi-meta">
                تعداد خریدهای با پرداخت ترکیبی: <strong>{report.mixed_purchase_count}</strong> |
                استرداد کامل: <strong>{report.sales.refunds_and_cancellations.full_refund_count}</strong> |
                استرداد جزئی: <strong>{report.sales.refunds_and_cancellations.partial_refund_count}</strong> |
                تسویه‌نشده: <strong>{report.sales.refunds_and_cancellations.unpaid_count}</strong>
              </p>
            </article>
          </div>

          {/* Charts & Breakdowns Row 2 */}
          <div className="reports-two-col">
            <article className="reports-panel">
              <h2>پرفروش‌ترین محصولات</h2>
              {report.top_products.length === 0 ? (
                <p className="reports-kpi-meta">در این بازه فروش محصولی ثبت نشده است.</p>
              ) : (
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        <th>محصول</th>
                        <th>دسته‌بندی</th>
                        <th>تعداد</th>
                        <th>فروش خالص (تومان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.top_products.map((p) => (
                        <tr key={`${p.product_name}-${p.category_name}`}>
                          <td><strong>{p.product_name}</strong></td>
                          <td>{p.category_name}</td>
                          <td>{p.quantity_sold}</td>
                          <td><bdi>{formatTomanEN(p.net_toman)}</bdi></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>

            <article className="reports-panel">
              <h2>پرفروش‌ترین دسته‌بندی‌ها و ساعات شلوغ</h2>
              {report.top_categories.length === 0 ? (
                <p className="reports-kpi-meta">داده‌ای برای دسته‌بندی‌ها در این بازه ثبت نشده است.</p>
              ) : (
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        <th>دسته‌بندی</th>
                        <th>تعداد قلم</th>
                        <th>فروش خالص (تومان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.top_categories.map((c) => (
                        <tr key={c.category_name}>
                          <td><strong>{c.category_name}</strong></td>
                          <td>{c.quantity_sold}</td>
                          <td><bdi>{formatTomanEN(c.net_toman)}</bdi></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {report.peak_hour && (
                <p className="reports-kpi-meta">
                  <strong>ساعت اوج فروش (تهران):</strong> {report.peak_hour.label} ({report.peak_hour.purchase_count} خرید)
                </p>
              )}
              {report.busy_hours.length > 0 && (
                <div className="reports-bar-list">
                  {report.busy_hours.slice(0, 6).map((h) => (
                    <div key={h.hour} className="reports-bar-row">
                      <div className="reports-bar-header">
                        <span>{h.label}</span>
                        <span>{h.purchase_count} خرید · {formatTomanEN(h.net_sales_toman)} تومان</span>
                      </div>
                      <div className="reports-bar-track">
                        <div
                          className="reports-bar-fill"
                          style={{ width: `${Math.min(100, Math.round((h.purchase_count / maxHourCount) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>

          {/* Expense Breakdown by Category */}
          <article className="reports-panel">
            <h2>تفکیک هزینه‌های فعال بر اساس دسته‌بندی</h2>
            {report.expenses.by_category.length === 0 ? (
              <p className="reports-kpi-meta">در این بازه هزینه فعالی ثبت نشده است.</p>
            ) : (
              <div className="reports-table-wrap">
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>دسته‌بندی هزینه</th>
                      <th>حوزه</th>
                      <th>تعداد سند</th>
                      <th>مبلغ کل (تومان)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.expenses.by_category.map((ec) => (
                      <tr key={`${ec.category_id}-${ec.scope}`}>
                        <td><strong>{ec.category_name}</strong></td>
                        <td>{ec.scope_label}</td>
                        <td>{ec.count}</td>
                        <td><bdi>{formatTomanEN(ec.total_toman)}</bdi></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </>
      )}
    </section>
  );
}
