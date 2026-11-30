import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { jewelryAudiences } from '../content/jewelry';
import type { Audience } from '../types/domain';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';
import { HomeIcon, SearchIcon } from '../components/SiteChrome';

const galleryAddress = 'مشهد، بلوار احمدآباد، پاستور، پاستور ۹، پلاک ۴، محلهٔ بهشت';
const instagramUrl = 'https://www.instagram.com/sinadia_artgallery/';

function audienceFromSearch(search: string): Audience {
  return new URLSearchParams(search).get('audience') === 'men' ? 'men' : 'women';
}

function categoryFromSearch(search: string): string {
  return new URLSearchParams(search).get('category') || '';
}

export function ShopPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [audience, setAudience] = useState<Audience>(() => audienceFromSearch(location.search));
  const [selected, setSelected] = useState(() => categoryFromSearch(location.search));
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const categories = jewelryAudiences[audience];
  const shown = useMemo(() => categories.filter((category) => !query || category.name.includes(query)), [categories, query]);
  const current = categories.find((category) => category.id === selected);

  useEffect(() => {
    const nextAudience = audienceFromSearch(location.search);
    const nextCategory = categoryFromSearch(location.search);
    setAudience(nextAudience);
    setSelected(nextCategory);
  }, [location.search]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuToggleRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  useEffect(() => setMenuOpen(false), [location.key]);

  function closeMenuAndRestoreFocus() {
    setMenuOpen(false);
    menuToggleRef.current?.focus({ preventScroll: true });
  }

  function selectAudience(next: Audience) {
    setAudience(next);
    setSelected('');
    navigate(`${routes.shop}?audience=${next}#categories`);
  }

  function selectCategory(id: string) {
    setSelected(id);
    navigate(`${routes.shop}?audience=${audience}&category=${encodeURIComponent(id)}#collection`);
  }

  return <div className="shop-page min-h-screen bg-shop-paper font-shop text-navy [&_main]:min-h-[70vh]">
    <header ref={headerRef} className="shop-header sticky top-4 z-30 mx-auto my-4 flex max-w-[1160px] items-center justify-between rounded-full
      border border-gold bg-shop-paper/91 px-[1.1rem] py-[.7rem] backdrop-blur-[12px] [&_.brand]:grid
      [&_.brand]:leading-none [&_.brand_small]:mt-1 [&_.brand_small]:text-[11px] [&_.brand_small]:tracking-[.08em]
      max-[700px]:top-2 max-[700px]:mx-3 max-[700px]:my-2">
      <Link className="brand flex min-w-0 items-center gap-[.55rem] no-underline" to={routes.home} aria-label="خانه سینادیا، صفحه اصلی"><strong>خانه سینادیا</strong><small lang="en" dir="ltr">KHANE CINADIA</small></Link>
      <nav className="shop-nav flex items-center gap-[1.2rem] [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:no-underline
        [&_a:hover]:underline [&_a:hover]:underline-offset-4 [&_a:focus-visible]:underline
        [&_a:focus-visible]:underline-offset-4 max-[900px]:hidden" aria-label="فهرست اصلی">
        <Link to={routes.home}>خانه</Link><Link to={routes.menu}>منو</Link><Link to={routes.events}>رویدادها</Link>
        <Link to={routes.shop} aria-current="page">گالری زیورآلات</Link><Link to={`${routes.home}#story`}>داستان ما</Link><Link to={`${routes.home}#reserve`}>رزرو میز</Link>
      </nav>
      <div className="shop-actions flex gap-[.2rem]">
        <button className="icon-button grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-inherit
          no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
          [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]" type="button" aria-label="رفتن به جست‌وجوی گالری" aria-controls="shop-search" onClick={() => { const input = document.getElementById('shop-search'); input?.focus(); input?.scrollIntoView({ block: 'center' }); }}><SearchIcon /></button>
        <Link className="icon-button grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-inherit
          no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
          [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]" to={routes.home} aria-label="رفتن به خانه"><HomeIcon /></Link>
        <button ref={menuToggleRef} className="icon-button shop-menu-button size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent
          text-inherit no-underline hover:bg-sand focus-visible:bg-sand [&_svg]:size-[1.35rem] [&_svg]:fill-none
          [&_svg]:stroke-current [&_svg]:stroke-[1.5] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]
          hidden max-[900px]:grid" type="button" aria-label={menuOpen ? 'بستن فهرست' : 'باز کردن فهرست'} aria-expanded={menuOpen} aria-controls="shop-mobile-nav" onClick={() => setMenuOpen((open) => !open)}><MenuIcon /></button>
      </div>
      <nav className={`shop-mobile-nav hidden max-[900px]:absolute max-[900px]:top-[calc(100%_+_.5rem)] max-[900px]:end-0
        max-[900px]:z-40 max-[900px]:w-[min(230px,calc(100vw_-_2rem))] max-[900px]:border max-[900px]:border-gold
        max-[900px]:bg-shop-paper max-[900px]:p-[.45rem] max-[900px]:shadow-[0_8px_24px_#102b4c26]
        max-[900px]:[&.is-open]:grid [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:no-underline
        max-[900px]:[&_a]:px-[.65rem] [&_a:hover]:underline [&_a:hover]:underline-offset-4
        max-[700px]:w-[min(190px,calc(100vw_-_2rem))]
        ${menuOpen ? ' is-open' : ''}`} id="shop-mobile-nav" aria-label="فهرست اصلی" aria-hidden={!menuOpen} inert={!menuOpen}>
        <Link to={routes.home} onClick={closeMenuAndRestoreFocus}>خانه</Link>
        <Link to={routes.menu} onClick={closeMenuAndRestoreFocus}>منو</Link>
        <Link to={routes.events} onClick={closeMenuAndRestoreFocus}>رویدادها</Link>
        <Link to={routes.shop} aria-current="page" onClick={closeMenuAndRestoreFocus}>گالری زیورآلات</Link>
        <Link to={`${routes.home}#story`} onClick={closeMenuAndRestoreFocus}>داستان ما</Link>
        <Link to={`${routes.home}#reserve`} onClick={closeMenuAndRestoreFocus}>رزرو میز</Link>
      </nav>
    </header>
    <main id="main">
      <section className="shop-hero mx-auto grid min-h-[470px] max-w-[1440px] grid-cols-[46%_54%] bg-navy text-shop-paper
        [&>div:first-child]:flex [&>div:first-child]:flex-col [&>div:first-child]:justify-center
        [&>div:first-child]:p-[clamp(2rem,6vw,6rem)] [&_h1]:m-0 [&_h1]:text-[clamp(3.3rem,7vw,6.2rem)]
        [&_h1]:leading-none [&_h1_span]:text-[.52em] [&_p]:text-[1.3rem] [&_.eyebrow]:text-linen
        max-[900px]:min-h-[360px] max-[900px]:grid-cols-2 max-[700px]:min-h-0 max-[700px]:grid-cols-1
        max-[700px]:[&>div:first-child]:order-2 max-[700px]:[&>div:first-child]:px-5
        max-[700px]:[&>div:first-child]:py-8"><div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">زیبایی ماندگار، با امضای سینادیا</p><h1>جواهراتی<br /><span>با الهام از لحظه‌های خاص</span></h1><p>طراحی‌های منحصربه‌فرد سینادیا.<br />برای درخشیدن در مهم‌ترین لحظات زندگی شما.</p></div>
        <div className="shop-hero-image h-[clamp(470px,42vw,600px)] min-h-[470px] overflow-hidden
          [clip-path:polygon(8%_0,100%_0,100%_84%,86%_100%,0_100%,0_16%)] [&_img]:size-full [&_img]:object-cover
          [&_img]:object-[45%_50%] max-[900px]:h-[360px] max-[900px]:min-h-[360px] max-[700px]:order-1
          max-[700px]:h-[300px] max-[700px]:min-h-[300px]
          max-[700px]:[clip-path:polygon(0_0,100%_0,100%_92%,88%_100%,0_100%)]"><img src={assetUrl('/assets/jewelry/women-necklaces-tassel.webp')} alt="گردنبندهای زنانه با آویزهای رنگی" width="671" height="1000" /></div>
      </section>
      <section className="shop-content mx-auto max-w-[1160px] px-4 py-16 [&_.section-heading]:block [&_.section-heading]:text-center
        [&_.section-heading_.eyebrow]:text-gold [&_.section-heading_h2]:font-body [&_.section-heading_h2]:text-[3rem]
        [&_.section-heading>p:last-child]:mx-auto [&_.section-heading>p:last-child]:my-2
        [&_.section-heading>p:last-child]:max-w-[52ch] [&_.section-heading>p:last-child]:text-ink
        [&_.section-heading>p:last-child_a]:text-navy [&_.section-heading>p:last-child_a]:underline
        [&_.section-heading>p:last-child_a]:underline-offset-[3px]" id="categories">
        <div className="section-heading mb-6 flex items-end justify-between gap-4 max-[700px]:block [&_a]:text-red [&_a]:underline
          [&_a]:underline-offset-4 max-[700px]:[&_a]:mt-[.65rem] max-[700px]:[&_a]:inline-block [&_h2]:m-0
          [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2]
          [&_h2]:text-balance"><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">گالری سینادیا</p><h2 id="categories-title">خرید بر اساس دسته‌بندی</h2><p>برای جزئیات و موجودی مجموعه‌ها، با <a href={instagramUrl} target="_blank" rel="noreferrer">گالری سینادیا</a> در ارتباط باشید.</p></div>
        <div className="audience-tabs mb-5 flex flex-wrap justify-center gap-[.45rem] [&_button]:min-h-11 [&_button]:cursor-pointer
          [&_button]:rounded-full [&_button]:border [&_button]:border-tan [&_button]:bg-transparent
          [&_button]:px-[.9rem] [&_button]:py-[.45rem] [&_button]:text-inherit [&_button[aria-selected=true]]:bg-navy
          [&_button[aria-selected=true]]:text-shop-paper" role="tablist" aria-label="مجموعه زیورآلات">
          <button type="button" role="tab" tabIndex={audience === 'women' ? 0 : -1} aria-selected={audience === 'women'} aria-controls="jewelry-panel" onClick={() => selectAudience('women')} onKeyDown={(event) => { if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return; event.preventDefault(); selectAudience('men'); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[1]?.focus(); }}>زنانه</button>
          <button type="button" role="tab" tabIndex={audience === 'men' ? 0 : -1} aria-selected={audience === 'men'} aria-controls="jewelry-panel" onClick={() => selectAudience('men')} onKeyDown={(event) => { if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return; event.preventDefault(); selectAudience('women'); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[0]?.focus(); }}>مردانه</button>
        </div>
        <label className="shop-search-label mx-auto mt-4 mb-[.35rem] block max-w-[500px] text-[1.15rem]" htmlFor="shop-search">جست‌وجو در زیورآلات</label>
        <input id="shop-search" className="shop-search mx-auto mt-0 mb-8 block min-h-11 w-[min(500px,100%)] rounded-[.4rem] border border-gold bg-cream px-3 py-2" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="گردنبند، انگشتر…" />
        <p className="sr-only" role="status" aria-live="polite">{query ? `${shown.length.toLocaleString('fa-IR')} دسته پیدا شد` : ''}</p>
        {shown.length ? <div className="jewelry-grid grid grid-cols-4 gap-4 max-[900px]:grid-cols-2" id="jewelry-panel" role="tabpanel">{shown.map((category) => <button className="jewelry-card flex cursor-pointer flex-col overflow-hidden border border-gold bg-cream p-0 text-navy
          [&_img]:aspect-[1.24] [&_img]:w-full [&_img]:object-cover [&_span]:bg-navy [&_span]:p-[.65rem]
          [&_span]:text-[1.4rem] [&_span]:text-shop-paper" key={category.id} onClick={() => selectCategory(category.id)} aria-label={`مشاهدهٔ مجموعهٔ ${category.name}`}>
          <img src={assetUrl(category.image)} alt={category.alt} width={category.width} height={category.height} style={{ objectPosition: category.position }} loading="lazy" />
          <span>{category.name}</span>
        </button>)}</div> : <p className="empty-state px-4 py-16 text-center">دسته‌ای با این نام پیدا نشد.</p>}
        {current && <section className="collection py-12 [&>a]:mb-4 [&>a]:inline-block [&>a]:underline [&>div]:grid [&>div]:grid-cols-2
          [&>div]:items-center [&>div]:gap-8 [&>div]:border-t [&>div]:border-linen [&>div]:pt-8 [&_img]:max-h-[420px]
          [&_img]:w-full [&_img]:object-cover [&_h2]:font-body [&_h2]:text-[3rem] max-[700px]:[&>div]:grid-cols-1
          [&_h2]:m-0 [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" id="collection" aria-labelledby="collection-title">
          <Link to={`${routes.shop}?audience=${audience}#categories`}>← همهٔ دسته‌بندی‌ها</Link>
          <div><img src={assetUrl(current.image)} alt={current.alt} width={current.width} height={current.height} style={{ objectPosition: current.position }} />
            <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">مجموعهٔ {audience === 'men' ? 'مردانه' : 'زنانه'}</p><h2 id="collection-title">{current.title}</h2>
              <p>برای مشاهدهٔ مدل‌ها، اطلاع از موجودی و جزئیات این مجموعه، با گالری سینادیا در ارتباط باشید.</p>
              <a className="button shop-button inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border
                px-[1.1rem] py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                motion-reduce:transition-none border-transparent bg-navy text-shop-paper" href={instagramUrl} target="_blank" rel="noreferrer">دیدن مدل‌ها در اینستاگرام ←</a>
            </div>
          </div>
        </section>}
      </section>
      <section className="gallery-edit mx-auto grid max-w-[1160px] grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)] items-center
        gap-[clamp(1.5rem,5vw,4rem)] border-t border-linen px-4 py-16 [&_h2]:m-0 [&_h2]:font-display
        [&_h2]:text-[clamp(2rem,4.5vw,3.5rem)] [&_h2]:font-normal [&_h2]:leading-[1.25] max-[900px]:py-12
        max-[700px]:grid-cols-1 max-[700px]:py-10" id="gallery-edit">
        <div className="gallery-edit-lead [&>a]:mt-4 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center [&>a]:text-navy
          [&>a]:underline [&>a]:underline-offset-4"><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">منتخب گالری</p><h2>یک نگاه نزدیک‌تر،<br />یک انتخاب شخصی‌تر.</h2><Link to={`${routes.shop}?audience=women&category=rings#collection`}>دیدن انگشترها ←</Link></div>
        <Link className="gallery-edit-feature grid gap-[.6rem] text-navy no-underline [&_img]:block [&_img]:aspect-[2.2] [&_img]:w-full
          [&_img]:object-cover [&_span]:text-[1.5rem] [&_span]:underline [&_span]:underline-offset-4" to={`${routes.shop}?audience=women&category=earrings#collection`}>
          <img src={assetUrl('/assets/jewelry/sapphire-hero.webp')} alt="آویز و انگشتر با نگین آبی روی پارچهٔ شامپاینی" width="551" height="251" loading="lazy" />
          <span>وقتی آبی، روایت می‌کند</span>
        </Link>
      </section>
      <section className="shop-story grid grid-cols-2 items-center gap-8 bg-navy px-[max(1rem,calc((100%_-_1160px)/2))] py-20
        text-shop-paper [&_.eyebrow]:text-linen [&>img]:max-h-[440px] [&>img]:w-full [&>img]:object-cover
        [&_a]:text-inherit [&_a]:underline [&_a]:underline-offset-4 [&_details]:mt-5 [&_details]:max-w-[42rem]
        [&_details]:border-t [&_details]:border-sand [&_summary]:flex [&_summary]:min-h-12 [&_summary]:cursor-pointer
        [&_summary]:items-center [&_details_p]:mt-0 [&_details_p]:max-w-[40ch] [&_details_p]:leading-[1.8]
        max-[900px]:px-4 max-[700px]:grid-cols-1 [&_h2]:m-0 [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)]
        [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" id="blue-story">
        <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">روایتی از رنگ، نور و جزئیات</p><h2>آبیِ<br />ماندگار</h2><p>آبی، نقطهٔ آرامِ یک ترکیب است؛ کنار رنگ‌های روشن می‌درخشد و با یک زیور ظریف، به انتخابی شخصی تبدیل می‌شود.</p>
          <div className="shop-story-links my-4 flex flex-wrap gap-[1.2rem]"><Link to={`${routes.shop}?audience=women&category=necklaces#collection`}>کشف گردنبندها</Link><Link to={`${routes.shop}?audience=women&category=earrings#collection`}>کشف گوشواره‌ها</Link></div>
          <details><summary>چطور کنار هم بپوشیم؟</summary><p>بگذارید یک قطعه مرکز توجه باشد. کنار یک گردنبند چشمگیر، گوشواره‌ای ساده انتخاب کنید؛ با لباس‌های ساده هم رنگ نگین بیشتر به چشم می‌آید.</p></details>
        </div>
        <img src={assetUrl('/assets/jewelry/sapphire-hero.webp')} alt="زیورآلاتی با نگین آبی" width="551" height="251" loading="lazy" />
      </section>
      <section className="gallery-visit mx-auto grid max-w-[1160px] grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)] items-center
        gap-[clamp(1.5rem,5vw,4rem)] border-t border-linen px-4 py-16 [&_h2]:m-0 [&_h2]:font-display
        [&_h2]:text-[clamp(2rem,4.5vw,3.5rem)] [&_h2]:font-normal [&_h2]:leading-[1.25] [&>div:last-child]:border-t
        [&>div:last-child]:border-linen [&>div:last-child]:pt-[1.2rem] [&_h3]:my-1 [&_h3]:text-[1.6rem]
        [&_address]:mt-4 [&_address]:max-w-[42ch] [&_address]:not-italic [&_address]:leading-[1.8] max-[900px]:py-12
        max-[700px]:grid-cols-1 max-[700px]:py-10" id="gallery-visit">
        <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">بازدید از گالری</p><h2>از صفحه،<br />به خانهٔ سینادیا.</h2><p>بعضی انتخاب‌ها را باید از نزدیک دید.<br />برای دیدن زیورها، مهمان خانه باشید.</p></div>
        <div><h3>یک قرار در گالری</h3><p>برای اطلاع از موجودی و هماهنگی بازدید، با گالری در ارتباط باشید.</p>
          <div className="gallery-contact-actions flex flex-wrap items-center gap-4 [&>a:not(.button)]:text-inherit
            [&>a:not(.button)]:underline [&>a:not(.button)]:underline-offset-4"><a className="button shop-button inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border
            px-[1.1rem] py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
            motion-reduce:transition-none border-transparent bg-navy text-shop-paper" href="tel:+989158585443">تماس با خانه</a><a href={instagramUrl} target="_blank" rel="noreferrer">گفت‌وگو با گالری</a></div>
          <address>{galleryAddress}</address>
        </div>
      </section>
    </main>
    <footer className="shop-footer mx-auto flex max-w-none justify-between border-t border-sand bg-navy
      px-[max(1rem,calc((100%_-_1160px)/2))] py-12 text-shop-paper [&>div]:max-w-[1160px]
      [&>div>p:first-child]:text-[1.8rem] [&>div>p:first-child]:tracking-[.12em] [&_h2]:m-0 [&_h2]:text-[1.5rem]
      [&_address]:mt-4 [&_address]:max-w-[42ch] [&_address]:not-italic [&_address]:leading-[1.8] [&_a]:inline-flex
      [&_a]:min-h-11 [&_a]:items-center [&_a]:text-shop-paper [&_a]:underline max-[700px]:block max-[700px]:gap-8
      max-[700px]:py-8 max-[700px]:[&_a]:mt-4 max-[700px]:[&>div+div]:border-t
      max-[700px]:[&>div+div]:border-shop-paper/50 max-[700px]:[&>div+div]:pt-4"><div><p lang="en" dir="ltr">SINADIA</p><p>خانه‌ای برای قهوه، هنر و زیورآلات</p><Link to={routes.home}>خانهٔ سینادیا</Link></div>
      <div><h2>نشانی خانهٔ سینادیا</h2><address>{galleryAddress}</address><a href="tel:+989158585443">۰۹۱۵۸۵۸۵۴۴۳</a></div>
    </footer>
  </div>;
}

function MenuIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
}
