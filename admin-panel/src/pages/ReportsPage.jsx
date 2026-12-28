import { ActiveFilters, offsetDate } from '../components/FilterBar.jsx';
import { formatJalaliDisplay, toFaDigits } from '../services/jalali.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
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

const DEMO_TRANSACTIONS = [
  {
    id: 1,
    receipt_code: 'SND-1001',
    created_at_jalali: '۱۴۰۵-۱۰-۰۱',
    customer_name_snapshot: 'مشتری حضوری',
    payment_method_summary: 'pos_terminal',
    financial_status: 'paid',
    final_payable_toman: 240000,
    total_discount_toman: 0,
  },
  {
    id: 2,
    receipt_code: 'SND-1002',
    created_at_jalali: '۱۴۰۵-۰۹-۳۰',
    customer_name_snapshot: 'سارا محمدی',
    payment_method_summary: 'mixed',
    financial_status: 'paid',
    final_payable_toman: 385000,
    total_discount_toman: 25000,
  },
];

const PAYMENT_LABELS = {
  pos_terminal: 'کارت‌خوان',
  cash: 'نقدی',
  card_to_card: 'کارت‌به‌کارت',
  mixed: 'ترکیبی',
  unpaid: 'پرداخت‌نشده',
};

const STATUS_LABELS = {
  paid: { label: 'تسویه‌شده', tone: 'positive' },
  partially_paid: { label: 'پرداخت جزئی', tone: 'gold' },
  unpaid: { label: 'پرداخت‌نشده', tone: 'neutral' },
  partially_refunded: { label: 'استرداد جزئی', tone: 'gold' },
  refunded: { label: 'مستردشده', tone: 'danger' },
};

