import { useLanguage } from "./i18n/index.js";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import seed from './data/seed.json';
import Shell from './layouts/Shell.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Management from './pages/Management.jsx';
import Gallery from './pages/Gallery.jsx';
import Content from './pages/Content.jsx';
import Settings from './pages/Settings.jsx';
import SalesRegister from './pages/SalesRegister.jsx';
import ExpensesPage from './pages/ExpensesPage.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import AccessControlPage from './pages/AccessControlPage.jsx';
import RecordEditor from './components/RecordEditor.jsx';
import CategoryManager from './components/CategoryManager.jsx';
import LoginView from './components/LoginView.jsx';
import Modal from './components/Modal.jsx';
import Icon from './components/Icon.jsx';
import useRoute from './hooks/useRoute.js';
import './styles/menu.css';
import './styles/sales.css';
import './styles/design-system.css';
import './styles/reports.css';
import './styles/access.css';
import './styles/cms-editor.css';
import { asset, nav, normalize, statusLabel } from './services/content.js';
import {
  AdminApiError,
  createAdminApiClient,
  isLiveBackendMode,
} from './services/api.js';
import {
  archiveOrDeleteAdminRecord,
  fetchAllAdminData,
  isMenuItemFeatured,
  patchAdminRecord,
  reorderAdminRecords,
  saveAdminRecord,
  saveAdminSiteSettings,
} from './services/adminAdapter.js';

const EMPTY_ADMIN_DATA = {
  categories: [],
  menu: [],
  favorites: { coffee: [], cold: [], tea: [] },
  eventCategories: [],
  events: [],
  collections: [],
  galleryItems: [],
  content: [],
  settings: { name: '', phone: '', address: '', hours: '', instagram: '' },
};

