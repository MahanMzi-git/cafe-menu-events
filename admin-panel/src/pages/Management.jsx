import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { asset, fa, normalize, statusLabel } from '../services/content.js';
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
  manageCategories
}) {
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all');
  const items = data[type];
  useEffect(() => {
    const categories = type === 'menu' ? data.categories : data.eventCategories;
    if (filter !== 'all' && !(type === 'events' && filter === 'draft') && !categories.some(category => category.id === filter)) setFilter('all');
  }, [filter, type, data.categories, data.eventCategories]);
  const choices = type === 'menu' ? data.categories : [...data.eventCategories, { id: 'draft', name: 'پیش‌نویس' }];
  const shown = items.filter(x => normalize(`${x.name || x.title} ${x.description || ''}`).includes(normalize(query)) && (filter === 'all' || x.category === filter || x.audience === filter || x.status === filter));
  return <><div className="management-title"><div><h2>{names[type]}</h2><p>{type === 'menu' ? 'طعم‌ها، قیمت‌ها و منتخب‌های خانه را مرتب کنید.' : type === 'events' ? 'قرارهای هنری خانه، با جزئیات کامل.' : 'مدیریت مجموعه‌ها و تصاویر؛ هماهنگی موجودی با گالری است.'}</p></div><button className="primary-button" onClick={() => edit(type)}><Icon name="plus" size={18} /> افزودن {singular[type]}</button></div>
    <section className="surface management-surface"><div className="management-toolbar"><label className="list-search"><Icon name="search" size={20} /><span className="sr-only">جست‌وجو در {names[type]}</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder={`جست‌وجوی ${singular[type]}…`} /></label><label><span className="sr-only">فیلتر دسته‌بندی</span><select aria-label="فیلتر دسته‌بندی" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">همهٔ {type === 'collections' ? 'مجموعه‌ها' : 'دسته‌ها'}</option>{choices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>{['menu', 'events'].includes(type) && <button className="secondary-button" onClick={manageCategories}><Icon name="grid" size={17} /> دسته‌بندی‌ها</button>}</div>
      <div className="list-summary" role="status"><span>{fa(shown.length)} {singular[type]}</span><small>تغییرات موقت در همین نشست</small></div>
      {shown.length ? <div className={`record-list ${type === 'menu' ? 'menu-records' : 'visual-records'}`}>{shown.map(item => <article className="record-row" key={item.id}><button className="record-image" onClick={() => details(type, item)} aria-label={`جزئیات ${item.name || item.title}`}>{item.image ? <img src={asset(item.image)} alt="" width="100" height="100" loading="lazy" /> : <Icon name="image" />}</button><div className="record-copy"><button className="record-name" onClick={() => details(type, item)}>{item.name || item.title}</button><p>{type === 'menu' ? data.categories.find(c => c.id === item.category)?.name : type === 'events' ? `${item.dateLabel} · ${item.time}` : item.audience === 'women' ? 'مجموعهٔ زنانه' : 'مجموعهٔ مردانه'}</p>{type === 'menu' ? <span className="source-price"><bdi>{item.price}</bdi> <small>قیمت منبع</small></span> : <span className={`badge ${item.status === 'draft' ? 'badge-draft' : ''}`}>{statusLabel(item.status)}</span>}</div><div className="record-controls">{type === 'menu' && <><button className={`star-button icon-button ${item.featured ? 'is-featured' : ''}`} onClick={() => patch(type, item.id, {
                featured: !item.featured
              })} aria-pressed={item.featured} aria-label={`منتخب کردن ${item.name}`}><Icon name="star" size={19} /></button><button className={`availability ${!item.available ? 'unavailable' : ''}`} onClick={() => patch(type, item.id, {
                available: !item.available
              })} aria-pressed={item.available} aria-label={`دسترسی ${item.name}`}>{item.available ? 'در دسترس' : 'ناموجود'}</button></>}{type !== 'menu' && <button className="secondary-button compact-button" onClick={() => patch(type, item.id, {
              status: item.status === 'published' ? 'draft' : 'published'
            })}>{item.status === 'published' ? 'پیش‌نویس کردن' : 'انتشار نمایشی'}</button>}<div className="row-actions"><button className="icon-button" onClick={() => move(type, item.id, -1)} disabled={items.indexOf(item) === 0} aria-label={`بالا بردن ${item.name || item.title}`}><Icon name="up" size={17} /></button><button className="icon-button" onClick={() => move(type, item.id, 1)} disabled={items.indexOf(item) === items.length - 1} aria-label={`پایین بردن ${item.name || item.title}`}><Icon name="down" size={17} /></button><button className="icon-button" onClick={() => edit(type, item)} aria-label={`ویرایش ${item.name || item.title}`}><Icon name="edit" size={18} /></button><button className="icon-button danger-text" onClick={() => remove(type, item)} aria-label={`حذف ${item.name || item.title}`}><Icon name="trash" size={18} /></button></div></div></article>)}</div> : <div className="empty-state"><Icon name="search" size={34} /><h3>موردی پیدا نشد</h3><p>عبارت یا دسته‌بندی دیگری را امتحان کنید.</p><button className="secondary-button" onClick={() => {
          setQuery('');
          setFilter('all');
        }}>پاک کردن فیلترها</button></div>}
    </section></>;
}