function shortAxisAmount(val) {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}K`;
  return String(val);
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
  const [activePreset, setActivePreset] = useState('30d');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);
  const filterToggleRef = useRef(null);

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
  const [hoveredDay, setHoveredDay] = useState(null);
  const [showAllProducts, setShowAllProducts] = useState(false);

  // Section E: Paginated Transaction Details
  const [txRows, setTxRows] = useState(liveMode ? [] : DEMO_TRANSACTIONS);
  const [txPage, setTxPage] = useState(1);
  const [txTotalPages, setTxTotalPages] = useState(1);
  const [txTotalCount, setTxTotalCount] = useState(liveMode ? 0 : DEMO_TRANSACTIONS.length);
  const [txLoading, setTxLoading] = useState(false);

  const canViewReports = !liveMode || Boolean(
    currentUser?.can_view_reports ||
    currentUser?.is_manager ||
    currentUser?.is_expense_manager ||
    currentUser?.is_superuser
  );

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (appliedFilters.date_from) n += 1;
    if (appliedFilters.date_to) n += 1;
    if (appliedFilters.category) n += 1;
    if (appliedFilters.product) n += 1;
    if (appliedFilters.payment_method) n += 1;
    if (appliedFilters.expense_scope && appliedFilters.expense_scope !== 'all') n += 1;
    return n;
  }, [appliedFilters]);

  const loadFilterOptions = useCallback(async () => {
    if (!liveMode || !apiClient) return;
    try {
      const opts = await apiClient.getFinancialReportFilterOptions();
      if (opts) setOptions(opts);
    } catch (err) {
      if (err?.status === 403) setForbidden(true);
    }
  }, [apiClient, liveMode]);

  const reportRequest = useRef(0);
  const loadReport = useCallback(async (queryParams) => {
    if (!liveMode || !apiClient) {
      setReport(DEMO_REPORT);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    setForbidden(false);
    const ticket = ++reportRequest.current;
    try {
      const data = await apiClient.getFinancialReport(queryParams);
      if (ticket !== reportRequest.current) return;
      setReport(data);
    } catch (err) {
      if (ticket !== reportRequest.current) return;
      if (err?.status === 403) {
        setForbidden(true);
        setReport(null);
      } else {
        setError(err?.message || 'دریافت گزارش مالی با خطا مواجه شد.');
      }
    } finally {
      if (ticket === reportRequest.current) setLoading(false);
    }
  }, [apiClient, liveMode]);

  const [txError, setTxError] = useState(false);
  const txRequest = useRef(0);
  const loadTransactions = useCallback(async (queryParams, pageNum) => {
    if (!liveMode || !apiClient || typeof apiClient.listSalesPurchases !== 'function') {
      setTxRows(DEMO_TRANSACTIONS);
      setTxTotalPages(1);
      setTxTotalCount(DEMO_TRANSACTIONS.length);
      return;
    }
    setTxLoading(true);
    setTxError(false);
    const ticket = ++txRequest.current;
    try {
      const params = { ...queryParams, report_filters: 1, page: pageNum, page_size: 8 };
      const res = await apiClient.listSalesPurchases(params, { suppressExpiryCallback: true });
      if (ticket !== txRequest.current) return;
      const pagination = res?.pagination ?? res;
      setTxRows(res?.purchases || []);
      setTxTotalPages(pagination?.total_pages || 1);
      setTxTotalCount(pagination?.total_filtered ?? (res?.purchases?.length || 0));
    } catch {
      if (ticket === txRequest.current) {
        setTxRows([]);
        setTxTotalCount(0);
        setTxError(true);
      }
    } finally {
      if (ticket === txRequest.current) setTxLoading(false);
    }
  }, [apiClient, liveMode]);

  useEffect(() => {
    if (canViewReports) loadFilterOptions();
  }, [canViewReports, loadFilterOptions]);

  useEffect(() => {
    if (canViewReports) loadReport(appliedFilters);
  }, [appliedFilters, loadReport, canViewReports]);

  useEffect(() => {
    if (canViewReports && !forbidden) {
      loadTransactions(appliedFilters, txPage);
    }
  }, [appliedFilters, txPage, forbidden, loadTransactions, canViewReports]);

  function removeFilter(key) {
    const next = { ...appliedFilters, [key]: key === 'expense_scope' ? 'all' : '' };
    if (key.startsWith('date_')) setActivePreset(!next.date_from && !next.date_to ? '30d' : 'custom');
    setTxPage(1);
    setAppliedFilters(next);
    setFilters(next);
  }
  const displayDate = date => /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(date) ? formatJalaliDisplay(date) : toFaDigits(date);
  const activeItems = [
    ['date_from', 'از', displayDate(appliedFilters.date_from)],
    ['date_to', 'تا', displayDate(appliedFilters.date_to)],
    ['category', 'دسته', options.categories?.find(c => String(c.id) === appliedFilters.category)?.name],
    ['product', 'محصول', options.products?.find(c => String(c.id) === appliedFilters.product)?.name],
    ['payment_method', 'پرداخت', options.payment_methods?.find(m => m.value === appliedFilters.payment_method)?.label],
    ['expense_scope', 'هزینه', options.expense_scopes?.find(m => m.value === appliedFilters.expense_scope)?.label],
  ].map(([key, label, caption]) => ({ label, remove: () => removeFilter(key),
    value: appliedFilters[key] && appliedFilters[key] !== 'all' && (caption || appliedFilters[key]) }));

  const handleApplyFilters = (e) => {
    e.preventDefault();
    setActivePreset('custom');
    setTxPage(1);
    setAppliedFilters({ ...filters });
    setFiltersOpen(false);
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
    setActivePreset('30d');
    setFilters(empty);
    setTxPage(1);
    setAppliedFilters(empty);
  };

  const applyPreset = (presetKey, daysBack) => {
    setActivePreset(presetKey);
    const next = {
      ...appliedFilters,
      date_from: offsetDate(daysBack),
      date_to: offsetDate(0),
    };
    setFilters(next);
    setTxPage(1);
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
        setError(err?.message || 'تولید فایل PDF گزارش با خطا مواجه شد.');
      }
    } finally {
      setExportingPdf(false);
    }
  };

  // Prepare clean chart series: prefer active days, keep up to 10 most recent points for readable axes
  const chartSeries = useMemo(() => {
    const raw = report?.daily_trend || [];
    if (!raw.length) return [];
    const active = raw.filter((d) => (d.net_sales_toman || 0) > 0 || (d.expenses_toman || 0) > 0);
    const source = active.length >= 2 ? active : raw;
    return source.slice(-10);
  }, [report]);

  const chartMax = useMemo(() => {
    if (!chartSeries.length) return 100000;
    const peak = Math.max(
      ...chartSeries.map((d) => Math.max(d.net_sales_toman || 0, d.expenses_toman || 0))
    );
    return Math.max(peak, 100000);
  }, [chartSeries]);

  const visibleProducts = useMemo(() => {
    const list = report?.top_products || [];
    return showAllProducts ? list : list.slice(0, 5);
  }, [report, showAllProducts]);

  if (forbidden || (liveMode && !canViewReports)) {
    return (
      <section className="sn-page" aria-labelledby="reports-heading">
        <div className="sn-state forbidden" role="alert" data-testid="reports-forbidden">
          <Icon name="chart" size={32} />
          <h2 id="reports-heading" className="sn-page-title">دسترسی محدود به مدیران</h2>
          <p className="sn-page-subtitle">
            مشاهده گزارش‌های مالی و دریافت خروجی PDF فقط برای مدیران فروش، مدیران هزینه یا کارکنان دارای مجوز گزارش‌گیری مجاز است.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="sn-page" aria-labelledby="reports-heading" data-testid="reports-page">
      {/* Clean Page Header */}
      <header className="sn-page-header">
        <div className="sn-page-title-wrap">
          <h2 id="reports-heading" className="sn-page-title">گزارش‌های مالی و مدیریتی</h2>
          <p className="sn-page-subtitle">نمای یکپارچه فروش، هزینه‌های کافه و رویدادها و روندهای عملیاتی</p>
        </div>
        <div className="sn-page-actions">
          {report && (
            <span className="sn-period-pill" data-testid="reports-active-period">
              <Icon name="calendar" size={16} />
              <span>{report.filters.date_from_jalali} تا {report.filters.date_to_jalali}</span>
            </span>
          )}
          <button
            type="button"
            className="sn-btn sn-btn-primary"
            onClick={handleExportPdf}
            disabled={loading || exportingPdf}
            data-testid="reports-export-pdf-btn"
          >
            <Icon name="download" size={18} />
            <span>{exportingPdf ? 'در حال تهیه PDF…' : 'خروجی PDF فارسی'}</span>
          </button>
        </div>
      </header>

      {/* Compact Filter Toolbar (Advanced Filters open in a true accessible Modal Drawer) */}
      <div className="sn-toolbar" role="region" aria-label="فیلترهای گزارش مالی">
        <div className="sn-toolbar-row">
          <div className="sn-presets" role="group" aria-label="بازه‌های زمانی سریع">
            <button
              type="button"
              className={`sn-chip ${activePreset === 'today' ? 'active' : ''}`}
              aria-pressed={activePreset === 'today'}
              onClick={() => applyPreset('today', 0)}
            >
              امروز
            </button>
            <button
              type="button"
              className={`sn-chip ${activePreset === '7d' ? 'active' : ''}`}
              aria-pressed={activePreset === '7d'}
              onClick={() => applyPreset('7d', 6)}
            >
              ۷ روز اخیر
            </button>
            <button
              type="button"
              className={`sn-chip ${activePreset === '30d' ? 'active' : ''}`}
              aria-pressed={activePreset === '30d'}
              onClick={() => applyPreset('30d', 29)}
            >
              ۳۰ روز اخیر
            </button>
          </div>

          <div className="rep-filter-actions">
            <button
              ref={filterToggleRef}
              type="button"
              className="sn-btn sn-btn-sm"
              aria-haspopup="dialog"
              aria-expanded={filtersOpen}
              onClick={() => { setFilters(appliedFilters); setFiltersOpen(true); }}
              data-testid="reports-toggle-filters"
            >
              <span>فیلترهای پیشرفته{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
              <Icon name="down" size={16} />
            </button>
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="sn-btn sn-btn-sm"
                onClick={handleResetFilters}
                disabled={loading}
                data-testid="reports-reset-filters"
              >
                پاک کردن همه
              </button>
            )}
          </div>
        </div>
        <ActiveFilters items={activeItems} restore={() => filterToggleRef.current?.focus()} />
      </div>

      {loading && (
        <div className="sn-state" role="status" aria-live="polite" data-testid="reports-loading">
          <p>در حال محاسبه شاخص‌های مالی…</p>
        </div>
      )}

      {!loading && error && (
        <div className="sn-state error" role="alert" data-testid="reports-error">
          <p>{error}</p>
          <button type="button" className="sn-btn" onClick={() => loadReport(appliedFilters)}>
            تلاش مجدد
          </button>
        </div>
      )}

      {!loading && !error && report && (
        <>
          {/* Section A — Financial Overview (Strict 4 Primary KPIs) */}
          <div className="sn-kpi-grid" aria-label="شاخص‌های اصلی مالی" data-testid="reports-kpi-row">
            <article className="sn-kpi-card is-primary">
              <span className="sn-kpi-label">فروش خالص دوره</span>
              <strong className="sn-kpi-value" data-testid="period-net-sales">
                <bdi>{formatTomanEN(report.sales.net_sales_toman)}</bdi>
                <span className="sn-kpi-unit">تومان</span>
              </strong>
              <span className="sn-kpi-meta">
                {report.comparison.net_sales_delta_percent !== null && (
                  <span className={report.comparison.net_sales_delta_toman >= 0 ? 'sn-delta-up' : 'sn-delta-down'}>
                    {report.comparison.net_sales_delta_toman >= 0 ? '+' : ''}
                    {report.comparison.net_sales_delta_percent}%
                  </span>
                )}
                <span>نسبت به دوره قبل</span>
              </span>
            </article>

            <article className="sn-kpi-card is-gold">
              <span className="sn-kpi-label">مجموع هزینه‌های فعال</span>
              <strong className="sn-kpi-value" data-testid="period-total-expenses">
                <bdi>{formatTomanEN(report.expenses.total_expenses_toman)}</bdi>
                <span className="sn-kpi-unit">تومان</span>
              </strong>
              <span className="sn-kpi-meta">
                کافه: <bdi>{formatTomanEN(report.expenses.cafe_expenses_toman)}</bdi> · رویداد: <bdi>{formatTomanEN(report.expenses.event_expenses_toman)}</bdi>
              </span>
            </article>

            <article className="sn-kpi-card">
              <span className="sn-kpi-label">تعداد خریدهای موفق</span>
              <strong className="sn-kpi-value" data-testid="period-purchase-count">
                <bdi>{report.sales.active_purchase_count}</bdi>
                <span className="sn-kpi-unit">فاکتور</span>
              </strong>
              <span className="sn-kpi-meta">
                تخفیف: <bdi>{formatTomanEN(report.sales.total_discount_toman)}</bdi> · استرداد: <bdi>{formatTomanEN(report.sales.refunded_amount_toman)}</bdi>
              </span>
            </article>

            <article className="sn-kpi-card">
              <span className="sn-kpi-label">میانگین هر خرید</span>
              <strong className="sn-kpi-value" data-testid="kpi-avg-purchase">
                <bdi>{formatTomanEN(report.sales.average_purchase_toman)}</bdi>
                <span className="sn-kpi-unit">تومان</span>
              </strong>
              <span className="sn-kpi-meta">
                {report.peak_hour ? `اوج فروش: ${report.peak_hour.label}` : 'بر اساس خریدهای فعال'}
              </span>
            </article>
          </div>

          {/* Secondary Operating Balance + Rolling Pulse Band */}
          <div className="rep-secondary-strip" aria-label="تراز عملیاتی تقریبی و فروش جاری">
            <div className="rep-sec-item">
              <span className="rep-sec-label">تراز عملیاتی تقریبی (فروش خالص منهای هزینه‌ها)</span>
              <strong
                className={`rep-sec-val ${report.operating_overview.approximate_operating_balance_toman >= 0 ? 'positive' : 'negative'}`}
                data-testid="period-operating-balance"
              >
                <bdi>{formatTomanEN(report.operating_overview.approximate_operating_balance_toman)}</bdi> تومان
              </strong>
            </div>
            <div className="rep-sec-item">
              <span className="rep-sec-label">فروش امروز ({report.headline.tehran_today_label})</span>
              <strong className="rep-sec-val" data-testid="kpi-today-sales">
                <bdi>{formatTomanEN(report.headline.today_sales_toman)}</bdi> تومان
              </strong>
            </div>
            <div className="rep-sec-item">
              <span className="rep-sec-label">فروش ۷ روز اخیر</span>
              <strong className="rep-sec-val">
                <bdi>{formatTomanEN(report.headline.weekly_sales_toman)}</bdi> تومان
              </strong>
            </div>
            <div className="rep-sec-item">
              <span className="rep-sec-label">فروش ماه جاری شمسی</span>
              <strong className="rep-sec-val">
                <bdi>{formatTomanEN(report.headline.monthly_sales_toman)}</bdi> تومان
              </strong>
            </div>
          </div>

          <div className="sn-notice" role="note" data-testid="operating-balance-disclaimer">
            {report.operating_overview.disclaimer}
          </div>

          {/* Section B — Financial Trends (Responsive SVG Chart) */}
          <article className="sn-card" aria-labelledby="trends-heading">
            <div className="sn-card-header">
              <div>
                <h2 id="trends-heading" className="sn-card-title">روند فروش و هزینه‌ها</h2>
                <p className="sn-card-subtitle">مقایسه روزانه فروش خالص وصول‌شده و هزینه‌های فعال در بازه انتخابی</p>
              </div>
              <div className="rep-chart-legend" aria-label="راهنمای نمودار">
                <span className="rep-legend-item">
                  <span className="rep-legend-swatch" style={{ background: '#16325b' }} />
                  فروش خالص
                </span>
                <span className="rep-legend-item">
                  <span className="rep-legend-swatch" style={{ background: '#b58c44' }} />
                  هزینه‌های فعال
                </span>
              </div>
            </div>

            {chartSeries.length === 0 ? (
              <div className="sn-state" data-testid="reports-empty">
                <p>در بازه و فیلترهای انتخاب‌شده تراکنش مالی ثبت نشده است.</p>
              </div>
            ) : (
              <>
                <div className="rep-chart-shell" dir="ltr">
                  <svg
                    className="rep-chart-svg"
                    viewBox="0 0 720 240"
                    role="img"
                    aria-label="نمودار روند فروش و هزینه‌ها"
                  >
                    {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y = 195 - ratio * 165;
                      const tickVal = Math.round(chartMax * ratio);
                      return (
                        <g key={ratio}>
                          <line x1="56" y1={y} x2="704" y2={y} stroke="#e9e2d8" strokeDasharray={ratio === 0 ? undefined : '3 3'} />
                          <text x="48" y={y + 4} textAnchor="end" className="rep-chart-axis">
                            {shortAxisAmount(tickVal)}
                          </text>
                        </g>
                      );
                    })}
                    {chartSeries.map((day, idx) => {
                      const slotWidth = 640 / Math.max(chartSeries.length, 1);
                      const groupCenter = 60 + idx * slotWidth + slotWidth / 2;
                      const barW = Math.min(20, Math.max(8, slotWidth * 0.28));
                      const salesH = Math.max(day.net_sales_toman > 0 ? 4 : 0, (day.net_sales_toman / chartMax) * 165);
                      const expH = Math.max(day.expenses_toman > 0 ? 4 : 0, (day.expenses_toman / chartMax) * 165);
                      const shortDate = (day.date_jalali || day.date).slice(5);
                      return (
                        <g
                          key={day.date}
                          tabIndex={0}
                          role="graphics-symbol"
                          aria-label={`${day.date_jalali}: فروش ${formatTomanEN(day.net_sales_toman)} تومان، هزینه ${formatTomanEN(day.expenses_toman)} تومان`}
                          onMouseEnter={() => setHoveredDay(day)}
                          onMouseLeave={() => setHoveredDay(null)}
                          onFocus={() => setHoveredDay(day)}
                          onBlur={() => setHoveredDay(null)}
                        >
                          <rect
                            x={groupCenter - barW - 2}
                            y={195 - salesH}
                            width={barW}
                            height={salesH}
                            rx="4"
                            fill="#16325b"
                          />
                          <rect
                            x={groupCenter + 2}
                            y={195 - expH}
                            width={barW}
                            height={expH}
                            rx="4"
                            fill="#b58c44"
                          />
                          <text x={groupCenter} y="218" textAnchor="middle" className="rep-chart-axis">
                            {shortDate}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
                {hoveredDay && (
                  <div className="rep-chart-tooltip" role="status" aria-live="polite">
                    <strong>{hoveredDay.date_jalali}</strong>
                    <span>فروش خالص: <bdi>{formatTomanEN(hoveredDay.net_sales_toman)}</bdi> تومان ({hoveredDay.purchase_count} خرید)</span>
                    <span>هزینه‌های فعال: <bdi>{formatTomanEN(hoveredDay.expenses_toman)}</bdi> تومان</span>
                  </div>
                )}
              </>
            )}
          </article>

          {/* Section C — Payment & Expense Analysis */}
          <div className="sn-grid-2">
            <article className="sn-card" aria-labelledby="payments-heading">
              <div className="sn-card-header">
                <div>
                  <h2 id="payments-heading" className="sn-card-title">تحلیل روش‌های پرداخت</h2>
                  <p className="sn-card-subtitle">تفکیک واقعی دریافتی‌ها شامل پرداخت‌های ترکیبی</p>
                </div>
                <span className="sn-badge">{report.mixed_purchase_count} پرداخت ترکیبی</span>
              </div>
              <div className="rep-meter-list">
                {report.payment_breakdown.map((pm) => (
                  <div key={pm.method} className="rep-meter-row">
                    <div className="rep-meter-head">
                      <strong>{pm.label}</strong>
                      <span>
                        <bdi>{formatTomanEN(pm.amount_toman)}</bdi> تومان ({pm.share_percent}%)
                      </span>
                    </div>
                    <div className="rep-meter-track">
                      <div className="rep-meter-fill" style={{ width: `${Math.min(100, pm.share_percent)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="rep-meta-footer">
                <span>استرداد کامل: <strong>{report.sales.refunds_and_cancellations.full_refund_count}</strong></span>
                <span>استرداد جزئی: <strong>{report.sales.refunds_and_cancellations.partial_refund_count}</strong></span>
                <span>تسویه‌نشده: <strong>{report.sales.refunds_and_cancellations.unpaid_count}</strong></span>
              </div>
            </article>

            <article className="sn-card" aria-labelledby="expenses-heading">
              <div className="sn-card-header">
                <div>
                  <h2 id="expenses-heading" className="sn-card-title">تحلیل هزینه‌ها</h2>
                  <p className="sn-card-subtitle">سهم دسته‌بندی‌های کافه و رویداد از کل هزینه دوره</p>
                </div>
                <span className="sn-badge gold">{report.expenses.total_expenses_count} سند فعال</span>
              </div>
              {report.expenses.by_category.length === 0 ? (
                <p className="sn-page-subtitle">در این بازه هزینه فعالی ثبت نشده است.</p>
              ) : (
                <div className="rep-meter-list">
                  {report.expenses.by_category.map((ec) => {
                    const pct = report.expenses.total_expenses_toman > 0
                      ? Math.round((ec.total_toman / report.expenses.total_expenses_toman) * 100)
                      : 0;
                    return (
                      <div key={`${ec.category_id}-${ec.scope}`} className="rep-meter-row">
                        <div className="rep-meter-head">
                          <span>
                            <strong>{ec.category_name}</strong>{' '}
                            <span className="sn-badge neutral">{ec.scope_label}</span>
                          </span>
                          <span><bdi>{formatTomanEN(ec.total_toman)}</bdi> تومان ({pct}%)</span>
                        </div>
                        <div className="rep-meter-track">
                          <div className="rep-meter-fill gold" style={{ width: `${Math.min(100, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {report.expenses.voided_expenses_count > 0 && (
                <div className="rep-meta-footer">
                  <span>{report.expenses.voided_expenses_count} هزینه باطل‌شده از جمع کل کسر شده است.</span>
                </div>
              )}
            </article>
          </div>

          {/* Section D — Product & Category Performance */}
          <div className="sn-grid-2">
            <article className="sn-card" aria-labelledby="products-heading">
              <div className="sn-card-header">
                <div>
                  <h2 id="products-heading" className="sn-card-title">پرفروش‌ترین محصولات</h2>
                  <p className="sn-card-subtitle">بر اساس فروش خالص اقلام (بدون فاکتورهای مسترد کامل)</p>
                </div>
                {(report.top_products?.length || 0) > 5 && (
                  <button
                    type="button"
                    className="sn-btn sn-btn-sm"
                    onClick={() => setShowAllProducts((v) => !v)}
                  >
                    {showAllProducts ? 'نمایش خلاصه' : `مشاهده همه (${report.top_products.length})`}
                  </button>
                )}
              </div>
              {visibleProducts.length === 0 ? (
                <p className="sn-page-subtitle">در این بازه فروش محصولی ثبت نشده است.</p>
              ) : (
                <div className="sn-table-wrap">
                  <table className="sn-table">
                    <thead>
                      <tr>
                        <th>محصول</th>
                        <th>تعداد</th>
                        <th>فروش خالص (تومان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleProducts.map((p) => (
                        <tr key={`${p.product_name}-${p.category_name}`}>
                          <td>
                            <strong>{p.product_name}</strong>
                            <div><small className="sn-kpi-label">{p.category_name}</small></div>
                          </td>
                          <td><bdi>{p.quantity_sold}</bdi></td>
                          <td><strong><bdi>{formatTomanEN(p.net_toman)}</bdi></strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>

            <article className="sn-card" aria-labelledby="categories-heading">
              <div className="sn-card-header">
                <div>
                  <h2 id="categories-heading" className="sn-card-title">عملکرد دسته‌بندی‌ها</h2>
                  <p className="sn-card-subtitle">سهم هر دسته منو از فروش بازه انتخابی</p>
                </div>
              </div>
              {(report.top_categories?.length || 0) === 0 ? (
                <p className="sn-page-subtitle">داده‌ای برای دسته‌بندی‌ها ثبت نشده است.</p>
              ) : (
                <div className="sn-table-wrap">
                  <table className="sn-table">
                    <thead>
                      <tr>
                        <th>دسته‌بندی</th>
                        <th>تعداد قلم</th>
                        <th>فروش خالص (تومان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.top_categories.slice(0, 6).map((c) => (
                        <tr key={c.category_name}>
                          <td><strong>{c.category_name}</strong></td>
                          <td><bdi>{c.quantity_sold}</bdi></td>
                          <td><strong><bdi>{formatTomanEN(c.net_toman)}</bdi></strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          </div>

          {/* Section E — Paginated Transaction Details */}
          <article className="sn-card" aria-labelledby="tx-heading" data-testid="reports-transactions-section">
            <div className="sn-card-header">
              <div>
                <h2 id="tx-heading" className="sn-card-title">جزئیات تراکنش‌های فروش</h2>
                <p className="sn-card-subtitle">فهرست صفحه‌بندی‌شده فاکتورهای ثبت‌شده در بازه انتخابی ({txTotalCount} مورد)</p>
              </div>
            </div>

            {txError ? <div role="alert">دریافت تراکنش‌ها انجام نشد. <button type="button"
              onClick={() => loadTransactions(appliedFilters, txPage)}>تلاش مجدد</button></div> : txLoading ? (
              <div className="sn-state" role="status"><p>در حال بارگذاری تراکنش‌ها…</p></div>
            ) : txRows.length === 0 ? (
              <div className="sn-state"><p>تراکنشی مطابق فیلتر فعلی یافت نشد.</p></div>
            ) : (
              <>
                {/* Desktop / Tablet Table */}
                <div className="sn-table-wrap sn-table-desktop">
                  <table className="sn-table">
                    <thead>
                      <tr>
                        <th>کد رسید</th>
                        <th>مشتری</th>
                        <th>روش پرداخت</th>
                        <th>وضعیت</th>
                        <th>تخفیف (تومان)</th>
                        <th>مبلغ نهایی (تومان)</th>
                        <th>جزئیات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {txRows.map((tx) => {
                        const st = STATUS_LABELS[tx.financial_status] || { label: tx.financial_status, tone: 'neutral' };
                        return (
                          <tr key={tx.id}>
                            <td><strong><bdi>{tx.receipt_code}</bdi></strong></td>
                            <td>{tx.customer_name_snapshot || 'مشتری حضوری'}</td>
                            <td>{PAYMENT_LABELS[tx.payment_method_summary] || tx.payment_method_summary}</td>
                            <td><span className={`sn-badge ${st.tone}`}>{st.label}</span></td>
                            <td><bdi>{formatTomanEN(tx.total_discount_toman || 0)}</bdi></td>
                            <td><strong><bdi>{formatTomanEN(tx.final_payable_toman || 0)}</bdi></strong></td>
                            <td>
                              <button
                                type="button"
                                className="sn-btn sn-btn-sm"
                                onClick={() => setSelectedTx(tx)}
                                data-testid={`tx-detail-btn-${tx.receipt_code}`}
                              >
                                جزئیات
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Record Cards (< 768px) */}
                <div className="sn-mobile-list" aria-label="فهرست تراکنش‌ها در نمای موبایل">
                  {txRows.map((tx) => {
                    const st = STATUS_LABELS[tx.financial_status] || { label: tx.financial_status, tone: 'neutral' };
                    return (
                      <div key={tx.id} className="sn-mobile-item">
                        <div className="sn-mobile-item-head">
                          <strong><bdi>{tx.receipt_code}</bdi></strong>
                          <span className={`sn-badge ${st.tone}`}>{st.label}</span>
                        </div>
                        <div className="sn-mobile-item-row">
                          <span>مشتری</span>
                          <span>{tx.customer_name_snapshot || 'مشتری حضوری'}</span>
                        </div>
                        <div className="sn-mobile-item-row">
                          <span>پرداخت</span>
                          <span>{PAYMENT_LABELS[tx.payment_method_summary] || tx.payment_method_summary}</span>
                        </div>
                        <div className="sn-mobile-item-row">
                          <span>مبلغ نهایی</span>
                          <strong><bdi>{formatTomanEN(tx.final_payable_toman || 0)}</bdi> تومان</strong>
                        </div>
                        <button
                          type="button"
                          className="sn-btn sn-btn-sm"
                          onClick={() => setSelectedTx(tx)}
                        >
                          مشاهده جزئیات فاکتور
                        </button>
                      </div>
                    );
                  })}
                </div>

                {txTotalPages > 1 && (
                  <div className="sn-pagination">
                    <span className="sn-kpi-label">صفحه {txPage} از {txTotalPages}</span>
                    <div className="rep-filter-actions">
                      <button
                        type="button"
                        className="sn-btn sn-btn-sm"
                        disabled={txPage <= 1}
                        onClick={() => setTxPage((p) => p - 1)}
                      >
                        صفحه قبل
                      </button>
                      <button
                        type="button"
                        className="sn-btn sn-btn-sm"
                        disabled={txPage >= txTotalPages}
                        onClick={() => setTxPage((p) => p + 1)}
                      >
                        صفحه بعد
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </article>
        </>
      )}

      {/* Advanced Filters Modal Drawer */}
      {filtersOpen && (
        <Modal title="فیلترهای پیشرفته گزارش مالی" onClose={() => setFiltersOpen(false)}>
          <form onSubmit={handleApplyFilters} className="sn-modal-form" data-testid="reports-filter-drawer">
            <div className="sn-modal-body">
              <div className="sn-grid-2">
                <div className="sn-field">
                  <label htmlFor="report-date-from">از تاریخ (شمسی یا میلادی)</label>
                  <input
                    id="report-date-from"
                    type="text"
                    placeholder="مثلاً 1405-09-01"
                    value={filters.date_from}
                    onChange={(e) => setFilters((prev) => ({ ...prev, date_from: e.target.value }))}
                  />
                </div>
                <div className="sn-field">
                  <label htmlFor="report-date-to">تا تاریخ (شمسی یا میلادی)</label>
                  <input
                    id="report-date-to"
                    type="text"
                    placeholder="مثلاً 1405-10-01"
                    value={filters.date_to}
                    onChange={(e) => setFilters((prev) => ({ ...prev, date_to: e.target.value }))}
                  />
                </div>
                <div className="sn-field">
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
                <div className="sn-field">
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
                <div className="sn-field">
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
                <div className="sn-field">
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
            </div>
            <div className="sn-modal-footer">
              <button type="submit" className="sn-btn sn-btn-primary" disabled={loading} data-testid="reports-apply-filters">
                اعمال فیلتر
              </button>
              <button
                type="button"
                className="sn-btn"
                onClick={() => { handleResetFilters(); setFiltersOpen(false); }}
                disabled={loading}
              >
                بازنشانی
              </button>
              <button type="button" className="sn-btn" onClick={() => setFiltersOpen(false)}>
                بستن
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Transaction Detail Modal */}
      {selectedTx && (
        <Modal title={`جزئیات فاکتور ${selectedTx.receipt_code}`} small onClose={() => setSelectedTx(null)}>
          <div className="sn-modal-form" data-testid="tx-detail-modal">
            <div className="sn-modal-body">
              <dl className="sn-detail-dl">
                <div>
                  <dt>کد رسید</dt>
                  <dd><bdi>{selectedTx.receipt_code}</bdi></dd>
                </div>
                <div>
                  <dt>وضعیت مالی</dt>
                  <dd>{(STATUS_LABELS[selectedTx.financial_status] || { label: selectedTx.financial_status }).label}</dd>
                </div>
                <div>
                  <dt>مشتری</dt>
                  <dd>{selectedTx.customer_name_snapshot || 'مشتری حضوری'}</dd>
                </div>
                <div>
                  <dt>روش پرداخت</dt>
                  <dd>{PAYMENT_LABELS[selectedTx.payment_method_summary] || selectedTx.payment_method_summary}</dd>
                </div>
                <div>
                  <dt>مجموع تخفیف</dt>
                  <dd><bdi>{formatTomanEN(selectedTx.total_discount_toman || 0)}</bdi> تومان</dd>
                </div>
                <div>
                  <dt>مبلغ نهایی</dt>
                  <dd><bdi>{formatTomanEN(selectedTx.final_payable_toman || 0)}</bdi> تومان</dd>
                </div>
              </dl>
            </div>
            <div className="sn-modal-footer">
              <button type="button" className="sn-btn sn-btn-primary" onClick={() => setSelectedTx(null)}>
                بستن
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
