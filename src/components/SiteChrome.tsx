import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { events } from '../content/events';
import { menuCategories, menuItems } from '../content/menu';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';

const normalize = (value: string) => value
  .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u064b-\u065f]/g, '').toLowerCase().trim();

export function SiteHeader({ active = '' }: { active?: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const headerRef = useRef<HTMLElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const results = useMemo(() => {
    if (!query.trim()) return [];
    const needle = normalize(query);
    return [
      ...menuItems.filter((item) => normalize(`${item.name} ${menuCategories[item.category]}`).includes(needle))
        .map((item) => ({ label: `${item.name} — منوی کافه`, to: `${routes.menu}#${item.id}` })),
      ...events.filter((event) => normalize(`${event.title} ${event.description}`).includes(needle))
        .map((event) => ({ label: `${event.title} — رویدادها`, to: `${routes.events}#${event.id}` }))
    ];
  }, [query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const active = document.activeElement;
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
    return () => { window.removeEventListener('keydown', onKeyDown); document.removeEventListener('click', onClick); };
  }, []);

  useEffect(() => { setMenuOpen(false); setSearchOpen(false); }, [location.key]);

  return <header data-home={active === 'home'} ref={headerRef} className="site-header group/header sticky top-4 z-30 mx-auto mt-4 grid max-w-[1160px] grid-cols-[auto_auto] items-center
    gap-4 rounded-full border border-linen bg-paper/91 px-4 py-[.7rem] shadow-[0_8px_24px_#2a191226]
    backdrop-blur-[12px] max-[700px]:top-2 max-[700px]:mx-3 max-[700px]:mt-2 max-[400px]:gap-1 max-[400px]:px-2
    data-[home=true]:absolute data-[home=true]:inset-x-4 data-[home=true]:top-4 data-[home=true]:z-[35]
    data-[home=true]:m-0 data-[home=true]:mx-auto data-[home=true]:w-[calc(100%_-_2rem)]
    data-[home=true]:rounded-none data-[home=true]:border-0 data-[home=true]:bg-transparent
    data-[home=true]:text-cream data-[home=true]:shadow-none data-[home=true]:backdrop-blur-none
    max-[720px]:data-[home=true]:inset-x-2 max-[720px]:data-[home=true]:w-[calc(100%_-_1rem)]
    max-[720px]:data-[home=true]:px-2" id="top">
    <Link className="brand flex min-w-0 items-center gap-[.55rem] no-underline" to={routes.home} aria-label="خانه سینادیا، صفحه اصلی">
      <span className="brand-mark grid size-[2.2rem] place-items-center rounded-full bg-cream
        group-data-[home=true]/header:bg-transparent [&_img]:size-full [&_img]:object-contain" aria-hidden="true"><img src={assetUrl('/assets/cafe/images/sinadia-logo-blue.png')} alt="" width="28" height="28" /></span>
      <span className="brand-copy grid leading-none [&_strong]:text-[1.2rem] max-[700px]:[&_strong]:text-[1.05rem] [&_small]:mt-1
        [&_small]:font-body [&_small]:text-[11px] [&_small]:font-semibold [&_small]:leading-none
        [&_small]:tracking-[.08em] [&_small]:text-start max-[400px]:[&_*]:whitespace-nowrap"><strong>خانه سینادیا</strong><small lang="en" dir="ltr">KHANE CINADIA</small></span>
    </Link>
    <div className="header-actions flex items-center justify-end gap-1">
      <button ref={searchToggleRef} className="icon-button grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-inherit
        no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
        [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]" type="button" aria-label="جست‌وجو در سایت" aria-expanded={searchOpen} onClick={() => { setSearchOpen((open) => !open); setMenuOpen(false); }}><SearchIcon /></button>
      <Link className="icon-button grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-inherit
        no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
        [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]" to={routes.home} aria-label="رفتن به خانه"><HomeIcon /></Link>
      <button ref={menuToggleRef} className="icon-button menu-button grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent
        text-inherit no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
        [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]" type="button" aria-label={menuOpen ? 'بستن فهرست' : 'باز کردن فهرست'} aria-expanded={menuOpen} aria-controls="main-nav" onClick={() => { setMenuOpen((open) => !open); setSearchOpen(false); }}><span className="hamburger grid gap-[.3rem] [&_i]:block [&_i]:h-[2px] [&_i]:w-5 [&_i]:bg-current" aria-hidden="true"><i /><i /></span></button>
    </div>
    <nav id="main-nav" className={`main-nav col-span-full flex max-h-0 gap-[.4rem] overflow-hidden transition-[max-height] duration-250
      ease-[ease] motion-reduce:transition-none [&.is-open]:max-h-40 [&_a]:rounded-full [&_a]:px-[.9rem]
      [&_a]:py-[.6rem] [&_a]:text-[1.08rem] [&_a]:no-underline [&_a:hover]:bg-red [&_a:hover]:text-cream
      [&_a:focus-visible]:bg-red [&_a:focus-visible]:text-cream [&_a.active]:bg-red [&_a.active]:text-cream
      group-data-[home=true]/header:[&_a:hover]:bg-cream group-data-[home=true]/header:[&_a:hover]:text-tea
      group-data-[home=true]/header:[&_a:focus-visible]:bg-cream
      group-data-[home=true]/header:[&_a:focus-visible]:text-tea group-data-[home=true]/header:[&_a.active]:bg-cream
      group-data-[home=true]/header:[&_a.active]:text-tea max-[700px]:grid max-[700px]:grid-cols-2
      max-[700px]:[&.is-open]:absolute max-[700px]:[&.is-open]:top-[calc(100%_+_.5rem)]
      max-[700px]:[&.is-open]:end-0 max-[700px]:[&.is-open]:z-40 max-[700px]:[&.is-open]:grid
      max-[700px]:[&.is-open]:w-[min(190px,calc(100vw_-_2rem))] max-[700px]:[&.is-open]:max-h-88
      max-[700px]:[&.is-open]:rounded-[.8rem] max-[700px]:[&.is-open]:border max-[700px]:[&.is-open]:border-linen
      max-[700px]:[&.is-open]:bg-paper max-[700px]:[&.is-open]:p-[.45rem]
      max-[700px]:[&.is-open]:shadow-[0_8px_24px_#2a191226] max-[700px]:[&_a]:flex max-[700px]:[&_a]:min-h-11
      max-[700px]:[&_a]:items-center max-[700px]:[&_a]:rounded-[.45rem]
      ${menuOpen ? 'is-open' : ''}`} aria-label="فهرست اصلی" aria-hidden={!menuOpen} inert={!menuOpen}>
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
      <p role="status" aria-live="polite">{query ? `${results.length.toLocaleString('fa-IR')} نتیجه` : 'در منوی کافه و رویدادها جست‌وجو کنید.'}</p>
      {results.length > 0 && <ul>{results.map((result) => <li key={result.to}><Link to={result.to} onClick={() => setSearchOpen(false)}>{result.label}</Link></li>)}</ul>}
      {query && results.length === 0 && <p>نتیجه‌ای پیدا نشد. نام دیگری را جست‌وجو کنید.</p>}
    </section>}
  </header>;
}

export function SearchIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>; }
export function HomeIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9" /></svg>; }

export function Footer() {
  return <footer className="site-footer flex-wrap mx-auto flex max-w-[1160px] justify-between gap-4 border-t border-tan px-4 pt-12 pb-16
    [&_div]:flex [&_div]:gap-[.6rem] [&_a]:underline [&_a]:underline-offset-[3px] max-[900px]:block
    max-[900px]:[&_div]:mt-4"><p>خانه سینادیا؛ برای قهوه، گفت‌وگو و کمی ماندن.</p>
    <address className="max-w-[42ch] not-italic">مشهد، بلوار احمدآباد، پاستور، پاستور ۹، پلاک ۴، محلهٔ بهشت<br />ساعت کاری: ۹ تا ۲۳:۱۵</address>
    <div className="flex-wrap"><a href="tel:+989158585443"><bdi>۰۹۱۵۸۵۸۵۴۴۳</bdi></a><span aria-hidden="true">·</span><a href="https://www.instagram.com/sinadia_artgallery/" target="_blank" rel="noreferrer">اینستاگرام گالری</a></div>
  </footer>;
}
