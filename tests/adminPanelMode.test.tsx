// @ts-nocheck
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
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
  buildNextHomepageFavorites,
  fetchAllAdminData,
  mapBackendToAdminData,
  patchAdminRecord,
  reorderAdminRecords,
  saveAdminRecord,
  saveAdminSiteSettings,
} from '../admin-panel/src/services/adminAdapter.js';
import LoginView from '../admin-panel/src/components/LoginView.jsx';
import RecordEditor from '../admin-panel/src/components/RecordEditor.jsx';
import { asset } from '../admin-panel/src/services/content.js';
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
    if (typeof HTMLDialogElement !== 'undefined') {
      if (!HTMLDialogElement.prototype.showModal) {
        HTMLDialogElement.prototype.showModal = function () {
          this.setAttribute('open', '');
        };
      }
      if (!HTMLDialogElement.prototype.close) {
        HTMLDialogElement.prototype.close = function () {
          this.removeAttribute('open');
        };
      }
    }
    clearInMemoryCsrfToken();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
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

  // -------------------------------------------------------------------------
  // PR05 — Secure Media Upload Pipeline & Admin Mode B / Mode A Integration
  // -------------------------------------------------------------------------

  it('PR05: asset() preserves /assets/, /media/, data:, and https:// image paths cleanly', () => {
    expect(asset('/assets/cafe/images/espresso.webp')).toContain('assets/cafe/images/espresso.webp');
    expect(asset('/media/uploads/2026/12/abcdef0123456789abcdef0123456789.webp')).toBe(
      '/media/uploads/2026/12/abcdef0123456789abcdef0123456789.webp'
    );
    expect(asset('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(asset('https://cdn.example/img.jpg')).toBe('https://cdn.example/img.jpg');
    expect(asset('')).toBe('');
  });

  it('PR05: uploadMedia sends multipart FormData with credentials, CSRF token, and no manual Content-Type', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-media-tok' }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            url: '/media/uploads/2026/12/0123456789abcdef0123456789abcdef.webp',
            filename: '0123456789abcdef0123456789abcdef.webp',
            format: 'webp',
            content_type: 'image/webp',
            width: 800,
            height: 600,
            size_bytes: 12345,
          },
          201
        )
      );

    const client = createAdminApiClient({
      rawBaseUrl: '/api/v1',
      fetchImpl: fetchMock,
    });

    const sampleFile = new File([new Uint8Array([1, 2, 3, 4])], 'latte.webp', { type: 'image/webp' });
    const res = await client.uploadMedia(sampleFile);

    expect(res.url).toBe('/media/uploads/2026/12/0123456789abcdef0123456789abcdef.webp');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/auth/csrf/',
      expect.objectContaining({ method: 'GET', credentials: 'include' })
    );

    const [uploadUrl, uploadInit] = fetchMock.mock.calls[1];
    expect(uploadUrl).toBe('/api/v1/manage/media/upload/');
    expect(uploadInit.method).toBe('POST');
    expect(uploadInit.credentials).toBe('include');
    expect(uploadInit.body).toBeInstanceOf(FormData);
    expect(uploadInit.body.get('file')).toBe(sampleFile);
    expect(uploadInit.headers['X-CSRFToken']).toBe('csrf-media-tok');
    expect(uploadInit.headers['Content-Type']).toBeUndefined();
    expect(uploadInit.headers['content-type']).toBeUndefined();
  });

  it('PR05: uploadMedia reports XHR upload progress and handles 413 / 403 session expiry', async () => {
    const progressEvents = [];
    const sentHeaders = {};
    let createdXhr = null;

    class FakeXHR {
      constructor() {
        this.upload = {};
        this.withCredentials = false;
        this.status = 0;
        this.responseText = '';
        createdXhr = this;
      }
      open(method, url, asyncFlag) {
        this.method = method;
        this.url = url;
        this.asyncFlag = asyncFlag;
      }
      setRequestHeader(key, val) {
        sentHeaders[key] = val;
      }
      getResponseHeader(key) {
        return key.toLowerCase() === 'content-type' ? 'application/json' : null;
      }
      send(body) {
        this.sentBody = body;
      }
      abort() {
        this.aborted = true;
        this.onabort?.();
      }
    }

    const onExpired = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-xhr-tok' }, 200));

    const client = createAdminApiClient({
      rawBaseUrl: '/api/v1',
      fetchImpl: fetchMock,
      xhrFactory: () => new FakeXHR(),
      onSessionExpired: onExpired,
    });

    const sampleFile = new File([new Uint8Array([1, 2, 3])], 'coffee.jpg', { type: 'image/jpeg' });
    const uploadPromise = client.uploadMedia(sampleFile, {
      onProgress: (p) => progressEvents.push(p),
    });

    // Wait for CSRF bootstrap promise chain
    await new Promise((r) => setTimeout(r, 0));

    expect(createdXhr).toBeTruthy();
    expect(createdXhr.method).toBe('POST');
    expect(createdXhr.url).toBe('/api/v1/manage/media/upload/');
    expect(createdXhr.withCredentials).toBe(true);
    expect(sentHeaders['X-CSRFToken']).toBe('csrf-xhr-tok');
    expect(sentHeaders['Content-Type']).toBeUndefined();
    expect(createdXhr.sentBody).toBeInstanceOf(FormData);

    createdXhr.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 });
    createdXhr.status = 201;
    createdXhr.responseText = JSON.stringify({
      url: '/media/uploads/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg',
      format: 'jpeg',
      width: 320,
      height: 240,
    });
    createdXhr.onload();

    const result = await uploadPromise;
    expect(result.url).toBe('/media/uploads/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg');
    expect(progressEvents).toEqual([50, 100]);

    // Verify 413 maps to PAYLOAD_TOO_LARGE
    const bigPromise = client.uploadMedia(sampleFile, { onProgress: () => {} });
    await new Promise((r) => setTimeout(r, 0));
    createdXhr.status = 413;
    createdXhr.responseText = JSON.stringify({ detail: 'Image size must not exceed 2 MB.' });
    createdXhr.onload();
    await expect(bigPromise).rejects.toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });

    // Verify 403 triggers onSessionExpired
    const unauthPromise = client.uploadMedia(sampleFile, { onProgress: () => {} });
    await new Promise((r) => setTimeout(r, 0));
    createdXhr.status = 403;
    createdXhr.responseText = JSON.stringify({ detail: 'Staff authentication is required.' });
    createdXhr.onload();
    await expect(unauthPromise).rejects.toMatchObject({ status: 403 });
    expect(onExpired).toHaveBeenCalledWith(403, { detail: 'Staff authentication is required.' });
  });

  it('PR05: RecordEditor Mode B uploads image, prevents duplicate submission during upload, previews, and saves URL', async () => {
    let resolveUpload;
    let capturedOnProgress;
    const onUploadImage = vi.fn(
      (_file, { onProgress }) =>
        new Promise((resolve) => {
          capturedOnProgress = onProgress;
          resolveUpload = resolve;
        })
    );
    const onSave = vi.fn();

    act(() => {
      root.render(
        createElement(RecordEditor, {
          type: 'menu',
          item: {
            id: 10,
            name: 'اسپرسو',
            category: 1,
            price: '190000',
            description: 'تازه برشت',
            image: '/assets/images/old.webp',
            available: true,
            featured: false,
          },
          categories: [{ id: 1, name: 'قهوه' }],
          eventCategories: [],
          collections: [],
          onSave,
          onClose: vi.fn(),
          onUploadImage,
          isLiveMode: true,
        })
      );
    });

    const fileInput = container.querySelector('input[type="file"]');
    expect(fileInput).toBeTruthy();

    const validFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'espresso.jpg', {
      type: 'image/jpeg',
    });

    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [validFile], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(onUploadImage).toHaveBeenCalledTimes(1);

    // While uploading: submit button and file input are disabled; submitting form does NOT call onSave
    const submitBtn = container.querySelector('button[type="submit"]');
    expect(submitBtn.disabled).toBe(true);
    expect(fileInput.disabled).toBe(true);

    act(() => {
      capturedOnProgress(65);
    });
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('65');

    const form = container.querySelector('form');
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSave).not.toHaveBeenCalled();

    // Resolve upload with new safe media URL
    await act(async () => {
      resolveUpload({
        url: '/media/uploads/2026/12/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.jpg',
        filename: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.jpg',
        format: 'jpeg',
        width: 400,
        height: 300,
        size_bytes: 9876,
      });
      await Promise.resolve();
    });

    expect(submitBtn.disabled).toBe(false);
    const previewImg = container.querySelector('.image-preview img');
    expect(previewImg?.getAttribute('src')).toBe(
      '/media/uploads/2026/12/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.jpg'
    );

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'اسپرسو',
        image: '/media/uploads/2026/12/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.jpg',
      })
    );
  });

  it('PR05: RecordEditor Mode B rejects invalid/oversized files, preserves current image on error, and supports retry', async () => {
    const onUploadImage = vi
      .fn()
      .mockRejectedValueOnce(new AdminApiError('Unsupported or unrecognized image format.', { status: 400 }))
      .mockRejectedValueOnce(new AdminApiError('ارتباط با سرور برقرار نشد.', { status: 0, code: 'NETWORK_ERROR' }))
      .mockResolvedValueOnce({
        url: '/media/uploads/2026/12/cccccccccccccccccccccccccccccccc.png',
        format: 'png',
        width: 200,
        height: 200,
      });

    act(() => {
      root.render(
        createElement(RecordEditor, {
          type: 'collections',
          item: {
            id: 30,
            name: 'شال',
            title: 'شال دست‌بافت',
            audience: 'women',
            category: 'scarf',
            description: '',
            image: '/assets/images/existing-scarf.webp',
            status: 'published',
          },
          categories: [],
          eventCategories: [],
          collections: [],
          onSave: vi.fn(),
          onClose: vi.fn(),
          onUploadImage,
          isLiveMode: true,
        })
      );
    });

    const fileInput = container.querySelector('input[type="file"]');

    // 1. Client-side >2 MB rejected with zero network calls; existing image untouched
    const oversized = new File([new Uint8Array(2 * 1024 * 1024 + 10)], 'huge.jpg', {
      type: 'image/jpeg',
    });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [oversized], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onUploadImage).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('۲ مگابایت');
    expect(container.querySelector('.image-preview img')?.getAttribute('src')).toContain(
      'existing-scarf.webp'
    );

    // 2. Client-side SVG rejected with zero network calls
    const svgFile = new File(['<svg></svg>'], 'bad.svg', { type: 'image/svg+xml' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [svgFile], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onUploadImage).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();

    // 3. Server 400 (spoofed .jpg) shows clear error, preserves existing image, no retry button
    const spoofed = new File(['<svg>evil</svg>'], 'spoof.jpg', { type: 'image/jpeg' });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [spoofed], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    expect(onUploadImage).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('معتبر');
    expect(container.querySelector('.image-preview img')?.getAttribute('src')).toContain(
      'existing-scarf.webp'
    );

    // 4. Transient network error keeps existing image and renders Retry button which succeeds
    const validPng = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'scarf.png', {
      type: 'image/png',
    });
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [validPng], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    expect(onUploadImage).toHaveBeenCalledTimes(2);
    expect(container.querySelector('.image-preview img')?.getAttribute('src')).toContain(
      'existing-scarf.webp'
    );

    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('تلاش مجدد')
    );
    expect(retryBtn).toBeTruthy();

    await act(async () => {
      retryBtn.click();
      await Promise.resolve();
    });
    expect(onUploadImage).toHaveBeenCalledTimes(3);
    expect(container.querySelector('.image-preview img')?.getAttribute('src')).toBe(
      '/media/uploads/2026/12/cccccccccccccccccccccccccccccccc.png'
    );
  });

  it('PR05: saveAdminRecord passes uploaded image_width and image_height for collections and preserves URL on reload', async () => {
    const requestSpy = vi.fn().mockResolvedValue({ id: 30 });
    const mockClient = { request: requestSpy };

    await saveAdminRecord(mockClient, {
      type: 'collections',
      item: { id: 30 },
      record: {
        name: 'شال',
        title: 'شال دست‌بافت',
        audience: 'women',
        category: 'scarf',
        description: '',
        image: '/media/uploads/2026/12/dddddddddddddddddddddddddddddddd.webp',
        imageWidth: 640,
        imageHeight: 480,
        status: 'published',
      },
    });

    expect(requestSpy).toHaveBeenCalledWith(
      '/manage/gallery-collections/30/',
      expect.objectContaining({
        method: 'PATCH',
        body: expect.objectContaining({
          image: '/media/uploads/2026/12/dddddddddddddddddddddddddddddddd.webp',
          image_width: 640,
          image_height: 480,
        }),
      })
    );

    const reloaded = mapBackendToAdminData({
      collections: [
        {
          id: 30,
          public_id: 'w1',
          name: 'شال',
          title: 'شال دست‌بافت',
          audience: 'women',
          category_key: 'scarf',
          description: '',
          image: '/media/uploads/2026/12/dddddddddddddddddddddddddddddddd.webp',
          alt: '',
          image_width: 640,
          image_height: 480,
          status: 'published',
          position: 1,
        },
      ],
    });
    expect(reloaded.collections[0].image).toBe(
      '/media/uploads/2026/12/dddddddddddddddddddddddddddddddd.webp'
    );
    expect(reloaded.collections[0].imageWidth).toBe(640);
    expect(reloaded.collections[0].imageHeight).toBe(480);
  });

  it('PR05: RecordEditor Mode A keeps FileReader local preview and issues zero network requests', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const onSave = vi.fn();

    class FakeFileReader {
      readAsDataURL() {
        this.result = 'data:image/png;base64,iVBORw0KGgo=';
        this.onload?.();
      }
    }
    vi.stubGlobal('FileReader', FakeFileReader);

    act(() => {
      root.render(
        createElement(RecordEditor, {
          type: 'menu',
          item: {
            id: 'coffee-1',
            name: 'اسپرسو',
            category: 'coffee',
            price: '190',
            description: '',
            image: '',
            available: true,
            featured: false,
          },
          categories: [{ id: 'coffee', name: 'قهوه' }],
          eventCategories: [],
          collections: [],
          onSave,
          onClose: vi.fn(),
          isLiveMode: false,
        })
      );
    });

    const fileInput = container.querySelector('input[type="file"]');
    const samplePng = new File([new Uint8Array([1, 2, 3])], 'local.png', { type: 'image/png' });

    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [samplePng], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.querySelector('.image-preview img')?.getAttribute('src')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );

    const form = container.querySelector('form');
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ image: 'data:image/png;base64,iVBORw0KGgo=' })
    );
  });

  // -------------------------------------------------------------------------
  // WP-1A — Mode B Admin Panel Fixes & Regression Tests
  // -------------------------------------------------------------------------

  function createModeBFixtures() {
    return {
      menuCategories: [
        { id: 1, public_id: 'coffee', name: 'قهوه', position: 0, item_count: 1 },
        { id: 2, public_id: 'tea', name: 'چای', position: 1, item_count: 1 },
      ],
      menuItems: [
        {
          id: 10,
          public_id: 'espresso',
          category_id: 1,
          name: 'اسپرسو',
          description: 'قهوه تازه',
          price_toman: 190000,
          image: '',
          is_available: true,
          position: 0,
        },
        {
          id: 11,
          public_id: 'black-tea',
          category_id: 2,
          name: 'چای سیاه',
          description: 'دم‌کشیده',
          price_toman: 120000,
          image: '',
          is_available: true,
          position: 1,
        },
      ],
      favorites: { coffee: [10], cold: [], tea: [] },
      eventCategories: [
        { id: 3, public_id: 'music', name: 'موسیقی', position: 0, schedule_count: 1 },
        { id: 4, public_id: 'art', name: 'هنر', position: 1, schedule_count: 1 },
      ],
      events: [
        {
          id: 20,
          public_id: 'ev-music',
          legacy_id: 'ev-music',
          status: 'published',
          is_publicly_visible: true,
          is_stopped: false,
          active_schedule: {
            category_id: 3,
            title: 'شب موسیقی زنده',
            description: 'اجرای زنده',
            display_date_label: 'جمعه',
            start_on: '2026-12-25',
            start_jalali: '1405-10-04',
            start_time: '20:00:00',
            recurrence: 'once',
            date_confirmation_required: false,
            image: '',
            alt: '',
          },
        },
        {
          id: 21,
          public_id: 'ev-art',
          legacy_id: 'ev-art',
          status: 'draft',
          is_publicly_visible: false,
          is_stopped: false,
          active_schedule: {
            category_id: 4,
            title: 'کارگاه طراحی',
            description: 'طراحی آزاد',
            display_date_label: 'شنبه',
            start_on: '2026-12-26',
            start_jalali: '1405-10-05',
            start_time: '17:00:00',
            recurrence: 'once',
            date_confirmation_required: false,
            image: '',
            alt: '',
          },
        },
      ],
      collections: [
        {
          id: 30,
          public_id: 'women-rings',
          name: 'انگشتر',
          title: 'انگشترهای سینادیا',
          audience: 'women',
          category_key: 'rings',
          description: 'مجموعه زنانه',
          image: '/assets/jewelry/women-rings.webp',
          alt: 'انگشتر',
          image_width: 600,
          image_height: 800,
          focal_position: '50% 68%',
          status: 'published',
          position: 0,
        },
      ],
      editorialBlocks: [{ block_key: 'about_home', title: 'درباره', text: 'متن خانه' }],
      siteSettings: {
        name: 'سینادیا',
        phone: '02188887777',
        address: 'تهران',
        hours: '۹-۲۲',
        instagram: 'sinadia',
      },
    };
  }

  function respondForManageGet(target, state) {
    if (target.endsWith('/manage/menu-categories/')) return jsonResponse({ categories: state.menuCategories });
    if (target.endsWith('/manage/menu-items/')) return jsonResponse({ items: state.menuItems });
    if (target.endsWith('/manage/homepage-favorites/')) return jsonResponse({ favorites: state.favorites });
    if (target.endsWith('/manage/event-categories/')) return jsonResponse({ categories: state.eventCategories });
    if (target.endsWith('/manage/events/')) return jsonResponse({ events: state.events });
    if (target.endsWith('/manage/gallery-collections/')) return jsonResponse({ collections: state.collections });
    if (target.endsWith('/manage/editorial-blocks/')) return jsonResponse({ editorial_blocks: state.editorialBlocks });
    if (target.endsWith('/manage/site-settings/')) return jsonResponse({ settings: state.siteSettings });
    return jsonResponse({}, 200);
  }

  async function flushAsync(turns = 6) {
    for (let i = 0; i < turns; i += 1) {
      await Promise.resolve();
    }
  }

  it('WP-1A.6: preserves mounted page, search state, scroll position, and keyboard focus during Mode B background refresh', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/menu';
    const state = createModeBFixtures();
    let manageRefreshCount = 0;
    const deferredRefreshResolvers = [];

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-wp1a6-1' }));
      }
      if (method === 'PATCH' && target.endsWith('/manage/menu-items/10/')) {
        state.menuItems = state.menuItems.map((m) => (m.id === 10 ? { ...m, is_available: false } : m));
        return Promise.resolve(jsonResponse(state.menuItems[0]));
      }
      if (method === 'GET' && target.includes('/manage/')) {
        if (target.endsWith('/manage/menu-items/')) {
          manageRefreshCount += 1;
        }
        if (manageRefreshCount >= 2) {
          return new Promise((resolve) => {
            deferredRefreshResolvers.push(() => resolve(respondForManageGet(target, state)));
          });
        }
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    const searchInput = container.querySelector('.list-search input');
    expect(searchInput).toBeTruthy();
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    act(() => {
      inputSetter.call(searchInput, 'اسپرسو');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(searchInput.value).toBe('اسپرسو');

    const availBtn = container.querySelector('.availability');
    expect(availBtn).toBeTruthy();
    availBtn.focus();
    expect(document.activeElement).toBe(availBtn);

    let scrollPosition = 240;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => scrollPosition,
    });
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((x, y) => {
      scrollPosition = typeof x === 'object' ? (x.top ?? scrollPosition) : (y ?? scrollPosition);
    });

    await act(async () => {
      availBtn.click();
      await flushAsync();
    });

    // While background refresh is in flight, page stays mounted, focus and scroll stay intact
    expect(container.querySelector('.list-search input')).toBe(searchInput);
    expect(searchInput.value).toBe('اسپرسو');
    expect(document.activeElement).toBe(availBtn);
    expect(window.scrollY).toBe(240);
    expect(container.querySelector('.admin-page-content')?.getAttribute('aria-busy')).toBe('true');

    // Complete background refresh
    await act(async () => {
      while (deferredRefreshResolvers.length) {
        deferredRefreshResolvers.shift()();
      }
      await flushAsync();
    });

    expect(container.querySelector('.list-search input')).toBe(searchInput);
    expect(searchInput.value).toBe('اسپرسو');
    expect(document.activeElement).toBe(availBtn);
    expect(window.scrollY).toBe(240);
    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(availBtn.textContent).toContain('ناموجود');
    expect(container.querySelector('.admin-page-content')?.getAttribute('aria-busy')).toBeNull();

    window.location.hash = '';
    vi.unstubAllEnvs();
  });

  it('WP-1A.6: handles background refresh failure without unmounting and recovers cleanly on Retry', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/menu';
    const state = createModeBFixtures();
    let failNextRefresh = false;

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-wp1a6-2' }));
      }
      if (method === 'PATCH' && target.endsWith('/manage/menu-items/10/')) {
        state.menuItems = state.menuItems.map((m) => (m.id === 10 ? { ...m, is_available: false } : m));
        failNextRefresh = true;
        return Promise.resolve(jsonResponse(state.menuItems[0]));
      }
      if (method === 'GET' && target.includes('/manage/')) {
        if (failNextRefresh && target.endsWith('/manage/menu-items/')) {
          return Promise.resolve(jsonResponse({ detail: 'Temporary server outage' }, 500));
        }
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    const searchInput = container.querySelector('.list-search input');
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    act(() => {
      inputSetter.call(searchInput, 'اسپرسو');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const availBtn = container.querySelector('.availability');
    await act(async () => {
      availBtn.click();
      await flushAsync();
    });

    // Refresh failed, yet page stayed mounted with search preserved and Retry banner visible
    expect(container.querySelector('.list-search input')).toBe(searchInput);
    expect(searchInput.value).toBe('اسپرسو');
    const banner = container.querySelector('.admin-refresh-banner[role="alert"]');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain('Temporary server outage');

    // Retry succeeds and reconciles updated data in place without unmounting
    failNextRefresh = false;
    const retryBtn = banner.querySelector('button');
    expect(retryBtn).toBeTruthy();
    await act(async () => {
      retryBtn.click();
      await flushAsync();
    });

    expect(container.querySelector('.admin-refresh-banner')).toBeNull();
    expect(container.querySelector('.list-search input')).toBe(searchInput);
    expect(searchInput.value).toBe('اسپرسو');
    expect(container.querySelector('.availability')?.textContent).toContain('ناموجود');

    window.location.hash = '';
    vi.unstubAllEnvs();
  });

  it('WP-1A.6: logout during an in-flight background refresh and after refresh failure aborts/clears state cleanly', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/menu';
    const state = createModeBFixtures();
    let holdRefresh = false;
    let failRefresh = false;
    const refreshSignals = [];
    const deferredResolvers = [];

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-wp1a6-3' }));
      }
      if (target.endsWith('/auth/login/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true }, csrfToken: 'csrf-wp1a6-3b' }));
      }
      if (target.endsWith('/auth/logout/')) {
        return Promise.resolve(jsonResponse({ detail: 'Logged out.' }));
      }
      if (method === 'PATCH' && target.endsWith('/manage/menu-items/10/')) {
        return Promise.resolve(jsonResponse(state.menuItems[0]));
      }
      if (method === 'GET' && target.includes('/manage/')) {
        if (holdRefresh) {
          refreshSignals.push(init.signal);
          return new Promise((resolve) => {
            deferredResolvers.push(() => resolve(respondForManageGet(target, state)));
          });
        }
        if (failRefresh && target.endsWith('/manage/menu-items/')) {
          return Promise.resolve(jsonResponse({ detail: 'Refresh failed before logout' }, 500));
        }
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    // Scenario A: Logout DURING an in-flight background refresh
    holdRefresh = true;
    await act(async () => {
      container.querySelector('.availability').click();
      await flushAsync();
    });
    expect(deferredResolvers.length).toBeGreaterThan(0);

    const logoutBtnA = container.querySelector('.logout-button');
    await act(async () => {
      logoutBtnA.click();
      await flushAsync();
    });

    expect(refreshSignals.every((sig) => sig?.aborted)).toBe(true);
    expect(container.textContent).toContain('ورود به پنل مدیریت سینادیا');

    // Late resolution of aborted background refresh must not restore authenticated content
    await act(async () => {
      while (deferredResolvers.length) {
        deferredResolvers.shift()();
      }
      await flushAsync();
    });
    expect(container.textContent).toContain('ورود به پنل مدیریت سینادیا');
    expect(container.querySelector('.admin-refresh-banner')).toBeNull();

    // Scenario B: Log back in, trigger refresh failure, then Logout AFTER failure
    holdRefresh = false;
    const userInput = container.querySelector('input[name="username"]');
    const passInput = container.querySelector('input[name="password"]');
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    act(() => {
      inputSetter.call(userInput, 'staff1');
      userInput.dispatchEvent(new Event('input', { bubbles: true }));
      inputSetter.call(passInput, 'StrongPass!2026');
      passInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushAsync();
    });

    failRefresh = true;
    await act(async () => {
      container.querySelector('.availability').click();
      await flushAsync();
    });
    expect(container.querySelector('.admin-refresh-banner')).toBeTruthy();

    await act(async () => {
      container.querySelector('.logout-button').click();
      await flushAsync();
    });
    expect(container.textContent).toContain('ورود به پنل مدیریت سینادیا');
    expect(container.querySelector('.admin-refresh-banner')).toBeNull();

    window.location.hash = '';
    vi.unstubAllEnvs();
  });

  it('WP-1A.6: session expiration (401/403) during background refresh clears state and shows expiry login notice', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/menu';
    const state = createModeBFixtures();
    let expireNextRefresh = false;

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-wp1a6-4' }));
      }
      if (method === 'PATCH' && target.endsWith('/manage/menu-items/10/')) {
        expireNextRefresh = true;
        return Promise.resolve(jsonResponse(state.menuItems[0]));
      }
      if (method === 'GET' && target.includes('/manage/')) {
        if (expireNextRefresh && target.endsWith('/manage/menu-items/')) {
          return Promise.resolve(jsonResponse({ detail: 'Authentication credentials were not provided.' }, 403));
        }
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    await act(async () => {
      container.querySelector('.availability').click();
      await flushAsync();
    });

    expect(container.textContent).toContain('ورود به پنل مدیریت سینادیا');
    expect(container.textContent).toContain('نشست شما منقضی شده است');
    expect(container.querySelector('.admin-refresh-banner')).toBeNull();

    window.location.hash = '';
    vi.unstubAllEnvs();
  });

  it('WP-1A.1: filters Menu and Events accurately by numeric category IDs in Mode B and preserves Mode A string filtering', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/menu';
    const state = createModeBFixtures();

    const fetchMock = vi.fn((url) => {
      const target = String(url);
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.includes('/manage/')) {
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    const selectCategoryOption = (optionLabel) => {
      const trigger = container.querySelector('button[role="combobox"][aria-label="فیلتر دسته‌بندی"]');
      expect(trigger).toBeTruthy();
      act(() => {
        trigger.click();
      });
      const listbox = container.querySelector('[role="listbox"][aria-label="فیلتر دسته‌بندی"]');
      expect(listbox).toBeTruthy();
      const option = Array.from(listbox.querySelectorAll('button[role="option"]')).find((btn) =>
        btn.textContent?.includes(optionLabel)
      );
      expect(option).toBeTruthy();
      act(() => {
        option.click();
      });
      return { trigger, rootEl: trigger.closest('.custom-select') };
    };

    expect(container.querySelector('button[role="combobox"][aria-label="فیلتر دسته‌بندی"]')).toBeTruthy();
    expect(container.querySelectorAll('.record-row').length).toBe(2);

    // Filter Menu by numeric category id 2 ("چای") via SelectMenu UI
    const menuSelected = selectCategoryOption('چای');
    expect(menuSelected.rootEl?.getAttribute('data-value')).toBe('2');
    expect(menuSelected.trigger.textContent).toContain('چای');
    const menuRows = container.querySelectorAll('.record-row');
    expect(menuRows.length).toBe(1);
    expect(menuRows[0].textContent).toContain('چای سیاه');

    // Switch to Events and filter by numeric event category id 3 ("موسیقی") and "draft"
    await act(async () => {
      window.location.hash = '#/events';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await flushAsync();
    });

    expect(container.querySelectorAll('.record-row').length).toBe(2);

    const eventMusic = selectCategoryOption('موسیقی');
    expect(eventMusic.rootEl?.getAttribute('data-value')).toBe('3');
    expect(eventMusic.trigger.textContent).toContain('موسیقی');
    expect(container.querySelectorAll('.record-row').length).toBe(1);
    expect(container.querySelector('.record-row')?.textContent).toContain('شب موسیقی زنده');

    const eventDraft = selectCategoryOption('پیش‌نویس');
    expect(eventDraft.rootEl?.getAttribute('data-value')).toBe('draft');
    expect(eventDraft.trigger.textContent).toContain('پیش‌نویس');
    expect(container.querySelectorAll('.record-row').length).toBe(1);
    expect(container.querySelector('.record-row')?.textContent).toContain('کارگاه طراحی');

    // Mode A string category filtering regression via SelectMenu UI
    act(() => {
      root.unmount();
    });
    vi.unstubAllEnvs();
    window.location.hash = '#/menu';
    root = createRoot(container);
    act(() => {
      root.render(createElement(App));
    });
    const modeASelected = selectCategoryOption('نوشیدنی‌های گرم بر پایه اسپرسو');
    expect(modeASelected.rootEl?.getAttribute('data-value')).toBe('coffee');
    expect(container.querySelectorAll('.record-row').length).toBeGreaterThan(0);

    window.location.hash = '';
  });

  it('WP-1A.5: hides unsupported event reorder buttons in Mode B while preserving Mode B Menu and Mode A Events reorder', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/events';
    const state = createModeBFixtures();

    const fetchMock = vi.fn((url) => {
      const target = String(url);
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.includes('/manage/')) {
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    // Mode B Events: no up/down reorder buttons, edit/delete still present
    const eventReorderBtns = container.querySelectorAll(
      'button[aria-label^="بالا بردن"], button[aria-label^="پایین بردن"]'
    );
    expect(eventReorderBtns.length).toBe(0);
    expect(container.querySelectorAll('button[aria-label^="ویرایش"]').length).toBe(2);

    // Mode B Menu: reorder buttons remain visible
    await act(async () => {
      window.location.hash = '#/menu';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await flushAsync();
    });
    const menuReorderBtns = container.querySelectorAll(
      'button[aria-label^="بالا بردن"], button[aria-label^="پایین بردن"]'
    );
    expect(menuReorderBtns.length).toBe(4);

    // Mode A Events: reorder buttons remain visible and functional
    act(() => {
      root.unmount();
    });
    vi.unstubAllEnvs();
    window.location.hash = '#/events';
    root = createRoot(container);
    act(() => {
      root.render(createElement(App));
    });
    const modeAEventReorderBtns = container.querySelectorAll(
      'button[aria-label^="بالا بردن"], button[aria-label^="پایین بردن"]'
    );
    expect(modeAEventReorderBtns.length).toBeGreaterThan(0);

    window.location.hash = '';
  });

  it('WP-1A.3: buildNextHomepageFavorites maps category groups, removes, and deduplicates without mutating input', () => {
    const initial = { coffee: [10], cold: [12], tea: [] };

    const addedTea = buildNextHomepageFavorites(initial, 11, true, 'tea');
    expect(addedTea).toEqual({ coffee: [10], cold: [12], tea: [11] });
    expect(initial).toEqual({ coffee: [10], cold: [12], tea: [] });

    const addedHerbal = buildNextHomepageFavorites(addedTea, 13, true, 'herbal');
    expect(addedHerbal).toEqual({ coffee: [10], cold: [12], tea: [11, 13] });

    const addedCold = buildNextHomepageFavorites(initial, 14, true, 'shakes');
    expect(addedCold).toEqual({ coffee: [10], cold: [12, 14], tea: [] });

    const addedSyrup = buildNextHomepageFavorites(initial, 15, true, 'syrups');
    expect(addedSyrup).toEqual({ coffee: [10], cold: [12, 15], tea: [] });

    const addedFallback = buildNextHomepageFavorites(initial, 16, true, 'unknown-cat');
    expect(addedFallback).toEqual({ coffee: [10, 16], cold: [12], tea: [] });

    // Deduplicates and moves if item already existed in another group
    const moved = buildNextHomepageFavorites({ coffee: [10], cold: [], tea: [] }, 10, true, 'cold');
    expect(moved).toEqual({ coffee: [], cold: [10], tea: [] });

    // Removes from whichever group contains it
    const removed = buildNextHomepageFavorites({ coffee: [10], cold: [12], tea: [11] }, 12, false, 'cold');
    expect(removed).toEqual({ coffee: [10], cold: [], tea: [11] });
  });

  it('WP-1A.3: Mode B star toggle persists via PUT /manage/homepage-favorites/, serializes rapid clicks, handles PUT error, and preserves Mode A', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/menu';
    const state = createModeBFixtures();
    const putBodies = [];
    const menuPatchCalls = [];
    let deferNextPut = false;
    let failNextPut = false;
    let resolveDeferredPut = null;

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-wp1a3' }));
      }
      if (method === 'PATCH' && target.includes('/manage/menu-items/')) {
        menuPatchCalls.push({ target, body: init.body });
        return Promise.resolve(jsonResponse({}));
      }
      if (method === 'PUT' && target.endsWith('/manage/homepage-favorites/')) {
        const parsed = JSON.parse(String(init.body || '{}'));
        putBodies.push(parsed);
        if (failNextPut) {
          failNextPut = false;
          return Promise.resolve(jsonResponse({ detail: 'خطای سرور منتخب‌ها' }, 500));
        }
        if (deferNextPut) {
          deferNextPut = false;
          return new Promise((resolve) => {
            resolveDeferredPut = () => {
              state.favorites = parsed;
              resolve(jsonResponse({ favorites: state.favorites }));
            };
          });
        }
        state.favorites = parsed;
        return Promise.resolve(jsonResponse({ favorites: state.favorites }));
      }
      if (method === 'GET' && target.includes('/manage/')) {
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    const espressoStar = () => container.querySelector('button[aria-label="منتخب کردن اسپرسو"]');
    const teaStar = () => container.querySelector('button[aria-label="منتخب کردن چای سیاه"]');

    expect(espressoStar()?.getAttribute('aria-pressed')).toBe('true');
    expect(teaStar()?.getAttribute('aria-pressed')).toBe('false');

    // Two rapid clicks: first adds tea (id 11, deferred), second removes espresso (id 10)
    deferNextPut = true;
    await act(async () => {
      teaStar().click();
      espressoStar().click();
      await flushAsync(4);
    });

    // Only the first PUT should be in flight while deferred
    expect(putBodies.length).toBe(1);
    expect(putBodies[0]).toEqual({ coffee: [10], cold: [], tea: [11] });
    expect(menuPatchCalls.length).toBe(0);

    // Resolve first PUT; second queued PUT should then run using the updated favoritesRef
    await act(async () => {
      resolveDeferredPut();
      await flushAsync(12);
    });

    expect(putBodies.length).toBe(2);
    expect(putBodies[1]).toEqual({ coffee: [], cold: [], tea: [11] });
    expect(menuPatchCalls.length).toBe(0);
    expect(espressoStar()?.getAttribute('aria-pressed')).toBe('false');
    expect(teaStar()?.getAttribute('aria-pressed')).toBe('true');

    // PUT failure surfaces error toast and preserves previous state
    failNextPut = true;
    await act(async () => {
      espressoStar().click();
      await flushAsync(8);
    });
    expect(container.textContent).toContain('خطای سرور منتخب‌ها');
    expect(espressoStar()?.getAttribute('aria-pressed')).toBe('false');
    expect(teaStar()?.getAttribute('aria-pressed')).toBe('true');

    // Mode A star toggle makes zero network requests
    act(() => {
      root.unmount();
    });
    vi.unstubAllEnvs();
    const modeAFetch = vi.fn();
    vi.stubGlobal('fetch', modeAFetch);
    window.location.hash = '#/menu';
    root = createRoot(container);
    act(() => {
      root.render(createElement(App));
    });
    const modeAStar = container.querySelector('.star-button');
    const beforePressed = modeAStar.getAttribute('aria-pressed');
    act(() => {
      modeAStar.click();
    });
    expect(modeAStar.getAttribute('aria-pressed')).toBe(beforePressed === 'true' ? 'false' : 'true');
    expect(modeAFetch).not.toHaveBeenCalled();

    window.location.hash = '';
  });

  it('WP-1A.2: maps focal_position, enables Mode B gallery collection drill-down with D06 read-only state, and preserves Mode A', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/collections';
    const state = createModeBFixtures();

    // Unit check: adapter maps focal_position and defaults to '50% 50%'
    const mapped = mapBackendToAdminData({
      menuCategories: state.menuCategories,
      menuItems: state.menuItems,
      favorites: state.favorites,
      eventCategories: state.eventCategories,
      events: state.events,
      collections: [
        ...state.collections,
        { ...state.collections[0], id: 31, public_id: 'no-focal', focal_position: '' },
      ],
      editorialBlocks: state.editorialBlocks,
      siteSettings: state.siteSettings,
    });
    expect(mapped.collections[0].focalPosition).toBe('50% 68%');
    expect(mapped.collections[1].focalPosition).toBe('50% 50%');

    const fetchMock = vi.fn((url) => {
      const target = String(url);
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.includes('/manage/')) {
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    // Cover image uses focalPosition ('50% 68%'), not integer position (0)
    const coverImg = container.querySelector('.gallery-cover img');
    expect(coverImg).not.toBeNull();
    expect(coverImg.style.objectPosition).toBe('50% 68%');

    // Click cover to drill down into numeric collection id 30
    const coverBtn = container.querySelector('.gallery-cover');
    await act(async () => {
      coverBtn.click();
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await flushAsync();
    });

    expect(window.location.hash).toBe('#/collections?audience=women&collection=30');
    const summary = container.querySelector('.gallery-summary');
    expect(summary).not.toBeNull();
    expect(summary.textContent).toContain('انگشترهای سینادیا');
    expect(summary.querySelector('img')?.style.objectPosition).toBe('50% 68%');
    // Edit collection button remains available
    expect(summary.querySelector('button[aria-label="ویرایش مجموعه"]')).not.toBeNull();
    // Mode B D06 read-only notice is shown and add-item buttons are hidden
    expect(container.textContent).toContain('مدیریت آیتم‌های گالری در نسخهٔ زنده هنوز فعال نشده است');
    expect(container.textContent).not.toContain('افزودن آیتم گالری');
    expect(container.textContent).not.toContain('افزودن اولین آیتم');

    // Mode A Gallery drill-down preserves string IDs, objectPosition, and add-item controls
    act(() => {
      root.unmount();
    });
    vi.unstubAllEnvs();
    window.location.hash = '#/collections';
    root = createRoot(container);
    act(() => {
      root.render(createElement(App));
    });

    const modeACoverImg = container.querySelector('.gallery-cover img');
    expect(modeACoverImg?.style.objectPosition).toMatch(/%/);
    const modeACoverBtn = container.querySelector('.gallery-cover');
    act(() => {
      modeACoverBtn.click();
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(container.querySelector('.gallery-summary')).not.toBeNull();
    expect(container.textContent).toContain('افزودن آیتم گالری');

    window.location.hash = '';
  });

  it('WP-1A.4: exposes functional logout inside mobile #more-nav drawer in Mode B and omits it in Mode A', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/dashboard';
    const state = createModeBFixtures();
    let logoutCalls = 0;

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-wp1a4' }));
      }
      if (method === 'POST' && target.endsWith('/auth/logout/')) {
        logoutCalls += 1;
        return Promise.resolve(jsonResponse({ detail: 'logged out' }));
      }
      if (target.includes('/manage/')) {
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    const moreBtn = container.querySelector('button[aria-controls="more-nav"]');
    expect(moreBtn).not.toBeNull();
    act(() => {
      moreBtn.click();
    });

    const moreNav = container.querySelector('#more-nav');
    expect(moreNav).not.toBeNull();
    expect(moreNav.textContent).toContain('staff1');
    const mobileLogoutBtn = moreNav.querySelector('.more-nav-logout');
    expect(mobileLogoutBtn).not.toBeNull();

    await act(async () => {
      mobileLogoutBtn.click();
      await flushAsync(8);
    });

    expect(logoutCalls).toBe(1);
    expect(container.querySelector('#more-nav')).toBeNull();
    expect(container.querySelector('.admin-auth-screen form.record-form')).not.toBeNull();
    expect(container.textContent).toContain('با موفقیت از حساب مدیریت خارج شدید.');

    // Mode A: #more-nav does not render logout button or account footer
    act(() => {
      root.unmount();
    });
    vi.unstubAllEnvs();
    window.location.hash = '#/dashboard';
    root = createRoot(container);
    act(() => {
      root.render(createElement(App));
    });

    const modeAMoreBtn = container.querySelector('button[aria-controls="more-nav"]');
    act(() => {
      modeAMoreBtn.click();
    });
    const modeAMoreNav = container.querySelector('#more-nav');
    expect(modeAMoreNav).not.toBeNull();
    expect(modeAMoreNav.querySelector('.more-nav-logout')).toBeNull();
    expect(modeAMoreNav.querySelector('.more-nav-account')).toBeNull();

    window.location.hash = '';
  });

  it('WP-1A.3 (review fix): RecordEditor save() serializes favorites with quick star clicks and syncs favoritesRef from PUT response even on refresh failure', async () => {
    vi.stubEnv('VITE_ADMIN_API_BASE_URL', '/api/v1');
    window.location.hash = '#/menu';
    const state = createModeBFixtures();
    const putBodies = [];
    let deferFirstPut = true;
    let resolveFirstPut = null;
    let failMenuRefreshOnce = false;

    const fetchMock = vi.fn((url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.endsWith('/auth/me/')) {
        return Promise.resolve(jsonResponse({ user: { id: 1, username: 'staff1', is_staff: true } }));
      }
      if (target.endsWith('/auth/csrf/')) {
        return Promise.resolve(jsonResponse({ csrfToken: 'csrf-wp1a3-save' }));
      }
      if (method === 'PATCH' && target.endsWith('/manage/menu-items/10/')) {
        return Promise.resolve(jsonResponse(state.menuItems[0]));
      }
      if (method === 'PUT' && target.endsWith('/manage/homepage-favorites/')) {
        const parsed = JSON.parse(String(init.body || '{}'));
        putBodies.push(parsed);
        if (deferFirstPut) {
          deferFirstPut = false;
          return new Promise((resolve) => {
            resolveFirstPut = () => {
              state.favorites = parsed;
              resolve(jsonResponse({ favorites: state.favorites }));
            };
          });
        }
        state.favorites = parsed;
        return Promise.resolve(jsonResponse({ favorites: state.favorites }));
      }
      if (method === 'GET' && target.includes('/manage/')) {
        if (failMenuRefreshOnce && putBodies.length === 2 && target.endsWith('/manage/menu-items/')) {
          failMenuRefreshOnce = false;
          return Promise.resolve(jsonResponse({ detail: 'Transient refresh error' }, 500));
        }
        return Promise.resolve(respondForManageGet(target, state));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(createElement(App));
      await flushAsync();
    });

    // 1. Trigger quick star toggle on چای سیاه (id 11) -> PUT #1 is deferred
    const teaStar = container.querySelector('button[aria-label="منتخب کردن چای سیاه"]');
    await act(async () => {
      teaStar.click();
      await flushAsync(4);
    });
    expect(putBodies).toEqual([{ coffee: [10], cold: [], tea: [11] }]);

    // 2. While PUT #1 is still in flight, open RecordEditor for اسپرسو (id 10), uncheck featured, and save
    act(() => {
      container.querySelector('button[aria-label="ویرایش اسپرسو"]').click();
    });
    const dialog = container.querySelector('dialog.modal');
    expect(dialog).not.toBeNull();
    const checkboxes = dialog.querySelectorAll('.checkbox-fields input[type="checkbox"]');
    const featuredCheckbox = checkboxes[1];
    expect(featuredCheckbox.checked).toBe(true);
    act(() => {
      featuredCheckbox.click();
    });
    expect(featuredCheckbox.checked).toBe(false);

    // Fail the background refresh right after save() to prove favoritesRef still synced from PUT #2
    failMenuRefreshOnce = true;
    await act(async () => {
      dialog.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushAsync(6);
    });

    // PUT #2 must NOT have fired yet while PUT #1 is in flight
    expect(putBodies.length).toBe(1);

    // 3. Resolve PUT #1 -> PUT #2 runs using PUT #1's authoritative response (preserving id 11)
    await act(async () => {
      resolveFirstPut();
      await flushAsync(14);
    });
    expect(putBodies.length).toBe(2);
    expect(putBodies[1]).toEqual({ coffee: [], cold: [], tea: [11] });
    expect(container.querySelector('.admin-refresh-banner')).not.toBeNull();

    // 4. Subsequent quick star click on چای سیاه (id 11 -> false) reads favoritesRef synced from PUT #2
    //    (proving removed coffee id 10 is NOT resurrected even though background refresh after save() failed)
    await act(async () => {
      container.querySelector('button[aria-label="منتخب کردن چای سیاه"]').click();
      await flushAsync(10);
    });
    expect(putBodies.length).toBe(3);
    expect(putBodies[2]).toEqual({ coffee: [], cold: [], tea: [] });

    window.location.hash = '';
  });
});
