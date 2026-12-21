import { useLanguage } from "../i18n/index.js";
import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pagination from '../components/Pagination.jsx';
import SelectMenu from '../components/SelectMenu.jsx';
import { asset, fa, formatTomanEN, normalize, statusLabel } from '../services/content.js';
const PAGE_SIZE = 12;
const names = {
  menu: 'منوی کافه',
  events: 'رویدادهای خانه',
  collections: 'گالری زیورآلات'
};
const singular = {
  menu: 'آیتم',
  events: 'رویداد',
  collections: 'مجموعه'
};
export default function Management({
  type,
  data,
  edit,
  remove,
  patch,
  details,
  move,
  manageCategories,
  isLiveMode = false
  liveMode = false
}) {
  const {
    t
  } = useLanguage();
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [page, setPage] = useState(1);
  const items = data[type];
  const canReorder = !(isLiveMode && type === 'events');
  useEffect(() => {
    const categories = type === 'menu' ? data.categories : data.eventCategories;
    if (filter !== 'all' && !(type === 'events' && filter === 'draft') && !categories.some(category => String(category.id) === String(filter))) setFilter('all');
  }, [filter, type, data.categories, data.eventCategories]);
  useEffect(() => {
    setPage(1);
  }, [query, filter, type]);
  const choices = type === 'menu' ? data.categories : [...data.eventCategories, {
    id: 'draft',
    name: t("پیش‌نویس")
  }];
  const shown = items.filter(x => normalize(`${x.name || x.title} ${x.description || ''}`).includes(normalize(query)) && (filter === 'all' || String(x.category) === String(filter) || x.audience === filter || x.status === filter));
  return <><div className="management-title"><div><h2>{t(names[type])}</h2><p>{type === 'menu' ? t("طعم‌ها، قیمت‌ها و منتخب‌های خانه را مرتب کنید.") : type === 'events' ? t("قرارهای هنری خانه، با جزئیات کامل.") : t("مدیریت مجموعه‌ها و تصاویر؛ هماهنگی موجودی با گالری است.")}</p></div><button className="primary-button" onClick={() => edit(type)}><Icon name="plus" size={18} /> {t("افزودن")} {t(singular[type])}</button></div>
    <section className="surface management-surface"><div className="management-toolbar"><label className="list-search"><Icon name="search" size={20} /><span className="sr-only">{t("جست‌وجو در")} {t(names[type])}</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t("جست‌وجوی {0}…", [t(singular[type])])} /></label><label><span className="sr-only">{t("فیلتر دسته‌بندی")}</span><select aria-label={t("فیلتر دسته‌بندی")} value={filter} onChange={e => setFilter(e.target.value)}><option value="all">{t("همهٔ")} {type === 'collections' ? t("مجموعه‌ها") : t("دسته‌ها")}</option>{choices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>{['menu', 'events'].includes(type) && <button className="secondary-button" onClick={manageCategories}><Icon name="grid" size={17} /> {t("دسته‌بندی‌ها")}</button>}</div>
      <div className="list-summary" role="status"><span>{fa(shown.length)} {t(singular[type])}</span><small>{t("تغییرات موقت در همین نشست")}</small></div>
      {shown.length ? <div className={`record-list ${type === 'menu' ? 'menu-records' : 'visual-records'}`}>{shown.map(item => <article className="record-row" key={item.id}><button className="record-image" onClick={() => details(type, item)} aria-label={t("جزئیات {0}", [item.name || item.title])}>{item.image ? <img src={asset(item.image)} alt="" width="100" height="100" loading="lazy" /> : <Icon name="image" />}</button><div className="record-copy"><button className="record-name" onClick={() => details(type, item)}>{item.name || item.title}</button><p>{type === 'menu' ? data.categories.find(c => String(c.id) === String(item.category))?.name : type === 'events' ? `${item.dateLabel} · ${item.time}` : item.audience === 'women' ? t("مجموعهٔ زنانه") : t("مجموعهٔ مردانه")}</p>{type === 'menu' ? <span className="source-price"><bdi>{item.price}</bdi> <small>{t("قیمت منبع")}</small></span> : <span className={`badge ${item.status === 'draft' ? 'badge-draft' : ''}`}>{statusLabel(item.status)}</span>}</div><div className="record-controls">{type === 'menu' && <><button className={`star-button icon-button ${item.featured ? 'is-featured' : ''}`} onClick={() => patch(type, item.id, {
  const shown = items.filter(x => normalize(`${x.name || x.title} ${x.description || ''}`).includes(normalize(query)) && (filter === 'all' || String(x.category) === String(filter) || String(x.audience) === String(filter) || String(x.status) === String(filter)));
  const totalPages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedShown = shown.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  return <><div className="management-title"><div><h2>{t(names[type])}</h2><p>{type === 'menu' ? t("طعم‌ها، قیمت‌ها و منتخب‌های خانه را مرتب کنید.") : type === 'events' ? t("قرارهای هنری خانه، با جزئیات کامل.") : t("مدیریت مجموعه‌ها و تصاویر؛ هماهنگی موجودی با گالری است.")}</p></div><button className="primary-button" onClick={() => edit(type)}><Icon name="plus" size={18} /> {t("افزودن")} {t(singular[type])}</button></div>
    <section className="surface management-surface"><div className="management-toolbar"><label className="list-search"><Icon name="search" size={20} /><span className="sr-only">{t("جست‌وجو در")} {t(names[type])}</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t("جست‌وجوی {0}…", [t(singular[type])])} /></label><SelectMenu compact ariaLabel={t("فیلتر دسته‌بندی")} value={filter} onChange={setFilter} options={[{ value: 'all', label: `${t("همهٔ")} ${type === 'collections' ? t("مجموعه‌ها") : t("دسته‌ها")}` }, ...choices.map(c => ({ value: String(c.id), label: c.name }))]} />{['menu', 'events'].includes(type) && <button className="secondary-button" onClick={manageCategories}><Icon name="grid" size={17} /> {t("دسته‌بندی‌ها")}</button>}</div>
      <div className="list-summary" role="status"><span>{fa(shown.length)} {t(singular[type])}</span><small>{liveMode ? t("ذخیره زنده در سرور") : t("تغییرات موقت در همین نشست")}</small></div>
      {shown.length ? <><div className={`record-list ${type === 'menu' ? 'menu-records' : 'visual-records'}`}>{pagedShown.map(item => <article className="record-row" key={item.id}><button className="record-image" onClick={() => details(type, item)} aria-label={t("جزئیات {0}", [item.name || item.title])}>{item.image ? <img src={asset(item.image)} alt="" width="100" height="100" loading="lazy" /> : <Icon name="image" />}</button><div className="record-copy"><button className="record-name" onClick={() => details(type, item)}>{item.name || item.title}</button><p>{type === 'menu' ? data.categories.find(c => String(c.id) === String(item.category))?.name : type === 'events' ? `${item.dateLabel} · ${item.time}` : item.audience === 'women' ? t("مجموعهٔ زنانه") : t("مجموعهٔ مردانه")}</p>{type === 'menu' ? <span className="source-price"><bdi dir="ltr">{formatTomanEN(item.price)}</bdi> <small>تومان</small></span> : <span className={`badge ${item.status === 'draft' ? 'badge-draft' : ''}`}>{statusLabel(item.status)}</span>}</div><div className="record-controls">{type === 'menu' && <><button className={`star-button icon-button ${item.featured ? 'is-featured' : ''}`} onClick={() => patch(type, item.id, {
                featured: !item.featured
              })} aria-pressed={item.featured} aria-label={t("منتخب کردن {0}", [item.name])}><Icon name="star" size={19} /></button><button className={`availability ${!item.available ? 'unavailable' : ''}`} onClick={() => patch(type, item.id, {
                available: !item.available
              })} aria-pressed={item.available} aria-label={t("دسترسی {0}", [item.name])}>{item.available ? t("در دسترس") : t("ناموجود")}</button></>}{type !== 'menu' && <button className="secondary-button compact-button" onClick={() => patch(type, item.id, {
              status: item.status === 'published' ? 'draft' : 'published'
            })}>{item.status === 'published' ? t("پیش‌نویس کردن") : t("انتشار نمایشی")}</button>}<div className="row-actions">{canReorder && <><button className="icon-button" onClick={() => move(type, item.id, -1)} disabled={items.indexOf(item) === 0} aria-label={t("بالا بردن {0}", [item.name || item.title])}><Icon name="up" size={17} /></button><button className="icon-button" onClick={() => move(type, item.id, 1)} disabled={items.indexOf(item) === items.length - 1} aria-label={t("پایین بردن {0}", [item.name || item.title])}><Icon name="down" size={17} /></button></>}<button className="icon-button" onClick={() => edit(type, item)} aria-label={t("ویرایش {0}", [item.name || item.title])}><Icon name="edit" size={18} /></button><button className="icon-button danger-text" onClick={() => remove(type, item)} aria-label={t("حذف {0}", [item.name || item.title])}><Icon name="trash" size={18} /></button></div></div></article>)}</div> : <div className="empty-state"><Icon name="search" size={34} /><h3>{t("موردی پیدا نشد")}</h3><p>{t("عبارت یا دسته‌بندی دیگری را امتحان کنید.")}</p><button className="secondary-button" onClick={() => {
            })}>{item.status === 'published' ? t("پیش‌نویس کردن") : t("انتشار نمایشی")}</button>}<div className="row-actions"><button className="icon-button" onClick={() => move(type, item.id, -1)} disabled={items.indexOf(item) === 0} aria-label={t("بالا بردن {0}", [item.name || item.title])}><Icon name="up" size={17} /></button><button className="icon-button" onClick={() => move(type, item.id, 1)} disabled={items.indexOf(item) === items.length - 1} aria-label={t("پایین بردن {0}", [item.name || item.title])}><Icon name="down" size={17} /></button><button className="icon-button" onClick={() => edit(type, item)} aria-label={t("ویرایش {0}", [item.name || item.title])}><Icon name="edit" size={18} /></button><button className="icon-button danger-text" onClick={() => remove(type, item)} aria-label={t("حذف {0}", [item.name || item.title])}><Icon name="trash" size={18} /></button></div></div></article>)}</div><Pagination page={safePage} totalItems={shown.length} pageSize={PAGE_SIZE} onPageChange={setPage} label={t("صفحه‌بندی {0}", [t(names[type])])} /></> : <div className="empty-state"><Icon name="search" size={34} /><h3>{t("موردی پیدا نشد")}</h3><p>{t("عبارت یا دسته‌بندی دیگری را امتحان کنید.")}</p><button className="secondary-button" onClick={() => {
          setQuery('');
          setFilter('all');
        }}>{t("پاک کردن فیلترها")}</button></div>}
    </section></>;
}
