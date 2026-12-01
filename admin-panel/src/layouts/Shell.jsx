import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { asset, fa, nav, normalize } from '../services/content.js';
export default function Shell({
  children,
  page,
  go,
  data,
  openRecord
}) {
  const [more, setMore] = useState(false),
    [panel, setPanel] = useState(''),
    [query, setQuery] = useState(''),
    [read, setRead] = useState(false);
  const header = useRef(null),
    searchRef = useRef(null);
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
      } else if (e.type === 'pointerdown' && header.current && !header.current.contains(e.target)) setPanel('');
    };
    window.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, []);
  const results = query.trim() ? ['menu', 'events', 'collections', 'galleryItems', 'content'].flatMap(type => data[type].filter(x => normalize(x.name || x.title).includes(normalize(query))).map(item => ({
    type,
    item
  }))) : [];
  const link = n => <a key={n.id} className={`nav-link ${page === n.id ? 'active' : ''}`} href={`#/${n.id}`} aria-current={page === n.id ? 'page' : undefined} onClick={() => setMore(false)}><Icon name={n.icon} /><span>{n.label}</span></a>;
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">رفتن به محتوا</a>
    <aside className="sidebar" aria-label="مدیریت سینادیا">
      <a className="brand" href="#/dashboard" aria-label="سینادیا، داشبورد"><img src={asset('/assets/cafe/images/sinadia-logo-blue.png')} alt="" width="55" height="55" /><span lang="en" dir="ltr">Sinadia</span><small lang="en" dir="ltr">Café & Events</small></a>
      <nav aria-label="فهرست اصلی">{nav.map(link)}</nav>
      <div className="sidebar-bottom"><Icon name="leaf" size={30} /><p>خانه‌ای برای قهوه،<br />هنر و کمی ماندن.</p><button className="profile-button" onClick={() => go('settings')}><span className="avatar">س</span><span>مدیر سینادیا<small>تنظیمات مجموعه</small></span><Icon name="chevron" size={16} /></button></div>
    </aside>
    <div className="workspace">
      <header className="topbar" ref={header}>
        <a href="#/dashboard" className="mobile-brand" lang="en">Sinadia<small>Café & Events</small></a>
        <div className="greeting"><span className="avatar">س</span><div><h1>{page === 'dashboard' ? 'سلام، به خانه خوش آمدید' : nav.find(n => n.id === page)?.label}</h1><p>{page === 'dashboard' ? 'امروز هم با سلیقهٔ شما، سینادیا زیباتر است.' : 'مدیریت محتوای خانه سینادیا'}</p></div></div>
        <div className="header-tools"><div className={`global-search ${panel === 'search' ? 'search-open' : ''}`}><button type="button" className="search-toggle" aria-label="باز کردن جست‌وجو" onClick={() => {
              setPanel('search');
              requestAnimationFrame(() => searchRef.current?.focus());
            }}><Icon name="search" size={20} /></button><input ref={searchRef} aria-label="جست‌وجو در محتوا" placeholder="جست‌وجو در بخش‌ها…" value={query} onFocus={() => setPanel('search')} onChange={e => {
              setQuery(e.target.value);
              setPanel('search');
            }} />{query && <button className="clear-search" aria-label="پاک کردن جست‌وجو" onClick={() => {
              setQuery('');
              searchRef.current?.focus();
            }}><Icon name="close" size={16} /></button>}</div><button className="icon-button notification-button" aria-label="اعلان‌ها" aria-expanded={panel === 'notifications'} onClick={() => setPanel(panel === 'notifications' ? '' : 'notifications')}><Icon name="bell" />{!read && <i />}</button></div>
        {panel === 'search' && <section className="header-popover search-results" aria-label="نتایج جست‌وجو"><h2>جست‌وجو در محتوای خانه</h2>{!query.trim() ? <p>نام یک آیتم، رویداد یا مجموعه را بنویسید.</p> : <><p role="status">{fa(results.length)} نتیجه</p>{results.slice(0, 12).map(({
              type,
              item
            }) => <button key={`${type}-${item.id}`} onClick={() => {
              setPanel('');
              setQuery('');
              const parent = type === 'galleryItems' ? data.collections.find(c => c.id === item.collectionId) : null;
              go(parent ? `collections?audience=${parent.audience}&collection=${encodeURIComponent(parent.id)}` : type);
              openRecord(type, item);
            }}><span>{item.name || item.title}</span><small>{type === 'galleryItems' ? 'آیتم گالری' : nav.find(n => n.id === type)?.label}</small><Icon name="arrow" size={16} /></button>)}{!results.length && <p>نتیجه‌ای پیدا نشد؛ نام دیگری را امتحان کنید.</p>}</>}</section>}
        {panel === 'notifications' && <section className="header-popover notifications" aria-label="مرکز اعلان‌ها"><h2>یادآوری‌های محتوا</h2><p>تاریخ رویدادهای منبع سال ندارد؛ پیش از انتشار نهایی آن را بررسی کنید.</p><p>واحد نهایی قیمت‌های منو باید پیش از اتصال تأیید شود.</p><button className="text-button" onClick={() => {
            setRead(true);
            setPanel('');
          }}>خواندم <Icon name="check" size={17} /></button></section>}
      </header>
      <main id="main-content" tabIndex="-1">{children}</main>
      <footer className="workspace-footer"><span>با سلیقهٔ سینادیا</span><span>نسخهٔ نمایشی · تغییرات فقط در همین نشست می‌مانند</span></footer>
    </div>
    <nav className="bottom-nav" aria-label="فهرست موبایل">{[nav[0], nav[1], nav[2]].map(link)}<button className={`nav-link ${more || ['collections', 'content', 'settings'].includes(page) ? 'active' : ''}`} aria-expanded={more} aria-controls="more-nav" onClick={() => setMore(!more)}><Icon name="more" /><span>بیشتر</span></button></nav>
    {more && <><button className="drawer-scrim" aria-label="بستن فهرست بیشتر" onClick={() => setMore(false)} /><nav className="more-nav" id="more-nav" aria-label="بخش‌های بیشتر"><div><h2>بیشتر در سینادیا</h2><button className="icon-button" aria-label="بستن فهرست" onClick={() => setMore(false)}><Icon name="close" /></button></div>{nav.slice(3).map(link)}</nav></>}
  </div>;
}
