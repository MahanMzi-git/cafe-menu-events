import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cafeContact } from '../content/contact';
import { publicEvents } from '../content/events';
import { jewelryAudiences } from '../content/jewelry';
import { featuredMenuGroups, menuCategories, menuCategoryIds, menuItems } from '../content/menu';
import {
  ApiClientError,
  fetchPublicEvents,
  fetchPublicGallery,
  fetchPublicMenu,
  fetchPublicSite,
  getApiBaseUrl,
} from './api';
import type {
  PublicApiResource,
  PublicEventsPayload,
  PublicGalleryPayload,
  PublicMenuPayload,
  PublicSitePayload,
} from './api';
import type { EditorialBlocks, SiteSettings } from '../types/domain';

export type ResourceStatus = 'loading' | 'ready' | 'error';

export interface ResourceState<T> {
  status: ResourceStatus;
  data: T | null;
  error: string | null;
  retry: () => void;
}

export interface CatalogContextValue {
  mode: 'static' | 'api';
  apiBaseUrl: string | null;
  menu: ResourceState<PublicMenuPayload>;
  events: ResourceState<PublicEventsPayload>;
  gallery: ResourceState<PublicGalleryPayload>;
  site: ResourceState<PublicSitePayload>;
}

const DEFAULT_SITE_SETTINGS: SiteSettings = {
  name: 'خانه سینادیا',
  phone: cafeContact.phoneLabel,
  phoneHref: cafeContact.phoneHref,
  address: 'مشهد، احمدآباد، پاستور ۹، پلاک ۴',
  hours: '۹ تا ۲۳:۱۵',
  instagram: 'sinadia_artgallery',
  instagramUrl: 'https://www.instagram.com/sinadia_artgallery/',
};

const DEFAULT_EDITORIAL_BLOCKS: EditorialBlocks = {
  'home-story': {
    title: 'داستان خانه',
    text: 'سینادیا از دلِ گفت‌وگو و هنر شکل گرفت؛ جایی که هر فنجان شروع یک مکث تازه است.',
  },
  'home-message': {
    title: 'پیام خانه',
    text: 'یک خانه برای با هم بودن',
  },
  'menu-intro': {
    title: 'معرفی منو',
    text: 'قهوه‌ای برای گپ زدن، چای برای کمی ماندن.',
  },
  'gallery-intro': {
    title: 'معرفی گالری',
    text: 'طراحی‌های منحصربه‌فرد سینادیا. برای درخشیدن در مهم‌ترین لحظات زندگی شما.',
  },
  'gallery-story': {
    title: 'روایت گالری',
    text: 'آبی، نقطهٔ آرامِ یک ترکیب است؛ کنار رنگ‌های روشن می‌درخشد و با یک زیور ظریف، به انتخابی شخصی تبدیل می‌شود.',
  },
  'reservation-help': {
    title: 'راهنمای هماهنگی رزرو',
    text: 'جزئیات درخواستتان را آماده کنید و با کافه تماس بگیرید. ظرفیت و زمان برنامه‌ها در تماس بررسی می‌شود و رزرو پس از تأیید کافه قطعی است.',
  },
};

const STATIC_MENU_PAYLOAD: PublicMenuPayload = {
  categories: menuCategoryIds.map((id, position) => ({
    id,
    name: menuCategories[id],
    position,
  })),
  items: menuItems,
  favorites: {
    coffee: [...featuredMenuGroups.coffee],
    cold: [...featuredMenuGroups.cold],
    tea: [...featuredMenuGroups.tea],
  },
};

const STATIC_EVENTS_PAYLOAD: PublicEventsPayload = {
  categories: [
    { id: 'kids', name: 'خانه کودک', position: 0 },
    { id: 'arts', name: 'رویدادهای هنری', position: 1 },
    { id: 'music', name: 'رویدادهای موسیقی', position: 2 },
  ],
  events: publicEvents,
};

const STATIC_GALLERY_PAYLOAD: PublicGalleryPayload = {
  audiences: jewelryAudiences,
};

