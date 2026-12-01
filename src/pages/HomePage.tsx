import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SiteHeader, Footer } from '../components/SiteChrome';
import { events, resolveEvent } from '../content/events';
import { getFeaturedMenu, menuCategories } from '../content/menu';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';

type FeaturedTab = 'coffee' | 'cold' | 'tea';

export function HomePage() {
  const location = useLocation();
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
  const featured = getFeaturedMenu(tab);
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
      const titleOpacity = Math.max(0, Math.min(1, (scrollProgress - 0.28) / 0.4));
      const detailOpacity = Math.max(0, Math.min(1, (scrollProgress - 0.38) / 0.34));
      const textWidth = Math.max(1, Math.min(sceneWidth - 40, initialWidth * scale - 32));
      const titleScale = Math.min(72, textWidth / 7.5, initialHeight * scale / 4) / titleSize;

      frame.style.transform = `scale(${scale})`;
      frame.style.borderRadius = `${2 * (1 - eased)}px`;
      englishMessage.style.opacity = String(englishOpacity);
      englishMessage.style.maxWidth = `${textWidth}px`;
      persianMessage.style.opacity = String(titleOpacity);
      persianMessage.style.transform = `scale(${titleScale})`;
      details.style.opacity = String(detailOpacity);
      details.inert = detailOpacity < 0.25;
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
      title.style.fontSize = `${titleSize}px`;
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
        [&_.eyebrow]:text-sand [&_h1]:m-0 [&_h1]:font-display [&_h1]:text-[clamp(3rem,9vw,7rem)] [&_h1]:font-normal
        [&_h1]:leading-[1.08] [&_h1]:text-balance [&_h1_span]:text-[.65em] [&_h1_span]:text-sand" role="dialog" aria-modal="true" aria-label="معرفی خانه سینادیا">
        <div className="intro-scrim absolute inset-0 bg-tea/72" />
        <div className="intro-content relative z-[1] max-w-xl p-8 text-center [&>p:not(.eyebrow)]:text-[1.35rem]">
          <p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">خانه سینادیا</p>
          <h1>سینا و نادیا<br /><span>یک زوج هنری</span></h1>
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
      <main id="main">
        <section ref={heroRef} className="hero cinematic-hero relative isolate block min-h-[168svh] overflow-clip bg-tea text-cream
          max-[720px]:min-h-[130svh] motion-reduce:min-h-0! motion-reduce:p-0" id="hero">
          <div className="hero-stage sticky top-0 h-svh w-full overflow-hidden motion-reduce:relative motion-reduce:min-h-[560px]">
            <SiteHeader active="home" />
            <div className="hero-visual absolute inset-0 z-0 grid place-items-center motion-reduce:overflow-hidden">
              <div ref={heroFrameRef} className="hero-frame relative h-[min(44.1svh,428px)] w-[min(47.88vw,617px)] origin-center overflow-hidden rounded-[2px]
                shadow-[0_24px_70px_#2a191233] will-change-transform max-[720px]:h-[41.58svh]
                max-[720px]:w-[calc((100%_-_28px)*.63)] motion-reduce:h-full! motion-reduce:w-full!
                motion-reduce:transform-none! motion-reduce:filter-none!">
                <div className={`hero-media absolute inset-0 z-0 bg-tea after:pointer-events-none after:absolute after:inset-0
                  after:bg-[linear-gradient(180deg,#130e0ba3,#130e0b8f_48%,#130e0bad)] after:content-[''] [&_video]:absolute
                  [&_video]:inset-0 [&_video]:z-[1] [&_video]:block [&_video]:size-full [&_video]:object-cover
                  [&_video]:object-center max-[720px]:[&_video]:object-[58%_50%] [&.is-failed_video]:hidden
                  group-[.has-intro]/home:fixed group-[.has-intro]/home:z-[70] group-[.has-intro]/home:h-svh
                  group-[.has-intro]/home:w-screen
                  ${videoFailed ? ' is-failed' : ''}`}><div className="hero-video-fallback absolute inset-0 z-0 bg-[linear-gradient(145deg,#4b2c1d,#20130f_72%)]" aria-hidden="true" /><video ref={videoRef} poster={assetUrl('/assets/cafe/media/cinadia-poster.webp')} muted playsInline loop aria-label="ویدیوی معرفی خانه سینادیا" onError={handleVideoError} onPlay={handleVideoPlay}>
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
              <div ref={persianMessageRef} className="hero-message origin-center opacity-0 motion-reduce:transform-none! motion-reduce:opacity-100!">
                <h1 id="hero-title">سینا و نادیا<br />یک زوج هنری</h1>
              </div>
            </div>
              <div ref={heroDetailsRef} className="hero-details absolute inset-x-5 bottom-[max(48px,calc(env(safe-area-inset-bottom)_+_32px))] z-[3] grid
                justify-items-center gap-4 text-center text-cream opacity-0 [&>p]:m-0 [&>p]:max-w-[560px] [&>p]:text-[1.25rem]
                max-[720px]:[&>p]:text-[1.1rem] motion-reduce:opacity-100">
                <p>خانه‌ای برای نوشیدن، خواندن و شنیدن.</p>
                <div className="hero-actions m-0 flex flex-wrap justify-center gap-[.65rem] [&_.outline]:text-cream">
                  <Link className="button primary inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
                    py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                    motion-reduce:transition-none border-transparent bg-red text-cream hover:bg-[#7c2d22]
                    focus-visible:bg-[#7c2d22]" to={routes.menu}>منوی خانه</Link>
                  <Link className="button outline inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
                    py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                    motion-reduce:transition-none border-current bg-transparent" to={routes.events}>رویدادهای این هفته</Link>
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
          <div className="menu-list grid gap-2" id="featured-panel" role="tabpanel" aria-labelledby={`featured-tab-${tab}`}>
            {featured.map((item) => <article className="menu-row grid min-h-[142px] grid-cols-[84px_1fr_auto] items-center gap-4 border border-sand bg-cream p-2
              [&_img]:size-[84px] [&_img]:object-cover [&_h3]:m-0 [&_h3]:text-[1.55rem] [&_p]:my-[.1rem]
              [&_p]:text-pistachio [&_strong]:text-[1.35rem] [&_strong]:tabular-nums [&_strong_small]:text-[.75rem]
              [&_strong_small]:font-normal max-[900px]:min-h-[106px] max-[700px]:min-h-[86px]
              max-[700px]:grid-cols-[68px_1fr_auto] max-[700px]:gap-[.65rem] max-[700px]:[&_img]:size-[68px]
              max-[700px]:[&_h3]:text-[1.3rem] max-[700px]:[&_p]:text-[.9rem] max-[700px]:[&_strong]:text-[1.05rem]" key={item.id}>
              <img src={assetUrl(item.image)} alt="" loading="lazy" width="160" height="160" />
              <div><h3>{item.name}</h3><p>{item.description || menuCategories[item.category]}</p></div>
              <strong><bdi dir="ltr">{item.price}</bdi><small> تومان</small></strong>
            </article>)}
          </div>
        </section>
        <section className="section events-preview mx-auto max-w-none bg-events-blue px-4 py-20 text-cream max-[700px]:py-14
          [&>.section-heading]:mx-auto [&>.section-heading]:max-w-[1160px] [&>.event-grid]:mx-auto
          [&>.event-grid]:max-w-[1160px] [&_.eyebrow]:text-sand [&_.section-heading_a]:text-cream" id="events">
          <div className="section-heading mb-6 flex items-end justify-between gap-4 max-[700px]:block [&_a]:text-red [&_a]:underline
            [&_a]:underline-offset-4 max-[700px]:[&_a]:mt-[.65rem] max-[700px]:[&_a]:inline-block [&_h2]:m-0
            [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2]
            [&_h2]:text-balance"><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">قرارهای خانه</p><h2>رویدادهای این هفته</h2><Link to={routes.events}>همهٔ رویدادها ←</Link></div>
          <div className="event-grid grid grid-cols-4 gap-4 max-[900px]:grid-cols-2 max-[700px]:grid-cols-1">{events.map((event) => <article className="event-card flex min-w-0 flex-col overflow-hidden rounded-[.4rem] bg-cream text-tea [&_img]:aspect-[1.1]
            [&_img]:w-full [&_img]:object-cover [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:gap-2 [&>div]:p-4
            [&_h3]:m-0 [&_h3]:text-[1.65rem] [&_h2]:m-0 [&_h2]:text-[1.65rem] [&_p]:m-0" key={event.id}>
            <img src={assetUrl(event.image)} alt={event.alt} loading="lazy" width="320" height="240" />
            <div><p className="event-date text-[.95rem] text-events-blue">{event.dateLabel} · {event.time}</p><h3>{event.title}</h3><p>{event.description}</p>
              <Link className="text-link mt-auto underline underline-offset-[3px]" to={`${routes.home}?event=${encodeURIComponent(event.id)}#reserve`}>رزرو این برنامه ←</Link>
            </div>
          </article>)}</div>
        </section>
        <section className="section story mx-auto max-w-[1160px] px-4 py-20 max-[700px]:py-14 grid
          grid-cols-[minmax(0,1fr)_minmax(0,.85fr)] items-center gap-[clamp(2rem,7vw,6rem)] [&_blockquote]:mt-6
          [&_blockquote]:mb-0 [&_blockquote]:border-y [&_blockquote]:border-red [&_blockquote]:px-[1.2rem]
          [&_blockquote]:py-4 [&_blockquote]:text-[1.4rem] max-[700px]:grid-cols-1 max-[700px]:gap-6 [&_h2]:m-0
          [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2]
          [&_h2]:text-balance" id="story">
          <div className="story-media [&_video]:block [&_video]:aspect-[5/7] [&_video]:w-full [&_video]:rounded-xl [&_video]:object-cover"><video muted loop playsInline controls poster={assetUrl('/assets/cafe/media/cinadia-story-poster.webp')}>
            <source src={assetUrl('/assets/cafe/media/landingpage-video.mp4')} type="video/mp4" />
          </video></div>
          <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">داستان ما</p><h2>یک خانه برای با هم بودن</h2><p>سینادیا از دلِ گفت‌وگو و هنر شکل گرفت؛ جایی که هر فنجان شروع یک مکث تازه است.</p><blockquote>«برای کمی ماندن، همیشه جا هست.»</blockquote></div>
        </section>
        <Reservation />
      </main>
      <Footer />
      </div>
    </div>
  );
}

function Reservation() {
  const location = useLocation();
  const requestedEvent = resolveEvent(new URLSearchParams(location.search).get('event') || '')?.id || '';
  const [event, setEvent] = useState(requestedEvent);
  const selectedEvent = resolveEvent(event);
  const [status, setStatus] = useState('');
  const [today] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });

  useEffect(() => setEvent(requestedEvent), [requestedEvent]);

  function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const data = new FormData(formEvent.currentTarget);
    const name = String(data.get('name') || '');
    const selectedEvent = resolveEvent(String(data.get('event') || ''));
    const guests = Number(data.get('guests') || 1).toLocaleString('fa-IR');
    const detail = selectedEvent ? ` برای «${selectedEvent.title}» در ${selectedEvent.dateLabel} ساعت ${selectedEvent.time}، برای ${guests} نفر` : ` برای ${guests} نفر`;
    setStatus(`${name} عزیز، درخواست نمایشی شما${detail} بررسی شد؛ رزرو واقعی ثبت نشده است.`);
    formEvent.currentTarget.reset();
    setEvent('');
  }

  return <section className="section reserve mx-auto grid max-w-none grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)] gap-[clamp(2rem,8vw,8rem)]
    bg-wine px-4 py-20 text-cream [&>div]:mx-auto [&>div]:max-w-[550px] [&_form]:mx-auto [&_form]:grid
    [&_form]:w-full [&_form]:max-w-[550px] [&_form]:gap-[.9rem] [&_.eyebrow]:text-sand [&_label]:grid
    [&_label]:gap-[.3rem] [&_legend]:grid [&_legend]:gap-[.3rem] [&_input]:min-h-11 [&_input]:w-full
    [&_input]:rounded-[.4rem] [&_input]:border [&_input]:border-sand [&_input]:bg-cream [&_input]:px-[.7rem]
    [&_input]:py-2 [&_input]:text-tea [&_select]:min-h-11 [&_select]:w-full [&_select]:rounded-[.4rem]
    [&_select]:border [&_select]:border-sand [&_select]:bg-cream [&_select]:px-[.7rem] [&_select]:py-2
    [&_select]:text-tea max-[700px]:grid-cols-1 max-[700px]:gap-8 max-[700px]:py-14 [&_h2]:m-0 [&_h2]:font-display
    [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" id="reserve">
    <div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">گفتن سلام</p><h2>برای میزتان پیام بگذارید</h2><p>این فرم فقط یک پیش‌نمایش تعاملی است و رزرو واقعی ثبت نمی‌کند.</p></div>
    <form onSubmit={submit}>
      <label>انتخاب ایونت<select name="event" value={event} onChange={(e) => setEvent(e.target.value)}><option value="">فقط رزرو میز</option>{events.map((item) => <option key={item.id} value={item.id}>{item.title} — {item.dateLabel}، {item.time}</option>)}</select></label>
      <label>نام و نام خانوادگی<input name="name" autoComplete="name" required placeholder="نام و نام خانوادگی…" /></label>
      <label>شماره تلفن<input name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="۰۹۱۲۳۴۵۶۷۸۹…" /></label>
      <div className="form-grid grid grid-cols-2 gap-3"><label>تاریخ<input key={`date-${event}`} name="date" type={selectedEvent ? "text" : "date"} min={selectedEvent ? undefined : today} value={selectedEvent ? selectedEvent.dateLabel : undefined} readOnly={Boolean(selectedEvent)} required /></label><label>ساعت<input key={`time-${event}`} name="time" type={selectedEvent ? "text" : "time"} value={selectedEvent ? selectedEvent.time : undefined} readOnly={Boolean(selectedEvent)} required /></label></div>
      <fieldset><legend>تعداد نفرات</legend><div className="guest-options flex gap-[.4rem] [&_label]:block! [&_input]:absolute [&_input]:opacity-0 [&_span]:grid
        [&_span]:size-11 [&_span]:cursor-pointer [&_span]:place-items-center [&_span]:rounded-[.4rem] [&_span]:border
        [&_span]:border-sand [&_input:checked+span]:bg-cream [&_input:checked+span]:text-wine max-[400px]:grid
        max-[400px]:grid-cols-[repeat(3,2.75rem)]">{[1, 2, 3, 4, 5, 6].map((count) => <label key={count}><input type="radio" name="guests" value={count} defaultChecked={count === 1} /><span>{count.toLocaleString('fa-IR')}</span></label>)}</div></fieldset>
      <button className="button primary inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
        py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
        motion-reduce:transition-none border-transparent bg-red text-cream hover:bg-[#7c2d22]
        focus-visible:bg-[#7c2d22]" type="submit">درخواست رزرو</button>
      <p className="form-status m-0 min-h-[1.7rem] text-ivory" role="status" aria-live="polite">{status}</p>
    </form>
  </section>;
}
