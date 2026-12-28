// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error JS admin page module has no .d.ts declarations
import AccessControlPage from '../admin-panel/src/pages/AccessControlPage.jsx';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('PR11 AccessControlPage unit & security tests', () => {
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

  it('renders Mode A demo preview with users, roles, and audit tabs without API calls', async () => {
    await act(async () => {
      root.render(
        React.createElement(AccessControlPage, {
          apiClient: null,
          liveMode: false,
          currentUser: null,
          onNotify: vi.fn(),
        })
      );
    });
    expect(container.textContent).toContain('مدیریت دسترسی و گزارش ممیزی');
    expect(container.querySelector('[data-testid="rbac-roles-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="rbac-permission-matrix"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="rbac-users-panel"]')).not.toBeNull();
  });

  it('denies non-RBAC managers (ordinary staff / sales-only) in Mode B with forbidden view', async () => {
    const apiClient = {
      listRbacPermissions: vi.fn().mockRejectedValue({ status: 403 }),
      listRbacRoles: vi.fn().mockRejectedValue({ status: 403 }),
      listRbacUsers: vi.fn().mockRejectedValue({ status: 403 }),
      listRbacAuditLogs: vi.fn().mockRejectedValue({ status: 403 }),
    };
    await act(async () => {
      root.render(
        React.createElement(AccessControlPage, {
          apiClient,
          liveMode: true,
          currentUser: { username: 'sales_mgr', is_staff: true, is_manager: true, can_manage_rbac: false, is_superuser: false },
          onNotify: vi.fn(),
        })
      );
    });
    expect(container.querySelector('[data-testid="access-forbidden"]')).not.toBeNull();
    for (const request of Object.values(apiClient)) expect(request).not.toHaveBeenCalled();
    expect(container.textContent).toContain('دسترسی محدود به مدیر امنیت و سوپرکاربر');
  });

  it('loads users, roles, and immutable audit logs for authorized superuser and switches tabs', async () => {
    const apiClient = {
      listRbacPermissions: vi.fn().mockResolvedValue({
        permissions: [
          { id: 1, key: 'expenses.manage_expenses', category: 'expenses', category_label: 'هزینه‌ها', label: 'مدیریت هزینه‌ها', description: 'شرح', risk: 'sensitive' },
        ],
      }),
      listRbacRoles: vi.fn().mockResolvedValue({
        roles: [{ id: 10, name: 'expense_team', permissions: ['expenses.manage_expenses'], member_count: 1, is_protected: false }],
      }),
      listRbacUsers: vi.fn().mockResolvedValue({
        users: [{ id: 2, username: 'staff_user', first_name: '', last_name: '', is_active: true, is_staff: true, is_superuser: false, is_manager: false, is_expense_manager: false, can_manage_rbac: false, roles: [] }],
      }),
      listRbacAuditLogs: vi.fn().mockResolvedValue({
        entries: [
          { id: 'sec-1', source: 'security', source_label: 'امنیت و دسترسی', action: 'role_created', action_label: 'ایجاد نقش', target_label: 'expense_team', reason: 'تست ممیزی', amount_delta_toman: null, actor: 'root', created_at_jalali: '۱۴۰۵-۱۰-۰۱' },
        ],
        total_pages: 1,
      }),
    };

    await act(async () => {
      root.render(
        React.createElement(AccessControlPage, {
          apiClient,
          liveMode: true,
          currentUser: { username: 'root', is_staff: true, is_superuser: true, can_manage_rbac: true },
          onNotify: vi.fn(),
        })
      );
    });

    expect(container.textContent).toContain('staff_user');

    // Switch to roles tab
    const rolesTab = container.querySelector('[data-testid="tab-roles"]') as HTMLButtonElement;
    await act(async () => {
      rolesTab.click();
    });
    expect(container.textContent).toContain('expense_team');

    // Switch to audit tab
    const auditTab = container.querySelector('[data-testid="tab-audit"]') as HTMLButtonElement;
    await act(async () => {
      auditTab.click();
    });
    expect(container.textContent).toContain('تست ممیزی');
  });
});
