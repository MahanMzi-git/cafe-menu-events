// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
// @ts-expect-error Admin panel page is plain JSX without .d.ts declarations
import SalesRegister from '../admin-panel/src/pages/SalesRegister.jsx';
// @ts-expect-error Admin panel component is plain JSX without .d.ts declarations
import CustomerCrmPanel from '../admin-panel/src/components/CustomerCrmPanel.jsx';
// @ts-expect-error Admin panel component is plain JSX without .d.ts declarations
import CampaignManagerPanel from '../admin-panel/src/components/CampaignManagerPanel.jsx';
// @ts-expect-error Admin panel page is plain JSX without .d.ts declarations
import Management from '../admin-panel/src/pages/Management.jsx';
// @ts-expect-error Admin panel service is plain JS without .d.ts declarations
import { nav } from '../admin-panel/src/services/content.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof HTMLDialogElement !== 'undefined') {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '');
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open');
    };
  }
}

const SAMPLE_MENU = [
  { id: 1, name: 'اسپرسو', category: 10, price: 190000, available: true },
  { id: 2, name: 'کیک هویج', category: 20, price: 240000, available: true },
];
const SAMPLE_CATS = [
  { id: 10, name: 'اسپرسو بار' },
  { id: 20, name: 'کیک و دسر' },
];

