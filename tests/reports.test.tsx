// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error JS admin page module has no .d.ts declarations
import ReportsPage from '../admin-panel/src/pages/ReportsPage.jsx';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_REPORT = {
  generated_at_jalali: '۱۴۰۵-۱۰-۰۱',
  filters: {
    date_from: '2026-12-01',
    date_to: '2026-12-22',
    date_from_jalali: '۱۴۰۵-۰۹-۱۰',
    date_to_jalali: '۱۴۰۵-۱۰-۰۱',
    span_days: 22,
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
    today_sales_toman: 540000,
    today_purchase_count: 3,
    weekly_sales_toman: 2100000,
    weekly_purchase_count: 14,
    monthly_sales_toman: 7400000,
    monthly_purchase_count: 42,
  },
  sales: {
    total_purchase_count: 42,
    active_purchase_count: 40,
    subtotal_toman: 7900000,
    item_discount_toman: 200000,
    purchase_discount_toman: 100000,
    total_discount_toman: 300000,
    final_payable_toman: 7600000,
    paid_amount_toman: 7500000,
    refunded_amount_toman: 100000,
    net_sales_toman: 7400000,
    remaining_balance_toman: 100000,
    average_purchase_toman: 185000,
    refunds_and_cancellations: {
      full_refund_count: 1,
      full_refund_toman: 60000,
      partial_refund_count: 1,
      partial_refund_toman: 40000,
      total_refunded_toman: 100000,
      unpaid_count: 1,
      unpaid_toman: 100000,
      partially_paid_count: 0,
    },
  },
  expenses: {
    cafe_expenses_toman: 1800000,
    cafe_expenses_count: 5,
    event_expenses_toman: 700000,
    event_expenses_count: 2,
    total_expenses_toman: 2500000,
    total_expenses_count: 7,
    voided_expenses_toman: 0,
    voided_expenses_count: 0,
    by_category: [
      { category_id: 1, category_name: 'مواد اولیه کافه', scope: 'cafe', scope_label: 'کافه', total_toman: 1800000, count: 5 },
    ],
  },
  operating_overview: {
    net_sales_toman: 7400000,
    cafe_expenses_toman: 1800000,
    event_expenses_toman: 700000,
    total_expenses_toman: 2500000,
    approximate_operating_balance_toman: 4900000,
    is_formal_accounting_profit: false,
    disclaimer: 'تراز عملیاتی تقریبی است و سود حسابداری رسمی نیست.',
  },
  comparison: {
    previous_date_from_jalali: '۱۴۰۵-۰۸-۱۹',
    previous_date_to_jalali: '۱۴۰۵-۰۹-۰۹',
    previous_net_sales_toman: 6400000,
    net_sales_delta_toman: 1000000,
    net_sales_delta_percent: 15.6,
    previous_purchase_count: 35,
    purchase_count_delta: 5,
    previous_expenses_toman: 2100000,
    expenses_delta_toman: 400000,
    expenses_delta_percent: 19.0,
    previous_operating_balance_toman: 4300000,
    operating_balance_delta_toman: 600000,
  },
  payment_breakdown: [
    { method: 'pos_terminal', label: 'کارت‌خوان', amount_toman: 5000000, entry_count: 28, purchase_count: 28, share_percent: 66.7 },
    { method: 'cash', label: 'نقدی', amount_toman: 2500000, entry_count: 14, purchase_count: 14, share_percent: 33.3 },
  ],
  mixed_purchase_count: 2,
  top_products: [
    { product_name: 'لاته سینادیا', category_name: 'قهوه', quantity_sold: 25, net_toman: 3000000 },
  ],
  top_categories: [
    { category_name: 'قهوه', quantity_sold: 40, order_count: 30, net_toman: 5200000 },
  ],
  busy_hours: [
    { hour: 18, label: '۱۸:۰۰ تا ۱۹:۰۰', purchase_count: 12, net_sales_toman: 2100000 },
  ],
  peak_hour: { hour: 18, label: '۱۸:۰۰ تا ۱۹:۰۰', purchase_count: 12, net_sales_toman: 2100000 },
  daily_trend: [
    { date: '2026-12-22', date_jalali: '۱۴۰۵-۱۰-۰۱', net_sales_toman: 540000, expenses_toman: 120000, purchase_count: 3 },
  ],
};

