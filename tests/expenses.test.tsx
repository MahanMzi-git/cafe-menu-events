// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
// @ts-expect-error Admin panel page is plain JSX without .d.ts declarations
import ExpensesPage, { isValidExpenseDateInput, parseTomanValue } from '../admin-panel/src/pages/ExpensesPage.jsx';
// @ts-expect-error Admin panel service is plain JS without .d.ts declarations
import { nav } from '../admin-panel/src/services/content.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });
}

afterEach(async () => {
  if (root) {
    await act(async () => {
      root?.unmount();
    });
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
});

describe('PR09 ExpensesPage unit & contract tests', () => {
  it('registers expenses in admin navigation', () => {
    expect(nav.some((item: { id: string }) => item.id === 'expenses')).toBe(true);
  });

  it('parses formatted Toman strings including Persian digits cleanly', () => {
    expect(parseTomanValue('250,000')).toBe(250000);
    expect(parseTomanValue('۱۲۵,۰۰۰')).toBe(125000);
    expect(parseTomanValue('')).toBe(0);
    expect(parseTomanValue('abc')).toBe(0);
  });

  it('validates Jalali and ISO dates while rejecting invalid dates', () => {
    expect(isValidExpenseDateInput('1405-10-01')).toBe(true);
    expect(isValidExpenseDateInput('۱۴۰۵/۱۰/۰۱')).toBe(true);
    expect(isValidExpenseDateInput('2026-12-22')).toBe(true);
    expect(isValidExpenseDateInput('2026-02-30')).toBe(false);
    expect(isValidExpenseDateInput('1405-13-01')).toBe(false);
    expect(isValidExpenseDateInput('invalid')).toBe(false);
  });

  it('renders Mode A notice without calling API when liveMode is false', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<ExpensesPage liveMode={false} apiClient={null} />);
    });
    expect(container.querySelector('[data-testid="expenses-mode-a-notice"]')).not.toBeNull();
  });

  it('shows read-only notice for non-manager staff and hides create/category buttons', async () => {
    const apiClient = {
      listExpenseCategories: vi.fn().mockResolvedValue({ categories: [] }),
      listExpenses: vi.fn().mockResolvedValue({
        summary: { active_count: 0, voided_count: 0, total_active_toman: 0, cafe_active_toman: 0, event_active_toman: 0 },
        pagination: { page: 1, page_size: 10, total_filtered: 0, total_pages: 1 },
        expenses: [],
      }),
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <ExpensesPage
          liveMode
          apiClient={apiClient}
          currentUser={{ username: 'staff1', is_staff: true, is_manager: false, is_superuser: false }}
        />
      );
    });
    await flush();

    expect(container.querySelector('[data-testid="expenses-staff-readonly-notice"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="expenses-create-form"]')).toBeNull();
    expect(container.querySelector('[data-testid="expenses-new-category-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="expenses-empty-state"]')).not.toBeNull();
  });

  it('allows manager to recover from load error, paginate, and submit formatted Toman expense', async () => {
    const createExpense = vi.fn().mockResolvedValue({
      expense: {
        id: 11,
        expense_code: 'EXP-000011',
        title: 'خرید قهوه',
        scope: 'cafe',
        category_name: 'مواد اولیه',
        amount_toman: 350000,
        payment_method: 'pos_terminal',
        incurred_on: '2026-12-22',
        incurred_on_jalali: '1405-10-01',
        incurred_on_label: '۱ دی · سه‌شنبه',
        status: 'active',
        current_revision: 1,
        audit_logs: [],
      },
      idempotent_replay: false,
    });
    const listExpenses = vi
      .fn()
      .mockRejectedValueOnce(new Error('خطای موقت شبکه'))
      .mockResolvedValue({
        summary: {
          active_count: 15,
          voided_count: 0,
          total_active_toman: 2700000,
          cafe_active_toman: 2700000,
          event_active_toman: 0,
        },
        pagination: { page: 1, page_size: 10, total_filtered: 15, total_pages: 2 },
        expenses: [
          {
            id: 11,
            expense_code: 'EXP-000011',
            title: 'خرید شیر',
            scope: 'cafe',
            category_name: 'مواد اولیه',
            amount_toman: 180000,
            payment_method: 'cash',
            incurred_on: '2026-12-22',
            incurred_on_jalali: '1405-10-01',
            incurred_on_label: '۱ دی · سه‌شنبه',
            status: 'active',
            current_revision: 1,
            audit_logs: [],
          },
        ],
      });

    const apiClient = {
      listExpenseCategories: vi.fn().mockResolvedValue({
        categories: [{ id: 1, name: 'مواد اولیه', scope: 'cafe', is_active: true }],
      }),
      listExpenses,
      createExpense,
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <ExpensesPage
          liveMode
          apiClient={apiClient}
          currentUser={{ username: 'mgr1', is_staff: true, is_manager: true, is_superuser: false }}
          onNotify={vi.fn()}
        />
      );
    });
    await flush();

    // Error state visible -> retry loads data
    expect(container.textContent).toContain('خطای موقت شبکه');
    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('تلاش مجدد'));
    expect(retryBtn).toBeTruthy();
    await act(async () => {
      retryBtn?.click();
    });
    await flush();
    expect(container.querySelector('[data-testid="expense-card-11"]')).not.toBeNull();

    // Pagination next page triggers server fetch with page=2
    const nextBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'بعدی');
    expect(nextBtn).toBeTruthy();
    await act(async () => {
      nextBtn?.click();
    });
    await flush();
    expect(listExpenses).toHaveBeenCalledWith(expect.objectContaining({ page: 2, page_size: 10 }));

    // Fill create form & submit
    const setInputValue = (el: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const titleEl = container.querySelector('[data-testid="expenses-title-input"]') as HTMLInputElement;
    const amountEl = container.querySelector('[data-testid="expenses-amount-input"]') as HTMLInputElement;
    const dateEl = container.querySelector('[data-testid="expenses-date-input"]') as HTMLInputElement;
    const formEl = container.querySelector('[data-testid="expenses-create-form"]') as HTMLFormElement;

    await act(async () => {
      setInputValue(titleEl, 'خرید قهوه');
      setInputValue(amountEl, '350000');
      setInputValue(dateEl, '1405-10-01');
    });
    expect(amountEl.value).toBe('350,000');

    await act(async () => {
      formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(createExpense).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 1,
        scope: 'cafe',
        title: 'خرید قهوه',
        amount_toman: 350000,
        incurred_on: '1405-10-01',
      }),
      expect.objectContaining({ idempotencyKey: expect.stringMatching(/^exp-/) })
    );
  });
});
