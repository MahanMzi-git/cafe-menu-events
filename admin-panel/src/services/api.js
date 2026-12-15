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
  fetchImpl = (...args) => fetch(...args),
  onSessionExpired = null,
} = {}) {
  const baseUrl = resolveSameOriginApiBase(rawBaseUrl);

  async function request(path, { method = 'GET', body = undefined, skipCsrfFetch = false, suppressExpiryCallback = false, signal = undefined } = {}) {
    const upperMethod = method.toUpperCase();
    const isUnsafe = !SAFE_METHODS.has(upperMethod);

    if (isUnsafe && !skipCsrfFetch && !inMemoryCsrfToken && !readCsrfCookie()) {
      await fetchCsrf();
    }

    const headers = { Accept: 'application/json' };
    if (body !== undefined) {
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
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: upperMethod,
        credentials: 'include',
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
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
      if ((response.status === 401 || response.status === 403) && !suppressExpiryCallback && typeof onSessionExpired === 'function') {
        onSessionExpired(response.status, data);
      }
      const fallback =
        response.status === 429
          ? 'تعداد تلاش‌های ورود بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.'
          : response.status === 401
            ? 'نام کاربری یا رمز عبور نادرست است.'
            : response.status === 403
              ? 'نشست شما منقضی شده یا دسترسی مجاز نیست.'
              : 'عملیات با خطا مواجه شد.';
      throw new AdminApiError(extractErrorMessage(data, fallback), {
        status: response.status,
        data,
        code: response.status === 429 ? 'THROTTLED' : 'HTTP_ERROR',
      });
    }

    return data;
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

  return {
    baseUrl,
    request,
    fetchCsrf,
    getMe,
    login,
    logout,
  };
}
