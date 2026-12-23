import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Footer, SiteHeader } from '../components/SiteChrome';
import { ApiStateNotice } from '../components/ApiStateNotice';
import { PublicIcon } from '../components/PublicIcon';
import type { CafeEvent, EventCategoryId } from '../types/domain';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';
import { useCatalog } from '../lib/catalog';

const defaultCategories: { id: EventCategoryId; label: string }[] = [
  { id: 'all', label: 'همهٔ رویدادها' },
  { id: 'kids', label: 'خانه کودک' },
  { id: 'arts', label: 'رویدادهای هنری' },
  { id: 'music', label: 'رویدادهای موسیقی' }
];

const categoryFromHash = (hash: string, tabs: { id: string }[]): string => {
  const value = hash.slice(1);
  return tabs.some((item) => item.id === value) ? value : 'all';
};

function revealCategoryTab(button: HTMLButtonElement) {
  const capsule = button.parentElement;
  if (!capsule || capsule.scrollWidth <= capsule.clientWidth) return;
  const bounds = capsule.getBoundingClientRect();
  const tab = button.getBoundingClientRect();
  const style = getComputedStyle(capsule);
  const left = bounds.left + capsule.clientLeft + parseFloat(style.paddingLeft);
  const right = bounds.left + capsule.clientLeft + capsule.clientWidth - parseFloat(style.paddingRight);
  const offset = tab.left < left ? tab.left - left : tab.right > right ? tab.right - right : 0;
  if (offset) capsule.scrollBy({
    left: offset,
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
  });
}