describe('PR08 Simple Sales & Customer Foundation (Restaurant Workflow Removed)', () => {
  let container: HTMLDivElement | null = null;
  let root: ReturnType<typeof createRoot> | null = null;

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    if (container) {
      container.remove();
      container = null;
    }
  });

  function renderEl(el: React.ReactElement) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(el);
    });
    return container;
  }

  it('removes kitchen and restaurant POS routes from admin navigation', () => {
    const ids = nav.map((n: { id: string }) => n.id);
    expect(ids).toContain('sales');
    expect(ids).not.toContain('pos');
    expect(ids).not.toContain('kitchen');
  });

  it('completes an anonymous purchase with split payment in SalesRegister and shows receipt confirmation', async () => {
    const onNotify = vi.fn();
    const host = renderEl(
      <SalesRegister
        menu={SAMPLE_MENU}
        categories={SAMPLE_CATS}
        apiClient={null}
        liveMode={false}
        currentUser={{ username: 'staff', is_superuser: false }}
        onNotify={onNotify}
      />
    );

    // Add espresso twice (380,000) and cake once (240,000) -> 620,000
    act(() => {
      (host.querySelector('[data-testid="sales-menu-item-1"]') as HTMLButtonElement).click();
      (host.querySelector('[data-testid="sales-menu-item-1"]') as HTMLButtonElement).click();
      (host.querySelector('[data-testid="sales-menu-item-2"]') as HTMLButtonElement).click();
    });

    expect(host.querySelector('[data-testid="sales-menu-item-1"]')?.textContent).toContain('×2');
    expect(host.querySelector('[data-testid="sales-final-payable"]')?.textContent).toContain('620,000');

    // Add a second payment row for split payment
    act(() => {
      (host.querySelector('[data-testid="sales-add-payment-row"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="sales-payment-amount-1"]')).not.toBeNull();

    // Submit purchase
    await act(async () => {
      (host.querySelector('[data-testid="sales-submit-purchase"]') as HTMLButtonElement).click();
    });

    expect(host.querySelector('[data-testid="sales-receipt-confirmation"]')?.textContent).toContain('SIN-000001');
    expect(host.querySelector('[data-testid="sales-purchase-history"]')?.textContent).toContain('خرید ناشناس');
  });

  it('filters Cafe Menu items by numeric category IDs using custom SelectMenu', () => {
    const host = renderEl(
      <Management
        type="menu"
        data={{
          categories: SAMPLE_CATS,
          eventCategories: [],
          menu: SAMPLE_MENU,
          events: [],
          collections: [],
        }}
        edit={vi.fn()}
        remove={vi.fn()}
        patch={vi.fn()}
        details={vi.fn()}
        move={vi.fn()}
        manageCategories={vi.fn()}
      />
    );

    const trigger = host.querySelector('[role="combobox"]') as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    act(() => {
      trigger.click();
    });
    const options = Array.from(host.querySelectorAll('[role="option"]')) as HTMLButtonElement[];
    const cakeCat = options.find((o) => o.textContent?.includes('کیک و دسر'));
    expect(cakeCat).toBeDefined();
    act(() => {
      cakeCat!.click();
    });

    const listText = host.querySelector('.record-list')?.textContent || '';
    expect(listText).toContain('کیک هویج');
    expect(listText).not.toContain('اسپرسو');
  });

  it('F-05: displays 60-day inactive threshold, handles manager threshold updates & error states, and hides settings for staff', async () => {
    const onSaveSettings = vi.fn().mockRejectedValueOnce(new Error('خطای سرور در ذخیره')).mockResolvedValueOnce(undefined);
    const onFilterChange = vi.fn();
    const crmData = {
      summary: {
        total_customers: 12,
        new_customers: 3,
        returning_customers: 4,
        inactive_customers: 2,
        inactive_threshold_days: 60,
      },
      pagination: { page: 1, page_size: 20, total_filtered: 1, total_pages: 1 },
      customers: [
        {
          id: 7,
          name: 'مریم کاظمی',
          phone: '09151234567',
          metrics: {
            successful_purchase_count: 2,
            total_spent_toman: 420000,
            average_purchase_toman: 210000,
            last_visit_at: '2026-09-01T10:00:00Z',
            loyalty_stamps: 2,
            loyalty_threshold: 5,
            inactive_threshold_days: 60,
            rewards_earned: 0,
            is_returning: true,
            is_inactive: true,
            inactivity_reason: 'بیش از 60 روز از آخرین خرید موفق گذشته است (80 روز)',
          },
        },
      ],
    };

    // Staff cannot see manager threshold form
    const staffHost = renderEl(
      <CustomerCrmPanel
        crmData={crmData}
        loyaltySettings={{ threshold_purchases: 5, inactive_customer_days: 60 }}
        isManager={false}
        liveMode={true}
        crmFilter="inactive"
        crmQuery=""
        crmPage={1}
        crmLoading={false}
        crmError=""
        onFilterChange={onFilterChange}
        onQueryChange={vi.fn()}
        onPageChange={vi.fn()}
        onSaveSettings={onSaveSettings}
        onOpenHistory={vi.fn()}
      />
    );
    expect(staffHost.querySelector('[data-testid="crm-threshold-form"]')).toBeNull();
    expect(staffHost.querySelector('[data-testid="crm-inactive-badge-7"]')).not.toBeNull();
    expect(staffHost.querySelector('[data-testid="crm-inactive-reason-7"]')?.textContent).toContain('60 روز');

    act(() => root!.unmount());
    root = null;
    container!.remove();
    container = null;

    // Manager sees 60-day threshold, gets visible error on API failure, and succeeds on retry
    const mgrHost = renderEl(
      <CustomerCrmPanel
        crmData={crmData}
        loyaltySettings={{ threshold_purchases: 5, inactive_customer_days: 60 }}
        isManager={true}
        liveMode={true}
        crmFilter="all"
        crmQuery=""
        crmPage={1}
        crmLoading={false}
        crmError=""
        onFilterChange={onFilterChange}
        onQueryChange={vi.fn()}
        onPageChange={vi.fn()}
        onSaveSettings={onSaveSettings}
        onOpenHistory={vi.fn()}
      />
    );
    expect(mgrHost.querySelector('[data-testid="crm-configured-threshold-badge"]')?.textContent).toContain('60');
    const form = mgrHost.querySelector('[data-testid="crm-threshold-form"]') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mgrHost.querySelector('[data-testid="crm-threshold-error"]')?.textContent).toContain('خطای سرور');

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSaveSettings).toHaveBeenCalledWith({ inactive_customer_days: 60, threshold_purchases: 5 });
    expect(mgrHost.querySelector('[data-testid="crm-threshold-success"]')).not.toBeNull();
  });

  it('F-07: requires backend preview before campaign activation and only activates upon explicit manager confirmation', async () => {
    const previewDiscountCampaign = vi.fn().mockResolvedValue({
      preview: {
        campaign: {
          id: 9,
          name: 'کمپین تست',
          description: 'تخفیف ۱۵٪',
          discount_type: 'percentage',
          percentage: 15,
          fixed_amount_toman: 0,
          stackable: false,
          is_active: false,
        },
        eligible_count: 1,
        ineligible_count: 1,
        eligible_items: [{ id: 1, name: 'اسپرسو', price_toman: 190000 }],
        ineligible_items: [{ id: 2, name: 'کیک هویج', reason_label: 'مستثنی در سطح محصول' }],
        sample_calculation: { subtotal_toman: 190000, total_discount_toman: 28500, final_payable_toman: 161500 },
        validation_warnings: [],
        blocking_errors: [],
        can_activate: true,
        preview_token: 'signed-preview-token-abc',
      },
    });
    const updateDiscountCampaign = vi.fn().mockResolvedValue({ campaign: { id: 9, is_active: true } });
    const onReload = vi.fn().mockResolvedValue(undefined);

    const host = renderEl(
      <CampaignManagerPanel
        campaigns={[
          {
            id: 9,
            name: 'کمپین تست',
            description: 'تخفیف ۱۵٪',
            scope: 'purchase',
            discount_type: 'percentage',
            percentage: 15,
            fixed_amount_toman: 0,
            stackable: false,
            is_active: false,
            status_code: 'inactive',
          },
        ]}
        menu={SAMPLE_MENU}
        categories={SAMPLE_CATS}
        isManager={true}
        liveMode={true}
        apiClient={{ previewDiscountCampaign, updateDiscountCampaign, createDiscountCampaign: vi.fn() }}
        onReload={onReload}
        onNotify={vi.fn()}
      />
    );

    // Clicking preview calls backend preview API and does NOT activate
    await act(async () => {
      (host.querySelector('[data-testid="campaign-preview-btn-9"]') as HTMLButtonElement).click();
    });
    expect(previewDiscountCampaign).toHaveBeenCalledWith({ campaign_id: 9 });
    expect(updateDiscountCampaign).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="campaign-preview-sample"]')?.textContent).toContain('161,500');

    // Clicking explicit confirmation activates the campaign with server-issued preview_token
    await act(async () => {
      (host.querySelector('[data-testid="campaign-confirm-activate-btn"]') as HTMLButtonElement).click();
    });
    expect(updateDiscountCampaign).toHaveBeenCalledWith(9, {
      is_active: true,
      preview_token: 'signed-preview-token-abc',
    });
    expect(onReload).toHaveBeenCalled();
  });

  it('PR-A1: sends explicit settlement_mode for campaign & unpaid checkouts and blocks blank custom mode', async () => {
    const createSalesPurchase = vi.fn().mockResolvedValue({
      purchase: {
        id: 501,
        receipt_code: 'SIN-000501',
        financial_status: 'paid',
        payment_method_summary: 'cash',
        final_payable_toman: 171000,
        paid_amount_toman: 171000,
        remaining_balance_toman: 0,
        items: [],
        payments: [{ id: 1, method: 'cash', amount_toman: 171000 }],
        audit_logs: [],
      },
    });
    const apiClient = {
      listSalesPurchases: vi.fn().mockResolvedValue({
        purchases: [],
        summary: { successful_purchase_count: 0, net_sales_toman: 0, average_purchase_toman: 0 },
        pagination: { page: 1, page_size: 12, total_filtered: 0, total_pages: 1 },
      }),
      listDiscountCampaigns: vi.fn().mockResolvedValue({
        campaigns: [
          {
            id: 42,
            name: 'کمپین تست ۱۰٪',
            scope: 'purchase',
            discount_type: 'percentage',
            percentage: 10,
            is_active: true,
            is_currently_valid: true,
          },
        ],
      }),
      listSalesCustomers: vi.fn().mockResolvedValue({ customers: [] }),
      getCustomerMetrics: vi.fn().mockResolvedValue({ customers: [], summary: {}, pagination: {} }),
      createSalesPurchase,
    };

    const host = renderEl(
      <SalesRegister
        menu={SAMPLE_MENU}
        categories={SAMPLE_CATS}
        apiClient={apiClient}
        liveMode={true}
        currentUser={{ username: 'mgr', is_manager: true, is_superuser: false }}
        onNotify={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });

    // Add espresso and choose explicit cash full settlement
    act(() => {
      (host.querySelector('[data-testid="sales-menu-item-1"]') as HTMLButtonElement).click();
      (host.querySelector('[data-testid="sales-settlement-mode-cash"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="sales-settlement-summary"]')?.textContent).toContain('تسویه کامل نقدی');

    await act(async () => {
      (host.querySelector('[data-testid="sales-submit-purchase"]') as HTMLButtonElement).click();
    });
    expect(createSalesPurchase).toHaveBeenCalledTimes(1);
    const [cashPayload] = createSalesPurchase.mock.calls[0];
    expect(cashPayload.settlement_mode).toBe('cash');
    expect(cashPayload.payments).toBeUndefined();

    // Custom mode with blank amount must show error and NOT submit
    act(() => {
      (host.querySelector('[data-testid="sales-menu-item-1"]') as HTMLButtonElement).click();
      (host.querySelector('[data-testid="sales-settlement-mode-custom"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (host.querySelector('[data-testid="sales-submit-purchase"]') as HTMLButtonElement).click();
    });
    expect(createSalesPurchase).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('حداقل یک مبلغ پرداختی');

    // Explicit unpaid mode submits settlement_mode='unpaid' with no payments array
    act(() => {
      (host.querySelector('[data-testid="sales-settlement-mode-unpaid"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="sales-unpaid-notice"]')).not.toBeNull();
    await act(async () => {
      (host.querySelector('[data-testid="sales-submit-purchase"]') as HTMLButtonElement).click();
    });
    expect(createSalesPurchase).toHaveBeenCalledTimes(2);
    const [unpaidPayload] = createSalesPurchase.mock.calls[1];
    expect(unpaidPayload.settlement_mode).toBe('unpaid');
    expect(unpaidPayload.payments).toBeUndefined();
  });

  it('PR-A2: manager can void an unpaid purchase with reason and voided controls disappear', async () => {
    const unpaidPurchase = {
      id: 77,
      receipt_code: 'SIN-000077',
      is_anonymous: true,
      customer_name_snapshot: '',
      customer_phone_snapshot: '',
      financial_status: 'unpaid',
      payment_method_summary: 'unpaid',
      final_payable_toman: 190000,
      paid_amount_toman: 0,
      refunded_amount_toman: 0,
      remaining_balance_toman: 190000,
      items: [{ id: 1, menu_item_id: 1, product_name_snapshot: 'اسپرسو سینگل', quantity: 1, final_line_toman: 190000 }],
      payments: [],
      audit_logs: [],
    };
    const voidedPurchase = {
      ...unpaidPurchase,
      financial_status: 'voided',
      remaining_balance_toman: 0,
      current_revision: 2,
      audit_logs: [
        {
          id: 9,
          action: 'voided',
          revision_number: 2,
          reason: 'انصراف مشتری پیش از پرداخت',
          amount_delta_toman: -190000,
          actor_username: 'mgr',
        },
      ],
    };
    const voidSalesPurchase = vi.fn().mockResolvedValue({ purchase: voidedPurchase });
    const apiClient = {
      listSalesPurchases: vi.fn().mockResolvedValue({
        purchases: [unpaidPurchase],
        summary: { successful_purchase_count: 0, net_sales_toman: 0, average_purchase_toman: 0 },
        pagination: { page: 1, page_size: 8, total_filtered: 1, total_pages: 1 },
      }),
      listDiscountCampaigns: vi.fn().mockResolvedValue({ campaigns: [] }),
      getSalesCustomerMetrics: vi.fn().mockResolvedValue({ customers: [], summary: {}, pagination: {} }),
      getLoyaltySettings: vi.fn().mockResolvedValue({ loyalty_settings: { threshold_purchases: 5, inactive_customer_days: 60 } }),
      voidSalesPurchase,
    };

    const host = renderEl(
      <SalesRegister
        menu={SAMPLE_MENU}
        categories={SAMPLE_CATS}
        apiClient={apiClient}
        liveMode={true}
        currentUser={{ username: 'mgr', is_manager: true, is_superuser: false }}
        onNotify={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => {
      (host.querySelector('[data-testid="sales-details-btn-77"]') as HTMLButtonElement).click();
    });
    const openVoidBtn = document.body.querySelector('[data-testid="sales-open-void-btn"]') as HTMLButtonElement;
    expect(openVoidBtn).not.toBeNull();

    act(() => {
      openVoidBtn.click();
    });
    const reasonInput = document.body.querySelector('#void-reason') as HTMLInputElement;
    expect(reasonInput).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(reasonInput, 'انصراف مشتری پیش از پرداخت');
      reasonInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      const form = document.body.querySelector('[data-testid="sales-void-form"]') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(voidSalesPurchase).toHaveBeenCalledWith(77, { reason: 'انصراف مشتری پیش از پرداخت' });
    expect(document.body.querySelector('[data-testid="sales-details-modal"]')?.textContent).toContain('باطل‌شده');
    expect(document.body.querySelector('[data-testid="sales-open-void-btn"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="sales-open-correct-btn"]')).toBeNull();
  });

  it('PR-A3: manager can edit item quantity, purchase discount, and note in Purchase Correction UI', async () => {
    const basePurchase = {
      id: 88,
      receipt_code: 'SIN-000088',
      is_anonymous: true,
      customer_name_snapshot: '',
      customer_phone_snapshot: '',
      note: 'یادداشت اولیه',
      financial_status: 'paid',
      payment_method_summary: 'pos_terminal',
      purchase_discount_percent: 0,
      discount_details: { manual_purchase_discount_percent: 0 },
      final_payable_toman: 190000,
      paid_amount_toman: 190000,
      refunded_amount_toman: 0,
      remaining_balance_toman: 0,
      items: [
        {
          id: 10,
          menu_item_id: 1,
          product_name_snapshot: 'اسپرسو سینگل',
          unit_price_toman_snapshot: 190000,
          quantity: 1,
          discount_percent: 0,
          final_line_toman: 190000,
        },
      ],
      payments: [{ id: 1, method: 'pos_terminal', amount_toman: 190000 }],
      audit_logs: [],
    };
    const correctedPurchase = {
      ...basePurchase,
      final_payable_toman: 342000,
      remaining_balance_toman: 152000,
      financial_status: 'partially_paid',
      current_revision: 2,
      note: 'اصلاح تعداد به ۲ عدد',
    };
    const correctSalesPurchase = vi.fn().mockResolvedValue({ purchase: correctedPurchase });
    const apiClient = {
      listSalesPurchases: vi.fn().mockResolvedValue({
        purchases: [basePurchase],
        summary: { successful_purchase_count: 1, net_sales_toman: 190000, average_purchase_toman: 190000 },
        pagination: { page: 1, page_size: 8, total_filtered: 1, total_pages: 1 },
      }),
      listDiscountCampaigns: vi.fn().mockResolvedValue({ campaigns: [] }),
      getSalesCustomerMetrics: vi.fn().mockResolvedValue({ customers: [], summary: {}, pagination: {} }),
      getLoyaltySettings: vi.fn().mockResolvedValue({ loyalty_settings: { threshold_purchases: 5, inactive_customer_days: 60 } }),
      correctSalesPurchase,
    };

    const host = renderEl(
      <SalesRegister
        menu={SAMPLE_MENU}
        categories={SAMPLE_CATS}
        apiClient={apiClient}
        liveMode={true}
        currentUser={{ username: 'mgr', is_manager: true, is_superuser: false }}
        onNotify={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => {
      (host.querySelector('[data-testid="sales-details-btn-88"]') as HTMLButtonElement).click();
    });
    act(() => {
      (document.body.querySelector('[data-testid="sales-open-correct-btn"]') as HTMLButtonElement).click();
    });
    act(() => {
      (document.body.querySelector('[data-testid="sales-correct-inc-1"]') as HTMLButtonElement).click();
    });
    expect(document.body.querySelector('[data-testid="sales-correct-qty-1"]')?.textContent).toBe('2');

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const discInput = document.body.querySelector('#correct-purchase-discount') as HTMLInputElement;
    const reasonInput = document.body.querySelector('#correct-reason') as HTMLInputElement;
    const noteInput = document.body.querySelector('#correct-note') as HTMLInputElement;
    act(() => {
      setter?.call(discInput, '10');
      discInput.dispatchEvent(new Event('input', { bubbles: true }));
      setter?.call(reasonInput, 'مشتری یک اسپرسو اضافه کرد');
      reasonInput.dispatchEvent(new Event('input', { bubbles: true }));
      setter?.call(noteInput, 'اصلاح تعداد به ۲ عدد');
      noteInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      const form = document.body.querySelector('[data-testid="sales-correct-form"]') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(correctSalesPurchase).toHaveBeenCalledWith(88, {
      reason: 'مشتری یک اسپرسو اضافه کرد',
      note: 'اصلاح تعداد به ۲ عدد',
      purchase_discount_percent: 10,
      items: [{ menu_item_id: 1, quantity: 2, discount_percent: 0 }],
    });
  });

  it('PR-A3 Finding 1: note-only correction omits items and purchase_discount_percent and preserves deleted items', async () => {
    const purchaseWithDeletedItem = {
      id: 89,
      receipt_code: 'SIN-000089',
      is_anonymous: true,
      note: 'یادداشت قدیم',
      financial_status: 'paid',
      payment_method_summary: 'pos_terminal',
      purchase_discount_percent: 0,
      discount_details: { manual_purchase_discount_percent: 0 },
      final_payable_toman: 350000,
      paid_amount_toman: 350000,
      refunded_amount_toman: 0,
      remaining_balance_toman: 0,
      items: [
        {
          id: 11,
          menu_item_id: 1,
          product_name_snapshot: 'اسپرسو سینگل',
          unit_price_toman_snapshot: 150000,
          quantity: 1,
          discount_percent: 0,
          discount_source: '',
          final_line_toman: 150000,
        },
        {
          id: 12,
          menu_item_id: null,
          product_name_snapshot: 'محصول حذف‌شده قدیمی',
          unit_price_toman_snapshot: 200000,
          quantity: 1,
          discount_percent: 0,
          discount_source: '',
          final_line_toman: 200000,
        },
      ],
      payments: [{ id: 2, method: 'pos_terminal', amount_toman: 350000 }],
      audit_logs: [],
    };
    const correctSalesPurchase = vi.fn().mockResolvedValue({
      purchase: { ...purchaseWithDeletedItem, note: 'یادداشت جدید بدون تغییر اقلام', current_revision: 2 },
    });
    const apiClient = {
      listSalesPurchases: vi.fn().mockResolvedValue({
        purchases: [purchaseWithDeletedItem],
        summary: { successful_purchase_count: 1, net_sales_toman: 350000, average_purchase_toman: 350000 },
        pagination: { page: 1, page_size: 8, total_filtered: 1, total_pages: 1 },
      }),
      listDiscountCampaigns: vi.fn().mockResolvedValue({ campaigns: [] }),
      getSalesCustomerMetrics: vi.fn().mockResolvedValue({ customers: [], summary: {}, pagination: {} }),
      getLoyaltySettings: vi.fn().mockResolvedValue({ loyalty_settings: { threshold_purchases: 5, inactive_customer_days: 60 } }),
      correctSalesPurchase,
    };

    const host = renderEl(
      <SalesRegister
        menu={SAMPLE_MENU}
        categories={SAMPLE_CATS}
        apiClient={apiClient}
        liveMode={true}
        currentUser={{ username: 'mgr', is_manager: true, is_superuser: false }}
        onNotify={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => {
      (host.querySelector('[data-testid="sales-details-btn-89"]') as HTMLButtonElement).click();
    });
    act(() => {
      (document.body.querySelector('[data-testid="sales-open-correct-btn"]') as HTMLButtonElement).click();
    });

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const reasonInput = document.body.querySelector('#correct-reason') as HTMLInputElement;
    const noteInput = document.body.querySelector('#correct-note') as HTMLInputElement;
    act(() => {
      setter?.call(reasonInput, 'اصلاح فقط توضیح فاکتور');
      reasonInput.dispatchEvent(new Event('input', { bubbles: true }));
      setter?.call(noteInput, 'یادداشت جدید بدون تغییر اقلام');
      noteInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      const form = document.body.querySelector('[data-testid="sales-correct-form"]') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    // Must NOT include items or purchase_discount_percent on note-only edit
    expect(correctSalesPurchase).toHaveBeenCalledWith(89, {
      reason: 'اصلاح فقط توضیح فاکتور',
      note: 'یادداشت جدید بدون تغییر اقلام',
    });
  });

  it('PR-A3 Finding 2: stackable item-level campaign discount is not seeded as manual line discount', async () => {
    const campaignPurchase = {
      id: 90,
      receipt_code: 'SIN-000090',
      is_anonymous: true,
      note: '',
      financial_status: 'paid',
      payment_method_summary: 'pos_terminal',
      purchase_discount_percent: 0,
      discount_details: { manual_purchase_discount_percent: 0, campaign_stackable: true },
      campaign_snapshot: {
        campaign_id: 5,
        name: 'کمپین تجمیعی ۲۰٪',
        scope: 'product',
        discount_type: 'percentage',
        percentage: 20,
        stackable: true,
      },
      final_payable_toman: 152000,
      paid_amount_toman: 152000,
      refunded_amount_toman: 0,
      remaining_balance_toman: 0,
      items: [
        {
          id: 13,
          menu_item_id: 1,
          product_name_snapshot: 'اسپرسو سینگل',
          unit_price_toman_snapshot: 190000,
          quantity: 1,
          discount_percent: 20,
          discount_source: 'کمپین: کمپین تجمیعی ۲۰٪ (20%)',
          final_line_toman: 152000,
        },
      ],
      payments: [{ id: 3, method: 'pos_terminal', amount_toman: 152000 }],
      audit_logs: [],
    };
    const correctSalesPurchase = vi.fn().mockResolvedValue({ purchase: { ...campaignPurchase, current_revision: 2 } });
    const apiClient = {
      listSalesPurchases: vi.fn().mockResolvedValue({
        purchases: [campaignPurchase],
        summary: { successful_purchase_count: 1, net_sales_toman: 152000, average_purchase_toman: 152000 },
        pagination: { page: 1, page_size: 8, total_filtered: 1, total_pages: 1 },
      }),
      listDiscountCampaigns: vi.fn().mockResolvedValue({ campaigns: [] }),
      getSalesCustomerMetrics: vi.fn().mockResolvedValue({ customers: [], summary: {}, pagination: {} }),
      getLoyaltySettings: vi.fn().mockResolvedValue({ loyalty_settings: { threshold_purchases: 5, inactive_customer_days: 60 } }),
      correctSalesPurchase,
    };

    const host = renderEl(
      <SalesRegister
        menu={SAMPLE_MENU}
        categories={SAMPLE_CATS}
        apiClient={apiClient}
        liveMode={true}
        currentUser={{ username: 'mgr', is_manager: true, is_superuser: false }}
        onNotify={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => {
      (host.querySelector('[data-testid="sales-details-btn-90"]') as HTMLButtonElement).click();
    });
    act(() => {
      (document.body.querySelector('[data-testid="sales-open-correct-btn"]') as HTMLButtonElement).click();
    });

    // Line discount input must be seeded to 0 (manual), NOT 20 (campaign)
    const discInput = document.body.querySelector('[data-testid="sales-correct-disc-1"]') as HTMLInputElement;
    expect(discInput.value).toBe('0');

    act(() => {
      (document.body.querySelector('[data-testid="sales-correct-inc-1"]') as HTMLButtonElement).click();
    });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const reasonInput = document.body.querySelector('#correct-reason') as HTMLInputElement;
    act(() => {
      setter?.call(reasonInput, 'افزایش تعداد با حفظ کمپین تجمیعی');
      reasonInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      const form = document.body.querySelector('[data-testid="sales-correct-form"]') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(correctSalesPurchase).toHaveBeenCalledWith(90, {
      reason: 'افزایش تعداد با حفظ کمپین تجمیعی',
      note: '',
      items: [{ menu_item_id: 1, quantity: 2, discount_percent: 0 }],
    });
  });

  it('PR-A4: blocks unavailable items for staff, requires manager override checkbox, and supports history search', async () => {
    const menuWithUnavail = [
      ...SAMPLE_MENU,
      { id: 3, name: 'تیرامیسو ناموجود', price: 220000, category: 1, available: false, image: '' },
    ];
    const createSalesPurchase = vi.fn().mockResolvedValue({
      purchase: {
        id: 99,
        receipt_code: 'SIN-000099',
        financial_status: 'paid',
        payment_method_summary: 'complementary',
        final_payable_toman: 0,
        paid_amount_toman: 0,
        remaining_balance_toman: 0,
        items: [],
        payments: [],
        audit_logs: [],
      },
    });
    const listSalesPurchases = vi.fn().mockResolvedValue({
      purchases: [],
      summary: { successful_purchase_count: 0, net_sales_toman: 0, average_purchase_toman: 0 },
      pagination: { page: 1, page_size: 8, total_filtered: 0, total_pages: 1 },
    });
    const apiClient = {
      listSalesPurchases,
      listDiscountCampaigns: vi.fn().mockResolvedValue({ campaigns: [] }),
      getSalesCustomerMetrics: vi.fn().mockResolvedValue({ customers: [], summary: {}, pagination: {} }),
      getLoyaltySettings: vi.fn().mockResolvedValue({ loyalty_settings: { threshold_purchases: 5, inactive_customer_days: 60 } }),
      createSalesPurchase,
    };

    const host = renderEl(
      <SalesRegister
        menu={menuWithUnavail}
        categories={SAMPLE_CATS}
        apiClient={apiClient}
        liveMode={true}
        currentUser={{ username: 'mgr', is_manager: true, is_superuser: false }}
        onNotify={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host.querySelector('[data-testid="sales-unavailable-badge-3"]')?.textContent).toContain('ناموجود');

    // Add unavailable item as manager -> warning box appears, submit blocked until checkbox checked
    act(() => {
      (host.querySelector('[data-testid="sales-menu-item-3"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="sales-unavailable-override-box"]')).not.toBeNull();
    await act(async () => {
      (host.querySelector('[data-testid="sales-submit-purchase"]') as HTMLButtonElement).click();
    });
    expect(createSalesPurchase).not.toHaveBeenCalled();

    // Check override checkbox and submit -> sends allow_unavailable_override: true
    act(() => {
      (host.querySelector('[data-testid="sales-unavailable-override-checkbox"]') as HTMLInputElement).click();
    });
    await act(async () => {
      (host.querySelector('[data-testid="sales-submit-purchase"]') as HTMLButtonElement).click();
    });
    expect(createSalesPurchase).toHaveBeenCalledTimes(1);
    expect(createSalesPurchase.mock.calls[0][0].allow_unavailable_override).toBe(true);

    // History search input triggers listSalesPurchases with q
    const searchInput = host.querySelector('[data-testid="sales-history-search"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(searchInput, 'SIN-000099');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    expect(listSalesPurchases.mock.calls.some((call) => call[0]?.q === 'SIN-000099')).toBe(true);
  });
});