export default function App() {
  const { t, language } = useLanguage();
  const liveMode = isLiveBackendMode();
  const [page, go] = useRoute();
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState('');
  const [cmsDirty, setCmsDirty] = useState(false);
  const [pendingNavTarget, setPendingNavTarget] = useState(null);

  const requestGo = useCallback(
    (targetId) => {
      const targetPage = String(targetId || '').split('?')[0];
      if (page === 'content' && cmsDirty && targetPage !== 'content') {
        setPendingNavTarget((prev) => (prev === null ? targetId : prev));
        return;
      }
      go(targetId);
    },
    [page, cmsDirty, go]
  );

  // Mode A starts immediately with static seed.json and issues zero API calls.
  // Mode B starts empty, checks staff session, and never silently falls back to seed.json.
  const [data, setData] = useState(() => (liveMode ? EMPTY_ADMIN_DATA : structuredClone(seed)));
  const [authStatus, setAuthStatus] = useState(liveMode ? 'checking' : 'authenticated');
  const [authUser, setAuthUser] = useState(null);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [hasLoadedLiveData, setHasLoadedLiveData] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [refreshingData, setRefreshingData] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Monotonic session generation + AbortController prevent in-flight fetches
  // from restoring authenticated data after logout or session expiry (MED-06).
  const sessionGenRef = useRef(0);
  const loadAbortRef = useRef(null);
  const hasLoadedLiveDataRef = useRef(false);
  const favoritesRef = useRef(EMPTY_ADMIN_DATA.favorites);
  // Per-client serialization queue prevents overlapping PUT /manage/homepage-favorites/
  // writes within this client instance (multi-tab/multi-client remains last-write-wins).
  const favoritesQueueRef = useRef(Promise.resolve());

  const notify = (message) => setToast(message);

  const invalidateInFlightLoads = useCallback(() => {
    sessionGenRef.current += 1;
    if (loadAbortRef.current) {
      loadAbortRef.current.abort();
      loadAbortRef.current = null;
    }
  }, []);

  const handleSessionExpired = useCallback(() => {
    invalidateInFlightLoads();
    hasLoadedLiveDataRef.current = false;
    favoritesRef.current = EMPTY_ADMIN_DATA.favorites;
    favoritesQueueRef.current = Promise.resolve();
    setHasLoadedLiveData(false);
    setAuthUser(null);
    setAuthStatus('unauthenticated');
    setData(EMPTY_ADMIN_DATA);
    setLoadingData(false);
    setLoadError('');
    setRefreshingData(false);
    setRefreshError('');
    setModal(null);
    setAuthNotice('نشست شما منقضی شده است؛ دوباره وارد شوید.');
  }, [invalidateInFlightLoads]);

  // Pure derivation — never calls state setters inside useMemo (MED-06).
  const { apiClient, configError } = useMemo(() => {
    if (!liveMode) return { apiClient: null, configError: '' };
    try {
      return {
        apiClient: createAdminApiClient({ onSessionExpired: handleSessionExpired }),
        configError: '',
      };
    } catch (err) {
      return {
        apiClient: null,
        configError: err instanceof Error ? err.message : 'پیکربندی آدرس API نامعتبر است.',
      };
    }
  }, [liveMode, handleSessionExpired]);

  const loadLiveData = useCallback(async ({ background = false } = {}) => {
    if (!apiClient) return;
    if (loadAbortRef.current) {
      loadAbortRef.current.abort();
    }
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const requestGen = sessionGenRef.current;
    const isBackground = Boolean(background && hasLoadedLiveDataRef.current);

    if (isBackground) {
      setRefreshingData(true);
      setRefreshError('');
    } else {
      setLoadingData(true);
      setLoadError('');
      setRefreshError('');
    }
    try {
      const next = await fetchAllAdminData(apiClient, { signal: controller.signal });
      if (requestGen !== sessionGenRef.current || controller.signal.aborted) {
        return;
      }
      setData(next);
      favoritesRef.current = next.favorites || EMPTY_ADMIN_DATA.favorites;
      hasLoadedLiveDataRef.current = true;
      setHasLoadedLiveData(true);
      setLoadError('');
      setRefreshError('');
    } catch (err) {
      if (requestGen !== sessionGenRef.current || controller.signal.aborted) {
        return;
      }
      if (err instanceof AdminApiError && (err.code === 'ABORTED' || err.status === 401 || err.status === 403)) {
        return;
      }
      if (isBackground) {
        setRefreshError(err instanceof Error ? err.message : 'همگام‌سازی اطلاعات با سرور ناموفق بود.');
      } else {
        setLoadError(err instanceof Error ? err.message : 'بارگذاری اطلاعات از سرور ناموفق بود.');
      }
    } finally {
      if (requestGen === sessionGenRef.current && !controller.signal.aborted) {
        if (isBackground) {
          setRefreshingData(false);
        } else {
          setLoadingData(false);
        }
      }
    }
  }, [apiClient]);

  useEffect(() => {
    return () => {
      if (loadAbortRef.current) {
        loadAbortRef.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    if (!liveMode || !apiClient) return;
    let active = true;
    (async () => {
      setAuthStatus('checking');
      try {
        const res = await apiClient.getMe();
        if (!active) return;
        setAuthUser(res?.user || null);
        setAuthStatus('authenticated');
        await loadLiveData();
      } catch (err) {
        if (!active) return;
        setAuthUser(null);
        setAuthStatus('unauthenticated');
        if (err instanceof AdminApiError && err.status === 0) {
          setAuthError(err.message);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [liveMode, apiClient, loadLiveData]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    document.title = t("{0} | مدیریت سینادیا", [t(nav.find(n => n.id === page)?.label)]);
  }, [page, language, t]);

  async function handleLogin(username, password) {
    if (!apiClient) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const res = await apiClient.login(username, password);
      setAuthUser(res?.user || null);
      setAuthStatus('authenticated');
      await loadLiveData();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'ورود ناموفق بود.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (!apiClient) return;
    invalidateInFlightLoads();
    try {
      await apiClient.logout();
    } catch {
      // Clear local state regardless of network result
    } finally {
      hasLoadedLiveDataRef.current = false;
      favoritesRef.current = EMPTY_ADMIN_DATA.favorites;
      favoritesQueueRef.current = Promise.resolve();
      setHasLoadedLiveData(false);
      setAuthUser(null);
      setAuthStatus('unauthenticated');
      setData(EMPTY_ADMIN_DATA);
      setLoadingData(false);
      setLoadError('');
      setRefreshingData(false);
      setRefreshError('');
      setModal(null);
      setAuthNotice('با موفقیت از حساب مدیریت خارج شدید.');
    }
  }

  const edit = (type, item, defaults = {}) => {
    setModalError('');
    setModal({ mode: 'edit', type, item, defaults });
  };
  const details = (type, item) => {
    setModalError('');
    setModal({ mode: 'details', type, item });
  };

  function enqueueFavoritesUpdate(task) {
    const run = favoritesQueueRef.current.then(task);
    favoritesQueueRef.current = run.catch(() => {});
    return run;
  }

  async function patch(type, id, changes) {
    if (!liveMode) {
      setData(d => ({
        ...d,
        [type]: d[type].map(x => x.id === id ? { ...x, ...changes } : x)
      }));
      notify('تغییر در پیش‌نمایش اعمال شد.');
      return;
    }
    if (type === 'menu' && 'featured' in changes) {
      const requestGen = sessionGenRef.current;
      const targetItem = data.menu.find((x) => String(x.id) === String(id));
      const categoryPublicId =
        data.categories.find((c) => String(c.id) === String(targetItem?.category))?.publicId || '';

      return enqueueFavoritesUpdate(async () => {
        if (requestGen !== sessionGenRef.current) return;
        try {
          const response = await patchAdminRecord(apiClient, {
            type,
            id,
            changes,
            currentFavorites: favoritesRef.current,
            categoryPublicId,
          });
          if (requestGen !== sessionGenRef.current) return;
          if (response && response.favorites) {
            favoritesRef.current = response.favorites;
          }
          await loadLiveData({ background: true });
          if (requestGen === sessionGenRef.current) {
            notify('تغییرات در سرور ذخیره شد.');
          }
        } catch (err) {
          if (requestGen === sessionGenRef.current) {
            notify(err instanceof Error ? err.message : 'ذخیره تغییر ناموفق بود.');
          }
        }
      });
    }
    try {
      await patchAdminRecord(apiClient, { type, id, changes });
      await loadLiveData({ background: true });
      notify('تغییرات در سرور ذخیره شد.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'ذخیره تغییر ناموفق بود.');
    }
  }

  async function move(type, id, direction) {
    if (liveMode && type === 'events') return;
    const rows = [...data[type]];
    const index = rows.findIndex(x => x.id === id);
    if (index < 0) return;
    const group = type === 'galleryItems' ? 'collectionId' : type === 'collections' ? 'audience' : null;
    const siblings = group
      ? rows.map((row, i) => row[group] === rows[index]?.[group] ? i : -1).filter(i => i >= 0)
      : rows.map((_, i) => i);
    const target = siblings[siblings.indexOf(index) + direction];
    if (target === undefined || target < 0 || target >= rows.length) return;

    const nextRows = [...rows];
    [nextRows[index], nextRows[target]] = [nextRows[target], nextRows[index]];

    if (!liveMode) {
      setData(d => ({ ...d, [type]: nextRows }));
      notify('ترتیب نمایش تغییر کرد.');
      return;
    }

    try {
      const audience = type === 'collections' ? rows[index].audience : null;
      const orderedIds = type === 'collections'
        ? nextRows.filter(r => r.audience === audience).map(r => r.id)
        : nextRows.map(r => r.id);
      await reorderAdminRecords(apiClient, { type, ids: orderedIds, audience });
      await loadLiveData({ background: true });
      notify('ترتیب نمایش در سرور ذخیره شد.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تغییر ترتیب ناموفق بود.');
    }
  }

  async function save(record) {
    const { type, item } = modal;
    if (['categories', 'eventCategories'].includes(type) && data[type].some(c => c.id !== item?.id && normalize(c.name) === normalize(record.name))) {
      notify('این نام دسته‌بندی از قبل وجود دارد.');
      return;
    }

    if (!liveMode) {
      setData(d => {
        const list = d[type] || [];
        const exists = item && list.some(x => x.id === item.id);
        return {
          ...d,
          [type]: exists
            ? list.map(x => x.id === item.id ? record : x)
            : [...list, {
                ...record,
                id: item?.id || `${type}-${crypto.randomUUID()}`,
                sortOrder: list.length
              }]
        };
      });
      setModal(null);
      notify(item ? 'تغییرات در پیش‌نمایش ذخیره شد.' : 'مورد جدید به پیش‌نمایش اضافه شد.');
      return;
    }

    setSubmitting(true);
    setModalError('');
    const requestGen = sessionGenRef.current;
    try {
      const categoryPublicId =
        type === 'menu'
          ? data.categories.find((c) => String(c.id) === String(record.category))?.publicId || ''
          : '';
      const saved = await saveAdminRecord(apiClient, {
        type,
        item,
        record,
        currentFavorites: null,
        categoryPublicId,
      });
      if (type === 'menu' && saved?.id != null) {
        await enqueueFavoritesUpdate(async () => {
          if (requestGen !== sessionGenRef.current) return;
          const wasFeatured = isMenuItemFeatured(favoritesRef.current, saved.id);
          const wantFeatured = Boolean(record.featured);
          if (wasFeatured === wantFeatured) return;
          const response = await patchAdminRecord(apiClient, {
            type: 'menu',
            id: saved.id,
            changes: { featured: wantFeatured },
            currentFavorites: favoritesRef.current,
            categoryPublicId,
          });
          if (requestGen !== sessionGenRef.current) return;
          if (response && response.favorites) {
            favoritesRef.current = response.favorites;
          }
        });
      }
      if (requestGen !== sessionGenRef.current) return;
      await loadLiveData({ background: true });
      if (requestGen !== sessionGenRef.current) return;
      setModal(null);
      notify(item ? 'تغییرات در سرور ذخیره شد.' : 'مورد جدید در سرور ثبت شد.');
    } catch (err) {
      if (requestGen === sessionGenRef.current) {
        setModalError(err instanceof Error ? err.message : 'ذخیره تغییرات ناموفق بود.');
      }
    } finally {
      if (requestGen === sessionGenRef.current) {
        setSubmitting(false);
      }
    }
  }

  function remove(type, item) {
    if (!liveMode && type === 'collections' && data.galleryItems.some(i => i.collectionId === item.id)) {
      notify('ابتدا آیتم‌های این مجموعه را حذف یا به مجموعهٔ دیگری منتقل کنید.');
      return;
    }
    if (['categories', 'eventCategories'].includes(type) && data[type === 'categories' ? 'menu' : 'events'].some(m => String(m.category) === String(item.id))) {
      setModal(m => ({
        ...m,
        error: type === 'eventCategories' ? t("ابتدا رویدادهای این دسته را به دستهٔ دیگری منتقل کنید.") : t("ابتدا آیتم‌های این دسته را به دستهٔ دیگری منتقل کنید.")
      }));
      return;
    }
    setModalError('');
    setModal({ mode: 'delete', type, item });
  }

  async function confirmDeleteOrArchive() {
    const displayItem = modal?.item;
    if (!displayItem) return;

    if (!liveMode) {
      setData(d => ({
        ...d,
        [modal.type]: d[modal.type].filter(x => x.id !== displayItem.id)
      }));
      setModal(null);
      notify('از پیش‌نمایش حذف شد.');
      return;
    }

    setSubmitting(true);
    setModalError('');
    try {
      const result = await archiveOrDeleteAdminRecord(apiClient, {
        type: modal.type,
        id: displayItem.id,
      });
      await loadLiveData({ background: true });
      setModal(null);
      notify(result?.action === 'archived' ? 'مورد با حفظ سابقه بایگانی/غیرفعال شد.' : 'مورد حذف شد.');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'عملیات انجام نشد.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveSettings(nextSettings) {
    if (!liveMode) {
      setData(d => ({ ...d, settings: nextSettings }));
      notify('اطلاعات مجموعه در پیش‌نمایش ذخیره شد.');
      return;
    }
    setSubmitting(true);
    try {
      await saveAdminSiteSettings(apiClient, nextSettings);
      await loadLiveData({ background: true });
      notify('اطلاعات مجموعه در سرور ذخیره شد.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'ذخیره تنظیمات ناموفق بود.');
    } finally {
      setSubmitting(false);
    }
  }

  if (liveMode && configError) {
    return (
      <main className="admin-auth-screen" id="main-content" tabIndex="-1">
        <section className="surface admin-auth-card" role="alert">
          <h1>{t('خطای پیکربندی پنل مدیریت')}</h1>
          <p className="field-error">{configError}</p>
        </section>
      </main>
    );
  }

  if (liveMode && authStatus === 'checking') {
    return (
      <main className="admin-auth-screen" id="main-content" tabIndex="-1">
        <section className="surface admin-auth-card" role="status">
          <p>{t('در حال بررسی نشست مدیریت…')}</p>
        </section>
      </main>
    );
  }

  if (liveMode && authStatus !== 'authenticated') {
    return (
      <LoginView
        onLogin={handleLogin}
        notice={authNotice}
        busy={authBusy}
        error={authError}
      />
    );
  }

  const displayItem = modal?.item;
  const displayCollection = modal?.type === 'galleryItems' ? data.collections.find(c => c.id === displayItem?.collectionId) : null;

  return (
    <div className={page === 'collections' ? 'gallery-theme' : page === 'menu' ? 'menu-theme' : undefined}>
      <Shell
        page={page}
        go={requestGo}
        onNavigate={requestGo}
        data={data}
        openRecord={details}
        authUser={authUser}
        isLiveMode={liveMode}
        apiClient={apiClient}
        onLogout={liveMode ? handleLogout : null}
      >
        {liveMode && !hasLoadedLiveData && loadingData && (
          <div className="surface admin-status-banner" role="status">
            <p>{t('در حال بارگذاری اطلاعات زنده از سرور…')}</p>
          </div>
        )}
        {liveMode && !hasLoadedLiveData && loadError && (
          <div className="surface admin-status-banner admin-status-error" role="alert">
            <p>{loadError}</p>
            <button type="button" className="secondary-button" onClick={() => loadLiveData()}>
              {t('تلاش مجدد')}
            </button>
          </div>
        )}
        {liveMode && hasLoadedLiveData && refreshError && (
          <div className="surface admin-status-banner admin-status-error admin-refresh-banner" role="alert">
            <p>{t('به‌روزرسانی اطلاعات پس از ذخیره ناموفق بود: {0}', [refreshError])}</p>
            <button
              type="button"
              className="secondary-button"
              disabled={refreshingData}
              onClick={() => loadLiveData({ background: true })}
            >
              {refreshingData ? t('در حال تلاش مجدد…') : t('تلاش مجدد')}
            </button>
          </div>
        )}
        {(!liveMode || hasLoadedLiveData) && (
          <div className="admin-page-content" aria-busy={liveMode && refreshingData ? 'true' : undefined}>
            {page === 'dashboard' && <Dashboard data={data} go={go} openRecord={details} edit={edit} isLiveMode={liveMode} />}
            {page === 'sales' && (
              <SalesRegister
                menu={data.menu}
                categories={data.categories}
                apiClient={apiClient}
                liveMode={liveMode}
                currentUser={authUser}
                onNotify={notify}
              />
            )}
            {page === 'expenses' && (
              <ExpensesPage
                events={data.events}
                apiClient={apiClient}
                liveMode={liveMode}
                currentUser={authUser}
                onNotify={notify}
              />
            )}
            {page === 'reports' && (
              <ReportsPage
                apiClient={apiClient}
                liveMode={liveMode}
                currentUser={authUser}
                onNotify={notify}
              />
            )}
            {page === 'access' && (
              <AccessControlPage
                apiClient={apiClient}
                liveMode={liveMode}
                currentUser={authUser}
                onNotify={notify}
              />
            )}
            {['menu', 'events'].includes(page) && (
              <Management
                key={page}
                type={page}
                data={data}
                edit={edit}
                remove={remove}
                patch={patch}
                details={details}
                move={move}
                isLiveMode={liveMode}
                manageCategories={() => setModal({
                  mode: 'categories',
                  categoryType: page === 'events' ? 'eventCategories' : 'categories'
                })}
              />
            )}
            {page === 'collections' && (
              <Gallery
                data={data}
                edit={edit}
                remove={remove}
                patch={patch}
                details={details}
                move={move}
                isLiveMode={liveMode}
              />
            )}
            {page === 'content' && (
              <Content
                items={data.content}
                edit={edit}
                apiClient={apiClient}
                liveMode={liveMode}
                onDirtyChange={setCmsDirty}
                onReloadData={() => loadLiveData({ background: true })}
                onNotify={notify}
                onDemoSaveBlocks={(updates) => {
                  setData((prev) => {
                    const byId = new Map((prev.content || []).map((c) => [c.blockKey || c.id, c]));
                    for (const [k, val] of Object.entries(updates)) {
                      byId.set(k, {
                        ...(byId.get(k) || { id: k, blockKey: k }),
                        title: val.title,
                        text: val.text,
                      });
                    }
                    return { ...prev, content: Array.from(byId.values()) };
                  });
                }}
              />
            )}
            {page === 'settings' && (
              <Settings
                settings={data.settings}
                save={handleSaveSettings}
                isLiveMode={liveMode}
                isManager={Boolean(authUser?.is_manager || authUser?.is_superuser)}
                saving={submitting}
              />
            )}
          </div>
        )}
      </Shell>

      {modal?.mode === 'edit' && (
        <RecordEditor
          key={`${modal.type}-${modal.item?.id || modal.defaults?.collectionId || 'new'}`}
          type={modal.type}
          item={modal.item}
          defaults={modal.defaults}
          categories={modal.type === 'eventCategories' ? data.eventCategories : data.categories}
          eventCategories={data.eventCategories}
          collections={data.collections}
          onSave={save}
          onClose={() => setModal(null)}
          onUploadImage={liveMode && apiClient ? (file, opts) => apiClient.uploadMedia(file, opts) : null}
          isLiveMode={liveMode}
          submitting={submitting}
          serverError={modalError}
        />
      )}

      {modal?.mode === 'delete' && (
        <Modal title={liveMode ? t("بایگانی / حذف مورد") : t("حذف از پیش‌نمایش")} small onClose={() => setModal(null)}>
          <div className="delete-content">
            <span className="delete-icon"><Icon name="trash" size={28} /></span>
            <p>{liveMode ? t("بایگانی یا حذف «{0}»؟", [displayItem.name || displayItem.title]) : t("حذف «{0}»؟", [displayItem.name || displayItem.title])}</p>
            <small>{liveMode ? t("مطابق سیاست حفظ سابقه، آیتم‌های منو، رویدادها و مجموعه‌ها به جای حذف فیزیکی بایگانی یا پنهان می‌شوند.") : t("این تغییر فقط در همین نشست است و روی سایت اصلی اثری ندارد.")}</small>
            {modalError && <p className="field-error" role="alert">{modalError}</p>}
            <div className="form-actions">
              <button className="danger-button" disabled={submitting} onClick={confirmDeleteOrArchive}>
                {submitting ? t("در حال انجام…") : liveMode ? t("تأیید بایگانی / حذف") : t("حذف مورد")}
              </button>
              <button className="secondary-button" disabled={submitting} onClick={() => setModal(null)}>
                {t("انصراف")}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {modal?.mode === 'details' && (
        <Modal title={displayItem.name || displayItem.title} onClose={() => setModal(null)}>
          <div className="detail-content">
            {displayItem.image && <img className="detail-image" src={asset(displayItem.image)} alt={displayItem.alt || displayItem.name || displayItem.title} />}
            <p>{displayItem.description || displayItem.text || t("توضیحی برای این آیتم در منبع ثبت نشده است.")}</p>
            {modal.type === 'galleryItems' && displayCollection && (
              <dl>
                <div><dt>{t("بخش")}</dt><dd>{displayCollection.audience === 'women' ? t("زنانه") : t("مردانه")}</dd></div>
                <div><dt>{t("مجموعه")}</dt><dd>{displayCollection.name}</dd></div>
              </dl>
            )}
            {modal.type === 'menu' && (
              <dl>
                <div><dt>{t("دسته‌بندی")}</dt><dd>{data.categories.find(c => String(c.id) === String(displayItem.category))?.name}</dd></div>
                <div><dt>{liveMode ? t("قیمت (تومان)") : t("قیمت منبع")}</dt><dd><bdi>{displayItem.price}</bdi></dd></div>
                <div><dt>{t("دسترسی نمایشی")}</dt><dd>{displayItem.available ? t("در دسترس") : t("ناموجود")}</dd></div>
              </dl>
            )}
            {modal.type === 'events' && (
              <dl>
                <div><dt>{t("تاریخ منبع")}</dt><dd>{displayItem.dateLabel}</dd></div>
                <div><dt>{t("ساعت")}</dt><dd><bdi>{displayItem.time}</bdi></dd></div>
                <div><dt>{t("تاریخ دقیق")}</dt><dd>{displayItem.jalaliDate || displayItem.date || t("سال در منبع مشخص نشده")}</dd></div>
              </dl>
            )}
            {displayItem.status && <p className="badge">{statusLabel(displayItem.status)}</p>}
            <p className="form-note">{liveMode ? t("اطلاعات زنده از سرور سینادیا.") : t("اطلاعات این پنجره از پیش‌نمایش محلی است.")}</p>
            <button className="primary-button" onClick={() => edit(modal.type, displayItem)}>
              {t("ویرایش")} <Icon name="edit" size={17} />
            </button>
          </div>
        </Modal>
      )}

      {modal?.mode === 'categories' && (
        <CategoryManager
          categoryType={modal.categoryType || 'categories'}
          categories={data[modal.categoryType || 'categories']}
          records={data[modal.categoryType === 'eventCategories' ? 'events' : 'menu']}
          error={modal.error}
          edit={edit}
          remove={remove}
          move={move}
          onClose={() => setModal(null)}
        />
      )}

      {pendingNavTarget !== null && (
        <Modal
          title="تغییرات ذخیره‌نشده در ویرایشگر محتوا"
          small
          onClose={() => setPendingNavTarget(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p>
              تغییراتی در محتوای وب‌سایت انجام داده‌اید که هنوز ذخیره نشده‌اند. در صورت خروج، این تغییرات از بین می‌روند.
            </p>
            <div className="form-actions">
              <button
                type="button"
                className="sn-btn sn-btn-primary"
                onClick={() => setPendingNavTarget(null)}
                data-testid="cms-leave-stay-btn"
              >
                ماندن و ادامه ویرایش
              </button>
              <button
                type="button"
                className="sn-btn sn-btn-secondary"
                style={{ color: '#9c2c24' }}
                onClick={() => {
                  const target = pendingNavTarget;
                  setPendingNavTarget(null);
                  setCmsDirty(false);
                  go(target);
                }}
                data-testid="cms-leave-discard-btn"
              >
                خروج بدون ذخیره
              </button>
            </div>
          </div>
        </Modal>
      )}

      <div className={`toast ${toast ? 'visible' : ''}`} role="status" aria-live="polite">
        {toast && <><Icon name="check" size={19} />{t(toast)}<button aria-label={t("بستن پیام")} onClick={() => setToast('')}><Icon name="close" size={16} /></button></>}
      </div>
    </div>
  );
}
