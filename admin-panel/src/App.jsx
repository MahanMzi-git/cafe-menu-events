import { useLanguage } from "./i18n/index.js";
import { useEffect, useState } from 'react';
import seed from './data/seed.json';
import Shell from './layouts/Shell.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Management from './pages/Management.jsx';
import Gallery from './pages/Gallery.jsx';
import Content from './pages/Content.jsx';
import Settings from './pages/Settings.jsx';
import RecordEditor from './components/RecordEditor.jsx';
import CategoryManager from './components/CategoryManager.jsx';
import Modal from './components/Modal.jsx';
import Icon from './components/Icon.jsx';
import useRoute from './hooks/useRoute.js';
import './styles/menu.css';
import { asset, fa, nav, normalize, statusLabel } from './services/content.js';
export default function App() {
  const {
    t,
    language
  } = useLanguage();
  const [data, setData] = useState(() => structuredClone(seed)),
    [page, go] = useRoute(),
    [modal, setModal] = useState(null),
    [toast, setToast] = useState('');
  const notify = message => setToast(message);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    document.title = t("{0} | مدیریت سینادیا", [t(nav.find(n => n.id === page)?.label)]);
  }, [page, language]);
  const edit = (type, item, defaults = {}) => setModal({
    mode: 'edit',
    type,
    item,
    defaults
  });
  const details = (type, item) => setModal({
    mode: 'details',
    type,
    item
  });
  function patch(type, id, changes) {
    setData(d => ({
      ...d,
      [type]: d[type].map(x => x.id === id ? {
        ...x,
        ...changes
      } : x)
    }));
    notify('تغییر در پیش‌نمایش اعمال شد.');
  }
  function move(type, id, direction) {
    setData(d => {
      const rows = [...d[type]],
        index = rows.findIndex(x => x.id === id);
      const group = type === 'galleryItems' ? 'collectionId' : type === 'collections' ? 'audience' : null;
      const siblings = group ? rows.map((row, i) => row[group] === rows[index]?.[group] ? i : -1).filter(i => i >= 0) : rows.map((_, i) => i);
      const target = siblings[siblings.indexOf(index) + direction];
      if (target === undefined) return d;
      if (target < 0 || target >= rows.length) return d;
      [rows[index], rows[target]] = [rows[target], rows[index]];
      return {
        ...d,
        [type]: rows
      };
    });
    notify('ترتیب نمایش تغییر کرد.');
  }
  function save(record) {
    const {
      type,
      item
    } = modal;
    if (['categories', 'eventCategories'].includes(type) && data[type].some(c => c.id !== item?.id && normalize(c.name) === normalize(record.name))) {
      notify('این نام دسته‌بندی از قبل وجود دارد.');
      return;
    }
    setData(d => ({
      ...d,
      [type]: item ? d[type].map(x => x.id === item.id ? record : x) : [...d[type], {
        ...record,
        id: `${type}-${crypto.randomUUID()}`,
        sortOrder: d[type].length
      }]
    }));
    setModal(null);
    notify(item ? 'تغییرات در پیش‌نمایش ذخیره شد.' : 'مورد جدید به پیش‌نمایش اضافه شد.');
  }
  function remove(type, item) {
    if (type === 'collections' && data.galleryItems.some(i => i.collectionId === item.id)) {
      notify('ابتدا آیتم‌های این مجموعه را حذف یا به مجموعهٔ دیگری منتقل کنید.');
      return;
    }
    if (['categories', 'eventCategories'].includes(type) && data[type === 'categories' ? 'menu' : 'events'].some(m => m.category === item.id)) {
      setModal(m => ({
        ...m,
        error: type === 'eventCategories' ? t("ابتدا رویدادهای این دسته را به دستهٔ دیگری منتقل کنید.") : t("ابتدا آیتم‌های این دسته را به دستهٔ دیگری منتقل کنید.")
      }));
      return;
    }
    setModal({
      mode: 'delete',
      type,
      item
    });
  }
  const displayItem = modal?.item;
  const displayCollection = modal?.type === 'galleryItems' ? data.collections.find(c => c.id === displayItem?.collectionId) : null;
  return <div className={page === 'collections' ? 'gallery-theme' : page === 'menu' ? 'menu-theme' : undefined}><Shell page={page} go={go} data={data} openRecord={details}>
    {page === 'dashboard' && <Dashboard data={data} go={go} openRecord={details} edit={edit} />}
    {['menu', 'events'].includes(page) && <Management key={page} type={page} data={data} edit={edit} remove={remove} patch={patch} details={details} move={move} manageCategories={() => setModal({
        mode: 'categories',
        categoryType: page === 'events' ? 'eventCategories' : 'categories'
      })} />}
    {page === 'collections' && <Gallery data={data} edit={edit} remove={remove} patch={patch} details={details} move={move} />}
    {page === 'content' && <Content items={data.content} edit={edit} />}
    {page === 'settings' && <Settings settings={data.settings} save={settings => {
        setData(d => ({
          ...d,
          settings
        }));
        notify('اطلاعات مجموعه در پیش‌نمایش ذخیره شد.');
      }} />}
  </Shell>
  {modal?.mode === 'edit' && <RecordEditor key={`${modal.type}-${modal.item?.id || modal.defaults?.collectionId || 'new'}`} type={modal.type} item={modal.item} defaults={modal.defaults} categories={modal.type === 'eventCategories' ? data.eventCategories : data.categories} eventCategories={data.eventCategories} collections={data.collections} onSave={save} onClose={() => setModal(null)} />}
  {modal?.mode === 'delete' && <Modal title={t("حذف از پیش‌نمایش")} small onClose={() => setModal(null)}><div className="delete-content"><span className="delete-icon"><Icon name="trash" size={28} /></span><p>{t("حذف «{0}»؟", [displayItem.name || displayItem.title])}</p><small>{t("این تغییر فقط در همین نشست است و روی سایت اصلی اثری ندارد.")}</small><div className="form-actions"><button className="danger-button" onClick={() => {
            setData(d => ({
              ...d,
              [modal.type]: d[modal.type].filter(x => x.id !== displayItem.id)
            }));
            setModal(null);
            notify('از پیش‌نمایش حذف شد.');
          }}>{t("حذف مورد")}</button><button className="secondary-button" onClick={() => setModal(null)}>{t("انصراف")}</button></div></div></Modal>}
  {modal?.mode === 'details' && <Modal title={displayItem.name || displayItem.title} onClose={() => setModal(null)}><div className="detail-content">{displayItem.image && <img className="detail-image" src={asset(displayItem.image)} alt={displayItem.alt || displayItem.name || displayItem.title} />}<p>{displayItem.description || displayItem.text || t("توضیحی برای این آیتم در منبع ثبت نشده است.")}</p>{modal.type === 'galleryItems' && displayCollection && <dl><div><dt>{t("بخش")}</dt><dd>{displayCollection.audience === 'women' ? t("زنانه") : t("مردانه")}</dd></div><div><dt>{t("مجموعه")}</dt><dd>{displayCollection.name}</dd></div></dl>}{modal.type === 'menu' && <dl><div><dt>{t("دسته‌بندی")}</dt><dd>{data.categories.find(c => c.id === displayItem.category)?.name}</dd></div><div><dt>{t("قیمت منبع")}</dt><dd><bdi>{displayItem.price}</bdi></dd></div><div><dt>{t("دسترسی نمایشی")}</dt><dd>{displayItem.available ? t("در دسترس") : t("ناموجود")}</dd></div></dl>}{modal.type === 'events' && <dl><div><dt>{t("تاریخ منبع")}</dt><dd>{displayItem.dateLabel}</dd></div><div><dt>{t("ساعت")}</dt><dd><bdi>{displayItem.time}</bdi></dd></div><div><dt>{t("تاریخ دقیق")}</dt><dd>{displayItem.date || t("سال در منبع مشخص نشده")}</dd></div></dl>}{displayItem.status && <p className="badge">{statusLabel(displayItem.status)}</p>}<p className="form-note">{t("اطلاعات این پنجره از پیش‌نمایش محلی است.")}</p><button className="primary-button" onClick={() => edit(modal.type, displayItem)}>{t("ویرایش")} <Icon name="edit" size={17} /></button></div></Modal>}
  {modal?.mode === 'categories' && <CategoryManager categoryType={modal.categoryType || 'categories'} categories={data[modal.categoryType || 'categories']} records={data[modal.categoryType === 'eventCategories' ? 'events' : 'menu']} error={modal.error} edit={edit} remove={remove} move={move} onClose={() => setModal(null)} />}
  <div className={`toast ${toast ? 'visible' : ''}`} role="status" aria-live="polite">{toast && <><Icon name="check" size={19} />{t(toast)}<button aria-label={t("بستن پیام")} onClick={() => setToast('')}><Icon name="close" size={16} /></button></>}</div>
  </div>;
}
