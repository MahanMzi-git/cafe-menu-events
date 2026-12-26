// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error Admin panel layout is plain JSX without .d.ts declarations
import Shell from '../admin-panel/src/layouts/Shell.jsx';
// @ts-expect-error Admin panel page is plain JSX without .d.ts declarations
import Dashboard from '../admin-panel/src/pages/Dashboard.jsx';
// @ts-expect-error Admin panel page is plain JSX without .d.ts declarations
import SalesRegister from '../admin-panel/src/pages/SalesRegister.jsx';
// @ts-expect-error Admin panel service is plain JS without .d.ts declarations
import { createAdminApiClient } from '../admin-panel/src/services/api.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EMPTY_DATA = {
  categories: [{ id: 1, name: 'قهوه' }],
  menu: [{ id: 1, name: 'اسپرسو سینگل', price: 190000, category: 1, available: true, featured: false }],
  events: [],
  collections: [],
  galleryItems: [],
  content: [],
};

const roots: Array<{ unmount: () => void }> = [];
afterEach(() => {
  act(() => {
    while (roots.length) roots.pop()?.unmount();
  });
  document.body.innerHTML = '';
});

function renderEl(el: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => {
    root.render(el);
  });
  return host;
}

describe('PR-OPS-CLEANUP: Shell notifications, Dashboard pill, Global Search, Subtitles & Cart Remove', () => {
  it('SYS-P2-01 & SYS-P3-04: hides fake notification reminders in Live Mode and shows contextual topbar subtitle', () => {
    const host = renderEl(
      <Shell page="sales" go={vi.fn()} data={EMPTY_DATA} openRecord={vi.fn()} isLiveMode={true}>
        <div>body</div>
      </Shell>
    );
    expect(host.querySelector('[data-testid="topbar-subtitle"]')?.textContent).toContain('صندوق فروش کافه');
    expect(host.querySelector('.notification-button i')).toBeNull();

    act(() => {
      (host.querySelector('.notification-button') as HTMLButtonElement).click();
    });
    const popover = host.querySelector('[data-testid="live-notifications-empty"]');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain('اعلان جدیدی برای نمایش وجود ندارد');
    expect(popover?.textContent).not.toContain('واحد نهایی قیمت‌های منو');
  });

  it('SYS-P2-02: hides demo-pill on Dashboard in Live Mode while keeping it in Mode A', () => {
    const liveHost = renderEl(
      <Dashboard data={EMPTY_DATA} go={vi.fn()} openRecord={vi.fn()} edit={vi.fn()} isLiveMode={true} />
    );
    expect(liveHost.querySelector('.demo-pill')).toBeNull();

    const demoHost = renderEl(
      <Dashboard data={EMPTY_DATA} go={vi.fn()} openRecord={vi.fn()} edit={vi.fn()} isLiveMode={false} />
    );
    expect(demoHost.querySelector('.demo-pill')).not.toBeNull();
  });

  it('SYS-P2-03: global search queries receipts, customers, and expenses in Live Mode and tolerates 403', async () => {
    vi.useFakeTimers();
    try {
      const apiClient = {
        listSalesPurchases: vi.fn().mockResolvedValue({
          purchases: [{ id: 12, receipt_code: 'SIN-000012', customer_name_snapshot: 'نیما' }],
        }),
        searchSalesCustomers: vi.fn().mockResolvedValue({
          customers: [{ id: 5, name: 'نیما اکبری', phone: '09151234567' }],
        }),
        listExpenses: vi.fn().mockRejectedValue(new Error('403 Forbidden')),
      };
      const go = vi.fn();
      const host = renderEl(
        <Shell page="dashboard" go={go} data={EMPTY_DATA} openRecord={vi.fn()} isLiveMode={true} apiClient={apiClient}>
          <div>body</div>
        </Shell>
      );
      act(() => {
        (host.querySelector('.search-toggle') as HTMLButtonElement).click();
      });
      const input = host.querySelector('#header-search-panel input') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      act(() => {
        setter?.call(input, 'نیما');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        vi.advanceTimersByTime(260);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(apiClient.listSalesPurchases).toHaveBeenCalledWith(
        { q: 'نیما', page_size: 4 },
        expect.objectContaining({ suppressExpiryCallback: true })
      );
      expect(apiClient.searchSalesCustomers).toHaveBeenCalledWith(
        { q: 'نیما', page_size: 4 },
        expect.objectContaining({ suppressExpiryCallback: true })
      );
      expect(host.textContent).toContain('SIN-000012');
      expect(host.textContent).toContain('نیما اکبری');
    } finally {
      vi.useRealTimers();
    }
  });

  it('SYS-P2-03: real createAdminApiClient does NOT invoke onSessionExpired when global search receives 403', async () => {
    vi.useFakeTimers();
    const onSessionExpired = vi.fn();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/manage/expenses/')) {
        return Promise.resolve({
          ok: false,
          status: 403,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ detail: 'Forbidden' }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () =>
          Promise.resolve(
            url.includes('/purchases/')
              ? { purchases: [{ id: 19, receipt_code: 'SIN-000019', customer_name_snapshot: 'آرش' }] }
              : { customers: [] }
          ),
      });
    });
    const prevFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const realClient = createAdminApiClient({ baseUrl: '/api/v1', onSessionExpired });
      const go = vi.fn();
      const host = renderEl(
        <Shell page="dashboard" go={go} data={EMPTY_DATA} openRecord={vi.fn()} isLiveMode={true} apiClient={realClient}>
          <div>body</div>
        </Shell>
      );
      act(() => {
        (host.querySelector('.search-toggle') as HTMLButtonElement).click();
      });
      const input = host.querySelector('#header-search-panel input') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      act(() => {
        setter?.call(input, 'آرش');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(host.querySelector('.search-count')?.textContent).toContain('در حال جست‌وجو');
      await act(async () => {
        vi.advanceTimersByTime(260);
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(onSessionExpired).not.toHaveBeenCalled();
      expect(host.textContent).toContain('SIN-000019');
      const resultBtn = Array.from(host.querySelectorAll('.search-results button')).find((b) =>
        b.textContent?.includes('SIN-000019')
      ) as HTMLButtonElement;
      expect(resultBtn).toBeDefined();
      act(() => {
        resultBtn.click();
      });
      expect(go).toHaveBeenCalledWith('sales');
    } finally {
      globalThis.fetch = prevFetch;
      vi.useRealTimers();
    }
  });

  it('SYS-P3-05: 1-click cart remove button removes item immediately regardless of quantity', () => {
    const host = renderEl(
      <SalesRegister
        menu={EMPTY_DATA.menu}
        categories={EMPTY_DATA.categories}
        liveMode={false}
        currentUser={{ username: 'mgr', is_manager: true }}
        onNotify={vi.fn()}
      />
    );
    act(() => {
      const btn = host.querySelector('[data-testid="sales-menu-item-1"]') as HTMLButtonElement;
      btn.click();
      btn.click();
      btn.click();
    });
    expect(host.querySelector('[data-testid="sales-cart-list"]')).not.toBeNull();
    act(() => {
      (host.querySelector('[data-testid="sales-cart-remove-1"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="sales-cart-list"]')).toBeNull();
  });
});