const STATIC_SITE_PAYLOAD: PublicSitePayload = {
  settings: DEFAULT_SITE_SETTINGS,
  editorialBlocks: DEFAULT_EDITORIAL_BLOCKS,
};

const noop = () => {};

const STATIC_CONTEXT_VALUE: CatalogContextValue = {
  mode: 'static',
  apiBaseUrl: null,
  menu: { status: 'ready', data: STATIC_MENU_PAYLOAD, error: null, retry: noop },
  events: { status: 'ready', data: STATIC_EVENTS_PAYLOAD, error: null, retry: noop },
  gallery: { status: 'ready', data: STATIC_GALLERY_PAYLOAD, error: null, retry: noop },
  site: { status: 'ready', data: STATIC_SITE_PAYLOAD, error: null, retry: noop },
};

const CatalogContext = createContext<CatalogContextValue>(STATIC_CONTEXT_VALUE);

type SliceDataMap = {
  menu: PublicMenuPayload;
  events: PublicEventsPayload;
  gallery: PublicGalleryPayload;
  site: PublicSitePayload;
};

type SliceInternal<T> = {
  status: ResourceStatus;
  data: T | null;
  error: string | null;
};

function createInitialSlice<T>(
  mode: 'static' | 'api',
  staticValue: T,
): SliceInternal<T> {
  if (mode === 'static') {
    return { status: 'ready', data: staticValue, error: null };
  }
  return { status: 'loading', data: null, error: null };
}

