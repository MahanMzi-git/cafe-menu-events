import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { Audience } from '../types/domain';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';
import { SiteHeader } from '../components/SiteChrome';
import { ApiStateNotice } from '../components/ApiStateNotice';
import { PublicIcon } from '../components/PublicIcon';
import { useCatalog } from '../lib/catalog';

function audienceFromSearch(search: string): Audience {
  return new URLSearchParams(search).get('audience') === 'men' ? 'men' : 'women';
}

function categoryFromSearch(search: string): string {
  return new URLSearchParams(search).get('category') || '';
}

export function ShopPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { gallery, site } = useCatalog();
  const [audience, setAudience] = useState<Audience>(() => audienceFromSearch(location.search));
  const [selected, setSelected] = useState(() => categoryFromSearch(location.search));
  const [query, setQuery] = useState('');
  const [searchVisible, setSearchVisible] = useState(false);
  const categories = gallery.data?.audiences[audience] ?? [];
  const shown = useMemo(() => categories.filter((category) => !query || category.name.includes(query)), [categories, query]);
  const current = categories.find((category) => category.id === selected);
  const galleryAddress = site.data?.settings?.address ?? '';
  const instagramUrl = site.data?.settings?.instagramUrl ?? '';
  const phoneHref = site.data?.settings?.phoneHref ?? '';
  const phoneLabel = site.data?.settings?.phone ?? '';
  const galleryStory = site.data?.editorialBlocks['gallery-story']?.text ?? '';

  useEffect(() => {
    const nextAudience = audienceFromSearch(location.search);
    const nextCategory = categoryFromSearch(location.search);
    setAudience(nextAudience);
    setSelected(nextCategory);
  }, [location.search]);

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
    <SiteHeader active="shop" onGallerySearch={() => { setSearchVisible(true); requestAnimationFrame(() => { const input = document.getElementById('shop-search'); input?.focus(); input?.scrollIntoView({ block: 'center' }); }); }} />
    <main id="main">
      <section className="shop-hero">
        <img className="shop-botanical" src={assetUrl('/assets/jewelry/hero-botanical.webp')} alt="" width="144" height="360" />
        <div className="shop-hero-copy"><p className="eyebrow">زیبایی ماندگار، با امضای سینادیا</p><h1>جواهراتی<br /><span>با الهام از لحظه‌های خاص</span></h1><p>طراحی‌های منحصربه‌فرد سینادیا.<br />برای درخشیدن در مهم‌ترین لحظات زندگی شما.</p><a className="shop-hero-action" href="#categories">مشاهدهٔ فروشگاه ←</a></div>
        <div className="shop-hero-image"><img src={assetUrl('/assets/jewelry/sapphire-hero.webp')} alt="آویز و انگشتر با نگین آبی روی پارچهٔ شامپاینی" width="551" height="251" fetchPriority="high" /></div>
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
          [&_h2]:text-balance"><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">گالری سینادیا</p><h2 id="categories-title">خرید بر اساس دسته‌بندی</h2></div>
        <div className="audience-tabs mb-5 flex flex-wrap justify-center gap-[.45rem] [&_button]:min-h-11 [&_button]:cursor-pointer
          [&_button]:rounded-full [&_button]:border [&_button]:border-tan [&_button]:bg-transparent
          [&_button]:px-[.9rem] [&_button]:py-[.45rem] [&_button]:text-inherit [&_button[aria-selected=true]]:bg-navy
          [&_button[aria-selected=true]]:text-shop-paper" role="tablist" aria-label="مجموعه زیورآلات">
          <button type="button" role="tab" tabIndex={audience === 'women' ? 0 : -1} aria-selected={audience === 'women'} aria-controls="jewelry-panel" onClick={() => selectAudience('women')} onKeyDown={(event) => { if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return; event.preventDefault(); selectAudience('men'); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[1]?.focus(); }}>زنانه</button>
          <button type="button" role="tab" tabIndex={audience === 'men' ? 0 : -1} aria-selected={audience === 'men'} aria-controls="jewelry-panel" onClick={() => selectAudience('men')} onKeyDown={(event) => { if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return; event.preventDefault(); selectAudience('women'); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[0]?.focus(); }}>مردانه</button>
        </div>
        <div className="gallery-search" hidden={!searchVisible}><label className="shop-search-label mx-auto mt-4 mb-[.35rem] block max-w-[500px] text-[1.15rem]" htmlFor="shop-search">جست‌وجو در زیورآلات</label>
        <input id="shop-search" className="shop-search mx-auto mt-0 mb-8 block min-h-11 w-[min(500px,100%)] rounded-[.4rem] border border-gold bg-cream px-3 py-2" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="گردنبند، انگشتر…" /></div>
        <p className="sr-only" role="status" aria-live="polite">{query ? `${shown.length.toLocaleString('fa-IR')} دسته پیدا شد` : ''}</p>
        {gallery.status !== 'ready' ? (
          <ApiStateNotice status={gallery.status} error={gallery.error} onRetry={gallery.retry} loadingLabel="در حال بارگذاری مجموعه‌های گالری…" />
        ) : shown.length ? <div className="jewelry-grid" data-audience={audience} id="jewelry-panel" role="tabpanel">{shown.map((category) => <button className="jewelry-card" key={category.id} onClick={() => selectCategory(category.id)} aria-label={`مشاهدهٔ مجموعهٔ ${category.name}`}>
          <img src={assetUrl(category.image)} alt={category.alt} width={category.width} height={category.height} style={{ objectPosition: category.position }} loading="lazy" decoding="async" />
          <span>{category.name}</span>
        </button>)}</div> : <p className="empty-state px-4 py-16 text-center">دسته‌ای با این نام پیدا نشد.</p>}
        {instagramUrl && <p className="gallery-category-help">برای جزئیات و موجودی مجموعه‌ها، با <a href={instagramUrl} target="_blank" rel="noreferrer">گالری سینادیا</a> در ارتباط باشید.</p>}
        {current && <section className="collection py-12 [&>a]:mb-4 [&>a]:inline-block [&>a]:underline [&>div]:grid [&>div]:grid-cols-2
          [&>div]:items-center [&>div]:gap-8 [&>div]:border-t [&>div]:border-linen [&>div]:pt-8 [&_img]:max-h-[420px]
          [&_img]:w-full [&_img]:object-cover [&_h2]:font-body [&_h2]:text-[3rem] max-[700px]:[&>div]:grid-cols-1
          [&_h2]:m-0 [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" id="collection" aria-labelledby="collection-title">
          <Link to={`${routes.shop}?audience=${audience}#categories`}>← همهٔ دسته‌بندی‌ها</Link>
          <div><img src={assetUrl(current.image)} alt={current.alt} width={current.width} height={current.height} style={{ objectPosition: current.position }} />
            <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">مجموعهٔ {audience === 'men' ? 'مردانه' : 'زنانه'}</p><h2 id="collection-title">{current.title}</h2>
              <p>برای مشاهدهٔ مدل‌ها، اطلاع از موجودی و جزئیات این مجموعه، با گالری سینادیا در ارتباط باشید.</p>
              {instagramUrl && <a className="button shop-button inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border
                px-[1.1rem] py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                motion-reduce:transition-none border-transparent bg-navy text-shop-paper" href={instagramUrl} target="_blank" rel="noreferrer">دیدن مدل‌ها در اینستاگرام ←</a>}
            </div>
          </div>
        </section>}
      </section>
      <section className="gallery-edit mx-auto grid max-w-[1160px] grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)] items-center
        gap-[clamp(1.5rem,5vw,4rem)] border-t border-linen px-4 py-16 [&_h2]:m-0 [&_h2]:font-display
        [&_h2]:text-[clamp(2rem,4.5vw,3.5rem)] [&_h2]:font-normal [&_h2]:leading-[1.25] max-[900px]:py-12
        max-[700px]:grid-cols-1 max-[700px]:py-10" id="gallery-edit">
        <div className="gallery-edit-heading"><h2>منتخب گالری</h2><p>یک نگاه نزدیک‌تر،<br />یک انتخاب شخصی‌تر.</p><Link to={`${routes.shop}?audience=women#categories`}>همهٔ مجموعه‌ها ←</Link></div>
        <div className="gallery-edit-composition">
          <Link className="gallery-edit-feature" to={`${routes.shop}?audience=women&category=earrings#collection`}><img src={assetUrl('/assets/jewelry/firstpic-of-store.webp')} alt="آویز و انگشتر با نگین آبی روی پارچهٔ شامپاینی" width="568" height="435" loading="lazy" /><span>وقتی آبی، روایت می‌کند ←</span></Link>
          <div className="gallery-edit-pair"><p>گاهی تمام تفاوت،<br />در کوچک‌ترین جزئیات است.</p><Link to={`${routes.shop}?audience=women&category=rings#collection`}><img src={assetUrl('/assets/jewelry/rings.webp')} alt="انگشتر طلایی با نگین‌های روشن" width="268" height="241" loading="lazy" /><span>دیدن انگشترها ←</span></Link><Link to={`${routes.shop}?audience=women&category=earrings#collection`}><img src={assetUrl('/assets/jewelry/earrings.webp')} alt="گوشواره با آویز آبی" width="269" height="303" loading="lazy" /><span>کشف گوشواره‌ها ←</span></Link></div>
        </div>
      </section>
      <section className="shop-story grid grid-cols-2 items-center gap-8 bg-navy px-[max(1rem,calc((100%_-_1160px)/2))] py-20
        text-shop-paper [&_.eyebrow]:text-linen [&>img]:max-h-[440px] [&>img]:w-full [&>img]:object-cover
        [&_a]:text-inherit [&_a]:underline [&_a]:underline-offset-4 [&_details]:mt-5 [&_details]:max-w-[42rem]
        [&_details]:border-t [&_details]:border-sand [&_summary]:flex [&_summary]:min-h-12 [&_summary]:cursor-pointer
        [&_summary]:items-center [&_details_p]:mt-0 [&_details_p]:max-w-[40ch] [&_details_p]:leading-[1.8]
        max-[900px]:px-4 max-[700px]:grid-cols-1 [&_h2]:m-0 [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)]
        [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" id="blue-story">
        <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">روایتی از رنگ، نور و جزئیات</p><h2>آبیِ<br />ماندگار</h2><p>{galleryStory}</p>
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
          {site.status === 'error' ? (
            <p role="alert">اطلاعات تماس گالری از سرور دریافت نشد. <button className="underline cursor-pointer border-0 bg-transparent p-0 text-inherit" type="button" onClick={site.retry}>تلاش مجدد</button></p>
          ) : (
            <>
              {(phoneHref || instagramUrl) && <div className="gallery-contact-actions flex flex-wrap items-center gap-4 [&>a:not(.button)]:text-inherit
                [&>a:not(.button)]:underline [&>a:not(.button)]:underline-offset-4">{phoneHref && <a className="button shop-button inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border
                px-[1.1rem] py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                motion-reduce:transition-none border-transparent bg-navy text-shop-paper" href={phoneHref}>تماس با خانه</a>}{instagramUrl && <a href={instagramUrl} target="_blank" rel="noreferrer">گفت‌وگو با گالری</a>}</div>}
              {galleryAddress && <address>{galleryAddress}</address>}
            </>
          )}
        </div>
      </section>
      <section className="shop-brand-bridge" aria-label="ارتباط گالری با خانه سینادیا">
        <p><strong>گالری زیورآلات، بخشی اصیل از هویت هنری خانه سینادیاست.</strong> در کنار نوشیدنی و فضای آرام کافه، می‌توانید مجموعه‌های گالری را از نزدیک ببینید.</p>
        <div className="flex flex-wrap gap-3">
          <Link className="sinadia-btn sinadia-btn-cobalt" to={routes.menu}>
            <PublicIcon name="coffee" size={18} />
            <span>منوی کافه</span>
          </Link>
          <Link className="sinadia-btn sinadia-btn-outline-cobalt" to={routes.home}>
            <span>صفحه اصلی خانه</span>
          </Link>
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
      <div><h2>نشانی خانهٔ سینادیا</h2>
        {site.status === 'error' ? (
          <p role="alert">اطلاعات تماس از سرور دریافت نشد. <button className="underline cursor-pointer border-0 bg-transparent p-0 text-inherit" type="button" onClick={site.retry}>تلاش مجدد</button></p>
        ) : (
          <>{galleryAddress && <address>{galleryAddress}</address>}{phoneHref && phoneLabel && <a href={phoneHref}>{phoneLabel}</a>}</>
        )}
      </div>
    </footer>
  </div>;
}
