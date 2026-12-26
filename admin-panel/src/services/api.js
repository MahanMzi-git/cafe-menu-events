// Same-origin session + CSRF API client for Sinadia Admin Panel (Mode B).
// When VITE_ADMIN_API_BASE_URL is unset, Mode A (static demo) remains active
// and zero network requests are issued.

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

let inMemoryCsrfToken = '';

export class AdminApiError extends Error {
  constructor(message, { status = 0, data = null, code = 'API_ERROR' } = {}) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.data = data;
    this.code = code;
  }
}

export function getRawAdminApiBaseUrl(env = import.meta.env) {
  return String(env?.VITE_ADMIN_API_BASE_URL ?? '').trim();
}

export function isLiveBackendMode(env = import.meta.env) {
  return getRawAdminApiBaseUrl(env).length > 0;
}

/**
 * Validate and normalize the configured API base URL.
 * Enforces D03 Same-Origin topology: relative paths (e.g. "/api/v1") or
 * explicit same-origin URLs are permitted; cross-origin URLs are rejected
 * to prevent accidental insecure cross-origin credentialed setups.
 */
export function resolveSameOriginApiBase(rawBase = getRawAdminApiBaseUrl(), currentOrigin = typeof window !== 'undefined' ? window.location.origin : '') {
  const trimmed = String(rawBase || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      throw new AdminApiError('آدرس API نامعتبر است؛ فقط مسیر هم‌دامنه مجاز است.', { code: 'INVALID_ORIGIN' });
    }
    return trimmed;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AdminApiError('آدرس API پیکربندی‌شده معتبر نیست.', { code: 'INVALID_URL' });
  }

  if (currentOrigin && parsed.origin !== currentOrigin) {
    throw new AdminApiError(
      'اتصال پنل مدیریت فقط در حالت هم‌دامنه (Same-Origin) مجاز است و ارسال کوکی به دامنهٔ دیگر مسدود شده است.',
      { code: 'CROSS_ORIGIN_BLOCKED' }
    );
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
}

