import FilterBar from '../components/FilterBar.jsx';
import { useLanguage } from "../i18n/index.js";
import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import SelectMenu from '../components/SelectMenu.jsx';
import { asset, fa, normalize, statusLabel } from '../services/content.js';
import '../styles/gallery.css';
const audienceNames = {
  women: 'زنانه',
  men: 'مردانه'
};
const readLocation = () => {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  return {
    audience: params.get('audience') === 'men' ? 'men' : 'women',
    collectionId: params.get('collection') || ''
  };
};
const getObjectPosition = (col) =>
  col?.focalPosition || (typeof col?.position === 'string' ? col.position : '50% 50%');

export default function Gallery({
  data,
  edit,
  remove,
  patch,
  details,
  move,
  isLiveMode = false
}) {
  const {
    t
  } = useLanguage();
  const [selection, setSelection] = useState(readLocation);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  useEffect(() => {
    const update = () => {
      setSelection(readLocation());
      setQuery('');
      setStatus('all');
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const active = data.collections.find(c => String(c.id) === String(selection.collectionId));
  const audience = active?.audience || selection.audience;
  const items = data.galleryItems;
  const navigate = (nextAudience, collectionId = '') => {
    const params = new URLSearchParams({
      audience: nextAudience
    });
    if (collectionId !== '' && collectionId !== null && collectionId !== undefined) {
      params.set('collection', String(collectionId));
    }
    location.hash = `/collections?${params}`;
  };
  const allChildren = active ? items.filter(i => String(i.collectionId) === String(active.id)) : [];
  const shownItems = allChildren.filter(i => normalize(`${i.name} ${i.description}`).includes(normalize(query)) && (status === 'all' || i.status === status));
  const collections = data.collections.filter(c => c.audience === audience && (status === 'all' || c.status === status) && (normalize(`${c.name} ${c.title}`).includes(normalize(query)) || items.some(i => String(i.collectionId) === String(c.id) && normalize(i.name).includes(normalize(query)))));
  const counts = key => ({
    collections: data.collections.filter(c => c.audience === key).length,
    items: items.filter(i => data.collections.some(c => String(c.id) === String(i.collectionId) && c.audience === key)).length
  });
  const addItem = () => edit('galleryItems', null, {
    collectionId: active.id
  });
  return <>
    <div className={`management-title ${active ? 'gallery-item-title' : ''}`}><div>
      {active && <button className="text-button gallery-back" onClick={() => navigate(audience)}><Icon name="arrow" size={17} /> {t("همهٔ مجموعه‌های")} {t(audienceNames[audience])}</button>}
      <h2>{active ? `${active.name} ${t(audienceNames[audience])}` : t("گالری زیورآلات")}</h2>
      <p>{active ? (isLiveMode ? t("مشخصات این مجموعه را می‌توانید از دکمهٔ ویرایش مجموعه به‌روزرسانی کنید.") : t("آیتم‌های این مجموعه را جداگانه اضافه و مدیریت کنید.")) : t("زنانه و مردانه؛ مجموعه‌ها و آیتم‌های هر کدام، در جای خود.")}</p>
    </div>{(!active || !isLiveMode) && <button className="primary-button" onClick={active ? addItem : () => edit('collections', null, {
        audience
      })}><Icon name="plus" size={18} />{active ? t("افزودن آیتم گالری") : t("افزودن مجموعه")}</button>}</div>
    {!active ? <>
      <div className="gallery-audiences" role="tablist" aria-label={t("بخش گالری")}>{Object.entries(audienceNames).map(([key, label], index) => {
          const count = counts(key);
          return <button key={key} type="button" role="tab" id={`audience-${key}`} aria-selected={audience === key} aria-controls="gallery-collections" tabIndex={audience === key ? 0 : -1} onClick={() => navigate(key)} onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 'women' : event.key === 'End' ? 'men' : index === 0 ? 'men' : 'women';
            navigate(next);
            document.getElementById(`audience-${next}`)?.focus();
          }}><span>{t(label)}</span><small>{fa(count.collections)} {t("مجموعه")} <span aria-hidden="true">·</span> {fa(count.items)} {t("آیتم")}</small></button>;
        })}</div>
      <section className="surface management-surface" id="gallery-collections" role="tabpanel" aria-labelledby={`audience-${audience}`}>
        <FilterBar name="فیلتر مجموعه‌ها" query={query} onQuery={setQuery}
          items={[{ label: 'وضعیت', value: { published: 'منتشرشده', draft: 'پیش‌نویس' }[status], remove: () => setStatus('all') }]}
          onReset={() => setStatus('all')} search={<label className="list-search"><Icon name="search" size={20} /><span className="sr-only">{t("جست‌وجوی مجموعه یا آیتم")}</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t("نام مجموعه یا آیتم را جست‌وجو کنید…")} /></label>}>
          <SelectMenu compact ariaLabel="وضعیت مجموعه" value={status} onChange={setStatus} options={[
            { value: 'all', label: 'همهٔ وضعیت‌ها' }, { value: 'published', label: 'منتشرشده' }, { value: 'draft', label: 'پیش‌نویس' },
          ]} />
        </FilterBar>
        <div className="list-summary" role="status"><span>{fa(collections.length)} {t("مجموعهٔ")} {t(audienceNames[audience])}</span><small>{t("هر مجموعه می‌تواند چندین آیتم داشته باشد")}</small></div>
        <div className="gallery-collection-grid">{collections.map(collection => {
            const children = items.filter(i => String(i.collectionId) === String(collection.id));
            return <article className="gallery-collection" key={collection.id} data-collection-id={collection.id}>
            <button className="gallery-cover" onClick={() => navigate(audience, collection.id)} aria-label={t("باز کردن {0} {1}", [collection.name, t(audienceNames[audience])])}>
              {collection.image ? <img src={asset(collection.image)} alt={collection.alt || ''} style={{
                  objectPosition: getObjectPosition(collection)
                }} loading="lazy" /> : <Icon name="gem" size={38} />}
              <span>{fa(children.length)} {t("آیتم")}</span>
            </button>
            <div className="gallery-collection-copy"><h3><button onClick={() => navigate(audience, collection.id)}>{collection.name}</button></h3><span className={`badge ${collection.status === 'draft' ? 'badge-draft' : ''}`}>{statusLabel(collection.status)}</span></div>
            <div className="gallery-collection-actions"><button className="text-button" onClick={() => navigate(audience, collection.id)}>{t("مدیریت آیتم‌ها")} <Icon name="arrow" size={17} /></button><details className="gallery-more" onKeyDown={e => {
                  if (e.key === 'Escape') e.currentTarget.open = false;
                }}><summary className="icon-button" aria-label={t("گزینه‌های {0} {1}", [collection.name, t(audienceNames[audience])])}><Icon name="more" size={20} /></summary><div>
              <button onClick={() => edit('collections', collection)} aria-label={t("ویرایش مجموعه {0} {1}", [collection.name, t(audienceNames[audience])])}><Icon name="edit" size={17} /> {t("ویرایش مجموعه")}</button>
              <button disabled={data.collections.filter(c => c.audience === audience).indexOf(collection) === 0} onClick={() => move('collections', collection.id, -1)} aria-label={t("بالا بردن مجموعه {0}", [collection.name])}><Icon name="up" size={17} /> {t("بالاتر")}</button>
              <button disabled={data.collections.filter(c => c.audience === audience).indexOf(collection) === data.collections.filter(c => c.audience === audience).length - 1} onClick={() => move('collections', collection.id, 1)} aria-label={t("پایین بردن مجموعه {0}", [collection.name])}><Icon name="down" size={17} /> {t("پایین‌تر")}</button>
              <button className="danger-text" onClick={() => remove('collections', collection)} aria-label={t("حذف مجموعه {0} {1}", [collection.name, t(audienceNames[audience])])}><Icon name="trash" size={17} /> {t("حذف مجموعه")}</button>
            </div></details></div>
          </article>;
          })}</div>
        {!collections.length && <div className="empty-state"><Icon name="gem" size={34} /><h3>{query ? t("مجموعه‌ای پیدا نشد") : t("هنوز مجموعه‌ای در این بخش نیست")}</h3>{query ? <button className="secondary-button" onClick={() => setQuery('')}>{t("پاک کردن جست‌وجو")}</button> : <button className="primary-button" onClick={() => edit('collections', null, {
            audience
          })}>{t("افزودن مجموعه")}</button>}</div>}
      </section>
    </> : <>
      <section className="surface gallery-summary" aria-label={t("خلاصه مجموعه")}>
        {active.image && <img src={asset(active.image)} alt="" width="84" height="84" style={{ objectPosition: getObjectPosition(active) }} />}
        <div><h3>{active.title || active.name}</h3><p>{active.description}</p><span>{fa(allChildren.length)} {t("آیتم")} <span aria-hidden="true">·</span> {fa(allChildren.filter(i => i.status === 'published').length)} {t("منتشرشده")}</span></div>
        <button className="secondary-button" aria-label={t("ویرایش مجموعه")} onClick={() => edit('collections', active)}><span>{t("ویرایش مجموعه")}</span><Icon name="edit" size={16} /></button>
      </section>
      <section className="surface management-surface gallery-item-surface">{isLiveMode ? <div className="empty-state" role="status"><Icon name="gem" size={36} /><h3>{t("مدیریت آیتم‌های گالری در نسخهٔ زنده هنوز فعال نشده است")}</h3><p>{t("فعلاً می‌توانید مشخصات، تصویر جلد و وضعیت انتشار خود مجموعه را از دکمهٔ «ویرایش مجموعه» مدیریت کنید.")}</p></div> : <><div className="management-toolbar">
        <label className="list-search"><Icon name="search" size={20} /><span className="sr-only">{t("جست‌وجوی آیتم‌های مجموعه")}</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t("جست‌وجو در آیتم‌های این مجموعه…")} /></label>
        <SelectMenu compact ariaLabel={t("وضعیت آیتم گالری")} value={status} onChange={setStatus} options={[{ value: 'all', label: t("همهٔ وضعیت‌ها") }, { value: 'published', label: t("منتشرشده") }, { value: 'draft', label: t("پیش‌نویس") }]} />
      </div><div className="list-summary" role="status"><span>{fa(shownItems.length)} {t("آیتم در این مجموعه")}</span><small>{t("تغییرات موقت در همین نشست")}</small></div>
      <div className="gallery-item-list">{shownItems.map(item => <article className="record-row gallery-item-row" key={item.id} data-item-id={item.id}>
        <button className="record-image" aria-label={t("جزئیات {0}", [item.name])} onClick={() => details('galleryItems', item)}>{item.image ? <img src={asset(item.image)} alt="" loading="lazy" /> : <Icon name="gem" size={28} />}</button>
        <div className="record-copy"><button className="record-name" onClick={() => details('galleryItems', item)}>{item.name}</button><p>{item.description || t("توضیحی وارد نشده است.")}</p><span className={`badge ${item.status === 'draft' ? 'badge-draft' : ''}`}>{statusLabel(item.status)}</span></div>
        <div className="record-controls"><button className="secondary-button compact-button" onClick={() => patch('galleryItems', item.id, {
                status: item.status === 'published' ? 'draft' : 'published'
              })}>{item.status === 'published' ? t("پیش‌نویس کردن") : t("انتشار نمایشی")}</button><div className="row-actions">
          <button className="icon-button" disabled={allChildren.indexOf(item) === 0} aria-label={t("بالا بردن {0}", [item.name])} onClick={() => move('galleryItems', item.id, -1)}><Icon name="up" size={17} /></button>
          <button className="icon-button" disabled={allChildren.indexOf(item) === allChildren.length - 1} aria-label={t("پایین بردن {0}", [item.name])} onClick={() => move('galleryItems', item.id, 1)}><Icon name="down" size={17} /></button>
          <button className="icon-button" aria-label={t("ویرایش {0}", [item.name])} onClick={() => edit('galleryItems', item)}><Icon name="edit" size={18} /></button>
          <button className="icon-button danger-text" aria-label={t("حذف {0}", [item.name])} onClick={() => remove('galleryItems', item)}><Icon name="trash" size={18} /></button>
        </div></div>
      </article>)}</div>
      {!shownItems.length && <div className="empty-state"><Icon name="gem" size={36} /><h3>{allChildren.length ? t("آیتمی با این فیلتر پیدا نشد") : t("اولین آیتم این مجموعه را اضافه کنید")}</h3><p>{allChildren.length ? t("نام یا وضعیت دیگری را امتحان کنید.") : t("نام، توضیحات و تصویر هر زیور را جداگانه ثبت کنید.")}</p><button className={allChildren.length ? 'secondary-button' : 'primary-button'} onClick={allChildren.length ? () => {
            setQuery('');
            setStatus('all');
          } : addItem}>{allChildren.length ? t("پاک کردن فیلترها") : t("افزودن اولین آیتم")}</button></div>}</>}
      </section>
    </>}
  </>;
}