function EventCard({ event }: { event: CafeEvent }) {
  return <article className="event-card relative flex min-w-0 flex-col overflow-hidden rounded-3xl bg-cream text-tea [&_img]:aspect-[1.1]
    [&_img]:w-full [&_img]:object-cover [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:gap-1.5 [&>div]:p-3 [&>div]:leading-[1.4]
    [&_h3]:m-0 [&_h3]:text-[1.3rem] min-[1100px]:[&_h3]:text-[1.65rem] [&_h2]:m-0 [&_h2]:text-[1.65rem] [&_p]:m-0" id={event.id}>
    <img src={assetUrl(event.image)} alt={event.alt} loading="lazy" decoding="async" width="320" height="360" />
    {event.time && <time className="event-time absolute top-2 left-2 rounded-full bg-navy px-[.825rem] py-[.275rem] text-[1.1rem] leading-tight font-bold text-ivory tabular-nums ring-1 ring-ivory/80" dir="ltr" aria-label={`ساعت ${event.time}`}>{event.time}</time>}
    <div><p className="event-date text-[.95rem] text-events-blue">{event.dateLabel}</p><h3>{event.title}</h3><p>{event.description}</p>
      <Link className="button primary mt-auto inline-flex min-h-10 cursor-pointer items-center justify-center rounded-full border px-3
        py-1 text-[.95rem] leading-tight pointer-coarse:min-h-11 no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
        motion-reduce:transition-none border-transparent bg-red text-cream hover:bg-[#7c2d22]
        focus-visible:bg-[#7c2d22]" to={`${routes.home}?event=${encodeURIComponent(event.id)}#reserve`}>رزرو این برنامه ←</Link>
    </div>
  </article>;
}

function EventPanel({ id, label, items, active }: { id: string; label: string; items: CafeEvent[]; active: boolean }) {
  return <section className="event-panel scroll-mt-[110px] [&[hidden]]:hidden [&>h2]:mt-0 [&>h2]:mb-4 [&>h2]:text-[2rem] [&>h2]:font-bold
    [&>h2]:text-ivory max-[700px]:[&>h2]:text-[1.75rem]" id={id} role="tabpanel" aria-labelledby={`category-tab-${id}`} tabIndex={-1} hidden={!active}>
    {id !== 'all' && <h2>{label}</h2>}
    {items.length ? <div className="event-grid grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">{items.map((event) => <EventCard event={event} key={event.id} />)}</div>
      : <div className="events-empty-card">
          <PublicIcon name="calendar" size={28} className="text-gold" />
          <p className="events-empty" role="status">در حال حاضر رویداد زمان‌بندی‌شده‌ای در این بخش ثبت نشده است.</p>
          <p className="events-empty-note">برای اطلاع از برنامه‌های جدید یا هماهنگی دورهمی و رزرو فضا در مشهد (احمدآباد، پاستور ۹، پلاک ۴)، می‌توانید با خانه سینادیا تماس بگیرید.</p>
          <div className="events-empty-actions">
            <Link className="sinadia-btn sinadia-btn-primary" to={`${routes.home}#reserve`}>
              <PublicIcon name="calendar" size={18} />
              <span>هماهنگی و رزرو فضا</span>
            </Link>
            <a className="sinadia-btn sinadia-btn-ghost-light" href="tel:+989158585443">
              <PublicIcon name="phone" size={18} />
              <span>تماس با خانه</span>
            </a>
            <Link className="sinadia-btn sinadia-btn-ghost-light" to={routes.menu}>
              <PublicIcon name="coffee" size={18} />
              <span>منوی کافه</span>
            </Link>
          </div>
        </div>}
  </section>;
}

const canonicalCategoryOrder = ['kids', 'arts', 'music'];

export function EventsPage({ eventList }: { eventList?: CafeEvent[] }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { events } = useCatalog();
  const activeEvents = eventList ?? events.data?.events ?? [];
  const loadingOrError = !eventList && events.status !== 'ready';
  const categories = useMemo(() => {
    if (!eventList && events.data?.categories?.length) {
      const ordered = [...events.data.categories].sort((a, b) => {
        const indexA = canonicalCategoryOrder.indexOf(a.id);
        const indexB = canonicalCategoryOrder.indexOf(b.id);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
        return a.position - b.position || a.id.localeCompare(b.id);
      });
      return [
        { id: 'all', label: 'همهٔ رویدادها' },
        ...ordered.map((cat) => ({ id: cat.id, label: cat.name })),
      ];
    }
    return defaultCategories;
  }, [eventList, events.data]);
  const [category, setCategory] = useState<string>(() => categoryFromHash(location.hash, categories));

  useEffect(() => setCategory(categoryFromHash(location.hash, categories)), [categories, location.hash]);

  function select(nextCategory: string) {
    setCategory(nextCategory);
    navigate({ pathname: location.pathname, search: location.search, hash: `#${nextCategory}` }, { replace: true });
  }

  return <div className="cafe-page events-page events-curves-preview bg-navy
    text-ivory [&_main]:min-h-[70vh] [&_.site-header]:text-tea">
    <SiteHeader active="events" eventList={eventList} />
    <main id="main">
      <section className="events-hero events-curves-hero relative -mt-[76px] h-[clamp(430px,72svh,680px)] min-h-0 w-full max-w-none
        overflow-hidden rounded-tl-[clamp(88px,15vw,220px)] bg-[#06304b] text-cream [clip-path:url(#events-hero-wave)]
        after:absolute after:inset-0 after:z-[1]
        after:bg-[linear-gradient(270deg,rgba(3,22,35,.78)_0%,rgba(3,22,35,.5)_34%,transparent_76%),linear-gradient(180deg,rgba(3,22,35,.05)_25%,rgba(3,22,35,.24)_46%,rgba(3,22,35,.88)_100%)]
        after:content-[''] [&>img]:block [&>img]:h-full [&>img]:min-h-0 [&>img]:w-full [&>img]:object-cover
        [&>img]:object-top max-[700px]:h-[clamp(280px,50.4svh,378px)] max-[700px]:rounded-tl-[96px]
        max-[700px]:[&>img]:object-[48%_top]" aria-labelledby="events-curves-title">
        <svg className="events-curves-defs pointer-events-none absolute" width="0" height="0" aria-hidden="true" focusable="false"><defs><clipPath id="events-hero-wave" clipPathUnits="objectBoundingBox"><path d="M0 0H1V.86C.78 .70 .70 1 .44 .88C.25 .79 .12 .99 0 .90Z" /></clipPath></defs></svg>
        <img src={assetUrl('/assets/cafe/images/events-hero-1920-opt-960.webp')} srcSet={`${assetUrl('/assets/cafe/images/events-hero-640.webp')} 640w, ${assetUrl('/assets/cafe/images/events-hero-1920-opt-960.webp')} 960w`} sizes="100vw" alt="فضای هنری خانه سینادیا برای رویدادها و برنامه‌ها" width="960" height="536" fetchPriority="high" decoding="async" />
        <div className="events-curves-caption absolute start-[max(48px,calc((100vw_-_1100px)/2_+_48px))]
          bottom-[22%] z-[2] block max-w-[calc(100%_-_48px)] text-start text-ivory [&_h1]:m-0 [&_h1]:py-[.1em] [&_h1]:font-display
          [&_h1]:text-[clamp(40px,min(6vw,10svh),80px)] [&_h1]:font-normal [&_h1]:leading-[1.2] [&_h1]:whitespace-nowrap
          max-[700px]:start-[clamp(16px,4vw,24px)] max-[700px]:[&_h1]:text-[clamp(28px,min(9vw,10svh),48px)]">
          <h1 id="events-curves-title">ایونت‌های<br />خانه سینادیا</h1>
          <p className="events-hero-sub">فضایی برای برنامه‌های هنری، کارگاه‌ها و گردهمایی‌ها در خانه سینادیا.</p>
        </div>
        <svg className="events-curves-edge pointer-events-none absolute inset-0 z-[3] size-full [&_path]:stroke-ivory [&_path]:stroke-[3]" viewBox="0 0 1440 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M0 900C172.8 990 360 790 633.6 880C1008 1000 1123.2 700 1440 860" fill="none" vectorEffect="non-scaling-stroke" /></svg>
      </section>
      <section className="events-catalog events-curves-catalog relative mx-auto -mt-3 max-w-[1160px] px-8 pt-0 pb-16 text-ivory
        [&_.event-card]:border [&_.event-card]:border-sand
        [&_:is(button,a,section[role=tabpanel]):focus-visible]:outline-[#ffd36a] max-[700px]:-mt-2 max-[700px]:px-4
        max-[700px]:pb-10" aria-label="رویدادهای خانه سینادیا">
        <div className="event-tabs mx-auto mt-0 mb-[30px] flex max-w-[760px] flex-nowrap justify-start gap-[5px] overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-full border
          border-ivory/50 bg-events-deep p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&_button]:min-h-11 [&_button]:min-w-max [&_button]:flex-[1_0_auto]
          [&_button]:cursor-pointer [&_button]:rounded-full [&_button]:border-0 [&_button]:bg-transparent
          [&_button]:px-3 [&_button]:py-[6px] [&_button]:whitespace-nowrap [&_button]:text-ivory
          [&_button[aria-selected=true]]:bg-ivory [&_button[aria-selected=true]]:text-events-ink
          [&_button:hover:not([aria-selected=true])]:bg-white/[.094] motion-reduce:[&_button]:scroll-auto
          max-[700px]:justify-start max-[700px]:gap-1 max-[700px]:overflow-x-auto max-[700px]:p-[3px]
          max-[700px]:[scrollbar-width:none] max-[700px]:[&::-webkit-scrollbar]:hidden max-[700px]:[&_button]:w-max
          max-[700px]:[&_button]:px-[10px] max-[700px]:[&_button]:py-1
          max-[700px]:[&_button]:text-[16px]" role="tablist" aria-label="دسته‌بندی رویدادها">
          {categories.map(({ id, label }, index) => <button key={id} id={`category-tab-${id}`} type="button" role="tab" tabIndex={category === id ? 0 : -1} aria-selected={category === id} aria-controls={id} onClick={(event) => { revealCategoryTab(event.currentTarget); select(id); }} onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? categories.length - 1 : (index + (event.key === 'ArrowLeft' ? 1 : -1) + categories.length) % categories.length;
            const next = categories[nextIndex].id;
            select(next);
            const nextButton = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[nextIndex];
            if (nextButton) {
              nextButton.focus({ preventScroll: true });
              revealCategoryTab(nextButton);
            }
          }}>{label}</button>)}
        </div>
        {loadingOrError ? (
          <ApiStateNotice status={events.status} error={events.error} onRetry={events.retry} loadingLabel="در حال بارگذاری رویدادها…" tone="dark" />
        ) : (
          <div className={`events-panels${category === 'all' ? ' events-show-all' : ''}`}>
            <EventPanel id="all" label="همهٔ رویدادها" items={activeEvents} active={category === 'all'} />
            {categories.filter(({ id }) => id !== 'all').map(({ id, label }) => <EventPanel key={id} id={id} label={label} items={activeEvents.filter((event) => event.category === id)} active={category === id} />)}
          </div>
        )}
        <Link className="programs-credit my-8 block text-center text-ivory underline" to={`${routes.home}#events`}>بازگشت به رویدادهای خانه</Link>
      </section>
    </main>
    <Footer />
  </div>;
}