function readCsrfCookie() {
  if (typeof document === 'undefined' || !document.cookie) return '';
  const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

export function clearInMemoryCsrfToken() {
  inMemoryCsrfToken = '';
}

export function setInMemoryCsrfToken(token) {
  inMemoryCsrfToken = token ? String(token) : '';
}

export function extractErrorMessage(data, fallback = 'خطا در ارتباط با سرور.') {
  if (!data) return fallback;
  if (typeof data === 'string') return data;
  if (typeof data.detail === 'string') return data.detail;
  if (Array.isArray(data.detail) && data.detail.length) return String(data.detail[0]);
  for (const value of Object.values(data)) {
    if (typeof value === 'string' && value.trim()) return value;
    if (Array.isArray(value) && value.length) return String(value[0]);
  }
  return fallback;
}

export function createAdminApiClient({
  rawBaseUrl = getRawAdminApiBaseUrl(),
  fetchImpl = undefined,
  xhrFactory = undefined,
  onSessionExpired = null,
} = {}) {
  const baseUrl = resolveSameOriginApiBase(rawBaseUrl);
  const hasCustomFetch = typeof fetchImpl === 'function';
  const effectiveFetch = hasCustomFetch ? fetchImpl : (...args) => fetch(...args);

  function mapHttpError(status, data, { suppressExpiryCallback = false } = {}) {
    if ((status === 401 || status === 403) && !suppressExpiryCallback && typeof onSessionExpired === 'function') {
      onSessionExpired(status, data);
    }
    const fallback =
      status === 413
        ? 'حجم تصویر بیش از ۲ مگابایت مجاز است.'
        : status === 429
          ? 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.'
          : status === 401
            ? 'نام کاربری یا رمز عبور نادرست است.'
            : status === 403
              ? 'نشست شما منقضی شده یا دسترسی مجاز نیست.'
              : 'عملیات با خطا مواجه شد.';
    return new AdminApiError(extractErrorMessage(data, fallback), {
      status,
      data,
      code: status === 429 ? 'THROTTLED' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'HTTP_ERROR',
    });
  }

  async function request(path, { method = 'GET', body = undefined, headers: extraHeaders = undefined, skipCsrfFetch = false, suppressExpiryCallback = false, signal = undefined } = {}) {
    const upperMethod = method.toUpperCase();
    const isUnsafe = !SAFE_METHODS.has(upperMethod);
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

    if (isUnsafe && !skipCsrfFetch && !inMemoryCsrfToken && !readCsrfCookie()) {
      await fetchCsrf();
    }

    const headers = { Accept: 'application/json', ...(extraHeaders || {}) };
    if (body !== undefined && !isFormData) {
      headers['Content-Type'] = 'application/json';
    }
    if (isUnsafe) {
      const token = inMemoryCsrfToken || readCsrfCookie();
      if (token) {
        headers['X-CSRFToken'] = token;
      }
    }

    let response;
    try {
      response = await effectiveFetch(`${baseUrl}${path}`, {
        method: upperMethod,
        credentials: 'include',
        headers,
        body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        throw new AdminApiError('درخواست لغو شد.', { status: 0, code: 'ABORTED' });
      }
      throw new AdminApiError('ارتباط با سرور برقرار نشد. لطفاً دوباره تلاش کنید.', {
        status: 0,
        code: 'NETWORK_ERROR',
      });
    }

    let data = null;
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    }

    if (data && typeof data.csrfToken === 'string' && data.csrfToken) {
      setInMemoryCsrfToken(data.csrfToken);
    }

    if (!response.ok) {
      throw mapHttpError(response.status, data, { suppressExpiryCallback });
    }

    return data;
  }

  async function uploadFile(
    path,
    file,
    {
      fieldName = 'file',
      onProgress = null,
      signal = undefined,
      skipCsrfFetch = false,
      suppressExpiryCallback = false,
    } = {}
  ) {
    if (!skipCsrfFetch && !inMemoryCsrfToken && !readCsrfCookie()) {
      await fetchCsrf();
    }

    const formData = new FormData();
    formData.append(fieldName, file);

    const canUseXhr =
      typeof xhrFactory === 'function' ||
      (typeof onProgress === 'function' && !hasCustomFetch && typeof XMLHttpRequest !== 'undefined');

    if (!canUseXhr) {
      return request(path, {
        method: 'POST',
        body: formData,
        skipCsrfFetch: true,
        suppressExpiryCallback,
        signal,
      });
    }

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new AdminApiError('درخواست لغو شد.', { status: 0, code: 'ABORTED' }));
        return;
      }

      const xhr = typeof xhrFactory === 'function' ? xhrFactory() : new XMLHttpRequest();
      const handleAbort = () => {
        try {
          xhr.abort();
        } catch {
          // Ignore abort cleanup error
        }
      };

      const cleanup = () => {
        if (signal) {
          signal.removeEventListener('abort', handleAbort);
        }
      };

      if (signal) {
        signal.addEventListener('abort', handleAbort, { once: true });
      }

      xhr.open('POST', `${baseUrl}${path}`, true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Accept', 'application/json');
      const token = inMemoryCsrfToken || readCsrfCookie();
      if (token) {
        xhr.setRequestHeader('X-CSRFToken', token);
      }

      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) {
            const percent = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
            onProgress(percent);
          }
        };
      }

      xhr.onload = () => {
        cleanup();
        let data = null;
        const contentType = xhr.getResponseHeader?.('content-type') || '';
        if (contentType.includes('application/json') && xhr.responseText) {
          try {
            data = JSON.parse(xhr.responseText);
          } catch {
            data = null;
          }
        }
        if (data && typeof data.csrfToken === 'string' && data.csrfToken) {
          setInMemoryCsrfToken(data.csrfToken);
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          if (typeof onProgress === 'function') {
            onProgress(100);
          }
          resolve(data);
          return;
        }
        reject(mapHttpError(xhr.status, data, { suppressExpiryCallback }));
      };

      xhr.onerror = () => {
        cleanup();
        reject(
          new AdminApiError('ارتباط با سرور برقرار نشد. لطفاً دوباره تلاش کنید.', {
            status: 0,
            code: 'NETWORK_ERROR',
          })
        );
      };

      xhr.onabort = () => {
        cleanup();
        reject(new AdminApiError('درخواست لغو شد.', { status: 0, code: 'ABORTED' }));
      };

      xhr.send(formData);
    });
  }

  async function uploadMedia(file, options = {}) {
    return uploadFile('/manage/media/upload/', file, options);
  }

  async function uploadVideo(file, options = {}) {
    return uploadFile('/manage/media/video-upload/', file, options);
  }

  async function listMediaLibrary(type = '') {
    const query = type ? `?type=${encodeURIComponent(type)}` : '';
    return request(`/manage/media/library/${query}`, { method: 'GET' });
  }

  async function deleteMediaAsset(storagePath, { force = false } = {}) {
    const query = `?storage_path=${encodeURIComponent(storagePath)}${force ? '&force=true' : ''}`;
    return request(`/manage/media/library/${query}`, { method: 'DELETE' });
  }

  async function saveEditorialBlock(blockKey, body) {
    return request(`/manage/editorial-blocks/${encodeURIComponent(blockKey)}/`, {
      method: 'PATCH',
      body,
    });
  }

  async function fetchCsrf() {
    const data = await request('/auth/csrf/', {
      method: 'GET',
      skipCsrfFetch: true,
      suppressExpiryCallback: true,
    });
    if (data?.csrfToken) {
      setInMemoryCsrfToken(data.csrfToken);
    }
    return data?.csrfToken || '';
  }

  async function getMe() {
    return request('/auth/me/', {
      method: 'GET',
      suppressExpiryCallback: true,
    });
  }

  async function login(username, password) {
    await fetchCsrf();
    return request('/auth/login/', {
      method: 'POST',
      body: { username, password },
      skipCsrfFetch: true,
      suppressExpiryCallback: true,
    });
  }

  async function logout() {
    try {
      await request('/auth/logout/', {
        method: 'POST',
        suppressExpiryCallback: true,
      });
    } finally {
      clearInMemoryCsrfToken();
    }
  }

  async function listSalesPurchases(params = {}, opts = {}) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/manage/sales/purchases/${suffix}`, { method: 'GET', ...opts });
  }

  async function createSalesPurchase(payload, { idempotencyKey = '', ...opts } = {}) {
    const extraHeaders = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;
    return request('/manage/sales/purchases/', { method: 'POST', body: payload, headers: extraHeaders, ...opts });
  }

  async function getSalesPurchase(id, opts = {}) {
    return request(`/manage/sales/purchases/${encodeURIComponent(id)}/`, { method: 'GET', ...opts });
  }

  async function addSalesPayment(purchaseId, payload, { idempotencyKey = '', ...opts } = {}) {
    const extraHeaders = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;
    return request(`/manage/sales/purchases/${encodeURIComponent(purchaseId)}/payments/`, {
      method: 'POST',
      body: payload,
      headers: extraHeaders,
      ...opts,
    });
  }

  async function correctSalesPurchase(purchaseId, payload, opts = {}) {
    return request(`/manage/sales/purchases/${encodeURIComponent(purchaseId)}/correct/`, {
      method: 'POST',
      body: payload,
      ...opts,
    });
  }

  async function refundSalesPurchase(purchaseId, payload, opts = {}) {
    return request(`/manage/sales/purchases/${encodeURIComponent(purchaseId)}/refund/`, {
      method: 'POST',
      body: payload,
      ...opts,
    });
  }

  async function voidSalesPurchase(purchaseId, payload, opts = {}) {
    return request(`/manage/sales/purchases/${encodeURIComponent(purchaseId)}/void/`, {
      method: 'POST',
      body: payload,
      ...opts,
    });
  }

  async function searchSalesCustomers(params = {}, opts = {}) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/manage/sales/customers/${suffix}`, { method: 'GET', ...opts });
  }

  async function createSalesCustomer(payload, opts = {}) {
    return request('/manage/sales/customers/', { method: 'POST', body: payload, ...opts });
  }

  async function getSalesCustomer(id, opts = {}) {
    return request(`/manage/sales/customers/${encodeURIComponent(id)}/`, { method: 'GET', ...opts });
  }

  async function updateSalesCustomer(id, payload, opts = {}) {
    return request(`/manage/sales/customers/${encodeURIComponent(id)}/`, { method: 'PATCH', body: payload, ...opts });
  }

  async function getSalesCustomerMetrics(params = {}, opts = {}) {
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/manage/sales/customers/metrics/${suffix}`, { method: 'GET', ...opts });
  }

  async function getLoyaltySettings(opts = {}) {
    return request('/manage/sales/loyalty/settings/', { method: 'GET', ...opts });
  }

  async function updateLoyaltySettings(payload, opts = {}) {
    return request('/manage/sales/loyalty/settings/', { method: 'PATCH', body: payload, ...opts });
  }

  async function listDiscountCampaigns(opts = {}) {
    return request('/manage/sales/campaigns/', { method: 'GET', ...opts });
  }

  async function createDiscountCampaign(payload, opts = {}) {
    return request('/manage/sales/campaigns/', { method: 'POST', body: payload, ...opts });
  }

  async function updateDiscountCampaign(id, payload, opts = {}) {
    return request(`/manage/sales/campaigns/${encodeURIComponent(id)}/`, { method: 'PATCH', body: payload, ...opts });
  }

  async function previewDiscountCampaign(payload, opts = {}) {
    return request('/manage/sales/campaigns/preview/', { method: 'POST', body: payload, ...opts });
  }

  async function listExpenseCategories(params = {}, opts = {}) {
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/manage/expenses/categories/${suffix}`, { method: 'GET', ...opts });
  }

  async function createExpenseCategory(payload, opts = {}) {
    return request('/manage/expenses/categories/', { method: 'POST', body: payload, ...opts });
  }

  async function updateExpenseCategory(id, payload, opts = {}) {
    return request(`/manage/expenses/categories/${encodeURIComponent(id)}/`, { method: 'PATCH', body: payload, ...opts });
  }

  async function listExpenses(params = {}, opts = {}) {
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/manage/expenses/${suffix}`, { method: 'GET', ...opts });
  }

  async function createExpense(payload, { idempotencyKey = '', ...opts } = {}) {
    const extraHeaders = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;
    return request('/manage/expenses/', { method: 'POST', body: payload, headers: extraHeaders, ...opts });
  }

  async function getExpense(id, opts = {}) {
    return request(`/manage/expenses/${encodeURIComponent(id)}/`, { method: 'GET', ...opts });
  }

  async function updateExpense(id, payload, opts = {}) {
    return request(`/manage/expenses/${encodeURIComponent(id)}/`, { method: 'PATCH', body: payload, ...opts });
  }

  async function voidExpense(id, payload, opts = {}) {
    return request(`/manage/expenses/${encodeURIComponent(id)}/void/`, { method: 'POST', body: payload, ...opts });
  }

  function buildQueryString(params = {}) {
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    });
    const encoded = qs.toString();
    return encoded ? `?${encoded}` : '';
  }

  async function getFinancialReport(params = {}, opts = {}) {
    return request(`/manage/reports/financial/${buildQueryString(params)}`, {
      method: 'GET',
      suppressExpiryCallback: true,
      ...opts,
    });
  }

  async function getFinancialReportFilterOptions(opts = {}) {
    return request('/manage/reports/filter-options/', {
      method: 'GET',
      suppressExpiryCallback: true,
      ...opts,
    });
  }

  async function downloadFinancialReportPdf(params = {}, { signal = undefined } = {}) {
    let response;
    try {
      response = await effectiveFetch(`${baseUrl}/manage/reports/financial/pdf/${buildQueryString(params)}`, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/pdf, application/json' },
        signal,
      });
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        throw new AdminApiError('درخواست لغو شد.', { status: 0, code: 'ABORTED' });
      }
      throw new AdminApiError('ارتباط با سرور برای دریافت PDF برقرار نشد.', {
        status: 0,
        code: 'NETWORK_ERROR',
      });
    }

    if (!response.ok) {
      let errData = null;
      const ct = response.headers?.get?.('content-type') || '';
      if (ct.includes('application/json')) {
        try {
          errData = await response.json();
        } catch {
          errData = null;
        }
      }
      throw mapHttpError(response.status, errData, { suppressExpiryCallback: true });
    }

    const blob = await response.blob();
    const disposition = response.headers?.get?.('content-disposition') || '';
    const match = disposition.match(/filename="?([^";]+)"?/i);
    const filename = match ? match[1] : 'sinadia-financial-report.pdf';
    return { blob, filename };
  }

  async function listRbacPermissions(opts = {}) {
    return request('/manage/access/permissions/', { method: 'GET', suppressExpiryCallback: true, ...opts });
  }

  async function listRbacRoles(opts = {}) {
    return request('/manage/access/roles/', { method: 'GET', suppressExpiryCallback: true, ...opts });
  }

  async function createRbacRole(payload, opts = {}) {
    return request('/manage/access/roles/', { method: 'POST', body: payload, suppressExpiryCallback: true, ...opts });
  }

  async function updateRbacRole(id, payload, opts = {}) {
    return request(`/manage/access/roles/${encodeURIComponent(id)}/`, { method: 'PATCH', body: payload, suppressExpiryCallback: true, ...opts });
  }

  async function deleteRbacRole(id, payload, opts = {}) {
    return request(`/manage/access/roles/${encodeURIComponent(id)}/`, { method: 'DELETE', body: payload, suppressExpiryCallback: true, ...opts });
  }

  async function listRbacUsers(opts = {}) {
    return request('/manage/access/users/', { method: 'GET', suppressExpiryCallback: true, ...opts });
  }

  async function updateRbacUserRoles(id, payload, opts = {}) {
    return request(`/manage/access/users/${encodeURIComponent(id)}/roles/`, { method: 'PATCH', body: payload, suppressExpiryCallback: true, ...opts });
  }

  async function listRbacAuditLogs(params = {}, opts = {}) {
    return request(`/manage/access/audit-logs/${buildQueryString(params)}`, { method: 'GET', suppressExpiryCallback: true, ...opts });
  }

  return {
    baseUrl,
    request,
    uploadFile,
    uploadMedia,
    uploadVideo,
    listMediaLibrary,
    deleteMediaAsset,
    saveEditorialBlock,
    fetchCsrf,
    getMe,
    login,
    logout,
    listSalesPurchases,
    createSalesPurchase,
    getSalesPurchase,
    addSalesPayment,
    correctSalesPurchase,
    refundSalesPurchase,
    voidSalesPurchase,
    searchSalesCustomers,
    createSalesCustomer,
    getSalesCustomer,
    updateSalesCustomer,
    getSalesCustomerMetrics,
    getLoyaltySettings,
    updateLoyaltySettings,
    listDiscountCampaigns,
    createDiscountCampaign,
    updateDiscountCampaign,
    previewDiscountCampaign,
    listExpenseCategories,
    createExpenseCategory,
    updateExpenseCategory,
    listExpenses,
    createExpense,
    getExpense,
    updateExpense,
    voidExpense,
    getFinancialReport,
    getFinancialReportFilterOptions,
    downloadFinancialReportPdf,
    listRbacPermissions,
    listRbacRoles,
    createRbacRole,
    updateRbacRole,
    deleteRbacRole,
    listRbacUsers,
    updateRbacUserRoles,
    listRbacAuditLogs,
  };
}
