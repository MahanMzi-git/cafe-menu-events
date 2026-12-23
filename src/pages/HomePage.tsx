import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SiteHeader, Footer } from '../components/SiteChrome';
import { ApiStateNotice } from '../components/ApiStateNotice';
import type { CafeEvent, FeaturedTabGroup } from '../types/domain';
import { MenuCard } from '../components/MenuCard';
import { PublicIcon } from '../components/PublicIcon';
import { Reservation } from '../components/Reservation';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';
import { useCatalog } from '../lib/catalog';

type FeaturedTab = FeaturedTabGroup;

export function HomePage({ eventList }: { eventList?: CafeEvent[] }) {
  const location = useLocation();
  const { menu, events, site } = useCatalog();
  const activeEvents = eventList ?? events.data?.events ?? [];
  const eventsLoadingOrError = !eventList && events.status !== 'ready';
  const [intro, setIntro] = useState(true);
  const [tab, setTab] = useState<FeaturedTab>('coffee');
  const [videoBlocked, setVideoBlocked] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoStatus, setVideoStatus] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const heroRef = useRef<HTMLElement>(null);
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
        <section ref={heroRef} className="hero cinadia-hero-refined" id="hero">
          <div className={`cinadia-hero-backdrop${videoFailed ? ' is-failed' : ''}`}>
            <div className="hero-video-fallback absolute inset-0 z-0 bg-[linear-gradient(145deg,#102b4c,#2a1912_72%)]" aria-hidden="true" />
            <video ref={videoRef} poster={assetUrl('/assets/cafe/media/cinadia-poster.webp')} muted playsInline loop aria-label="ویدیوی معرفی خانه سینادیا" onError={handleVideoError} onPlay={handleVideoPlay}>
              <source src={assetUrl('/assets/cafe/media/cinadia-hero.mp4')} type="video/mp4" />
            </video>
          </div>
          <div className="cinadia-hero-inner">
            <p className="cinadia-hero-kicker">
              <PublicIcon name="sparkles" size={16} />
              <span>مشهد · کافه، رویدادها و گالری زیورآلات</span>
            </p>
            <p className="cinadia-hero-verse" lang="fa" dir="rtl">
              <span className="block">عشق بود کان هنر، عشق بود معدن زر</span>
              <span className="block">دوست شود جلوه از آن پوست شود پر زر</span>
            </p>
            <div>
              <h1 id="hero-title" className="cinadia-hero-title">خانه سینادیا · سینا و نادیا</h1>
            </div>
            <div className="grid justify-items-center gap-3">
              <p className="cinadia-hero-subtitle">خانه‌ای برای نوشیدن، خواندن و شنیدن؛ پیوند کافه، فرهنگ و گالری زیورآلات.</p>
              <div className="cinadia-hero-ctas">
                <Link className="sinadia-btn sinadia-btn-primary" to={routes.menu}>
                  <PublicIcon name="coffee" size={18} />
                  <span>منوی کافه</span>
                </Link>
                <Link className="sinadia-btn sinadia-btn-cobalt" to={routes.shop}>
                  <PublicIcon name="gem" size={18} />
                  <span>گالری زیورآلات</span>
                </Link>
                <Link className="sinadia-btn sinadia-btn-ghost-light" to={routes.events}>
                  <PublicIcon name="calendar" size={18} />
                  <span>رویدادها</span>
                </Link>
              </div>
            </div>
            <div className="cinadia-hero-meta">
              <span><PublicIcon name="map-pin" size={16} />{site.data?.settings?.address || 'مشهد، احمدآباد، پاستور ۹، پلاک ۴'}</span>
              <span><PublicIcon name="phone" size={16} /><bdi dir="ltr">{site.data?.settings?.phone || '0915 858 5443'}</bdi></span>
            </div>
          </div>
          {videoBlocked && !videoFailed && <button className="video-play button outline absolute right-4 bottom-4 z-[4] text-cream inline-flex min-h-11 cursor-pointer
            items-center justify-center rounded-full border px-[1.1rem] py-[.55rem] no-underline
            transition-[background-color,color,border-color] duration-200 ease-[ease] motion-reduce:transition-none
            border-current bg-navy/70" type="button" onClick={playHeroVideo}>پخش ویدئو</button>}
          {videoStatus && <p className="video-status hero-video-status max-w-[34rem] rounded-[.4rem] border border-cream/50 bg-tea/80 px-[.7rem]
            py-[.45rem] leading-[1.45] text-cream absolute start-4 bottom-4 z-[4] m-0" role="status" aria-live="polite">{videoStatus}</p>}
        </section>
        <section className="home-pillars" id="sinadia-pillars" aria-labelledby="pillars-title">
          <div className="home-pillars-inner">
            <div className="home-pillars-header">
              <h2 id="pillars-title">سه بُعدِ خانه سینادیا</h2>
              <p>از یک فنجان نوشیدنی آرام تا رویدادهای خانه و گالری زیورآلات سینادیا.</p>
            </div>
            <div className="home-pillars-grid">
              <Link className="home-pillar-card" to={routes.menu}>
                <div className="home-pillar-media">
                  <img src={assetUrl('/assets/images/menu/hot-coffee/espresso.jpg')} alt="نوشیدنی‌های منوی کافه سینادیا" width="512" height="512" loading="lazy" decoding="async" />
                </div>
                <div className="home-pillar-body">
                  <span className="home-pillar-tag"><PublicIcon name="coffee" size={16} />کافه</span>
                  <h3>منوی خانه سینادیا</h3>
                  <p>نوشیدنی‌های گرم و سرد بر پایه اسپرسو، چای، دمنوش، شربت و دسر.</p>
                  <span className="home-pillar-cta">مشاهده منو <PublicIcon name="arrow-left" size={16} /></span>
                </div>
              </Link>
              <Link className="home-pillar-card" to={routes.events}>
                <div className="home-pillar-media">
                  <img src={assetUrl('/assets/cafe/images/events-hero-640.webp')} alt="فضای هنری و رویدادهای خانه سینادیا" width="640" height="357" loading="lazy" decoding="async" />
                </div>
                <div className="home-pillar-body">
                  <span className="home-pillar-tag"><PublicIcon name="calendar" size={16} />فرهنگ و هنر</span>
                  <h3>رویدادها و برنامه‌ها</h3>
                  <p>اطلاع‌رسانی برنامه‌ها، کارگاه‌ها و گردهمایی‌های اعلام‌شده در فضای هنری سینادیا.</p>
                  <span className="home-pillar-cta">مشاهده رویدادها <PublicIcon name="arrow-left" size={16} /></span>
                </div>
              </Link>
              <Link className="home-pillar-card" to={routes.shop}>
                <div className="home-pillar-media">
                  <img src={assetUrl('/assets/jewelry/sapphire-hero.webp')} alt="گالری زیورآلات خانه سینادیا" width="551" height="251" loading="lazy" decoding="async" />
                </div>
                <div className="home-pillar-body">
                  <span className="home-pillar-tag"><PublicIcon name="gem" size={16} />گالری زیورآلات</span>
                  <h3>گالری زیورآلات سینادیا</h3>
                  <p>مجموعه‌های زنانه و مردانه گالری زیورآلات، بخشی اصیل از هویت هنری خانه سینادیا.</p>
                  <span className="home-pillar-cta">بازدید از گالری <PublicIcon name="arrow-left" size={16} /></span>
                </div>
              </Link>
            </div>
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
          {menu.status !== 'ready' ? (
            <ApiStateNotice status={menu.status} error={menu.error} onRetry={menu.retry} loadingLabel="در حال بارگذاری منوی محبوب…" />
          ) : (
            <div className="menu-list printed-featured-grid" id="featured-panel" role="tabpanel" aria-labelledby={`featured-tab-${tab}`}>
              {featured.map((item) => <MenuCard item={item} showDescription={false} key={item.id} />)}
            </div>
          )}
          <div className="popular-footer"><Link to={routes.menu}>دیدن منوی کامل ←</Link></div>
        </section>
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
          </article>)}</div> : <p className="events-empty mx-auto max-w-[1160px] text-[1.15rem] text-cream/90" role="status">در حال حاضر رویداد زمان‌بندی‌شده‌ای برای نمایش عمومی ثبت نشده است.</p>}
        </section>
        <section className="section story mx-auto max-w-[1160px] px-4 py-20 max-[700px]:py-14 grid
          grid-cols-[minmax(0,1fr)_minmax(0,.85fr)] items-center gap-[clamp(2rem,7vw,6rem)] [&_blockquote]:mt-6
          [&_blockquote]:mb-0 [&_blockquote]:border-y [&_blockquote]:border-red [&_blockquote]:px-[1.2rem]
          [&_blockquote]:py-4 [&_blockquote]:text-[1.4rem] max-[700px]:grid-cols-1 max-[700px]:gap-6 [&_h2]:m-0
          [&_h2]:font-display [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2]
          [&_h2]:text-balance" id="story">
          <div className="story-media [&_video]:block [&_video]:aspect-[5/7] [&_video]:w-full [&_video]:rounded-xl [&_video]:object-cover"><video muted loop playsInline controls preload="none" poster={assetUrl('/assets/cafe/media/cinadia-story-poster.webp')}>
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
