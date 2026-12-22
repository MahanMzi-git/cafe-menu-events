import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Footer, SiteHeader } from '../components/SiteChrome';
import { ApiStateNotice } from '../components/ApiStateNotice';
import { filterMenuItems } from '../content/menu';
import { MenuCard } from '../components/MenuCard';
import { assetUrl } from '../lib/assets';
import { useCatalog } from '../lib/catalog';

const filterLabels: Record<string, string> = {
  all: 'همهٔ منو', coffee: 'اسپرسو', hot: 'گرم', cold: 'سرد', shakes: 'شیک‌ها',
  syrups: 'شربت‌ها', tea: 'چای', herbal: 'دمنوش', desserts: 'بستنی و کیک', kids: 'کودکانه'
};

export function MenuPage() {
  const location = useLocation();
  const { menu, site } = useCatalog();
  const [filter, setFilter] = useState('all');
  const categories = menu.data?.categories ?? [];
  const allItems = menu.data?.items ?? [];
  const items = useMemo(() => filterMenuItems(filter, allItems), [allItems, filter]);
  const menuIntro = site.data?.editorialBlocks['menu-intro']?.text ?? '';

  useEffect(() => {
    let id = location.hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* Ignore malformed search fragments. */ }
    if (allItems.some((item) => item.id === id)) setFilter('all');
  }, [allItems, location.key, location.hash]);

  return <div className="cafe-page menu-page [&_main]:min-h-[70vh]">
    <SiteHeader active="menu" />
    <main id="main">
      <section className="menu-hero">
        <div className="menu-welcome-copy"><h1>به طعمِ خانه</h1><p>منوی خانه سینادیا</p><span>{menuIntro}</span></div>
        <div className="menu-welcome-art" aria-hidden="true">
          <picture>
            <source srcSet={assetUrl('/assets/cafe/images/menu-art/supplied-girl.webp')} type="image/webp" />
            <img className="menu-musician" src={assetUrl('/assets/cafe/images/menu-art/supplied-girl.png')} alt="" width="354" height="669" fetchPriority="high" decoding="async" />
          </picture>
          <picture>
            <source srcSet={assetUrl('/assets/cafe/images/menu-art/supplied-cypress.webp')} type="image/webp" />
            <img className="menu-cypress" src={assetUrl('/assets/cafe/images/menu-art/supplied-cypress.png')} alt="" width="128" height="664" decoding="async" />
          </picture>
        </div>
        <picture>
          <source srcSet={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.webp')} type="image/webp" />
          <img className="menu-cloud menu-cloud-primary" src={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.png')} alt="" width="474" height="166" decoding="async" />
        </picture>
        <picture>
          <source srcSet={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.webp')} type="image/webp" />
          <img className="menu-cloud menu-cloud-secondary" src={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.png')} alt="" width="474" height="166" decoding="async" />
        </picture>
      </section>
      <section className="menu-browser mx-auto max-w-[1160px] p-4" id="menu-browse" aria-label="فهرست منو">
        {menu.status !== 'ready' ? (
          <ApiStateNotice status={menu.status} error={menu.error} onRetry={menu.retry} loadingLabel="در حال بارگذاری منوی کافه…" />
        ) : (
          <>
            <div className="filter-bar mb-5 flex flex-wrap gap-[.45rem] [&_button]:min-h-11 [&_button]:cursor-pointer
              [&_button]:rounded-full [&_button]:border [&_button]:border-tan [&_button]:bg-transparent
              [&_button]:px-[.9rem] [&_button]:py-[.45rem] [&_button]:text-inherit [&_button[aria-pressed=true]]:bg-tea
              [&_button[aria-pressed=true]]:text-cream" role="group" aria-label="دسته‌بندی منو">
              <button key="all" type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{filterLabels.all}</button>
              {categories.map((category) => <button key={category.id} type="button" aria-pressed={filter === category.id} onClick={() => setFilter(category.id)}>{filterLabels[category.id] ?? category.name}</button>)}
            </div>
            <p className="sr-only" role="status" aria-live="polite">{items.length.toLocaleString('fa-IR')} مورد در منو</p>
            {categories.map((category) => {
              const visible = items.filter((item) => item.category === category.id);
              if (!visible.length) return null;
              return <section className="menu-collection py-12 [&_h2]:border-b [&_h2]:border-tan [&_h2]:pb-[.7rem] [&_h2]:text-[2.3rem] [&_h2]:m-0
                [&_h2]:font-display [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" key={category.id} aria-labelledby={`heading-${category.id}`}>
                <h2 id={`heading-${category.id}`}>{category.name}</h2>
                <div className="menu-list printed-menu-grid">{visible.map((item) => <MenuCard item={item} anchor key={item.id} />)}</div>
              </section>;
            })}
            {!items.length && <div className="empty-state px-4 py-16 text-center"><h2>این طعم را پیدا نکردیم</h2><p>نام دیگری را جست‌وجو کنید یا همهٔ منو را ببینید.</p>
              <button className="button outline inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
                py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
                motion-reduce:transition-none border-current bg-transparent" type="button" onClick={() => setFilter('all')}>دیدن همهٔ منو</button>
            </div>}
          </>
        )}
      </section>
      <section className="menu-closing"><picture><source srcSet={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.webp')} type="image/webp" /><img src={assetUrl('/assets/cafe/images/menu-art/supplied-cloud.png')} alt="" width="474" height="166" loading="lazy" decoding="async" /></picture><p>اینجا کمی بیشتر بمان.</p></section>
    </main>
    <Footer />
  </div>;
}
