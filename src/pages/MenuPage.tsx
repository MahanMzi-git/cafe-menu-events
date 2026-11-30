import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Footer, SiteHeader } from '../components/SiteChrome';
import { menuCategories, menuCategoryIds, filterMenuItems, menuItems } from '../content/menu';
import { assetUrl } from '../lib/assets';

const filterLabels: Record<string, string> = {
  all: 'همهٔ منو', coffee: 'اسپرسو', hot: 'گرم', cold: 'سرد', shakes: 'شیک‌ها',
  syrups: 'شربت‌ها', tea: 'چای', herbal: 'دمنوش', desserts: 'بستنی و کیک', kids: 'کودکانه'
};

export function MenuPage() {
  const location = useLocation();
  const [filter, setFilter] = useState('all');
  const items = useMemo(() => filterMenuItems(filter, menuItems), [filter]);

  useEffect(() => {
    let id = location.hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* Ignore malformed search fragments. */ }
    if (menuItems.some((item) => item.id === id)) setFilter('all');
  }, [location.key, location.hash]);

  return <div className="cafe-page menu-page [&_main]:min-h-[70vh]">
    <SiteHeader active="menu" />
    <main id="main">
      <section className="menu-hero mx-auto grid max-w-[1160px] grid-cols-[1fr_.45fr] items-center px-4 pt-16 pb-12 [&_h1]:m-0
        [&_h1]:font-display [&_h1]:text-[clamp(3.5rem,8vw,7rem)] [&_h1]:font-normal [&_h1]:leading-none
        [&>img]:max-h-[360px] [&>img]:w-auto [&>img]:justify-self-end [&>img]:object-contain max-[700px]:grid-cols-1
        max-[700px]:pt-8 max-[700px]:[&>img]:hidden"><div><p className="eyebrow mt-0 mb-[.6rem] text-[1.1rem] tracking-[.05em] text-red">منوی خانه سینادیا</p><h1>به طعمِ خانه</h1><p>قهوه‌ای برای گپ زدن، چای برای کمی ماندن.</p></div>
        <img src={assetUrl('/assets/cafe/images/menu-art/musician.webp')} alt="" width="355" height="668" />
      </section>
      <section className="menu-browser mx-auto max-w-[1160px] p-4" id="menu-browse" aria-label="فهرست منو">
        <div className="filter-bar mb-5 flex flex-wrap gap-[.45rem] [&_button]:min-h-11 [&_button]:cursor-pointer
          [&_button]:rounded-full [&_button]:border [&_button]:border-tan [&_button]:bg-transparent
          [&_button]:px-[.9rem] [&_button]:py-[.45rem] [&_button]:text-inherit [&_button[aria-pressed=true]]:bg-tea
          [&_button[aria-pressed=true]]:text-cream" role="group" aria-label="دسته‌بندی منو">
          {['all', ...menuCategoryIds].map((id) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{filterLabels[id]}</button>)}
        </div>
        <p className="sr-only" role="status" aria-live="polite">{items.length.toLocaleString('fa-IR')} مورد در منو</p>
        {menuCategoryIds.map((id) => {
          const visible = items.filter((item) => item.category === id);
          if (!visible.length) return null;
          return <section className="menu-collection py-12 [&_h2]:border-b [&_h2]:border-tan [&_h2]:pb-[.7rem] [&_h2]:text-[2.3rem] [&_h2]:m-0
            [&_h2]:font-display [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" key={id} aria-labelledby={`heading-${id}`}>
            <h2 id={`heading-${id}`}>{menuCategories[id]}</h2>
            <div className="menu-list grid gap-2">{visible.map((item) => <article className="menu-row grid min-h-[142px] grid-cols-[84px_1fr_auto] items-center gap-4 border border-sand bg-cream p-2
              [&_img]:size-[84px] [&_img]:object-cover [&_h3]:m-0 [&_h3]:text-[1.55rem] [&_p]:my-[.1rem]
              [&_p]:text-pistachio [&_strong]:text-[1.35rem] [&_strong]:tabular-nums [&_strong_small]:text-[.75rem]
              [&_strong_small]:font-normal max-[900px]:min-h-[106px] max-[700px]:min-h-[86px]
              max-[700px]:grid-cols-[68px_1fr_auto] max-[700px]:gap-[.65rem] max-[700px]:[&_img]:size-[68px]
              max-[700px]:[&_h3]:text-[1.3rem] max-[700px]:[&_p]:text-[.9rem] max-[700px]:[&_strong]:text-[1.05rem]" id={item.id} data-menu-item key={item.id}>
              <img src={assetUrl(item.image)} alt="" loading="lazy" width="160" height="160" />
              <div><h3>{item.name}</h3><p>{menuCategories[item.category]}</p></div>
              <strong><bdi dir="ltr">{item.price}</bdi><small> تومان</small></strong>
            </article>)}</div>
          </section>;
        })}
        {!items.length && <div className="empty-state px-4 py-16 text-center"><h2>این طعم را پیدا نکردیم</h2><p>نام دیگری را جست‌وجو کنید یا همهٔ منو را ببینید.</p>
          <button className="button outline inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
            py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
            motion-reduce:transition-none border-current bg-transparent" type="button" onClick={() => setFilter('all')}>دیدن همهٔ منو</button>
        </div>}
      </section>
    </main>
    <Footer />
  </div>;
}
