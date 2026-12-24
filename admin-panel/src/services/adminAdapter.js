// Maps between Sinadia Django Management API (/api/v1/manage/*) and the
// admin-panel UI data model. Keeps GalleryItem excluded in PR04 (D06).

import { digits } from './content.js';

export function mapBackendToAdminData({
  menuCategories,
  menuItems,
  favorites,
  eventCategories,
  events,
  collections,
  editorialBlocks,
  siteSettings,
}) {
  const favoriteSet = new Set([
    ...(favorites?.coffee || []),
    ...(favorites?.cold || []),
    ...(favorites?.tea || []),
  ]);

  const mappedCategories = (menuCategories || []).map((c) => ({
    id: c.id,
    publicId: c.public_id,
    name: c.name,
    position: c.position,
    itemCount: c.item_count ?? 0,
  }));

  const mappedMenu = (menuItems || []).map((item) => ({
    id: item.id,
    publicId: item.public_id,
    name: item.name,
    category: item.category_id,
    description: item.description || '',
    price: String(item.price_toman),
    priceToman: item.price_toman,
    image: item.image || '',
    available: Boolean(item.is_available),
    featured: favoriteSet.has(item.id),
    position: item.position,
  }));

  const mappedEventCategories = (eventCategories || []).map((c) => ({
    id: c.id,
    publicId: c.public_id,
    name: c.name,
    position: c.position,
    scheduleCount: c.schedule_count ?? 0,
  }));

  const mappedEvents = (events || []).map((series) => {
    const active = series.active_schedule || series.schedules?.[0] || {};
    return {
      id: series.id,
      publicId: series.public_id,
      legacyId: series.legacy_id || '',
      title: active.title || series.legacy_id || `#${series.id}`,
      category: active.category_id || '',
      description: active.description || '',
      dateLabel: active.display_date_label || active.source_date_label || '',
      date: active.start_on || '',
      jalaliDate: active.start_jalali || '',
      time: active.start_time ? String(active.start_time).slice(0, 5) : active.source_time_text || '',
      recurrence: active.recurrence || 'once',
      status: series.status,
      dateConfirmationRequired: Boolean(active.date_confirmation_required),
      isPubliclyVisible: Boolean(series.is_publicly_visible),
      isStopped: Boolean(series.is_stopped),
      stoppedAfter: series.stopped_after || '',
      image: active.image || '',
      alt: active.alt || '',
    };
  });

  const mappedCollections = (collections || []).map((col) => ({
    id: col.id,
    publicId: col.public_id,
    name: col.name,
    title: col.title,
    audience: col.audience,
    category: col.category_key,
    description: col.description || '',
    image: col.image || '',
    alt: col.alt || '',
    imageWidth: col.image_width ?? null,
    imageHeight: col.image_height ?? null,
    focalPosition: col.focal_position || '50% 50%',
    status: col.status,
    position: col.position,
  }));

  const mappedContent = (editorialBlocks || []).map((block) => ({
    id: block.block_key,
    blockKey: block.block_key,
    title: block.title,
    text: block.text || '',
    hasDraft: Boolean(block.has_draft),
    draftTitle: block.draft_title ?? null,
    draftText: block.draft_text ?? null,
  }));

  const mappedSettings = {
    name: siteSettings?.name || '',
    phone: siteSettings?.phone || '',
    address: siteSettings?.address || '',
    hours: siteSettings?.hours || '',
    instagram: siteSettings?.instagram || '',
  };

  return {
    categories: mappedCategories,
    menu: mappedMenu,
    favorites: favorites || { coffee: [], cold: [], tea: [] },
    eventCategories: mappedEventCategories,
    events: mappedEvents,
    collections: mappedCollections,
    // GalleryItem is explicitly deferred to PR05+ (D06)
    galleryItems: [],
    content: mappedContent,
    settings: mappedSettings,
  };
}

