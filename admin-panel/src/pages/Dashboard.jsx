import { useLanguage } from "../i18n/index.js";
import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import SelectMenu from '../components/SelectMenu.jsx';
import { asset, fa } from '../services/content.js';
const shortNames = {
  coffee: 'قهوه',
  hot: 'گرم',
  cold: 'سرد',
  shakes: 'شیک',
  syrups: 'شربت',
  tea: 'چای',
  herbal: 'دمنوش',
  desserts: 'دسر',
  kids: 'کودک'
};
export default function Dashboard({
  data,
  go,
  openRecord,
  edit,
  isLiveMode = false
}) {
  const {
    t
  } = useLanguage();
  const [chartMode, setChartMode] = useState('all'),
    [highlight, setHighlight] = useState(null);
  const counts = data.categories.map(c => ({
    ...c,
    short: t(shortNames[c.id]) || `${c.name.slice(0, 5)}${c.name.length > 5 ? '…' : ''}`,
    count: data.menu.filter(m => m.category === c.id && (chartMode === 'all' || m.available)).length
  }));
  const max = Math.max(15, ...counts.map(x => x.count)),
    event = data.events.find(e => e.status === 'published') || data.events[0];
  const featured = data.menu.filter(m => m.featured).slice(0, 3);
  const stats = [{
    title: t("آیتم‌های منو"),
    value: data.menu.length,
    note: t("{0} آیتم در دسترس", [fa(data.menu.filter(m => m.available).length)]),
    icon: 'coffee',
    page: 'menu',
    accent: true
  }, {
    title: t("دسته‌بندی‌های منو"),
    value: data.categories.length,
    note: t("طعم‌هایی برای هر سلیقه"),
    icon: 'grid',
    tone: 'menu',
    page: 'menu'
  }, {
    title: t("رویدادهای خانه"),
    value: data.events.length,
    note: t("{0} رویداد منتشرشده", [fa(data.events.filter(e => e.status === 'published').length)]),
    icon: 'calendar',
    page: 'events'
  }, {
    title: t("مجموعه‌های گالری"),
    value: data.collections.length,
    note: t("{0} آیتم در مجموعه‌ها", [fa(data.galleryItems.length)]),
    icon: 'gem',
    tone: 'gallery',
    page: 'collections'
  }];
  const sectionTitle = (title, page) => <div className="section-heading"><h2>{t(title)}</h2><button className="text-button" onClick={() => go(page)}>{t("مشاهده همه")} <Icon name="arrow" size={17} /></button></div>;
  return <>
    <div className="page-intro"><div><p>{t("یک نگاه به خانه")}</p><span>{isLiveMode ? t("خلاصه وضعیت منو، رویدادها و محتوای وب‌سایت سینادیا.") : t("همهٔ بخش‌های سینادیا، مرتب و در دسترس شما.")}</span></div>{!isLiveMode && <span className="demo-pill"><i /> {t("پیش‌نمایش مدیریت محتوا")}</span>}</div>
    <section className="stats-grid" aria-label={t("خلاصه محتوای سایت")}>{stats.map(s => <button className={`stat-card ${s.accent ? 'stat-accent' : ''} ${s.tone ? `stat-${s.tone}` : ''}`} key={s.icon} onClick={() => go(s.page)}><div className="stat-top"><span>{s.title}</span><span className="stat-icon"><Icon name={s.icon} size={25} /></span></div><strong>{fa(s.value)}</strong><div className="stat-note"><span>{s.note}</span><Icon name="arrow" size={18} /></div></button>)}</section>
    <div className="dashboard-middle">
      <section className="surface chart-card"><div className="section-heading"><div><h2>{t("ترکیب منوی خانه")}</h2><p>{t("تعداد آیتم‌ها در هر دسته‌بندی")}</p></div><SelectMenu compact ariaLabel={t("نمایش نمودار")} value={chartMode} onChange={v => {
              setChartMode(v);
              setHighlight(null);
            }} options={[{ value: 'all', label: t("همهٔ آیتم‌ها") }, { value: 'available', label: t("فقط در دسترس") }]} /></div>
        <div className="chart" dir="ltr"><svg viewBox="0 0 600 225" role="img" aria-labelledby="chart-title chart-desc"><title id="chart-title">{t("تعداد آیتم‌های منو به تفکیک دسته")}</title><desc id="chart-desc">{counts.map(c => `${c.name}: ${fa(c.count)}`).join(t("، "))}</desc>{[0, 5, 10, max].filter((v, i, a) => a.indexOf(v) === i).map(v => <g key={v}><line x1="30" y1={185 - v / max * 155} x2="595" y2={185 - v / max * 155} stroke="#e9e4dc" /><text x="17" y={190 - v / max * 155} textAnchor="middle" className="axis-label">{fa(v)}</text></g>)}{counts.map((c, i) => {
              const x = 48 + i * (537 / Math.max(counts.length, 1)),
                width = Math.min(34, 400 / counts.length),
                height = c.count / max * 155;
              return <g key={c.id} tabIndex="0" role="graphics-symbol" aria-label={t("{0}: {1} آیتم", [c.name, fa(c.count)])} onFocus={() => setHighlight(c)} onBlur={() => setHighlight(null)} onMouseEnter={() => setHighlight(c)} onMouseLeave={() => setHighlight(null)}><rect x={x} y={185 - height} width={width} height={height || 2} rx="5" fill={highlight?.id === c.id ? '#344239' : i % 2 ? '#a9b09e' : '#67765f'} /><text x={x + width / 2} y={175 - height} textAnchor="middle" className="chart-value">{fa(c.count)}</text><text x={x + width / 2} y="211" textAnchor="middle" className="axis-label">{c.short}</text></g>;
            })}</svg></div>
        {highlight && <p className="chart-caption" aria-live="polite">{t("{0} · {1} آیتم", [highlight.name, fa(highlight.count)])}</p>}
      </section>
      {event ? <article className="event-feature"><img src={asset('/assets/cafe/images/events-hero-1920-opt-960.webp')} alt={t("فضای هنری و دورهمی خانه سینادیا")} /><div className="event-feature-content"><span className="image-label"><Icon name="calendar" size={16} /> {t("رویداد منتخب خانه")}</span><h2>{event.title}</h2><p>{event.description}</p><span className="event-schedule">{event.dateLabel} <span aria-hidden="true">|</span> <bdi>{event.time}</bdi></span><button className="cream-button" onClick={() => openRecord('events', event)}>{t("مشاهده جزئیات")} <Icon name="arrow" size={17} /></button></div></article> : <section className="surface empty-state"><h2>{t("رویدادی ثبت نشده")}</h2><button className="primary-button" onClick={() => edit('events')}>{t("افزودن رویداد")}</button></section>}
    </div>
    <div className="dashboard-bottom">
      <section className="surface featured-card">{sectionTitle(t("منتخب‌های منوی خانه"), 'menu')}<div className="featured-products">{featured.map(item => <button key={item.id} className="featured-product" onClick={() => openRecord('menu', item)}>{item.image ? <img src={asset(item.image)} alt={item.name} width="150" height="110" /> : <span className="product-image-placeholder"><Icon name="coffee" size={30} /></span>}<strong>{item.name}</strong><small>{data.categories.find(c => c.id === item.category)?.name}</small></button>)}{!featured.length && <p className="empty-inline">{t("با علامت ستاره در منو، آیتم منتخب تعیین کنید.")}</p>}</div></section>
      <section className="surface content-overview">{sectionTitle(t("محتوای خانه در دست شما"), 'content')}<div className="overview-list">{data.content.slice(0, 3).map((item, i) => <button onClick={() => edit('content', item)} key={item.id}><span className={`overview-icon tone-${i}`}><Icon name={['leaf', 'home', 'coffee'][i]} size={21} /></span><span><strong>{item.title}</strong><small>{item.text}</small></span><Icon name="edit" size={17} /></button>)}</div></section>
    </div>
  </>;
}
