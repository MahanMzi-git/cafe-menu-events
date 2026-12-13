import { legacyUnconfirmedEventIds } from '../content/events';
import { formatMenuCardPrice } from './price';
import type {
  Audience,
  CafeEvent,
  EditorialBlocks,
  EventCategoryId,
  EventCategoryRecord,
  FeaturedTabGroup,
  JewelryCategory,
  MenuCategoryId,
  MenuCategoryRecord,
  MenuItem,
  SiteSettings,
} from '../types/domain';

export type PublicApiResource = 'menu' | 'events' | 'gallery' | 'site';

export interface PublicMenuPayload {
  categories: MenuCategoryRecord[];
  items: MenuItem[];
  favorites: Record<FeaturedTabGroup, string[]>;
}

export interface PublicEventsPayload {
  categories: EventCategoryRecord[];
  events: CafeEvent[];
}

export interface PublicGalleryPayload {
  audiences: Record<Audience, JewelryCategory[]>;
}

export interface PublicSitePayload {
  settings: SiteSettings | null;
  editorialBlocks: EditorialBlocks;
}

export class ApiClientError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
  }
}

export function getApiBaseUrl(override?: string | null): string | null {
  const raw = override !== undefined ? (override ?? '') : (import.meta.env.VITE_API_BASE_URL ?? '');
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, '');
}

export function buildPublicApiUrl(baseUrl: string, resource: PublicApiResource): string {
  return `${baseUrl}/public/${resource}/`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];
  if (typeof value !== 'string') {
    throw new ApiClientError(`پاسخ نامعتبر از سرور: فیلد ${key} باید متن باشد.`);
  }
  return value;
}

function optionalString(obj: Record<string, unknown>, key: string, fallback = ''): string {
  const value = obj[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') {
    throw new ApiClientError(`پاسخ نامعتبر از سرور: فیلد ${key} باید متن باشد.`);
  }
  return value;
}

function requireInteger(obj: Record<string, unknown>, key: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ApiClientError(`پاسخ نامعتبر از سرور: فیلد ${key} باید عدد صحیح باشد.`);
  }
  return value;
}

function optionalNumber(obj: Record<string, unknown>, key: string, fallback: number): number {
  const value = obj[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ApiClientError(`پاسخ نامعتبر از سرور: فیلد ${key} باید عدد باشد.`);
  }
  return value;
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiClientError('ارتباط با سرور برقرار نشد. لطفاً دوباره تلاش کنید.');
  }

  if (!response.ok) {
    throw new ApiClientError(`دریافت اطلاعات از سرور ناموفق بود (کد ${response.status}).`, response.status);
  }

  try {
    return await response.json();
  } catch {
    throw new ApiClientError('پاسخ دریافتی از سرور قالب JSON معتبر نداشت.', response.status);
  }
}

export async function fetchPublicMenu(baseUrl: string, signal?: AbortSignal): Promise<PublicMenuPayload> {
  const data = await fetchJson(buildPublicApiUrl(baseUrl, 'menu'), signal);
  if (!isRecord(data) || !Array.isArray(data.categories) || !Array.isArray(data.items) || !isRecord(data.favorites)) {
    throw new ApiClientError('ساختار پاسخ منو از سرور معتبر نیست.');
  }

  const categories: MenuCategoryRecord[] = data.categories.map((row) => {
    if (!isRecord(row)) throw new ApiClientError('ساختار دسته‌بندی منو معتبر نیست.');
    return {
      id: requireString(row, 'id'),
      name: requireString(row, 'name'),
      position: requireInteger(row, 'position'),
    };
  });

  const items: MenuItem[] = data.items.map((row) => {
    if (!isRecord(row)) throw new ApiClientError('ساختار آیتم منو معتبر نیست.');
    const priceToman = requireInteger(row, 'price_toman');
    const description = optionalString(row, 'description');
    return {
      id: requireString(row, 'id'),
      name: requireString(row, 'name'),
      category: requireString(row, 'category') as MenuCategoryId,
      price: formatMenuCardPrice(priceToman),
      priceToman,
      image: optionalString(row, 'image'),
      ...(description ? { description } : {}),
    };
  });

  const favoritesObj = data.favorites;
  const readFavoriteGroup = (group: FeaturedTabGroup): string[] => {
    const raw = favoritesObj[group];
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string')) {
      throw new ApiClientError(`ساختار منتخب‌های گروه ${group} معتبر نیست.`);
    }
    return raw as string[];
  };

  return {
    categories,
    items,
    favorites: {
      coffee: readFavoriteGroup('coffee'),
      cold: readFavoriteGroup('cold'),
      tea: readFavoriteGroup('tea'),
    },
  };
}

