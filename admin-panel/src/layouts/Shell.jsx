import { useLanguage } from "../i18n/index.js";
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { asset, fa, nav as allNav, normalize } from '../services/content.js';
const PAGE_SUBTITLES = {
  dashboard: 'امروز هم با سلیقهٔ شما، سینادیا زیباتر است.',
  sales: 'صندوق فروش کافه، مشتریان، وفاداری و تاریخچه فاکتورها',
  expenses: 'ثبت، پیگیری و حسابرسی هزینه‌های کافه و رویدادها',
  reports: 'گزارش‌های مالی، روند فروش و خروجی PDF مدیریتی',
  menu: 'مدیریت دسته‌بندی‌ها، قیمت‌ها و موجودی منوی کافه',
  events: 'برنامه‌ریزی و انتشار رویدادها و کارگاه‌های خانه سینادیا',
  collections: 'مدیریت مجموعه‌ها و آثار گالری هنری سینادیا',
  content: 'ویرایش متن‌ها، تصاویر و ویدیوهای وب‌سایت سینادیا',
  access: 'مدیریت نقش‌ها، مجوزهای کارکنان و تاریخچه ممیزی امنیتی',
  settings: 'تنظیمات عمومی، اطلاعات تماس و پیکربندی مجموعه',
};

export default function Shell({
  children,
  page,
  go,
  onNavigate = null,
  data,
  openRecord,
  authUser = null,
  isLiveMode = false,
  apiClient = null,
  onLogout = null,
}) {
  const {
    t
  } = useLanguage();
  const nav = allNav.filter(({ id }) => {
    if (!isLiveMode || authUser?.is_superuser) return true;
    if (id === 'access') return authUser?.can_manage_rbac;
    if (id === 'reports') return authUser?.can_view_reports || authUser?.is_manager || authUser?.is_expense_manager;
    return true;
  });
  const [more, setMore] = useState(false),
    [panel, setPanel] = useState(''),
    [query, setQuery] = useState(''),
    [read, setRead] = useState(false),
    [liveResults, setLiveResults] = useState([]),
    [searchingLive, setSearchingLive] = useState(false);
  const header = useRef(null),
    searchRef = useRef(null),
    searchButton = useRef(null);
  useEffect(() => {
    setMore(false);
    setPanel('');
    setQuery('');
  }, [page]);
  useEffect(() => {
    const close = e => {
      if (e.key === 'Escape') {
        setPanel('');
        setMore(false);
        setQuery('');
        if (panel === 'search') searchButton.current?.focus();
      } else if (e.type === 'pointerdown' && header.current && !header.current.contains(e.target)) {
        setPanel('');
        setQuery('');
      }
    };
    window.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [panel]);
  useEffect(() => {
    const trimmed = query.trim();
    if (!isLiveMode || !apiClient || panel !== 'search' || trimmed.length < 2) {
      setLiveResults([]);
      setSearchingLive(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    const reqOpts = { suppressExpiryCallback: true, signal: controller.signal };
    setLiveResults([]);
    setSearchingLive(true);
    const timer = setTimeout(async () => {
      try {
        const [purchasesRes, customersRes, expensesRes] = await Promise.allSettled([
          apiClient.listSalesPurchases ? apiClient.listSalesPurchases({ q: trimmed, page_size: 4 }, reqOpts) : Promise.resolve(null),
          apiClient.searchSalesCustomers ? apiClient.searchSalesCustomers({ q: trimmed, page_size: 4 }, reqOpts) : Promise.resolve(null),
          apiClient.listExpenses ? apiClient.listExpenses({ q: trimmed, page_size: 4 }, reqOpts) : Promise.resolve(null),
        ]);
        if (!active || controller.signal.aborted) return;
        const merged = [];
        if (purchasesRes.status === 'fulfilled' && Array.isArray(purchasesRes.value?.purchases)) {
          purchasesRes.value.purchases.slice(0, 4).forEach(p => {
            merged.push({
              type: 'sales_purchase',
              label: 'رسید فروش',
              targetPage: 'sales',
              item: {
                id: p.id,
                name: `${p.receipt_code}${p.customer_name_snapshot ? ` — ${p.customer_name_snapshot}` : ''}`,
              },
            });
          });
        }
        if (customersRes.status === 'fulfilled' && Array.isArray(customersRes.value?.customers)) {
          customersRes.value.customers.slice(0, 4).forEach(c => {
            merged.push({
              type: 'sales_customer',
              label: 'مشتری',
              targetPage: 'sales',
              item: {
                id: c.id,
                name: c.name || c.phone || `مشتری #${c.id}`,
              },
            });
          });
        }
        if (expensesRes.status === 'fulfilled' && Array.isArray(expensesRes.value?.expenses)) {
          expensesRes.value.expenses.slice(0, 4).forEach(ex => {
            merged.push({
              type: 'expense',
              label: 'هزینه',
              targetPage: 'expenses',
              item: {
                id: ex.id,
                name: ex.title || ex.category_name || `هزینه #${ex.id}`,
              },
            });
          });
        }
        setLiveResults(merged);
      } finally {
        if (active && !controller.signal.aborted) {
          setSearchingLive(false);
        }
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [isLiveMode, apiClient, panel, query]);

  const cmsResults = query.trim() ? ['menu', 'events', 'collections', 'galleryItems', 'content'].flatMap(type => data[type].filter(x => normalize(x.name || x.title).includes(normalize(query))).map(item => ({
    type,
    item
  }))) : [];
  const results = [...liveResults, ...cmsResults];
  const navGroups = [
    { id: 'ops', label: 'عملیات روزانه', items: nav.filter(n => ['dashboard', 'sales', 'expenses', 'reports'].includes(n.id)) },
    { id: 'cms', label: 'محتوای وب‌سایت', items: nav.filter(n => ['menu', 'events', 'collections', 'content'].includes(n.id)) },
    { id: 'admin', label: 'مدیریت و تنظیمات', items: nav.filter(n => ['access', 'settings'].includes(n.id)) },
  ];
  const handleNavClick = (e, id) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    setMore(false);
    if (onNavigate) {
      e.preventDefault();
      onNavigate(id);
    }
  };
  const link = n => <a key={n.id} className={`nav-link ${page === n.id ? 'active' : ''}`} href={`#/${n.id}`} aria-current={page === n.id ? 'page' : undefined} onClick={e => handleNavClick(e, n.id)}><Icon name={n.icon} size={18} /><span>{t(n.label)}</span></a>;
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">{t("رفتن به محتوا")}</a>
    <aside className="sidebar" aria-label={t("مدیریت سینادیا")}>
      <a className="brand" href="#/dashboard" aria-label={t("سینادیا، داشبورد")} onClick={e => handleNavClick(e, 'dashboard')}>
        <img src={asset('/assets/cafe/images/sinadia-logo-blue.png')} alt="" width="38" height="38" />
        <div className="brand-text">
          <span lang="en" dir="ltr">Sinadia</span>
          <small lang="en" dir="ltr">Café &amp; Events</small>
        </div>
      </a>
      <nav aria-label={t("فهرست اصلی")}>
        {navGroups.map(group => (
          <div key={group.id} className="nav-group">
            <span className="nav-group-label">{t(group.label)}</span>
            {group.items.map(link)}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <button type="button" className="profile-button" onClick={() => (onNavigate ? onNavigate('settings') : go('settings'))}>
          <span className="avatar">{t("س")}</span>
          <span>{authUser?.username || t("مدیر سینادیا")}<small>{isLiveMode ? t("اتصال زنده") : t("تنظیمات مجموعه")}</small></span>
          <Icon name="chevron" size={16} />
        </button>
        {isLiveMode && onLogout && <button type="button" className="secondary-button logout-button" onClick={onLogout}>{t("خروج از حساب")}</button>}
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar" ref={header}>
        <a href="#/dashboard" className="mobile-brand" lang="en">Sinadia<small>Café & Events</small></a>
        <div className="greeting"><span className="avatar">{t("س")}</span><div><h1>{page === 'dashboard' ? t("سلام، به خانه خوش آمدید") : t(nav.find(n => n.id === page)?.label)}</h1><p data-testid="topbar-subtitle">{t(PAGE_SUBTITLES[page] || 'مدیریت خانه سینادیا')}</p></div></div>
        <div className="header-tools">
          <div className={'global-search ' + (panel === 'search' ? 'search-open' : '')}>
            <button type="button" ref={searchButton} className="search-toggle" aria-label={t(panel === 'search' ? 'بستن جست‌وجو' : 'باز کردن جست‌وجو')} aria-expanded={panel === 'search'} aria-controls="header-search-panel" onClick={() => {
              if (panel === 'search') { setPanel(''); setQuery(''); }
              else { setPanel('search'); requestAnimationFrame(() => searchRef.current?.focus()); }
            }}><Icon name="search" size={17} /></button>
          </div>
          <button className="icon-button notification-button" aria-label={t("اعلان‌ها")} aria-expanded={panel === 'notifications'} onClick={() => setPanel(panel === 'notifications' ? '' : 'notifications')}><Icon name="bell" size={18} />{!isLiveMode && !read && <i />}</button>
          {panel === 'search' && <div className="header-search-panel" id="header-search-panel" role="search" aria-label={isLiveMode ? t("جست‌وجو در رسید، مشتری، هزینه و منو") : t("جست‌وجو در محتوا")}>
            <div className="header-search-field"><Icon name="search" size={16} /><input ref={searchRef} aria-label={isLiveMode ? t("جست‌وجو در رسید، مشتری، هزینه و منو") : t("جست‌وجو در محتوا")} placeholder={isLiveMode ? t("جست‌وجو در رسید، مشتری، هزینه و منو…") : t("جست‌وجو در بخش‌ها…")} autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} />
              {query && <button type="button" className="clear-search" aria-label={t("پاک کردن جست‌وجو")} onClick={() => { setQuery(''); searchRef.current?.focus(); }}><Icon name="close" size={15} /></button>}
            </div>
            {query.trim() && <section className="search-results" aria-label={t("نتایج جست‌وجو")}>
              <p className="search-count" role="status">{searchingLive ? t("در حال جست‌وجو…") : `${fa(results.length)} ${t("نتیجه")}`}</p>
              {results.slice(0, 12).map(({type, item, label, targetPage}) => <button type="button" key={type + '-' + item.id} onClick={() => {
                setPanel(''); setQuery('');
                if (targetPage) {
                  go(targetPage);
                  return;
                }
                const parent = type === 'galleryItems' ? data.collections.find(c => c.id === item.collectionId) : null;
                go(parent ? 'collections?audience=' + parent.audience + '&collection=' + encodeURIComponent(parent.id) : type);
                openRecord(type, item);
              }}><span>{item.name || item.title}</span><small>{label ? t(label) : (type === 'galleryItems' ? t("آیتم گالری") : t(nav.find(n => n.id === type)?.label))}</small><Icon name="arrow" size={16} /></button>)}
              {!searchingLive && !results.length && <p className="search-empty">{t("نتیجه‌ای پیدا نشد؛ نام دیگری را امتحان کنید.")}</p>}
            </section>}
          </div>}
        </div>
        {panel === 'notifications' && (
          isLiveMode ? (
            <section className="header-popover notifications" aria-label={t("مرکز اعلان‌ها")} data-testid="live-notifications-empty">
              <h2>{t("اعلان‌ها")}</h2>
              <p>{t("اعلان جدیدی برای نمایش وجود ندارد.")}</p>
            </section>
          ) : (
            <section className="header-popover notifications" aria-label={t("مرکز اعلان‌ها")}><h2>{t("یادآوری‌های محتوا")}</h2><p>{t("تاریخ رویدادهای منبع سال ندارد؛ پیش از انتشار نهایی آن را بررسی کنید.")}</p><p>{t("واحد نهایی قیمت‌های منو باید پیش از اتصال تأیید شود.")}</p><button className="text-button" onClick={() => {
              setRead(true);
              setPanel('');
            }}>{t("خواندم")} <Icon name="check" size={17} /></button></section>
          )
        )}
      </header>
      <main id="main-content" tabIndex="-1">{children}</main>
      <footer className="workspace-footer"><span>{t("با سلیقهٔ سینادیا")}</span></footer>
    </div>
    <nav className="bottom-nav" aria-label={t("فهرست موبایل")}>{[nav[0], nav[1], nav[2]].map(link)}<button className={`nav-link ${more || ['expenses', 'reports', 'access', 'events', 'collections', 'content', 'settings'].includes(page) ? 'active' : ''}`} aria-expanded={more} aria-controls="more-nav" onClick={() => setMore(!more)}><Icon name="more" /><span>{t("بیشتر")}</span></button></nav>
    {more && <><button className="drawer-scrim" aria-label={t("بستن فهرست بیشتر")} onClick={() => setMore(false)} /><nav className="more-nav" id="more-nav" aria-label={t("بخش‌های بیشتر")}><div><h2>{t("بیشتر در سینادیا")}</h2><button className="icon-button" aria-label={t("بستن فهرست")} onClick={() => setMore(false)}><Icon name="close" /></button></div>{nav.slice(3).map(link)}{isLiveMode && onLogout && <footer className="more-nav-account"><span className="more-nav-user">{authUser?.username || t("مدیر سینادیا")}<small>{t("اتصال زنده")}</small></span><button type="button" className="secondary-button logout-button more-nav-logout" onClick={() => {
      setMore(false);
      onLogout();
    }}>{t("خروج از حساب")}</button></footer>}</nav></>}
  </div>;
}
