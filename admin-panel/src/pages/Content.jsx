import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n/index.js';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import MediaLibraryPanel from '../components/MediaLibraryPanel.jsx';
import { asset } from '../services/content.js';

const CMS_SECTIONS = [
  { id: 'home', label: 'صفحه اصلی و هیرو', icon: 'home', previewPath: '/' },
  { id: 'media_slots', label: 'ویدیوها و پوسترهای خانه', icon: 'image', previewPath: '/' },
  { id: 'pages', label: 'منو، رویدادها و گالری', icon: 'gem', previewPath: '/shop.html' },
  { id: 'reserve_seo', label: 'رزرو و سئو', icon: 'search', previewPath: '/#reserve' },
  { id: 'library', label: 'کتابخانه رسانه', icon: 'file', previewPath: '/' },
];

const PREVIEW_ROUTES = [
  { id: 'home', label: 'صفحه اصلی', path: '/' },
  { id: 'menu', label: 'منو', path: '/menu.html' },
  { id: 'events', label: 'رویدادها', path: '/events.html' },
  { id: 'shop', label: 'گالری زیورآلات', path: '/shop.html' },
];

const WEBSITE_CONTENT_CATALOG = [
  {
    id: 'home-hero-title',
    group: 'home',
    control: 'short_text',
    maxLen: 100,
    location: 'صفحه اصلی · هیرو (H1)',
    title: 'تیتر اصلی هیروی صفحه اصلی',
    defaultText: 'خانه سینادیا؛ سینا و نادیا',
  },
  {
    id: 'home-hero-tagline',
    group: 'home',
    control: 'short_text',
    maxLen: 140,
    location: 'صفحه اصلی · زیرتیتر هیرو',
    title: 'زیرتیتر هیروی صفحه اصلی',
    defaultText: 'کافه، فرهنگ، رویدادها و گالری زیورآلات در مشهد',
  },
  {
    id: 'home-intro-title',
    group: 'home',
    control: 'short_text',
    maxLen: 110,
    location: 'صفحه اصلی · معرفی خانه',
    title: 'تیتر معرفی خانه در صفحه اصلی',
    defaultText: 'پیوند کافه، فرهنگ و هنر در یک خانه',
  },
  {
    id: 'home-intro-copy',
    group: 'home',
    control: 'long_text',
    maxLen: 400,
    location: 'صفحه اصلی · متن معرفی خانه',
    title: 'توضیح معرفی خانه در صفحه اصلی',
    defaultText: 'خانه سینادیا فضایی آرام و صمیمی است که فرهنگ کافه‌نشینی، حال‌وهوای کتاب و گفت‌وگو، برنامه‌های هنری و گالری زیورآلات سینادیا را در کنار هم جمع کرده است.',
  },
  {
    id: 'home-jewelry-title',
    group: 'home',
    control: 'short_text',
    maxLen: 110,
    location: 'صفحه اصلی · پیش‌نمایش گالری',
    title: 'تیتر پیش‌نمایش گالری در صفحه اصلی',
    defaultText: 'زیورآلات؛ بخشی اصیل از هویت هنری خانه',
  },
  {
    id: 'home-jewelry-copy',
    group: 'home',
    control: 'long_text',
    maxLen: 320,
    location: 'صفحه اصلی · توضیح پیش‌نمایش گالری',
    title: 'توضیح پیش‌نمایش گالری در صفحه اصلی',
    defaultText: 'در کنار فنجان قهوه و فضای فرهنگی کافه، مجموعه‌های منتخب گالری زیورآلات سینادیا را از نزدیک ببینید.',
  },
  {
    id: 'home-message',
    group: 'home',
    control: 'short_text',
    maxLen: 100,
    location: 'صفحه اصلی · تیتر داستان ما',
    title: 'عنوان بخش داستان ما',
    defaultText: 'خانه سینادیا؛ جایی برای کمی ماندن',
  },
  {
    id: 'home-story',
    group: 'home',
    control: 'long_text',
    maxLen: 600,
    location: 'صفحه اصلی · متن داستان ما',
    title: 'متن اصلی داستان ما',
    defaultText: 'سینادیا از دلِ گفت‌وگو و هنر شکل گرفت؛ جایی که هر فنجان شروع یک مکث تازه است.',
  },
  {
    id: 'home-story-quote',
    group: 'home',
    control: 'short_text',
    maxLen: 120,
    location: 'صفحه اصلی · نقل‌قول داستان ما',
    title: 'نقل‌قول بخش داستان ما',
    defaultText: '«برای کمی ماندن، همیشه جا هست.»',
  },
  // Media / Video Slots
  {
    id: 'home-hero-video',
    group: 'media_slots',
    control: 'video',
    location: 'صفحه اصلی · ویدیوی هیرو',
    title: 'ویدیوی پس‌زمینه هیرو صفحه اصلی',
    defaultText: '/assets/cafe/media/cinadia-hero.mp4',
  },
  {
    id: 'home-hero-poster',
    group: 'media_slots',
    control: 'image',
    location: 'صفحه اصلی · پوستر ویدیوی هیرو',
    title: 'تصویر پوستر ویدیوی هیرو',
    defaultText: '/assets/cafe/media/cinadia-poster.webp',
  },
  {
    id: 'home-hero-video-caption',
    group: 'media_slots',
    control: 'short_text',
    maxLen: 140,
    location: 'صفحه اصلی · توضیح دسترسی‌پذیری ویدیوی هیرو',
    title: 'عنوان / توضیح دسترسی‌پذیری ویدیوی هیرو',
    defaultText: 'ویدیوی معرفی خانه سینادیا',
  },
  {
    id: 'home-story-video',
    group: 'media_slots',
    control: 'video',
    location: 'صفحه اصلی · ویدیوی داستان ما',
    title: 'ویدیوی بخش داستان ما',
    defaultText: '/assets/cafe/media/landingpage-video.mp4',
  },
  {
    id: 'home-story-poster',
    group: 'media_slots',
    control: 'image',
    location: 'صفحه اصلی · پوستر ویدیوی داستان ما',
    title: 'تصویر پوستر ویدیوی داستان ما',
    defaultText: '/assets/cafe/media/cinadia-story-poster.webp',
  },
  {
    id: 'home-story-video-caption',
    group: 'media_slots',
    control: 'short_text',
    maxLen: 140,
    location: 'صفحه اصلی · توضیح دسترسی‌پذیری ویدیوی داستان ما',
    title: 'عنوان / توضیح دسترسی‌پذیری ویدیوی داستان ما',
    defaultText: 'ویدیوی فضای خانه سینادیا',
  },
  // Other Pages
  {
    id: 'menu-intro',
    group: 'pages',
    control: 'short_text',
    maxLen: 160,
    location: 'صفحه منو · هدر منو',
    title: 'معرفی کوتاه هدر منو',
    defaultText: 'قهوه‌ای برای گپ زدن، چای برای کمی ماندن.',
  },
  {
    id: 'home-events-empty',
    group: 'pages',
    control: 'long_text',
    maxLen: 360,
    location: 'صفحه اصلی · حالت خالی رویدادها',
    title: 'متن حالت خالی رویدادها',
    defaultText: 'خانه سینادیا میزبان برنامه‌های فرهنگی، هنری و دورهمی‌های منتخب است. در حال حاضر رویداد زمان‌بندی‌شده‌ای ثبت نشده؛ برای اطلاع از برنامه‌ها یا هماهنگی رویداد می‌توانید با خانه تماس بگیرید.',
  },
  {
    id: 'shop-hero-eyebrow',
    group: 'pages',
    control: 'short_text',
    maxLen: 90,
    location: 'صفحه گالری · برچسب بالای هیرو',
    title: 'برچسب بالای هیروی گالری زیورآلات',
    defaultText: 'زیبایی ماندگار، با امضای سینادیا',
  },
  {
    id: 'shop-hero-copy',
    group: 'pages',
    control: 'long_text',
    maxLen: 260,
    location: 'صفحه گالری · توضیح هیرو',
    title: 'توضیح هیروی گالری زیورآلات',
    defaultText: 'طراحی‌های منحصربه‌فرد سینادیا. برای درخشیدن در مهم‌ترین لحظات زندگی شما.',
  },
  {
    id: 'gallery-story',
    group: 'pages',
    control: 'long_text',
    maxLen: 450,
    location: 'صفحه گالری · بخش آبیِ ماندگار',
    title: 'روایت «آبیِ ماندگار» در صفحه گالری',
    defaultText: 'آبی، نقطهٔ آرامِ یک ترکیب است؛ کنار رنگ‌های روشن می‌درخشد و با یک زیور ظریف، به انتخابی شخصی تبدیل می‌شود.',
  },
  // Reservation & SEO
  {
    id: 'reservation-help',
    group: 'reserve_seo',
    control: 'long_text',
    maxLen: 320,
    location: 'صفحه اصلی · راهنمای فرم رزرو',
    title: 'راهنمای فرم رزرو خانه',
    defaultText: 'جزئیات درخواستتان را آماده کنید و با کافه تماس بگیرید. ظرفیت و زمان برنامه‌ها در تماس بررسی می‌شود و رزرو پس از تأیید کافه قطعی است.',
  },
  {
    id: 'home-seo-title',
    group: 'reserve_seo',
    control: 'seo_title',
    maxLen: 70,
    recommendedMax: 60,
    location: 'سئو · عنوان صفحه اصلی (Meta Title)',
    title: 'عنوان سئو صفحه اصلی',
    defaultText: 'خانه سینادیا | کافه و گالری زیورآلات در مشهد',
  },
  {
    id: 'home-seo-description',
    group: 'reserve_seo',
    control: 'seo_desc',
    maxLen: 180,
    recommendedMax: 160,
    location: 'سئو · توضیحات صفحه اصلی (Meta Description)',
    title: 'توضیحات سئو صفحه اصلی',
    defaultText: 'خانه سینادیا در مشهد؛ فضای کافه، فرهنگ، رویدادها و گالری زیورآلات در احمدآباد، پاستور ۹.',
  },
];