export function CatalogProvider({
  children,
  apiBaseUrl: apiBaseOverride,
}: {
  children?: ReactNode;
  apiBaseUrl?: string | null;
}) {
  const apiBaseUrl = getApiBaseUrl(apiBaseOverride);
  const mode: 'static' | 'api' = apiBaseUrl ? 'api' : 'static';

  const [menuState, setMenuState] = useState<SliceInternal<PublicMenuPayload>>(() =>
    createInitialSlice(mode, STATIC_MENU_PAYLOAD),
  );
  const [eventsState, setEventsState] = useState<SliceInternal<PublicEventsPayload>>(() =>
    createInitialSlice(mode, STATIC_EVENTS_PAYLOAD),
  );
  const [galleryState, setGalleryState] = useState<SliceInternal<PublicGalleryPayload>>(() =>
    createInitialSlice(mode, STATIC_GALLERY_PAYLOAD),
  );
  const [siteState, setSiteState] = useState<SliceInternal<PublicSitePayload>>(() =>
    createInitialSlice(mode, STATIC_SITE_PAYLOAD),
  );
  const [previewBlocks, setPreviewBlocks] = useState<EditorialBlocks | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || window.parent === window) return;
    const isCurrentLocalDev =
      window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    const isAllowedOrigin = (origin: string) => {
      if (origin === window.location.origin) return true;
      if (!isCurrentLocalDev) return false;
      try {
        const parsed = new URL(origin);
        return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
      } catch {
        return false;
      }
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (!isAllowedOrigin(event.origin)) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'SINADIA_CMS_PREVIEW' && msg.editorialBlocks && typeof msg.editorialBlocks === 'object' && !Array.isArray(msg.editorialBlocks)) {
        const sanitized: EditorialBlocks = {};
        for (const [key, val] of Object.entries(msg.editorialBlocks as Record<string, unknown>)) {
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
          if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
          const record = val as Record<string, unknown>;
          const title = typeof record.title === 'string' ? record.title : '';
          const text = typeof record.text === 'string' ? record.text : '';
          sanitized[key] = { title, text };
        }
        setPreviewBlocks(sanitized);
      } else if (msg.type === 'SINADIA_CMS_PREVIEW_CLEAR') {
        setPreviewBlocks(null);
      }
    };
    window.addEventListener('message', onMessage);
    try {
      window.parent.postMessage({ type: 'SINADIA_CMS_PREVIEW_READY' }, '*');
    } catch {
      // Ignore cross-origin parent handshake errors
    }
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const controllersRef = useRef<Partial<Record<PublicApiResource, AbortController>>>({});

  const loadResource = useCallback(
    (resource: PublicApiResource) => {
      if (!apiBaseUrl) return;
      controllersRef.current[resource]?.abort();
      const controller = new AbortController();
      controllersRef.current[resource] = controller;

      const setLoading = () => {
        if (resource === 'menu') setMenuState({ status: 'loading', data: null, error: null });
        else if (resource === 'events') setEventsState({ status: 'loading', data: null, error: null });
        else if (resource === 'gallery') setGalleryState({ status: 'loading', data: null, error: null });
        else setSiteState({ status: 'loading', data: null, error: null });
      };

      const setError = (message: string) => {
        if (resource === 'menu') setMenuState({ status: 'error', data: null, error: message });
        else if (resource === 'events') setEventsState({ status: 'error', data: null, error: message });
        else if (resource === 'gallery') setGalleryState({ status: 'error', data: null, error: message });
        else setSiteState({ status: 'error', data: null, error: message });
      };

      setLoading();

      const request =
        resource === 'menu'
          ? fetchPublicMenu(apiBaseUrl, controller.signal).then((data) => {
              if (!controller.signal.aborted) setMenuState({ status: 'ready', data, error: null });
            })
          : resource === 'events'
            ? fetchPublicEvents(apiBaseUrl, controller.signal).then((data) => {
                if (!controller.signal.aborted) setEventsState({ status: 'ready', data, error: null });
              })
            : resource === 'gallery'
              ? fetchPublicGallery(apiBaseUrl, controller.signal).then((data) => {
                  if (!controller.signal.aborted) setGalleryState({ status: 'ready', data, error: null });
                })
              : fetchPublicSite(apiBaseUrl, controller.signal).then((data) => {
                  if (!controller.signal.aborted) setSiteState({ status: 'ready', data, error: null });
                });

      request.catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
          return;
        }
        const message =
          error instanceof ApiClientError
            ? error.message
            : 'دریافت اطلاعات از سرور با خطا مواجه شد. لطفاً دوباره تلاش کنید.';
        setError(message);
      });
    },
    [apiBaseUrl],
  );

  useEffect(() => {
    if (mode === 'static') {
      setMenuState({ status: 'ready', data: STATIC_MENU_PAYLOAD, error: null });
      setEventsState({ status: 'ready', data: STATIC_EVENTS_PAYLOAD, error: null });
      setGalleryState({ status: 'ready', data: STATIC_GALLERY_PAYLOAD, error: null });
      setSiteState({ status: 'ready', data: STATIC_SITE_PAYLOAD, error: null });
      return;
    }

    loadResource('menu');
    loadResource('events');
    loadResource('gallery');
    loadResource('site');

    return () => {
      for (const controller of Object.values(controllersRef.current)) {
        controller?.abort();
      }
      controllersRef.current = {};
    };
  }, [mode, loadResource]);

  const mergedSiteState = useMemo<SliceInternal<PublicSitePayload>>(() => {
    if (!previewBlocks) return siteState;
    const baseData = siteState.data ?? STATIC_SITE_PAYLOAD;
    return {
      status: 'ready',
      error: null,
      data: {
        ...baseData,
        editorialBlocks: {
          ...baseData.editorialBlocks,
          ...previewBlocks,
        },
      },
    };
  }, [siteState, previewBlocks]);

  const value = useMemo<CatalogContextValue>(
    () => ({
      mode,
      apiBaseUrl,
      menu: { ...menuState, retry: () => loadResource('menu') },
      events: { ...eventsState, retry: () => loadResource('events') },
      gallery: { ...galleryState, retry: () => loadResource('gallery') },
      site: { ...mergedSiteState, retry: () => loadResource('site') },
    }),
    [mode, apiBaseUrl, menuState, eventsState, galleryState, mergedSiteState, loadResource],
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog(): CatalogContextValue {
  return useContext(CatalogContext);
}

export { DEFAULT_EDITORIAL_BLOCKS, DEFAULT_SITE_SETTINGS };