export async function fetchPublicEvents(baseUrl: string, signal?: AbortSignal): Promise<PublicEventsPayload> {
  const data = await fetchJson(buildPublicApiUrl(baseUrl, 'events'), signal);
  if (!isRecord(data) || !Array.isArray(data.categories) || !Array.isArray(data.events)) {
    throw new ApiClientError('ساختار پاسخ رویدادها از سرور معتبر نیست.');
  }

  const categories: EventCategoryRecord[] = data.categories.map((row) => {
    if (!isRecord(row)) throw new ApiClientError('ساختار دسته‌بندی رویداد معتبر نیست.');
    return {
      id: requireString(row, 'id'),
      name: requireString(row, 'name'),
      position: requireInteger(row, 'position'),
    };
  });

  const events: CafeEvent[] = [];
  for (const row of data.events) {
    if (!isRecord(row)) throw new ApiClientError('ساختار رویداد معتبر نیست.');
    const id = requireString(row, 'id');
    const seriesId = optionalString(row, 'series_id', id);
    if (legacyUnconfirmedEventIds.has(id) || legacyUnconfirmedEventIds.has(seriesId)) {
      continue;
    }
    events.push({
      id,
      category: requireString(row, 'category') as Exclude<EventCategoryId, 'all'>,
      title: requireString(row, 'title'),
      description: optionalString(row, 'description'),
      dateLabel: requireString(row, 'date_label'),
      time: optionalString(row, 'time'),
      image: optionalString(row, 'image'),
      alt: optionalString(row, 'alt'),
    });
  }

  return { categories, events };
}

export async function fetchPublicGallery(baseUrl: string, signal?: AbortSignal): Promise<PublicGalleryPayload> {
  const data = await fetchJson(buildPublicApiUrl(baseUrl, 'gallery'), signal);
  if (!isRecord(data) || !Array.isArray(data.collections)) {
    throw new ApiClientError('ساختار پاسخ گالری از سرور معتبر نیست.');
  }

  const audiences: Record<Audience, JewelryCategory[]> = { women: [], men: [] };
  for (const row of data.collections) {
    if (!isRecord(row)) throw new ApiClientError('ساختار مجموعه گالری معتبر نیست.');
    const audience = requireString(row, 'audience');
    if (audience !== 'women' && audience !== 'men') continue;
    const description = optionalString(row, 'description');
    audiences[audience].push({
      id: requireString(row, 'category') as JewelryCategory['id'],
      name: requireString(row, 'name'),
      title: requireString(row, 'title'),
      image: optionalString(row, 'image'),
      width: optionalNumber(row, 'width', 800),
      height: optionalNumber(row, 'height', 800),
      position: optionalString(row, 'position', '50% 50%'),
      alt: optionalString(row, 'alt'),
      ...(description ? { description } : {}),
    });
  }

  return { audiences };
}

export async function fetchPublicSite(baseUrl: string, signal?: AbortSignal): Promise<PublicSitePayload> {
  const data = await fetchJson(buildPublicApiUrl(baseUrl, 'site'), signal);
  if (!isRecord(data) || !isRecord(data.editorial_blocks)) {
    throw new ApiClientError('ساختار پاسخ اطلاعات سایت از سرور معتبر نیست.');
  }

  let settings: SiteSettings | null = null;
  if (data.settings !== null && data.settings !== undefined) {
    if (!isRecord(data.settings)) {
      throw new ApiClientError('ساختار تنظیمات سایت معتبر نیست.');
    }
    settings = {
      name: requireString(data.settings, 'name'),
      phone: optionalString(data.settings, 'phone'),
      phoneHref: optionalString(data.settings, 'phone_href'),
      address: optionalString(data.settings, 'address'),
      hours: optionalString(data.settings, 'hours'),
      instagram: optionalString(data.settings, 'instagram'),
      instagramUrl: optionalString(data.settings, 'instagram_url'),
    };
  }

  const editorialBlocks: EditorialBlocks = {};
  for (const [key, value] of Object.entries(data.editorial_blocks)) {
    if (!isRecord(value)) {
      throw new ApiClientError(`ساختار بلوک متنی ${key} معتبر نیست.`);
    }
    editorialBlocks[key] = {
      title: requireString(value, 'title'),
      text: optionalString(value, 'text'),
    };
  }

  return { settings, editorialBlocks };
}