export async function fetchAllAdminData(client, { signal } = {}) {
  const opts = signal ? { signal } : undefined;
  const [
    menuCatRes,
    menuItemRes,
    favRes,
    eventCatRes,
    eventRes,
    collectionRes,
    editorialRes,
    settingsRes,
  ] = await Promise.all([
    client.request('/manage/menu-categories/', opts),
    client.request('/manage/menu-items/', opts),
    client.request('/manage/homepage-favorites/', opts),
    client.request('/manage/event-categories/', opts),
    client.request('/manage/events/', opts),
    client.request('/manage/gallery-collections/', opts),
    client.request('/manage/editorial-blocks/', opts),
    client.request('/manage/site-settings/', opts),
  ]);

  return mapBackendToAdminData({
    menuCategories: menuCatRes?.categories,
    menuItems: menuItemRes?.items,
    favorites: favRes?.favorites,
    eventCategories: eventCatRes?.categories,
    events: eventRes?.events,
    collections: collectionRes?.collections,
    editorialBlocks: editorialRes?.editorial_blocks,
    siteSettings: settingsRes?.settings,
  });
}

export function parseIntegerToman(raw) {
  const cleaned = digits(String(raw ?? '')).replace(/[,٬\s]/g, '').trim();
  if (!/^\d+$/.test(cleaned)) {
    return null;
  }
  return Number.parseInt(cleaned, 10);
}

const FAVORITE_GROUPS = ['coffee', 'cold', 'tea'];

function resolveFavoriteGroup(categoryPublicId) {
  const normalized = String(categoryPublicId || '').trim().toLowerCase();
  if (normalized === 'cold' || normalized === 'shakes' || normalized === 'syrups') return 'cold';
  if (normalized === 'tea' || normalized === 'herbal') return 'tea';
  return 'coffee';
}

export function isMenuItemFeatured(favorites, itemId) {
  const numericId = Number(itemId);
  return FAVORITE_GROUPS.some((group) =>
    (favorites?.[group] || []).some((id) => Number(id) === numericId)
  );
}

export function buildNextHomepageFavorites(currentFavorites, itemId, wantFeatured, categoryPublicId = '') {
  const numericId = Number(itemId);
  const next = {
    coffee: (currentFavorites?.coffee || []).filter((id) => Number(id) !== numericId),
    cold: (currentFavorites?.cold || []).filter((id) => Number(id) !== numericId),
    tea: (currentFavorites?.tea || []).filter((id) => Number(id) !== numericId),
  };
  if (wantFeatured) {
    const group = resolveFavoriteGroup(categoryPublicId);
    next[group] = [...next[group], numericId];
  }
  return next;
}

export async function saveAdminRecord(client, { type, item, record, currentFavorites, categoryPublicId = '' }) {
  if (type === 'categories') {
    if (item) {
      return client.request(`/manage/menu-categories/${item.id}/`, {
        method: 'PATCH',
        body: { name: record.name },
      });
    }
    return client.request('/manage/menu-categories/', {
      method: 'POST',
      body: { name: record.name },
    });
  }

  if (type === 'eventCategories') {
    if (item) {
      return client.request(`/manage/event-categories/${item.id}/`, {
        method: 'PATCH',
        body: { name: record.name },
      });
    }
    return client.request('/manage/event-categories/', {
      method: 'POST',
      body: { name: record.name },
    });
  }

  if (type === 'menu') {
    const priceToman = parseIntegerToman(record.price);
    const body = {
      category_id: Number(record.category),
      name: record.name,
      description: record.description || '',
      price_toman: priceToman,
      image: record.image || '',
      is_available: Boolean(record.available),
    };
    const saved = item
      ? await client.request(`/manage/menu-items/${item.id}/`, { method: 'PATCH', body })
      : await client.request('/manage/menu-items/', { method: 'POST', body });

    if (currentFavorites) {
      const savedId = saved.id;
      const wasFeatured = isMenuItemFeatured(currentFavorites, savedId);
      const wantFeatured = Boolean(record.featured);
      if (wasFeatured !== wantFeatured) {
        const nextFavs = buildNextHomepageFavorites(
          currentFavorites,
          savedId,
          wantFeatured,
          categoryPublicId
        );
        await client.request('/manage/homepage-favorites/', {
          method: 'PUT',
          body: nextFavs,
        });
      }
    }
    return saved;
  }

  if (type === 'events') {
    if (item) {
      const body = {
        status: record.status,
        category_id: Number(record.category),
        title: record.title,
        description: record.description || '',
        start_time: record.time || null,
        image: record.image || '',
        alt: record.alt || record.title || '',
      };
      return client.request(`/manage/events/${item.id}/`, { method: 'PATCH', body });
    }
    const body = {
      status: record.status || 'draft',
      category_id: Number(record.category),
      title: record.title,
      description: record.description || '',
      start_on: record.date || null,
      start_jalali: record.jalaliDate || null,
      start_time: record.time || null,
      recurrence: record.recurrence === 'weekly' ? 'weekly' : 'once',
      image: record.image || '',
      alt: record.alt || record.title || '',
    };
    return client.request('/manage/events/', { method: 'POST', body });
  }

  if (type === 'collections') {
    const body = {
      name: record.name,
      title: record.title || record.name,
      audience: record.audience || 'women',
      category_key: record.category || 'custom',
      description: record.description || '',
      image: record.image || '',
      alt: record.alt || record.title || record.name,
      status: record.status || 'draft',
    };
    if (record.image && Number.isInteger(record.imageWidth) && record.imageWidth > 0) {
      body.image_width = record.imageWidth;
    } else if (!record.image) {
      body.image_width = null;
    }
    if (record.image && Number.isInteger(record.imageHeight) && record.imageHeight > 0) {
      body.image_height = record.imageHeight;
    } else if (!record.image) {
      body.image_height = null;
    }
    if (item) {
      return client.request(`/manage/gallery-collections/${item.id}/`, { method: 'PATCH', body });
    }
    return client.request('/manage/gallery-collections/', { method: 'POST', body });
  }

  if (type === 'content') {
    return client.request(`/manage/editorial-blocks/${encodeURIComponent(item.blockKey || item.id)}/`, {
      method: 'PATCH',
      body: { title: record.title, text: record.text || '' },
    });
  }

  throw new Error(`Unsupported record type for Mode B: ${type}`);
}

