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
});
