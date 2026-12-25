import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { CafeEvent } from '../types/domain';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';
import { useCatalog } from '../lib/catalog';

const normalize = (value: string) => value
  .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u064b-\u065f]/g, '').toLowerCase().trim();

export function SiteHeader({ active = '', onGallerySearch, eventList }: { active?: string; onGallerySearch?: () => void; eventList?: CafeEvent[] }) {
  const { menu, events } = useCatalog();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [overHero, setOverHero] = useState(active === 'home');
  const gallery = active === 'shop';
  const navId = gallery ? 'shop-mobile-nav' : 'main-nav';
  const homeDestination = active === 'menu' ? `${routes.home}#menu`
    : active === 'events' ? `${routes.home}#events` : routes.home;
  const headerRef = useRef<HTMLElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const activeMenuItems = menu.data?.items ?? [];
  const activeMenuCategories = useMemo(() => {
    const map: Record<string, string> = {};
    for (const category of menu.data?.categories ?? []) {
      map[category.id] = category.name;
    }
    return map;
  }, [menu.data]);
  const activeEvents = eventList ?? events.data?.events ?? [];
  const searchLoading = menu.status === 'loading' || (!eventList && events.status === 'loading');
  const searchError = menu.status === 'error' || (!eventList && events.status === 'error');
  const results = useMemo(() => {
    if (!query.trim()) return [];
    const needle = normalize(query);
    return [
      ...activeMenuItems.filter((item) => normalize(`${item.name} ${activeMenuCategories[item.category] ?? ''}`).includes(needle))
        .map((item) => ({ label: `${item.name} — منوی کافه`, to: `${routes.menu}#${item.id}` })),
      ...activeEvents.filter((event) => normalize(`${event.title} ${event.description}`).includes(needle))
        .map((event) => ({ label: `${event.title} — رویدادها`, to: `${routes.events}#${event.id}` }))
    ];
  }, [activeEvents, activeMenuCategories, activeMenuItems, query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const active = document.activeElement;
        if (gallery) menuToggleRef.current?.focus();
        if (headerRef.current?.querySelector('.search-panel')?.contains(active)) searchToggleRef.current?.focus();
        else if (headerRef.current?.querySelector('.main-nav')?.contains(active)) menuToggleRef.current?.focus();
        setMenuOpen(false); setSearchOpen(false);
      }
    };
    const onClick = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setMenuOpen(false); setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onClick);
    document.addEventListener('pointerdown', onClick);
    return () => { window.removeEventListener('keydown', onKeyDown); document.removeEventListener('click', onClick); document.removeEventListener('pointerdown', onClick); };
  }, []);

  useEffect(() => { setMenuOpen(false); setSearchOpen(false); }, [location.key]);

  useEffect(() => {
    let previous = Math.max(0, window.scrollY);
    let distance = 0;
    let direction = 0;
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const delta = y - previous;
      previous = y;
      setOverHero(active === 'home' && (document.querySelector('.hero')?.getBoundingClientRect().bottom ?? 0) > 100);
      if (window.innerWidth <= 700 || Math.abs(delta) < 1) return;
      const nextDirection = Math.sign(delta);
      if (nextDirection !== direction) distance = 0;
      direction = nextDirection;
      distance += Math.abs(delta);
      if (distance < 12) return;
      distance = 0;
      if (direction > 0 && headerRef.current?.querySelector('.main-nav')?.contains(document.activeElement) && document.activeElement?.matches(':focus-visible')) return;
      if (!searchOpen && direction > 0) setMenuOpen(false);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [active, searchOpen]);

  return <header data-home={active === 'home'} data-over-hero={overHero} data-search={searchOpen} ref={headerRef} className={`site-header${gallery ? ' shop-header' : ''}`} id="top">
    <Link className="brand flex min-w-0 items-center gap-[.55rem] no-underline" to={routes.landing} aria-label="خانه سینادیا، صفحه ورود">
      <span className="brand-mark grid size-[2.2rem] place-items-center rounded-full bg-cream
        group-data-[home=true]/header:bg-transparent [&_img]:size-full [&_img]:object-contain" aria-hidden="true"><img src={assetUrl(active === 'home' && overHero ? '/assets/cafe/images/sinadia-logo-hero.png' : '/assets/cafe/images/sinadia-logo-blue.png')} alt="" width="28" height="28" /></span>
      <span className="brand-copy grid leading-none [&_strong]:text-[1.2rem] max-[700px]:[&_strong]:text-[1.05rem] [&_small]:mt-1
        [&_small]:font-body [&_small]:text-[11px] [&_small]:font-semibold [&_small]:leading-none
        [&_small]:tracking-[.08em] [&_small]:text-start max-[400px]:[&_*]:whitespace-nowrap"><strong>خانه سینادیا</strong><small lang="en" dir="ltr">KHANE SINADIA</small></span>
    </Link>
    <div className="header-actions flex items-center justify-end gap-1">
      <button ref={searchToggleRef} className="icon-button grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-inherit
        no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
        [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]" type="button" aria-label={gallery ? 'رفتن به جست‌وجوی گالری' : 'جست‌وجو در سایت'} aria-controls={gallery ? 'shop-search' : 'site-search'} aria-expanded={onGallerySearch ? undefined : searchOpen} onClick={() => { if (onGallerySearch) onGallerySearch(); else setSearchOpen((open) => !open); setMenuOpen(false); }}><SearchIcon /></button>
      <Link className="icon-button grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-inherit
        no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
        [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]" to={homeDestination} aria-label="رفتن به صفحه اصلی"><HomeIcon /></Link>
      <button ref={menuToggleRef} className={`icon-button menu-button${gallery ? ' shop-menu-button' : ''} grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent
        text-inherit no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
        [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]`} type="button" aria-label={menuOpen ? 'بستن فهرست' : 'باز کردن فهرست'} aria-expanded={menuOpen} aria-controls={navId} onClick={() => { setMenuOpen((open) => !open); setSearchOpen(false); }}><span className="hamburger grid gap-[.3rem] [&_i]:block [&_i]:h-[2px] [&_i]:w-5 [&_i]:bg-current" aria-hidden="true"><i /><i /></span></button>
    </div>
    <nav id={navId} className={`main-nav${gallery ? ' shop-mobile-nav' : ''}${menuOpen ? ' is-open' : ''}`} aria-label="فهرست اصلی" aria-hidden={!menuOpen} inert={!menuOpen}
      onClick={(event) => { if ((event.target as HTMLElement).closest('a')) { setMenuOpen(false); if (gallery) menuToggleRef.current?.focus({ preventScroll: true }); } }}>
      <Link className={active === 'home' ? 'active' : ''} to={routes.home}>صفحه اصلی</Link>
      <Link className={active === 'menu' ? 'active' : ''} to={routes.menu}>منو</Link>
      <Link className={active === 'events' ? 'active' : ''} to={routes.events}>رویدادها</Link>
      <Link className={active === 'shop' ? 'active' : ''} to={routes.shop}>گالری زیورآلات</Link>
      <Link to={`${routes.home}#story`}>داستان ما</Link>
      <Link className="nav-reserve ms-auto bg-red! text-cream! max-[700px]:m-0" to={`${routes.home}#reserve`}>رزرو میز</Link>
    </nav>
    {searchOpen && <section className="search-panel col-span-full border-t border-linen px-4 py-[.9rem] [&_label]:mb-[.35rem] [&_label]:block
      [&_p]:my-2 [&_p]:text-[.95rem] [&_ul]:mt-2 [&_ul]:list-none [&_ul]:p-0 [&_li+li]:border-t
      [&_li+li]:border-[#e3cfb3] [&_li_a]:block [&_li_a]:p-[.45rem] [&_li_a]:no-underline" aria-label="جست‌وجو در سایت">
      <label htmlFor="site-search">جست‌وجو در منو و رویدادها</label>
      <div className="search-row flex gap-2 [&_input]:min-h-11 [&_input]:flex-1 [&_input]:rounded-lg [&_input]:border
        [&_input]:border-tan [&_input]:bg-cream [&_input]:px-[.8rem] [&_input]:py-2 [&_button]:w-11
        [&_button]:cursor-pointer [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-[1.5rem]"><input id="site-search" value={query} onChange={(event) => setQuery(event.target.value)} autoFocus placeholder="مثلاً لاته…" />
        <button type="button" aria-label="بستن جست‌وجو" onClick={() => { setSearchOpen(false); searchToggleRef.current?.focus(); }}>×</button>
      </div>
      <p role="status" aria-live="polite">{searchLoading ? 'در حال بارگذاری اطلاعات جست‌وجو…' : query ? `${results.length.toLocaleString('fa-IR')} نتیجه` : 'در منوی کافه و رویدادها جست‌وجو کنید.'}</p>
      {searchError && <p role="alert">دریافت بخشی از اطلاعات از سرور ناموفق بود. <button className="underline cursor-pointer border-0 bg-transparent p-0 text-inherit" type="button" onClick={() => { if (menu.status === 'error') menu.retry(); if (!eventList && events.status === 'error') events.retry(); }}>تلاش مجدد</button></p>}
      {results.length > 0 && <ul>{results.map((result) => <li key={result.to}><Link to={result.to} onClick={() => setSearchOpen(false)}>{result.label}</Link></li>)}</ul>}
      {query && !searchLoading && !searchError && results.length === 0 && <p>نتیجه‌ای پیدا نشد. نام دیگری را جست‌وجو کنید.</p>}
    </section>}
  </header>;
}

export function SearchIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>; }
export function HomeIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9" /></svg>; }

export function Footer() {
  const { site } = useCatalog();
  const settings = site.data?.settings;
  return <footer className="site-footer flex-wrap mx-auto flex max-w-[1160px] justify-between gap-4 border-t border-tan px-4 pt-12 pb-16
    [&_div]:flex [&_div]:gap-[.85rem] max-[900px]:block
    max-[900px]:[&_div]:mt-4">
    <div className="site-footer-brand">
      <p>{settings?.name || 'خانه سینادیا'}؛ برای قهوه، گفت‌وگو و کمی ماندن.</p>
      <nav className="site-footer-nav" aria-label="لینک‌های فوتر">
        <Link to={routes.home}>صفحه اصلی</Link>
        <Link to={routes.menu}>منوی کافه</Link>
        <Link to={routes.events}>رویدادها</Link>
        <Link to={routes.shop}>گالری زیورآلات</Link>
      </nav>
    </div>
    {site.status === 'error' ? (
      <p role="alert">اطلاعات تماس از سرور دریافت نشد. <button className="cursor-pointer border-0 bg-transparent p-0 text-inherit" type="button" onClick={site.retry}>تلاش مجدد</button></p>
    ) : settings ? (
      <>
        <address className="max-w-[42ch] not-italic">{settings.address}</address>
        <div className="site-footer-contact">{settings.phone && <a href={settings.phoneHref}><bdi>{settings.phone}</bdi></a>}{settings.instagramUrl && <a href={settings.instagramUrl} target="_blank" rel="noreferrer">اینستاگرام گالری ↗</a>}</div>
      </>
    ) : null}
  </footer>;
}
