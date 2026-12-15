// @ts-nocheck
import { act, createElement } from '../admin-panel/node_modules/react/index.js';
import { createRoot } from '../admin-panel/node_modules/react-dom/client.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AdminApiError,
  clearInMemoryCsrfToken,
  createAdminApiClient,
  isLiveBackendMode,
  resolveSameOriginApiBase,
} from '../admin-panel/src/services/api.js';
import {
  archiveOrDeleteAdminRecord,
  fetchAllAdminData,
  mapBackendToAdminData,
  patchAdminRecord,
  reorderAdminRecords,
  saveAdminRecord,
  saveAdminSiteSettings,
} from '../admin-panel/src/services/adminAdapter.js';
import LoginView from '../admin-panel/src/components/LoginView.jsx';
import App from '../admin-panel/src/App.jsx';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    json: async () => body,
  };
}

describe('Admin Panel Mode A / Mode B & Same-Origin Auth Client', () => {
  let container;
  let root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    clearInMemoryCsrfToken();
    window.localStorage.clear();
    window.sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('detects Mode A when VITE_ADMIN_API_BASE_URL is unset and Mode B when set', () => {
    expect(isLiveBackendMode({})).toBe(false);
    expect(isLiveBackendMode({ VITE_ADMIN_API_BASE_URL: '' })).toBe(false);
    expect(isLiveBackendMode({ VITE_ADMIN_API_BASE_URL: '/api/v1' })).toBe(true);
  });

  it('renders Mode A static demo with zero API fetch calls when VITE_ADMIN_API_BASE_URL is unset', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    act(() => {
      root.render(createElement(App));
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Sinadia');
  });

  it('enforces Same-Origin topology and blocks cross-origin credentialed URLs', () => {
    expect(resolveSameOriginApiBase('/api/v1/', 'https://sinadia.ir')).toBe('/api/v1');
    expect(resolveSameOriginApiBase('https://sinadia.ir/api/v1/', 'https://sinadia.ir')).toBe(
      'https://sinadia.ir/api/v1'
    );
    expect(() =>
      resolveSameOriginApiBase('https://other-host.example/api/v1', 'https://sinadia.ir')
    ).toThrow(AdminApiError);
    expect(() =>
      resolveSameOriginApiBase('//other-host.example/api/v1', 'https://sinadia.ir')
    ).toThrow(AdminApiError);
  });

  it('performs CSRF bootstrap, login, rotated CSRF header, and never leaks to browser storage', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-initial' }, 200))
      .mockResolvedValueOnce(
        jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true }, csrfToken: 'csrf-rotated' }, 200)
      )
      .mockResolvedValueOnce(jsonResponse({ id: 5, name: 'کیک' }, 201))
      .mockResolvedValueOnce(jsonResponse({ detail: 'Logged out.' }, 200));

    const client = createAdminApiClient({
      rawBaseUrl: '/api/v1',
      fetchImpl: fetchMock,
    });

    const loginRes = await client.login('staff1', 'Strong-Pass-2026!');
    expect(loginRes.user.username).toBe('staff1');

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/auth/csrf/',
      expect.objectContaining({ method: 'GET', credentials: 'include' })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/auth/login/',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: expect.objectContaining({ 'X-CSRFToken': 'csrf-initial' }),
      })
    );

    await client.request('/manage/menu-categories/', { method: 'POST', body: { name: 'کیک' } });
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/v1/manage/menu-categories/',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: expect.objectContaining({ 'X-CSRFToken': 'csrf-rotated' }),
      })
    );

    await client.logout();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('triggers onSessionExpired on 403 and surfaces 429 throttling without static fallback', async () => {
    const onExpired = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ detail: 'Staff authentication is required.' }, 403))
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'tok1' }, 200))
      .mockResolvedValueOnce(jsonResponse({ detail: 'Request was throttled.' }, 429));

    const client = createAdminApiClient({
      rawBaseUrl: '/api/v1',
      fetchImpl: fetchMock,
      onSessionExpired: onExpired,
    });

    await expect(client.request('/manage/menu-items/')).rejects.toThrow(AdminApiError);
    expect(onExpired).toHaveBeenCalledWith(403, { detail: 'Staff authentication is required.' });

    await expect(client.login('staff1', 'bad')).rejects.toMatchObject({
      status: 429,
      code: 'THROTTLED',
    });
  });

  it('maps backend management responses accurately and executes CRUD/archive/reorder adapters', async () => {
    const mapped = mapBackendToAdminData({
      menuCategories: [{ id: 1, public_id: 'coffee', name: 'قهوه', position: 1, item_count: 1 }],
      menuItems: [
        {
          id: 10,
          public_id: 'espresso',
          category_id: 1,
          name: 'اسپرسو',
          description: '',
          price_toman: 190000,
          image: '',
          is_available: true,
          position: 1,
        },
      ],
      favorites: { coffee: [10], cold: [], tea: [] },
      eventCategories: [{ id: 2, public_id: 'music', name: 'موسیقی', position: 1, schedule_count: 1 }],
      events: [
        {
          id: 20,
          public_id: 'program-music',
          legacy_id: 'program-music',
          status: 'hidden',
          is_publicly_visible: false,
          is_stopped: false,
          stopped_after: null,
          active_schedule: {
            category_id: 2,
            title: 'موسیقی سنتی',
            description: '',
            start_on: null,
            start_jalali: null,
            start_time: '20:00:00',
            display_date_label: '۲۹ آبان · جمعه شب',
            recurrence: 'unconfirmed',
            date_confirmation_required: true,
            image: '',
            alt: '',
          },
        },
      ],
      collections: [
        {
          id: 30,
          public_id: 'w1',
          name: 'شال',
          title: 'شال دست‌بافت',
          audience: 'women',
          category_key: 'scarf',
          description: '',
          image: '',
          alt: '',
          status: 'published',
          position: 1,
        },
      ],
      editorialBlocks: [{ block_key: 'about_home', title: 'درباره', text: 'متن' }],
      siteSettings: { name: 'سینادیا', phone: '02188887777', address: 'تهران', hours: '۹-۲۲', instagram: 'sinadia' },
    });

    expect(mapped.menu[0].price).toBe('190000');
    expect(mapped.menu[0].featured).toBe(true);
    expect(mapped.events[0].status).toBe('hidden');
    expect(mapped.events[0].dateConfirmationRequired).toBe(true);
    expect(mapped.galleryItems).toEqual([]);

    const requestSpy = vi.fn().mockResolvedValue({ id: 10, action: 'archived' });
    const mockClient = { request: requestSpy };

    await saveAdminRecord(mockClient, {
      type: 'menu',
      item: null,
      record: { category: 1, name: 'لاته', price: '240000', description: '', image: '', available: true, featured: false },
      currentFavorites: { coffee: [], cold: [], tea: [] },
    });
    expect(requestSpy).toHaveBeenCalledWith(
      '/manage/menu-items/',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({ price_toman: 240000 }),
      })
    );

    await patchAdminRecord(mockClient, { type: 'menu', id: 10, changes: { available: false } });
    expect(requestSpy).toHaveBeenCalledWith(
      '/manage/menu-items/10/',
      expect.objectContaining({ method: 'PATCH', body: { is_available: false } })
    );

    await archiveOrDeleteAdminRecord(mockClient, { type: 'events', id: 20 });
    expect(requestSpy).toHaveBeenCalledWith('/manage/events/20/', { method: 'DELETE' });

    await reorderAdminRecords(mockClient, { type: 'collections', ids: [30], audience: 'women' });
    expect(requestSpy).toHaveBeenCalledWith('/manage/gallery-collections/reorder/', {
      method: 'POST',
      body: { audience: 'women', ids: [30] },
    });

    await saveAdminSiteSettings(mockClient, mapped.settings);
    expect(requestSpy).toHaveBeenCalledWith(
      '/manage/site-settings/',
      expect.objectContaining({ method: 'PATCH', body: mapped.settings })
    );

    const fetchAllSpy = vi.fn().mockResolvedValue({});
    await fetchAllAdminData({ request: fetchAllSpy });
    expect(fetchAllSpy).toHaveBeenCalledTimes(8);
  });

  it('renders LoginView, validates empty fields, and calls onLogin on valid submission', () => {
    const onLogin = vi.fn();
    act(() => {
      root.render(createElement(LoginView, { onLogin, error: '' }));
    });

    const form = container.querySelector('form');
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onLogin).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();

    const usernameInput = container.querySelector('input[name="username"]');
    const passwordInput = container.querySelector('input[name="password"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

    act(() => {
      setter.call(usernameInput, 'admin_user');
      usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(passwordInput, 'StrongPass!2026');
      passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onLogin).toHaveBeenCalledWith('admin_user', 'StrongPass!2026');
  });

  it('MED-06: derives cross-origin config error purely without state updates during render', () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', 'https://untrusted-origin.example/api/v1');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    act(() => {
      root.render(createElement(App));
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('هم‌دامنه');
    expect(errorSpy).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('MED-06: logout aborts and discards in-flight loadLiveData responses so stale data cannot reappear', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    const deferredResolvers = [];
    const observedSignals = [];

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(
          jsonResponse({ user: { id: 1, username: 'staff_race', is_staff: true } }, 200)
        );
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-logout-tok' }, 200));
      }
      if (target.endsWith('/auth/logout/')) {
        return Promise.resolve(jsonResponse({ detail: 'Logged out.' }, 200));
      }
      if (target.includes('/manage/')) {
        observedSignals.push(init.signal);
        return new Promise((resolve) => {
          deferredResolvers.push({ target, resolve });
        });
      }
      return Promise.resolve(jsonResponse({}, 200));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await Promise.resolve();
      await Promise.resolve();
    });

    // All 8 management endpoints are currently in flight
    expect(deferredResolvers.length).toBe(8);
    expect(observedSignals.every((s) => s && !s.aborted)).toBe(true);

    // Click Logout while loadLiveData is still pending
    const logoutBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('خروج از حساب')
    );
    expect(logoutBtn).toBeTruthy();

    await act(async () => {
      logoutBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // All in-flight requests were aborted on logout
    expect(observedSignals.every((s) => s.aborted)).toBe(true);
    expect(container.textContent).toContain('ورود به پنل مدیریت سینادیا');

    // Now resolve the late in-flight responses with sensitive data
    await act(async () => {
      for (const { target, resolve } of deferredResolvers) {
        if (target.endsWith('/manage/menu-items/')) {
          resolve(
            jsonResponse({
              items: [
                {
                  id: 99,
                  public_id: 'secret-item',
                  category_id: 1,
                  name: 'آیتم محرمانه پس از خروج',
                  price_toman: 190000,
                  is_available: true,
                  position: 1,
                },
              ],
            })
          );
        } else {
          resolve(jsonResponse({}, 200));
        }
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    // Login screen stays active and late data never appears
    expect(container.textContent).toContain('ورود به پنل مدیریت سینادیا');
    expect(container.textContent).not.toContain('آیتم محرمانه پس از خروج');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    vi.unstubAllEnvs();
  });
});