export async function patchAdminRecord(
  client,
  { type, id, changes, currentFavorites = null, categoryPublicId = '' }
) {
  if (type === 'menu') {
    let result = null;
    if ('available' in changes) {
      result = await client.request(`/manage/menu-items/${id}/`, {
        method: 'PATCH',
        body: { is_available: Boolean(changes.available) },
      });
    }
    if ('featured' in changes) {
      const nextFavs = buildNextHomepageFavorites(
        currentFavorites,
        id,
        Boolean(changes.featured),
        categoryPublicId
      );
      result = await client.request('/manage/homepage-favorites/', {
        method: 'PUT',
        body: nextFavs,
      });
    }
    return result;
  }
  if (type === 'events') {
    const body = {};
    if ('status' in changes) body.status = changes.status;
    return client.request(`/manage/events/${id}/`, { method: 'PATCH', body });
  }
  if (type === 'collections') {
    const body = {};
    if ('status' in changes) body.status = changes.status;
    return client.request(`/manage/gallery-collections/${id}/`, { method: 'PATCH', body });
  }
  throw new Error(`Unsupported patch type in Mode B: ${type}`);
}

export async function archiveOrDeleteAdminRecord(client, { type, id }) {
  const paths = {
    categories: `/manage/menu-categories/${id}/`,
    eventCategories: `/manage/event-categories/${id}/`,
    menu: `/manage/menu-items/${id}/`,
    events: `/manage/events/${id}/`,
    collections: `/manage/gallery-collections/${id}/`,
  };
  const path = paths[type];
  if (!path) throw new Error(`Delete/archive is not supported for ${type}`);
  return client.request(path, { method: 'DELETE' });
}

export async function reorderAdminRecords(client, { type, ids, audience = null }) {
  if (type === 'categories') {
    return client.request('/manage/menu-categories/reorder/', { method: 'POST', body: { ids } });
  }
  if (type === 'eventCategories') {
    return client.request('/manage/event-categories/reorder/', { method: 'POST', body: { ids } });
  }
  if (type === 'menu') {
    return client.request('/manage/menu-items/reorder/', { method: 'POST', body: { ids } });
  }
  if (type === 'collections') {
    return client.request('/manage/gallery-collections/reorder/', {
      method: 'POST',
      body: { audience, ids },
    });
  }
  throw new Error(`Reorder is not supported for ${type}`);
}

export async function saveAdminSiteSettings(client, settings) {
  return client.request('/manage/site-settings/', {
    method: 'PATCH',
    body: {
      name: settings.name,
      phone: settings.phone,
      address: settings.address,
      hours: settings.hours,
      instagram: settings.instagram,
    },
  });
}