function resolvePreviewOrigin() {
  const configured = import.meta.env.VITE_PUBLIC_PREVIEW_URL;
  if (configured && typeof configured === 'string') {
    return configured.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')) {
    if (window.location.port === '5178') {
      return `${window.location.protocol}//${window.location.hostname}:5173`;
    }
  }
  return '';
}

function resolveMediaThumbSrc(url) {
  if (!url) return '';
  if (url.startsWith('/assets/cafe/media/')) {
    const origin = resolvePreviewOrigin();
    return origin ? `${origin}${url}` : url;
  }
  if (url.startsWith('/assets/')) return asset(url);
  return url;
}

export default function Content({
  items = [],
  apiClient = null,
  liveMode = false,
  onDirtyChange = null,
  onReloadData = null,
  onNotify = null,
  onDemoSaveBlocks = null,
  previewTimeoutMs = 7000,
}) {
  const { t } = useLanguage();
  const [activeSection, setActiveSection] = useState('home');
  const [mobilePane, setMobilePane] = useState('editor'); // 'editor' | 'preview'
  const [previewDevice, setPreviewDevice] = useState('desktop'); // 'desktop' | 'mobile'
  const [previewRoute, setPreviewRoute] = useState('/');
  const [previewReloadKey, setPreviewReloadKey] = useState(0);
  const [previewStatus, setPreviewStatus] = useState('loading'); // 'loading' | 'ready' | 'unavailable'
  const [savingAction, setSavingAction] = useState(''); // '' | 'draft' | 'publish'
  const [saveError, setSaveError] = useState('');
  const [pickerTarget, setPickerTarget] = useState(null); // { key, label, mediaType }
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const iframeRef = useRef(null);

  // Build baseline map from server items + catalog defaults
  const serverMap = useMemo(() => {
    const byKey = new Map(items.map((it) => [it.blockKey || it.id, it]));
    const result = {};
    for (const spec of WEBSITE_CONTENT_CATALOG) {
      const saved = byKey.get(spec.id);
      const publishedText = saved ? saved.text : spec.defaultText;
      const effectiveText = saved?.hasDraft && saved.draftText != null ? saved.draftText : publishedText;
      result[spec.id] = {
        ...spec,
        title: saved?.title || spec.title,
        publishedText,
        effectiveText,
        hasDraft: Boolean(saved?.hasDraft),
        isSavedInDb: Boolean(saved),
      };
    }
    return result;
  }, [items]);

  // Local working values (unsaved edits)
  const [draftValues, setDraftValues] = useState(() => {
    const init = {};
    for (const spec of WEBSITE_CONTENT_CATALOG) {
      init[spec.id] = spec.defaultText;
    }
    return init;
  });
  const [dirtyKeys, setDirtyKeys] = useState(() => new Set());

  // Sync non-dirty fields when server data loads/refreshes
  useEffect(() => {
    setDraftValues((prev) => {
      const next = { ...prev };
      for (const [key, entry] of Object.entries(serverMap)) {
        if (!dirtyKeys.has(key)) {
          next[key] = entry.effectiveText;
        }
      }
      return next;
    });
  }, [serverMap, dirtyKeys]);

  const serverDraftKeys = useMemo(
    () => Object.values(serverMap).filter((e) => e.hasDraft).map((e) => e.id),
    [serverMap]
  );

  // Push live unsaved editorialBlocks to the real Sinadia public website iframe via postMessage
  const pushPreviewState = useCallback(() => {
    const frameWin = iframeRef.current?.contentWindow;
    if (!frameWin) return;
    const editorialBlocks = {};
    for (const spec of WEBSITE_CONTENT_CATALOG) {
      editorialBlocks[spec.id] = {
        title: serverMap[spec.id]?.title || spec.title,
        text: draftValues[spec.id] ?? spec.defaultText,
      };
    }
    try {
      frameWin.postMessage({ type: 'SINADIA_CMS_PREVIEW', editorialBlocks }, '*');
    } catch {
      // Ignore postMessage errors while iframe is loading
    }
  }, [draftValues, serverMap]);

  useEffect(() => {
    pushPreviewState();
  }, [pushPreviewState]);

  useEffect(() => {
    const isDirty = dirtyKeys.size > 0;
    onDirtyChange?.(isDirty);
    if (!isDirty) return undefined;
    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [dirtyKeys, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  useEffect(() => {
    const onMessage = (event) => {
      if (event.data?.type === 'SINADIA_CMS_PREVIEW_READY') {
        setPreviewStatus('ready');
        pushPreviewState();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pushPreviewState]);

  useEffect(() => {
    if (activeSection === 'library') return undefined;
    setPreviewStatus('loading');
    const timerId = window.setTimeout(() => {
      setPreviewStatus((prev) => (prev === 'ready' ? 'ready' : 'unavailable'));
    }, previewTimeoutMs);
    return () => window.clearTimeout(timerId);
  }, [previewRoute, previewReloadKey, activeSection, previewTimeoutMs]);

  function updateField(key, nextValue) {
    setDraftValues((prev) => ({ ...prev, [key]: nextValue }));
    setDirtyKeys((prev) => {
      const next = new Set(prev);
      if (nextValue === serverMap[key]?.effectiveText) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
    setSaveError('');
  }

  function handleAssignMedia(key, url) {
    updateField(key, url);
    setPickerTarget(null);
    if (activeSection === 'library') {
      setActiveSection('media_slots');
    }
    onNotify?.('رسانه در پیش‌نمایش زنده انتخاب شد. برای ثبت نهایی، «ذخیره پیش‌نویس» یا «انتشار در سایت» را بزنید.');
  }

  async function persistChanges(mode) {
    const keysToSave =
      mode === 'publish'
        ? Array.from(new Set([...dirtyKeys, ...serverDraftKeys]))
        : Array.from(dirtyKeys);

    if (keysToSave.length === 0) {
      onNotify?.(mode === 'publish' ? 'تغییر یا پیش‌نویسی برای انتشار وجود ندارد.' : 'تغییر ذخیره‌نشده‌ای وجود ندارد.');
      return;
    }

    setSaveError('');
    setSavingAction(mode);

    try {
      if (!liveMode || !apiClient) {
        const updates = {};
        for (const k of keysToSave) {
          updates[k] = { title: serverMap[k]?.title || k, text: draftValues[k] ?? '' };
        }
        onDemoSaveBlocks?.(updates);
        setDirtyKeys(new Set());
        onNotify?.(mode === 'publish' ? 'تغییرات در پیش‌نمایش نمایشی اعمال شد.' : 'پیش‌نویس در حالت نمایشی ذخیره شد.');
        return;
      }

      for (const key of keysToSave) {
        const entry = serverMap[key];
        await apiClient.saveEditorialBlock(key, {
          mode,
          title: entry?.title || key,
          text: draftValues[key] ?? '',
        });
      }

      setDirtyKeys(new Set());
      await onReloadData?.();
      setPreviewReloadKey((k) => k + 1);
      onNotify?.(
        mode === 'publish'
          ? 'تغییرات با موفقیت در وب‌سایت منتشر شد.'
          : 'پیش‌نویس در سرور ذخیره شد (هنوز در سایت عمومی منتشر نشده است).'
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'ذخیره تغییرات ناموفق بود.');
    } finally {
      setSavingAction('');
    }
  }

  async function discardServerDrafts() {
    if (!liveMode || !apiClient || serverDraftKeys.length === 0) return;
    setSavingAction('draft');
    setSaveError('');
    try {
      for (const key of serverDraftKeys) {
        await apiClient.saveEditorialBlock(key, { mode: 'discard_draft' });
      }
      setDirtyKeys(new Set());
      await onReloadData?.();
      onNotify?.('پیش‌نویس‌های منتشرنشده لغو شدند.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'لغو پیش‌نویس ناموفق بود.');
    } finally {
      setSavingAction('');
    }
  }

  function confirmResetLocal() {
    const restored = {};
    for (const [key, entry] of Object.entries(serverMap)) {
      restored[key] = entry.effectiveText;
    }
    setDraftValues(restored);
    setDirtyKeys(new Set());
    setResetConfirmOpen(false);
    setSaveError('');
    onNotify?.('تغییرات ذخیره‌نشده بازنشانی شد.');
  }

  const visibleFields = useMemo(
    () => WEBSITE_CONTENT_CATALOG.filter((f) => f.group === activeSection),
    [activeSection]
  );

  const previewOrigin = resolvePreviewOrigin();
  const previewSrc = `${previewOrigin}${previewRoute}`;
  const unsavedCount = dirtyKeys.size;
  const serverDraftCount = serverDraftKeys.length;
  const isMediaLibraryTab = activeSection === 'library';

  return (
    <div className="sn-page cms-shell" data-testid="content-management-page">
      <header className="sn-page-header">
        <div className="sn-page-title-wrap">
          <h2 className="sn-page-title">{t('مدیریت محتوا و رسانه وب‌سایت')}</h2>
          <p className="sn-page-subtitle">
            {t('ویرایش متن‌ها، ویدیوها و پوسترهای سینادیا با پیش‌نمایش زنده کنار صفحه، ذخیره پیش‌نویس و انتشار کنترل‌شده.')}
          </p>
        </div>
        <div className="sn-page-actions">
          <span className="sn-badge sn-badge-neutral" data-testid="content-blocks-count">
            {WEBSITE_CONTENT_CATALOG.length.toLocaleString('fa-IR')} بخش قابل ویرایش
          </span>
        </div>
      </header>

      {/* Unsaved / Draft / Publish Status Bar */}
      <div className="cms-status-bar" data-testid="cms-status-bar">
        <div className="cms-status-pills">
          {unsavedCount > 0 ? (
            <span className="sn-badge sn-badge-warning" data-testid="cms-unsaved-badge">
              {unsavedCount.toLocaleString('fa-IR')} تغییر ذخیره‌نشده
            </span>
          ) : (
            <span className="sn-badge sn-badge-success">همه تغییرات همگام است</span>
          )}
          {serverDraftCount > 0 && (
            <span className="sn-badge sn-badge-neutral" data-testid="cms-server-draft-badge">
              {serverDraftCount.toLocaleString('fa-IR')} پیش‌نویس منتشرنشده در سرور
            </span>
          )}
        </div>

        <div className="cms-action-row">
          {unsavedCount > 0 && (
            <button
              type="button"
              className="sn-btn sn-btn-ghost"
              disabled={Boolean(savingAction)}
              onClick={() => setResetConfirmOpen(true)}
              data-testid="cms-reset-btn"
            >
              بازنشانی
            </button>
          )}
          {liveMode && serverDraftCount > 0 && (
            <button
              type="button"
              className="sn-btn sn-btn-ghost"
              disabled={Boolean(savingAction)}
              onClick={discardServerDrafts}
              data-testid="cms-discard-drafts-btn"
            >
              لغو پیش‌نویس سرور
            </button>
          )}
          <button
            type="button"
            className="sn-btn sn-btn-secondary"
            disabled={Boolean(savingAction) || unsavedCount === 0}
            onClick={() => persistChanges('draft')}
            data-testid="cms-save-draft-btn"
          >
            {savingAction === 'draft' ? 'در حال ذخیره پیش‌نویس…' : 'ذخیره پیش‌نویس'}
          </button>
          <button
            type="button"
            className="sn-btn sn-btn-primary"
            disabled={Boolean(savingAction) || (unsavedCount === 0 && serverDraftCount === 0)}
            onClick={() => persistChanges('publish')}
            data-testid="cms-publish-btn"
          >
            <Icon name="check" size={16} />
            <span>{savingAction === 'publish' ? 'در حال انتشار…' : 'انتشار در سایت'}</span>
          </button>
        </div>
      </div>

      {saveError && (
        <p className="field-error" role="alert" data-testid="cms-save-error">
          {saveError}
        </p>
      )}

      {/* Section Navigation Tabs */}
      <div className="sn-tabs" role="tablist" aria-label="بخش‌های مدیریت محتوا">
        {CMS_SECTIONS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeSection === tab.id}
            className={`sn-tab ${activeSection === tab.id ? 'is-active' : ''}`}
            onClick={() => {
              setActiveSection(tab.id);
              if (tab.previewPath && tab.id !== 'library') {
                setPreviewRoute(tab.previewPath);
              }
            }}
            data-testid={`content-tab-${tab.id}`}
          >
            <Icon name={tab.icon} size={16} />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Mobile Editor / Live Preview Switcher */}
      {!isMediaLibraryTab && (
        <div className="cms-mobile-mode-toggle" role="tablist" aria-label="نمای موبایل ویرایشگر">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'editor'}
            className={mobilePane === 'editor' ? 'is-active' : ''}
            onClick={() => setMobilePane('editor')}
            data-testid="cms-mobile-tab-editor"
          >
            ویرایشگر محتوا
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'preview'}
            className={mobilePane === 'preview' ? 'is-active' : ''}
            onClick={() => setMobilePane('preview')}
            data-testid="cms-mobile-tab-preview"
          >
            پیش‌نمایش زنده سایت
          </button>
        </div>
      )}

      {/* Two-Pane Workspace (or Full-Width Media Library) */}
      <div className={`cms-workspace ${isMediaLibraryTab ? 'is-media-full' : ''}`}>
        {/* Editor Pane */}
        <section
          className={`cms-editor-pane ${!isMediaLibraryTab && mobilePane === 'preview' ? 'cms-pane-hidden-mobile' : ''}`}
          aria-label="ویرایشگر محتوا"
        >
          {isMediaLibraryTab ? (
            <MediaLibraryPanel
              apiClient={apiClient}
              liveMode={liveMode}
              onAssignAsset={handleAssignMedia}
              onNotify={onNotify}
            />
          ) : (
            <div className="cms-editor-stack">
              {visibleFields.map((spec) => {
                const value = draftValues[spec.id] ?? '';
                const entry = serverMap[spec.id];
                const isDirty = dirtyKeys.has(spec.id);
                const isDraft = Boolean(entry?.hasDraft);
                const isDefaultWatermarkHero =
                  spec.id === 'home-hero-video' && value.includes('cinadia-hero.mp4');

                return (
                  <article
                    key={spec.id}
                    className={`cms-field-card ${isDirty ? 'is-dirty' : ''} ${isDraft ? 'is-draft' : ''}`}
                    data-testid={`content-block-${spec.id}`}
                  >
                    <div className="cms-field-head">
                      <div>
                        <label className="cms-field-label" htmlFor={`cms-input-${spec.id}`}>
                          {spec.title}
                        </label>
                        <div className="cms-field-loc">{spec.location}</div>
                      </div>
                      <div className="cms-status-pills">
                        {isDirty && <span className="sn-badge sn-badge-warning">ویرایش‌شده</span>}
                        {isDraft && <span className="sn-badge sn-badge-neutral">پیش‌نویس سرور</span>}
                      </div>
                    </div>

                    {spec.control === 'video' ? (
                      <>
                        <div className="cms-media-slot">
                          <div className="cms-media-thumb">
                            <video
                              key={value}
                              src={resolveMediaThumbSrc(value)}
                              muted
                              playsInline
                              controls
                              preload="metadata"
                            />
                          </div>
                          <div className="cms-media-slot-info">
                            <code className="cms-media-slot-url" dir="ltr" title={value}>
                              {value || '— ویدیو انتخاب نشده —'}
                            </code>
                            <div className="cms-media-slot-actions">
                              <button
                                type="button"
                                className="sn-btn sn-btn-primary"
                                onClick={() =>
                                  setPickerTarget({
                                    key: spec.id,
                                    label: spec.title,
                                    mediaType: 'video',
                                  })
                                }
                                data-testid={`cms-pick-media-${spec.id}`}
                              >
                                انتخاب / بارگذاری ویدیو
                              </button>
                            </div>
                          </div>
                        </div>
                        {isDefaultWatermarkHero && (
                          <div className="cms-watermark-note" role="note">
                            فایل فعلی هیرو (<code>cinadia-hero.mp4</code>) دارای واترمارک MINIMAX است. برای جایگزینی بدون تغییر کد، ویدیوی نهایی خود را با دکمه بالا بارگذاری و منتشر کنید.
                          </div>
                        )}
                      </>
                    ) : spec.control === 'image' ? (
                      <div className="cms-media-slot">
                        <div className="cms-media-thumb">
                          <img src={resolveMediaThumbSrc(value)} alt={spec.title} loading="lazy" />
                        </div>
                        <div className="cms-media-slot-info">
                          <code className="cms-media-slot-url" dir="ltr" title={value}>
                            {value || '— تصویری انتخاب نشده —'}
                          </code>
                          <div className="cms-media-slot-actions">
                            <button
                              type="button"
                              className="sn-btn sn-btn-secondary"
                              onClick={() =>
                                setPickerTarget({
                                  key: spec.id,
                                  label: spec.title,
                                  mediaType: 'image',
                                })
                              }
                              data-testid={`cms-pick-media-${spec.id}`}
                            >
                              انتخاب / بارگذاری پوستر
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : spec.control === 'long_text' || spec.control === 'seo_desc' ? (
                      <textarea
                        id={`cms-input-${spec.id}`}
                        value={value}
                        maxLength={spec.maxLen}
                        onChange={(e) => updateField(spec.id, e.target.value)}
                        data-testid={`cms-input-${spec.id}`}
                      />
                    ) : (
                      <input
                        id={`cms-input-${spec.id}`}
                        type="text"
                        value={value}
                        maxLength={spec.maxLen}
                        onChange={(e) => updateField(spec.id, e.target.value)}
                        data-testid={`cms-input-${spec.id}`}
                      />
                    )}

                    <div className="cms-field-meta">
                      <code dir="ltr">{spec.id}</code>
                      {spec.maxLen && (
                        <span>
                          {value.length.toLocaleString('fa-IR')} / {(spec.recommendedMax || spec.maxLen).toLocaleString('fa-IR')} کاراکتر
                          {spec.recommendedMax && value.length > spec.recommendedMax ? ' (طولانی برای سئو)' : ''}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Website Preview Pane */}
        {!isMediaLibraryTab && (
          <aside
            className={`cms-preview-pane ${mobilePane === 'editor' ? 'cms-pane-hidden-mobile' : ''}`}
            aria-label="پیش‌نمایش زنده وب‌سایت سینادیا"
            data-testid="cms-live-preview-pane"
          >
            <div className="cms-preview-toolbar">
              <div className="cms-preview-group" role="group" aria-label="انتخاب صفحه پیش‌نمایش">
                {PREVIEW_ROUTES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`cms-preview-pill ${previewRoute === r.path ? 'is-active' : ''}`}
                    onClick={() => setPreviewRoute(r.path)}
                    data-testid={`cms-preview-route-${r.id}`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <div className="cms-preview-group" role="group" aria-label="اندازه نمایش پیش‌نمایش">
                <button
                  type="button"
                  className={`cms-preview-pill ${previewDevice === 'desktop' ? 'is-active' : ''}`}
                  onClick={() => setPreviewDevice('desktop')}
                  data-testid="cms-preview-device-desktop"
                >
                  دسکتاپ
                </button>
                <button
                  type="button"
                  className={`cms-preview-pill ${previewDevice === 'mobile' ? 'is-active' : ''}`}
                  onClick={() => setPreviewDevice('mobile')}
                  data-testid="cms-preview-device-mobile"
                >
                  موبایل
                </button>
                <a
                  className="cms-preview-pill"
                  href={previewSrc}
                  target="_blank"
                  rel="noreferrer"
                >
                  باز کردن ↗
                </a>
              </div>
            </div>

            <div className="cms-preview-stage">
              {previewStatus === 'loading' && (
                <div className="cms-preview-loading-bar" role="status" aria-live="polite" data-testid="cms-preview-loading">
                  در حال اتصال به پیش‌نمایش زنده سایت…
                </div>
              )}
              {previewStatus === 'unavailable' && (
                <div className="cms-preview-fallback" role="alert" data-testid="cms-preview-fallback">
                  <Icon name="alert" size={28} />
                  <h3>پیش‌نمایش سایت در حال حاضر در دسترس نیست.</h3>
                  <p>
                    اتصال به پیش‌نمایش برقرار نشد. می‌توانید همچنان محتوا را ویرایش و ذخیره کنید یا دوباره تلاش کنید.
                  </p>
                  <button
                    type="button"
                    className="sn-btn sn-btn-primary"
                    onClick={() => setPreviewReloadKey((k) => k + 1)}
                    data-testid="cms-preview-retry-btn"
                  >
                    تلاش مجدد
                  </button>
                </div>
              )}
              <div
                className={`cms-preview-frame-wrap ${previewDevice === 'mobile' ? 'is-mobile' : ''}`}
                style={previewStatus === 'unavailable' ? { display: 'none' } : undefined}
              >
                <iframe
                  key={`${previewRoute}-${previewReloadKey}`}
                  ref={iframeRef}
                  src={previewSrc}
                  title="پیش‌نمایش زنده وب‌سایت سینادیا"
                  className="cms-preview-iframe"
                  onLoad={pushPreviewState}
                  onError={() => setPreviewStatus('unavailable')}
                  data-testid="cms-live-preview-iframe"
                />
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Media Picker Modal */}
      {pickerTarget && (
        <Modal title={`انتخاب رسانه برای: ${pickerTarget.label}`} onClose={() => setPickerTarget(null)}>
          <MediaLibraryPanel
            apiClient={apiClient}
            liveMode={liveMode}
            selectModeTarget={pickerTarget}
            onAssignAsset={handleAssignMedia}
            onNotify={onNotify}
          />
        </Modal>
      )}

      {/* Discard Unsaved Changes Confirmation Modal */}
      {resetConfirmOpen && (
        <Modal title="بازنشانی تغییرات ذخیره‌نشده" small onClose={() => setResetConfirmOpen(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p>
              شما {unsavedCount.toLocaleString('fa-IR')} تغییر ذخیره‌نشده دارید. آیا مطمئن هستید که می‌خواهید همه آن‌ها را به آخرین نسخه ذخیره‌شده برگردانید؟
            </p>
            <div className="form-actions">
              <button
                type="button"
                className="primary-button"
                style={{ background: '#9c2c24' }}
                onClick={confirmResetLocal}
                data-testid="cms-confirm-reset-btn"
              >
                بله، بازنشانی شود
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setResetConfirmOpen(false)}
              >
                انصراف
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