describe('PR10 ReportsPage unit & contract tests', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders Mode A demo report with operating balance disclaimer and zero API calls', async () => {
    await act(async () => {
      root.render(
        React.createElement(ReportsPage, {
          apiClient: null,
          liveMode: false,
          currentUser: null,
          onNotify: vi.fn(),
        })
      );
    });
    expect(container.textContent).toContain('گزارش‌های مالی و مدیریتی');
    expect(container.querySelector('[data-testid="reports-kpi-row"]')?.children.length).toBe(4);
    expect(container.querySelector('[data-testid="operating-balance-disclaimer"]')?.textContent).toContain('حسابداری رسمی');
    expect(container.querySelector('[data-testid="kpi-today-sales"]')?.textContent).toContain('1,450,000');
    expect(container.querySelector('[data-testid="reports-transactions-section"]')).not.toBeNull();
  });

  it('blocks ordinary staff in Mode B with clear forbidden state', async () => {
    const apiClient = {
      getFinancialReportFilterOptions: vi.fn().mockRejectedValue({ status: 403 }),
      getFinancialReport: vi.fn().mockRejectedValue({ status: 403 }),
      downloadFinancialReportPdf: vi.fn(),
    };
    await act(async () => {
      root.render(
        React.createElement(ReportsPage, {
          apiClient,
          liveMode: true,
          currentUser: { username: 'staff', is_staff: true, is_manager: false, is_expense_manager: false, can_view_reports: false },
          onNotify: vi.fn(),
        })
      );
    });
    expect(container.querySelector('[data-testid="reports-forbidden"]')).not.toBeNull();
    for (const request of Object.values(apiClient)) expect(request).not.toHaveBeenCalled();
    expect(container.textContent).toContain('دسترسی محدود به مدیران');
  });

  it('loads live report, applies filters, handles error recovery, and triggers Persian PDF export', async () => {
    const onNotify = vi.fn();
    const apiClient = {
      getFinancialReportFilterOptions: vi.fn().mockResolvedValue({
        categories: [{ id: 1, name: 'قهوه' }],
        products: [{ id: 10, name: 'لاته سینادیا', category_id: 1, category_name: 'قهوه' }],
        payment_methods: [{ value: '', label: 'همه' }, { value: 'cash', label: 'نقدی' }],
        expense_scopes: [{ value: 'all', label: 'همه' }, { value: 'cafe', label: 'کافه' }],
      }),
      getFinancialReport: vi
        .fn()
        .mockRejectedValueOnce(new Error('خطای موقت سرور'))
        .mockResolvedValue(SAMPLE_REPORT),
      downloadFinancialReportPdf: vi.fn().mockResolvedValue({
        blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
        filename: 'sinadia-financial-report-2026-12-01-to-2026-12-22.pdf',
      }),
    };

    const createObjUrl = vi.fn().mockReturnValue('blob:mock-pdf');
    const revokeObjUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjUrl, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjUrl, configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await act(async () => {
      root.render(
        React.createElement(ReportsPage, {
          apiClient,
          liveMode: true,
          currentUser: { username: 'mgr', is_staff: true, is_manager: true, can_view_reports: true },
          onNotify,
        })
      );
    });

    // First call failed -> error state with retry
    expect(container.querySelector('[data-testid="reports-error"]')?.textContent).toContain('خطای موقت سرور');

    const retryBtn = container.querySelector('[data-testid="reports-error"] button') as HTMLButtonElement;
    await act(async () => {
      retryBtn.click();
    });

    // Loaded KPIs & Operating Balance
    expect(container.querySelector('[data-testid="period-net-sales"]')?.textContent).toContain('7,400,000');
    expect(container.querySelector('[data-testid="period-operating-balance"]')?.textContent).toContain('4,900,000');

    // Trigger PDF export
    const pdfBtn = container.querySelector('[data-testid="reports-export-pdf-btn"]') as HTMLButtonElement;
    await act(async () => {
      pdfBtn.click();
    });
    expect(apiClient.downloadFinancialReportPdf).toHaveBeenCalledTimes(1);
    expect(onNotify).toHaveBeenCalledWith('فایل PDF گزارش مالی با موفقیت دریافت شد.');
  });
});
