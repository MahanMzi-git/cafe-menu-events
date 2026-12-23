import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SiteHeader, Footer } from '../components/SiteChrome';
import { ApiStateNotice } from '../components/ApiStateNotice';
import type { CafeEvent, FeaturedTabGroup } from '../types/domain';
import { MenuCard } from '../components/MenuCard';
import { Reservation } from '../components/Reservation';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';
import { useCatalog } from '../lib/catalog';

type FeaturedTab = FeaturedTabGroup;

export function HomePage({ eventList }: { eventList?: CafeEvent[] }) {
  const location = useLocation();
  const { menu, events, gallery, site } = useCatalog();
  const activeEvents = eventList ?? events.data?.events ?? [];
  const eventsLoadingOrError = !eventList && events.status !== 'ready';
  const jewelryPreview = useMemo(() => (gallery.data?.audiences.women ?? []).slice(0, 3), [gallery.data]);
  const siteAddress = site.data?.settings?.address ?? 'مشهد، احمدآباد، پاستور ۹، پلاک ۴';
  const sitePhone = site.data?.settings?.phone ?? '۰۹۱۵۸۵۸۵۴۴۳';
  const sitePhoneHref = site.data?.settings?.phoneHref ?? 'tel:+989158585443';
  const [intro, setIntro] = useState(true);
  const [tab, setTab] = useState<FeaturedTab>('coffee');
  const [videoBlocked, setVideoBlocked] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoStatus, setVideoStatus] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const heroFrameRef = useRef<HTMLDivElement>(null);
  const englishMessageRef = useRef<HTMLParagraphElement>(null);
  const persianMessageRef = useRef<HTMLDivElement>(null);
  const heroDetailsRef = useRef<HTMLDivElement>(null);
  const introCloseRef = useRef<HTMLButtonElement>(null);
  const introRef = useRef<HTMLDivElement>(null);
  const featured = useMemo(() => {
    if (!menu.data) return [];
    const byId = new Map(menu.data.items.map((item) => [item.id, item]));
    return (menu.data.favorites[tab] ?? [])
      .map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => item !== undefined);
  }, [menu.data, tab]);
  const homeMessage = site.data?.editorialBlocks['home-message']?.text ?? '';
  const homeStory = site.data?.editorialBlocks['home-story']?.text ?? '';
  const featuredTabs: FeaturedTab[] = ['coffee', 'cold', 'tea'];

  function moveFeaturedTab(current: FeaturedTab, direction: 1 | -1) {
    const index = featuredTabs.indexOf(current);
    const next = featuredTabs[(index + direction + featuredTabs.length) % featuredTabs.length];
    setTab(next);
    document.getElementById(`featured-tab-${next}`)?.focus();
  }

  useEffect(() => {
    if (location.hash || new URLSearchParams(location.search).has('event')) setIntro(false);
  }, [location.hash, location.search]);

  useEffect(() => {
    if (!intro) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    introCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissIntro();
      if (event.key === 'Tab') {
        const controls = introRef.current?.querySelectorAll<HTMLElement>('button, a[href]');
        if (!controls?.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [intro]);

  useEffect(() => {
    const video = videoRef.current;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let disposed = false;
    const isVideoVisible = () => {
      if (!video) return false;
      const rect = video.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight;
    };
    const playIfAllowed = () => {
      if (!video || disposed || videoFailed || media.matches || document.hidden || !isVideoVisible()) return;
      video.play().then(() => {
        if (disposed || media.matches || document.hidden || !isVideoVisible()) video.pause();
        else { setVideoBlocked(false); setVideoStatus(''); }
      }).catch((error: unknown) => {
        if (!disposed && !(error instanceof Error && error.name === 'AbortError')) {
          setVideoBlocked(true);
          setVideoStatus('پخش خودکار انجام نشد؛ از دکمهٔ «پخش ویدیو» استفاده کنید.');
        }
      });
    };
    const updateMotion = () => {
      if (media.matches) {
        video?.pause();
        setVideoBlocked(true);
          setVideoStatus('حرکت ویدیو متوقف است؛ در صورت تمایل «پخش ویدیو» را انتخاب کنید.');
      } else {
        playIfAllowed();
      }
    };
    media.addEventListener('change', updateMotion);
    if (media.matches) { video?.pause(); setVideoBlocked(true); setVideoStatus('حرکت ویدیو متوقف است؛ در صورت تمایل «پخش ویدیو» را انتخاب کنید.'); }
    else playIfAllowed();
    const observer = video ? new IntersectionObserver(([entry]) => {
      if (document.hidden || !entry.isIntersecting) video.pause();
      else playIfAllowed();
    }, { threshold: 0.05 }) : null;
    if (video) observer?.observe(video);
    const onVisibility = () => {
      if (document.hidden) video?.pause();
      else playIfAllowed();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      video?.pause();
      observer?.disconnect();
      media.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [videoFailed]);

  useEffect(() => {
    const hero = heroRef.current;
    const frame = heroFrameRef.current;
    const englishMessage = englishMessageRef.current;
    const persianMessage = persianMessageRef.current;
    const details = heroDetailsRef.current;
    const stage = hero?.querySelector<HTMLElement>('.hero-stage');
    const title = persianMessage?.querySelector('h1');
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!hero || !frame || !englishMessage || !persianMessage || !details || !stage || !title) return;

    let animationFrame = 0;
    let heroTop = 0;
    let runway = 1;
    let initialWidth = 1;
    let initialHeight = 1;
    let sceneWidth = 1;
    let coverScale = 1;
    let titleSize = 1;

    const update = () => {
      animationFrame = 0;
      if (media.matches) {
        frame.style.transform = 'none';
        frame.style.borderRadius = '0';
        englishMessage.style.opacity = '0';
        englishMessage.style.transform = 'none';
        persianMessage.style.opacity = '1';
        persianMessage.style.transform = 'none';
        details.style.opacity = '1';
        details.inert = false;
        return;
      }

      const scrollProgress = Math.min(1, Math.max(0, (window.scrollY - heroTop) / runway));
      const expansionProgress = Math.min(1, scrollProgress / 0.72);
      const eased = expansionProgress * (2 - expansionProgress);
      const scale = 1 + (coverScale - 1) * eased;
      const englishOpacity = Math.max(0, 1 - scrollProgress / 0.28);
      const textWidth = Math.max(1, Math.min(sceneWidth - 40, initialWidth * scale - 32));

      frame.style.transform = `scale(${scale})`;
      frame.style.borderRadius = `${2 * (1 - eased)}px`;
      englishMessage.style.opacity = String(englishOpacity);
      englishMessage.style.maxWidth = `${textWidth}px`;
      persianMessage.style.opacity = '1';
      persianMessage.style.transform = 'none';
      details.style.opacity = '1';
      details.inert = false;
    };

    const scheduleUpdate = () => {
      if (!animationFrame) animationFrame = window.requestAnimationFrame(update);
    };
    const measure = () => {
      // Resize-only reads preserve fractional dimensions and keep scroll frames write-only.
      const size = window.getComputedStyle(frame);
      initialWidth = Math.max(1, parseFloat(size.width));
      initialHeight = Math.max(1, parseFloat(size.height));
      sceneWidth = stage.clientWidth;
      const sceneHeight = stage.clientHeight;
      heroTop = hero.getBoundingClientRect().top + window.scrollY;
      runway = Math.max(hero.offsetHeight - sceneHeight, 1);
      coverScale = Math.max((sceneWidth + 2) / initialWidth, (sceneHeight + 2) / initialHeight);
      titleSize = Math.max(1, Math.min(72, (sceneWidth - 40) / 7.5, sceneHeight / 4));
      scheduleUpdate();
    };

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', measure);
    media.addEventListener('change', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(frame);
    measure();
    return () => {
      window.cancelAnimationFrame(animationFrame);
      observer.disconnect();
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', measure);
      media.removeEventListener('change', measure);
    };
  }, []);

  function dismissIntro() {
    setIntro(false);
    requestAnimationFrame(() => heroRef.current?.querySelector<HTMLAnchorElement>('.brand')?.focus({ preventScroll: true }));
  }

  function playHeroVideo() {
    const video = videoRef.current;
    if (videoFailed || !video) return;
    video.play().then(() => { setVideoBlocked(false); setVideoStatus(''); }).catch(() => {
      setVideoBlocked(true);
      setVideoStatus('پخش ویدیو در دسترس نیست؛ می‌توانید بدون ویدیو وارد خانه شوید.');
    });
  }

  function handleVideoError() {
    setVideoFailed(true);
    setVideoBlocked(true);
    setVideoStatus('ویدیو بارگذاری نشد؛ می‌توانید بدون انتظار وارد خانه شوید.');
  }

  function handleVideoPlay() {
    setVideoBlocked(false);
    if (!videoFailed) setVideoStatus('');
  }

  return (
    <div className={`cafe-page home-page group/home relative${intro ? ' has-intro' : ''}`}>
      {intro && <div ref={introRef} className="intro fixed inset-0 z-[80] grid place-items-center overflow-hidden bg-transparent text-cream
        [&_.eyebrow]:text-sand [&_.intro-title]:m-0 [&_.intro-title]:font-display [&_.intro-title]:text-[clamp(3rem,9vw,7rem)] [&_.intro-title]:font-normal
        [&_.intro-title]:leading-[1.08] [&_.intro-title]:text-balance [&_.intro-title_span]:text-[.65em] [&_.intro-title_span]:text-sand" role="dialog" aria-modal="true" aria-label="معرفی خانه سینادیا">
        <div className="intro-scrim absolute inset-0 bg-tea/72" />
        <div className="intro-content relative z-[1] max-w-xl p-8 text-center [&>p:not(.eyebrow):not(.intro-title)]:text-[1.35rem]">
          <p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">خانه سینادیا</p>
          <p className="intro-title" role="heading" aria-level={2}>سینا و نادیا<br /><span>یک زوج هنری</span></p>
          <p>قهوه، گفت‌وگو و کمی ماندن.</p>
          <div className="intro-actions mt-6 flex flex-wrap justify-center gap-[.65rem]">
            <button className="button primary inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
              py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
              motion-reduce:transition-none border-transparent bg-red text-cream hover:bg-[#7c2d22]
              focus-visible:bg-[#7c2d22]" onClick={dismissIntro}>ورود به خانه</button>
            <Link className="button ghost inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
              py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
              motion-reduce:transition-none border-cream/65 bg-tea/50 text-cream" to={routes.menu}>دیدن منو</Link>
            <Link className="button ghost inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
              py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
              motion-reduce:transition-none border-cream/65 bg-tea/50 text-cream" to={routes.shop}>فروشگاه</Link>
          </div>
          <button ref={introCloseRef} className="intro-close mt-4 cursor-pointer border-0 bg-transparent text-cream underline" type="button" onClick={dismissIntro}>بستن معرفی</button>
           {videoStatus && <p className="video-status intro-video-status max-w-[34rem] rounded-[.4rem] border border-cream/50 bg-tea/72 px-[.7rem]
             py-[.45rem] leading-[1.45] text-cream relative z-[3] mt-3 mb-0" role="status" aria-live="polite">{videoStatus}</p>}
        </div>
      </div>}
      <div aria-hidden={intro} inert={intro}>
      <SiteHeader active="home" eventList={eventList} />
      <main id="main">
        <section ref={heroRef} className="hero cinematic-hero relative isolate block min-h-[168svh] overflow-clip bg-tea text-cream
          max-[720px]:min-h-[130svh] motion-reduce:min-h-0! motion-reduce:p-0" id="hero">
          <div className="hero-stage sticky top-0 h-svh w-full overflow-hidden motion-reduce:relative motion-reduce:min-h-[560px]">
            <div className="hero-visual absolute inset-0 z-0 grid place-items-center motion-reduce:overflow-hidden">
              <div ref={heroFrameRef} className="hero-frame relative h-[min(44.1svh,428px)] w-[min(47.88vw,617px)] origin-center overflow-hidden rounded-[2px]
                shadow-[0_24px_70px_#2a191233] will-change-transform max-[720px]:h-[41.58svh]
                max-[720px]:w-[calc((100%_-_28px)*.63)] motion-reduce:h-full! motion-reduce:w-full!
                motion-reduce:transform-none! motion-reduce:filter-none!">
                <div className={`hero-media absolute inset-0 z-0 bg-tea after:pointer-events-none after:absolute after:inset-0 after:z-[2]
                  after:bg-[linear-gradient(180deg,#130e0ba3,#130e0b8f_48%,#130e0bad)] after:content-[''] [&_video]:absolute
                  [&_video]:inset-0 [&_video]:z-[1] [&_video]:block [&_video]:size-full [&_video]:object-cover
                  [&_video]:object-center max-[720px]:[&_video]:object-[58%_50%] [&.is-failed_video]:hidden
                  group-[.has-intro]/home:fixed group-[.has-intro]/home:z-[70] group-[.has-intro]/home:h-svh
                  group-[.has-intro]/home:w-screen
                  ${videoFailed ? ' is-failed' : ''}`}><div className="hero-video-fallback absolute inset-0 z-0 bg-[linear-gradient(145deg,#4b2c1d,#20130f_72%)]" aria-hidden="true" /><video ref={videoRef} preload="metadata" poster={assetUrl('/assets/cafe/media/cinadia-poster.webp')} muted playsInline loop aria-label="ویدیوی معرفی خانه سینادیا" onError={handleVideoError} onPlay={handleVideoPlay}>
                  <source src={assetUrl('/assets/cafe/media/cinadia-hero.mp4')} type="video/mp4" />
                </video></div>
              </div>
            </div>
            <div className="hero-copy pointer-events-none absolute inset-0 z-[2] m-0 grid max-w-none place-items-center px-5 py-0
              text-center text-cream [&>*]:[grid-area:1/1] [&_h1]:m-0 [&_h1]:max-w-[820px] [&_h1]:font-display
              [&_h1]:font-normal [&_h1]:leading-[1.5] [&_h1]:text-balance [&_h1]:[text-shadow:0_3px_26px_#190e096b]
              motion-reduce:transform-none motion-reduce:opacity-100">
              <p ref={englishMessageRef} className="hero-opening relative isolate m-0 max-w-[min(43vw,560px)] font-verse text-[clamp(1.3rem,2.6vw,2.08rem)] font-normal leading-[2.4] tracking-normal text-balance text-cream
                before:pointer-events-none before:absolute before:-inset-x-8 before:-inset-y-6 before:z-[-1] before:bg-[radial-gradient(ellipse_at_center,#130e0bbf_0%,#130e0b80_45%,#130e0b00_75%)] before:content-[''] [text-shadow:0_2px_6px_#130e0bb3]
                transition-none max-[720px]:max-w-[calc((100vw_-_28px)*.57)] max-[720px]:text-[clamp(.75rem,3.1vw,1.3rem)] motion-reduce:hidden" lang="fa" dir="rtl">
                <span className="block whitespace-nowrap">عشق بود کان هنر، عشق بود معدن زر</span>
                <span className="block whitespace-nowrap">دوست شود جلوه از آن پوست شود پر زر</span>
              </p>
            </div>
              <div ref={heroDetailsRef} className="hero-details absolute inset-x-5 bottom-[max(32px,calc(env(safe-area-inset-bottom)_+_24px))] z-[3] grid
                justify-items-center gap-3 text-center text-cream opacity-100 [&>p]:m-0 [&>p]:max-w-[560px] [&>p]:text-[1.2rem]
                max-[720px]:[&>p]:text-[1.05rem]">
                <div ref={persianMessageRef} className="hero-message">
                  <h1 id="hero-title">خانه سینادیا؛ سینا و نادیا</h1>
                </div>
                <p className="hero-tagline">کافه، فرهنگ، رویدادها و گالری زیورآلات در مشهد</p>
                <div className="hero-actions m-0 flex flex-wrap justify-center gap-[.65rem] [&_.outline]:text-cream">
                  <Link className="button primary inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
                    py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                    motion-reduce:transition-none border-transparent bg-red text-cream hover:bg-[#7c2d22]
                    focus-visible:bg-[#7c2d22]" to={routes.menu}>منوی خانه</Link>
                  <Link className="button outline inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
                    py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                    motion-reduce:transition-none border-current bg-transparent" to={routes.shop}>گالری زیورآلات</Link>
                  <Link className="button outline inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
                    py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                    motion-reduce:transition-none border-current bg-transparent" to={routes.events}>رویدادها</Link>
                </div>
              </div>
            {videoBlocked && !videoFailed && <button className="video-play button outline absolute right-4 bottom-4 z-[2] text-cream inline-flex min-h-11 cursor-pointer
              items-center justify-center rounded-full border px-[1.1rem] py-[.55rem] no-underline
              transition-[background-color,color,border-color] duration-200 ease-[ease] motion-reduce:transition-none
              border-current bg-transparent" type="button" onClick={playHeroVideo}>پخش ویدئو</button>}
            {videoStatus && <p className="video-status hero-video-status max-w-[34rem] rounded-[.4rem] border border-cream/50 bg-tea/72 px-[.7rem]
              py-[.45rem] leading-[1.45] text-cream absolute start-4 bottom-4 z-[3] m-0" role="status" aria-live="polite">{videoStatus}</p>}
          </div>
        </section>
        <section className="section home-intro mx-auto max-w-[960px] px-4 text-center" aria-labelledby="home-intro-title">
          <p className="eyebrow">خانه سینادیا · مشهد</p>
          <h2 id="home-intro-title">پیوند کافه، فرهنگ و هنر در یک خانه</h2>
          <p className="home-intro-copy">خانه سینادیا فضایی آرام و صمیمی است که فرهنگ کافه‌نشینی، حال‌وهوای کتاب و گفت‌وگو، برنامه‌های هنری و گالری زیورآلات سینادیا را در کنار هم جمع کرده است.</p>
          <p className="home-intro-visit">
            <span>{siteAddress}</span>
            <span aria-hidden="true">·</span>
            <a href={sitePhoneHref}><bdi>{sitePhone}</bdi></a>
          </p>
        </section>
        <section className="section menu-preview mx-auto max-w-[1160px] px-4 py-20 max-[700px]:py-14" id="menu">
          <div className="section-heading mb-6 flex items-end justify-between gap-4 max-[700px]:block [&_a]:text-red [&_a]:underline
            [&_a]:underline-offset-4 max-[700px]:[&_a]:mt-[.65rem] max-[700px]:[&_a]:inline-block [&_h2]:m-0
            [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2]
            [&_h2]:text-balance"><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">چیزی برای هر حال</p><h2>منوی محبوب خانه</h2><Link to={routes.menu}>دیدن همهٔ منو ←</Link></div>
          <div className="tabs mb-5 flex flex-wrap gap-[.45rem] [&_button]:min-h-11 [&_button]:cursor-pointer [&_button]:rounded-full
            [&_button]:border [&_button]:border-tan [&_button]:bg-transparent [&_button]:px-[.9rem] [&_button]:py-[.45rem]
            [&_button]:text-inherit [&_button[aria-selected=true]]:bg-tea [&_button[aria-selected=true]]:text-cream" role="tablist" aria-label="دسته‌بندی منوی محبوب">
            {([['coffee', 'قهوه'], ['cold', 'خنک و شیرین'], ['tea', 'چای و دمنوش']] as const).map(([id, label]) =>
              <button key={id} id={`featured-tab-${id}`} role="tab" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} aria-controls="featured-panel" onClick={() => setTab(id)} onKeyDown={(event) => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); if (event.key === 'Home' || event.key === 'End') { const next = event.key === 'Home' ? 'coffee' : 'tea'; setTab(next); document.getElementById(`featured-tab-${next}`)?.focus(); } else moveFeaturedTab(id, event.key === 'ArrowLeft' ? 1 : -1); }}>{label}</button>
            )}
          </div>
          {menu.status !== 'ready' ? (
            <ApiStateNotice status={menu.status} error={menu.error} onRetry={menu.retry} loadingLabel="در حال بارگذاری منوی محبوب…" />
          ) : (
            <div className="menu-list printed-featured-grid" id="featured-panel" role="tabpanel" aria-labelledby={`featured-tab-${tab}`}>
              {featured.map((item) => <MenuCard item={item} showDescription={false} key={item.id} />)}
            </div>
          )}
          <div className="popular-footer"><Link to={routes.menu}>دیدن منوی کامل ←</Link></div>
        </section>
        {jewelryPreview.length > 0 && (
          <section className="section home-jewelry-preview mx-auto max-w-[1160px] px-4" id="jewelry" aria-labelledby="home-jewelry-title">
            <div className="home-jewelry-header">
              <p className="eyebrow">گالری زیورآلات سینادیا</p>
              <h2 id="home-jewelry-title">زیورآلات؛ بخشی اصیل از هویت هنری خانه</h2>
              <p>در کنار فنجان قهوه و فضای فرهنگی کافه، مجموعه‌های منتخب گالری زیورآلات سینادیا را از نزدیک ببینید.</p>
            </div>
            <div className="home-jewelry-grid">
              {jewelryPreview.map((category) => (
                <Link
                  className="home-jewelry-item"
                  key={category.id}
                  to={`${routes.shop}?audience=women&category=${encodeURIComponent(category.id)}#collection`}
                >
                  <img
                    src={assetUrl(category.image)}
                    alt={category.alt}
                    width={category.width}
                    height={category.height}
                    style={{ objectPosition: category.position }}
                    loading="lazy"
                    decoding="async"
                  />
                  <span>{category.name}</span>
                </Link>
              ))}
            </div>
            <div className="home-jewelry-footer">
              <Link to={routes.shop}>مشاهدهٔ گالری زیورآلات ←</Link>
            </div>
          </section>
        )}
        <section className="section events-preview mx-auto max-w-none bg-events-blue px-4 py-20 text-cream max-[700px]:py-14
          [&>.section-heading]:mx-auto [&>.section-heading]:max-w-[1160px] [&>.event-grid]:mx-auto
          [&>.event-grid]:max-w-[1160px] [&_.eyebrow]:text-sand [&_.section-heading_a]:text-cream" id="events">
          <div className="section-heading mb-6 flex items-end justify-between gap-4 max-[700px]:block [&_a]:text-red [&_a]:underline
            [&_a]:underline-offset-4 max-[700px]:[&_a]:mt-[.65rem] max-[700px]:[&_a]:inline-block [&_h2]:m-0
            [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2]
            [&_h2]:text-balance"><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">قرارهای خانه</p><h2>رویدادهای این هفته</h2><Link to={routes.events}>همهٔ رویدادها ←</Link></div>
          {eventsLoadingOrError ? (
            <ApiStateNotice status={events.status} error={events.error} onRetry={events.retry} loadingLabel="در حال بارگذاری رویدادها…" tone="dark" />
          ) : activeEvents.length ? <div className="event-grid grid grid-cols-4 gap-4 max-[900px]:grid-cols-2 max-[700px]:grid-cols-1">{activeEvents.map((event) => <article className="event-card flex min-w-0 flex-col overflow-hidden rounded-[.4rem] bg-cream text-tea [&_img]:aspect-[1.1]
            [&_img]:w-full [&_img]:object-cover [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:gap-2 [&>div]:p-4
            [&_h3]:m-0 [&_h3]:text-[1.65rem] [&_h2]:m-0 [&_h2]:text-[1.65rem] [&_p]:m-0" key={event.id}>
            <div className="event-day" aria-hidden="true"><strong>{event.dateLabel.split(' ')[0]}</strong><span>{event.dateLabel.split(' ')[1]}</span></div>
            <img src={assetUrl(event.image)} alt={event.alt} loading="lazy" width="320" height="240" />
            <div><p className="event-date text-[.95rem] text-events-blue">{event.time ? `${event.dateLabel} · ${event.time}` : event.dateLabel}</p><h3>{event.title}</h3><p>{event.description}</p>
              <Link className="text-link mt-auto underline underline-offset-[3px]" to={`${routes.home}?event=${encodeURIComponent(event.id)}#reserve`}>رزرو این برنامه ←</Link>
            </div>
          </article>)}</div> : <div className="home-events-empty">
            <p className="events-empty" role="status">خانه سینادیا میزبان برنامه‌های فرهنگی، هنری و دورهمی‌های منتخب است. در حال حاضر رویداد زمان‌بندی‌شده‌ای ثبت نشده؛ برای اطلاع از برنامه‌ها یا هماهنگی رویداد می‌توانید با خانه تماس بگیرید.</p>
            <div className="home-events-empty-actions">
              <a href={sitePhoneHref}>تماس با خانه: <bdi>{sitePhone}</bdi></a>
              <Link to={routes.events}>صفحهٔ رویدادها ←</Link>
            </div>
          </div>}
        </section>
        <section className="section story mx-auto max-w-[1160px] px-4 py-20 max-[700px]:py-14 grid
          grid-cols-[minmax(0,1fr)_minmax(0,.85fr)] items-center gap-[clamp(2rem,7vw,6rem)] [&_blockquote]:mt-6
          [&_blockquote]:mb-0 [&_blockquote]:border-y [&_blockquote]:border-red [&_blockquote]:px-[1.2rem]
          [&_blockquote]:py-4 [&_blockquote]:text-[1.4rem] max-[700px]:grid-cols-1 max-[700px]:gap-6 [&_h2]:m-0
          [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2]
          [&_h2]:text-balance" id="story">
          <div className="story-media [&_video]:block [&_video]:aspect-[5/7] [&_video]:w-full [&_video]:rounded-xl [&_video]:object-cover"><video muted loop playsInline controls preload="none" aria-label="ویدیوی فضای خانه سینادیا" poster={assetUrl('/assets/cafe/media/cinadia-story-poster.webp')}>
            <source src={assetUrl('/assets/cafe/media/landingpage-video.mp4')} type="video/mp4" />
          </video><img className="story-frame" src={assetUrl('/assets/cafe/images/story-gold-frame.webp')} alt="" width="420" height="620" /></div>
          <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">داستان ما</p><h2>{homeMessage}</h2><p>{homeStory}</p><blockquote>«برای کمی ماندن، همیشه جا هست.»</blockquote></div>
        </section>
        <Reservation eventList={eventList} />
      </main>
      <Footer />
      </div>
    </div>
  );
}
