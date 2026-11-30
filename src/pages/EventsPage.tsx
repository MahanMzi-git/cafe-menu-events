import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Footer, SiteHeader } from '../components/SiteChrome';
import { events } from '../content/events';
import type { CafeEvent, EventCategoryId } from '../types/domain';
import { assetUrl } from '../lib/assets';
import { routes } from '../app/routes';

const categories: { id: EventCategoryId; label: string }[] = [
  { id: 'all', label: 'همهٔ رویدادها' },
  { id: 'kids', label: 'خانه کودک' },
  { id: 'arts', label: 'رویدادهای هنری' },
  { id: 'music', label: 'رویدادهای موسیقی' }
];

const categoryFromHash = (hash: string): EventCategoryId => {
  const value = hash.slice(1);
  return categories.some((item) => item.id === value) ? value as EventCategoryId : 'all';
};

function EventCard({ event }: { event: CafeEvent }) {
  return <article className="event-card flex min-w-0 flex-col overflow-hidden rounded-[.4rem] bg-cream text-tea [&_img]:aspect-[1.1]
    [&_img]:w-full [&_img]:object-cover [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:gap-2 [&>div]:p-4
    [&_h3]:m-0 [&_h3]:text-[1.65rem] [&_h2]:m-0 [&_h2]:text-[1.65rem] [&_p]:m-0" id={event.id}>
    <img src={assetUrl(event.image)} alt={event.alt} loading="lazy" width="320" height="360" />
    <div><p className="event-date text-[.95rem] text-events-blue">{event.dateLabel} · {event.time}</p><h3>{event.title}</h3><p>{event.description}</p>
      <Link className="button primary inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
        py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
        motion-reduce:transition-none border-transparent bg-red text-cream hover:bg-[#7c2d22]
        focus-visible:bg-[#7c2d22]" to={`${routes.home}?event=${encodeURIComponent(event.id)}#reserve`}>رزرو این برنامه ←</Link>
    </div>
  </article>;
}

function EventPanel({ id, label, items, active }: { id: EventCategoryId; label: string; items: CafeEvent[]; active: boolean }) {
  return <section className="event-panel scroll-mt-[110px] [&[hidden]]:hidden [&>h2]:mt-0 [&>h2]:mb-4 [&>h2]:text-[2rem] [&>h2]:font-bold
    [&>h2]:text-ivory max-[700px]:[&>h2]:text-[1.75rem]" id={id} role="tabpanel" aria-labelledby={`category-tab-${id}`} tabIndex={-1} hidden={!active}>
    {id !== 'all' && <h2>{label}</h2>}
    <div className="event-grid grid grid-cols-4 gap-4 max-[900px]:grid-cols-2 max-[700px]:grid-cols-1">{items.map((event) => <EventCard event={event} key={event.id} />)}</div>
  </section>;
}

export function EventsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [category, setCategory] = useState<EventCategoryId>(() => categoryFromHash(location.hash));
  const pageStyle = { '--events-rug': `url("${assetUrl('/assets/cafe/images/events-persian-rug.jpg')}")` } as CSSProperties;

  useEffect(() => setCategory(categoryFromHash(location.hash)), [location.hash]);

  function select(nextCategory: EventCategoryId) {
    setCategory(nextCategory);
    navigate({ pathname: location.pathname, search: location.search, hash: `#${nextCategory}` }, { replace: true });
  }

  return <div className="cafe-page events-page events-curves-preview bg-[#13243e] bg-[image:var(--events-rug)] bg-[length:850px_auto]
    bg-top bg-repeat text-ivory [&_main]:min-h-[70vh] [&_.site-header]:text-tea" style={pageStyle}>
    <SiteHeader active="events" />
    <main id="main">
      <section className="events-hero events-curves-hero relative -mt-[76px] h-[clamp(430px,72svh,680px)] min-h-0 w-full max-w-none
        overflow-hidden rounded-tl-[clamp(88px,15vw,220px)] bg-[#06304b] text-cream [clip-path:url(#events-hero-wave)]
        after:absolute after:inset-0 after:z-[1]
        after:bg-[linear-gradient(270deg,rgba(3,22,35,.78)_0%,rgba(3,22,35,.5)_34%,transparent_76%),linear-gradient(180deg,rgba(3,22,35,.05)_25%,rgba(3,22,35,.24)_46%,rgba(3,22,35,.88)_100%)]
        after:content-[''] [&>img]:block [&>img]:h-full [&>img]:min-h-0 [&>img]:w-full [&>img]:object-cover
        [&>img]:object-top max-[700px]:h-[clamp(400px,72svh,540px)] max-[700px]:rounded-tl-[96px]
        max-[700px]:[&>img]:object-[48%_top]" aria-labelledby="events-curves-title">
        <svg className="events-curves-defs pointer-events-none absolute" width="0" height="0" aria-hidden="true" focusable="false"><defs><clipPath id="events-hero-wave" clipPathUnits="objectBoundingBox"><path d="M0 0H1V.86C.78 .70 .70 1 .44 .88C.25 .79 .12 .99 0 .90Z" /></clipPath></defs></svg>
        <img src={assetUrl('/assets/cafe/images/events-hero-1920-opt-960.webp')} alt="دورهمی و نمایشنامه‌خوانی در فضای هنری خانه سینادیا" width="1920" height="1072" />
        <div className="events-curves-caption absolute start-[max(48px,calc((100vw_-_1100px)/2_+_48px))]
          bottom-[clamp(108px,14vw,148px)] z-[2] block text-start text-ivory [&_h1]:m-0 [&_h1]:font-display
          [&_h1]:text-[clamp(46px,6vw,80px)] [&_h1]:font-normal [&_h1]:leading-[1.15] [&_h1]:text-balance
          max-[700px]:start-6 max-[700px]:bottom-[104px] max-[700px]:[&_h1]:text-[clamp(42px,9vw,48px)]"><h1 id="events-curves-title">ایونت‌های<br />خانه سینادیا</h1></div>
        <svg className="events-curves-edge pointer-events-none absolute inset-0 z-[3] size-full [&_path]:stroke-ivory [&_path]:stroke-[3]" viewBox="0 0 1440 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M0 900C172.8 990 360 790 633.6 880C1008 1000 1123.2 700 1440 860" fill="none" vectorEffect="non-scaling-stroke" /></svg>
      </section>
      <section className="events-catalog events-curves-catalog relative mx-auto -mt-3 max-w-[1160px] px-8 pt-0 pb-16 text-ivory
        [&_.event-card]:border [&_.event-card]:border-sand
        [&_:is(button,a,section[role=tabpanel]):focus-visible]:outline-[#ffd36a] max-[700px]:-mt-2 max-[700px]:px-4
        max-[700px]:pb-10" aria-label="رویدادهای خانه سینادیا">
        <div className="event-tabs mx-auto mt-0 mb-[30px] flex max-w-[760px] flex-wrap justify-center gap-[5px] rounded-full border
          border-ivory/50 bg-events-deep p-1 [&_button]:min-h-11 [&_button]:min-w-0 [&_button]:flex-1
          [&_button]:cursor-pointer [&_button]:rounded-full [&_button]:border-0 [&_button]:bg-transparent
          [&_button]:px-3 [&_button]:py-[6px] [&_button]:whitespace-nowrap [&_button]:text-ivory
          [&_button[aria-selected=true]]:bg-ivory [&_button[aria-selected=true]]:text-events-ink
          [&_button:hover:not([aria-selected=true])]:bg-white/[.094] motion-reduce:[&_button]:scroll-auto
          max-[700px]:justify-start max-[700px]:gap-1 max-[700px]:overflow-x-auto max-[700px]:p-[3px]
          max-[700px]:[scrollbar-width:none] max-[700px]:[&::-webkit-scrollbar]:hidden max-[700px]:[&_button]:w-max
          max-[700px]:[&_button]:flex-[0_0_auto] max-[700px]:[&_button]:px-[10px] max-[700px]:[&_button]:py-1
          max-[700px]:[&_button]:text-[16px]" role="tablist" aria-label="دسته‌بندی رویدادها">
          {categories.map(({ id, label }, index) => <button key={id} id={`category-tab-${id}`} type="button" role="tab" tabIndex={category === id ? 0 : -1} aria-selected={category === id} aria-controls={id} onClick={() => select(id)} onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? categories.length - 1 : (index + (event.key === 'ArrowLeft' ? 1 : -1) + categories.length) % categories.length;
            const next = categories[nextIndex].id;
            select(next);
            event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[nextIndex]?.focus();
          }}>{label}</button>)}
        </div>
        <div className={`events-panels${category === 'all' ? ' events-show-all' : ''}`}>
          <EventPanel id="all" label="همهٔ رویدادها" items={events} active={category === 'all'} />
          {categories.filter(({ id }) => id !== 'all').map(({ id, label }) => <EventPanel key={id} id={id} label={label} items={events.filter((event) => event.category === id)} active={category === id} />)}
        </div>
        <Link className="programs-credit my-8 block text-center text-ivory underline" to={`${routes.home}#events`}>بازگشت به رویدادهای خانه</Link>
      </section>
    </main>
    <Footer />
  </div>;
}
