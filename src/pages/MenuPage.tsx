import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Footer, SiteHeader } from '../components/SiteChrome';
import { menuCategories, menuCategoryIds, filterMenuItems, menuItems } from '../content/menu';
import { MenuCard } from '../components/MenuCard';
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
      <section className="menu-hero">
        <div className="menu-welcome-copy"><h1>به طعمِ خانه</h1><p>منوی خانه سینادیا</p><span>قهوه‌ای برای گپ زدن، چای برای کمی ماندن.</span></div>
        <div className="menu-welcome-art" aria-hidden="true"><img className="menu-musician" src={assetUrl('/assets/cafe/images/menu-art/supplied-girl.png')} alt="" width="354" height="669" /><img className="menu-cypress" src={assetUrl('/assets/cafe/images/menu-art/supplied-cypress.png')} alt="" width="128" height="664" /></div>
        <img className="menu-cloud menu-cloud-primary" src={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.png')} alt="" width="474" height="166" />
        <img className="menu-cloud menu-cloud-secondary" src={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.png')} alt="" width="474" height="166" />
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
            <div className="menu-list printed-menu-grid">{visible.map((item) => <MenuCard item={item} anchor key={item.id} />)}</div>
          </section>;
        })}
        {!items.length && <div className="empty-state px-4 py-16 text-center"><h2>این طعم را پیدا نکردیم</h2><p>نام دیگری را جست‌وجو کنید یا همهٔ منو را ببینید.</p>
          <button className="button outline inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
            py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
            motion-reduce:transition-none border-current bg-transparent" type="button" onClick={() => setFilter('all')}>دیدن همهٔ منو</button>
        </div>}
      </section>
      <section className="menu-closing"><img src={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.png')} alt="" width="474" height="166" /><p>اینجا کمی بیشتر بمان.</p></section>
    </main>
    <Footer />
  </div>;
}
