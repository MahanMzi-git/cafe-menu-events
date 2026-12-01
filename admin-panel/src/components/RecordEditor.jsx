import { useRef, useState } from 'react';
import Modal from './Modal.jsx';
import Icon from './Icon.jsx';
import { asset, digits, normalize } from '../services/content.js';
const labels = {
  menu: 'آیتم منو',
  events: 'رویداد',
  collections: 'مجموعه',
  galleryItems: 'آیتم گالری',
  categories: 'دسته‌بندی',
  eventCategories: 'دسته‌بندی رویداد',
  content: 'محتوا'
};
export default function RecordEditor({
  type,
  item,
  categories,
  eventCategories,
  collections,
  defaults,
  onSave,
  onClose
}) {
  const [form, setForm] = useState(() => ({
    name: '',
    title: '',
    description: '',
    category: type === 'events' ? eventCategories[0]?.id || '' : type === 'collections' ? 'custom' : categories[0]?.id || '',
    price: '',
    image: '',
    available: true,
    featured: false,
    audience: 'women',
    status: 'draft',
    date: '',
    dateLabel: '',
    time: '',
    text: '',
    collectionId: '',
    ...defaults,
    ...item
  }));
  const [errors, setErrors] = useState({}),
    [imageError, setImageError] = useState(''),
    [reading, setReading] = useState(false);
  const formRef = useRef(null),
    fileVersion = useRef(0);
  const set = (key, value) => {
    setForm(f => ({
      ...f,
      [key]: value
    }));
    setErrors(e => ({
      ...e,
      [key]: ''
    }));
  };
  const namedTitle = ['events', 'content'].includes(type),
    hasImage = ['menu', 'events', 'collections', 'galleryItems'].includes(type);
  const field = (key, label, options = {}) => <label className={options.wide ? 'field full-field' : 'field'} key={key}>{label}{options.textarea ? <textarea name={key} aria-label={label} value={form[key] || ''} onChange={e => set(key, e.target.value)} rows={options.rows || 3} maxLength={2000} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `error-${key}` : undefined} /> : <input name={key} aria-label={label} type={options.type || 'text'} inputMode={options.inputMode} value={form[key] || ''} onChange={e => set(key, e.target.value)} maxLength={options.maxLength || 200} dir={options.dir} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `error-${key}` : undefined} />}{errors[key] && <small id={`error-${key}`} className="field-error">{errors[key]}</small>}</label>;
  async function upload(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setImageError('تصویر JPG، PNG یا WebP تا ۲ مگابایت انتخاب کنید.');
      e.target.value = '';
      return;
    }
    const version = ++fileVersion.current;
    setReading(true);
    setImageError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (version === fileVersion.current) {
        set('image', reader.result);
        setReading(false);
      }
    };
    reader.onerror = () => {
      setReading(false);
      setImageError('خواندن تصویر ممکن نشد؛ دوباره انتخاب کنید.');
    };
    reader.readAsDataURL(file);
  }
  function submit(e) {
    e.preventDefault();
    const next = {},
      key = namedTitle ? 'title' : 'name';
    if (!form[key].trim()) next[key] = 'این عنوان را وارد کنید.';
    if (type === 'galleryItems' && !collections.some(c => c.id === form.collectionId)) next.collectionId = 'مجموعهٔ این آیتم را انتخاب کنید.';
    if (['categories', 'eventCategories'].includes(type) && categories.some(c => c.id !== item?.id && normalize(c.name) === normalize(form.name))) next.name = 'این نام دسته‌بندی از قبل وجود دارد.';
    if (type === 'menu' && (!/^\d+(\.\d+)?$/.test(digits(form.price)) || Number(digits(form.price)) <= 0)) next.price = 'یک قیمت بیشتر از صفر بنویسید.';
    if (type === 'menu' && !categories.some(c => c.id === form.category)) next.category = 'دسته‌بندی را انتخاب کنید.';
    if (type === 'events' && !eventCategories.some(c => c.id === form.category)) next.category = 'دسته‌بندی رویداد را انتخاب کنید.';
    if (type === 'events' && !form.dateLabel.trim() && !form.date) next.dateLabel = 'برچسب تاریخ یا تاریخ دقیق را وارد کنید.';
    if (type === 'events' && !form.time) next.time = 'ساعت رویداد را وارد کنید.';
    if (type === 'content' && !form.text.trim()) next.text = 'متن این بخش را وارد کنید.';
    setErrors(next);
    if (Object.keys(next).length) {
      requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    const record = {
      ...form,
      [key]: form[key].trim()
    };
    if (type === 'collections' && !record.title.trim()) record.title = record.name;
    if (type === 'events' && form.date && !form.dateLabel.trim()) record.dateLabel = new Intl.DateTimeFormat('fa-IR', {
      dateStyle: 'long'
    }).format(new Date(`${form.date}T12:00:00`));
    onSave(record);
  }
  return <Modal title={`${item ? 'ویرایش' : 'افزودن'} ${labels[type]}`} onClose={onClose} small={['categories', 'eventCategories'].includes(type)}><form className="record-form" onSubmit={submit} ref={formRef} noValidate><p className="form-note">تغییرات این فرم فقط در نسخهٔ نمایشی اعمال می‌شوند.</p><div className="form-fields">
    {field(namedTitle ? 'title' : 'name', type === 'content' ? 'عنوان بخش' : 'نام', {
          wide: true
        })}
    {type === 'menu' && <><label className="field">دسته‌بندی<select value={form.category} name="category" onChange={e => set('category', e.target.value)} aria-invalid={!!errors.category}>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>{errors.category && <small className="field-error">{errors.category}</small>}</label>{field('price', 'قیمت، مطابق مقدار منبع', {
            inputMode: 'decimal'
          })}<p className="full-field field-help">مقدار فعلی منبع حفظ می‌شود. مقیاس قیمت‌ها پیش از اتصال باید تأیید شود.</p></>}
    {type === 'events' && <><label className="field">دسته‌بندی<select aria-label="دسته‌بندی رویداد" name="category" value={form.category} onChange={e => set('category', e.target.value)} aria-invalid={!!errors.category} aria-describedby={errors.category ? 'error-category' : undefined}><option value="">انتخاب دسته‌بندی</option>{eventCategories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>{errors.category && <small className="field-error" id="error-category">{errors.category}</small>}</label>{field('time', 'ساعت رویداد', {
            type: 'time',
            dir: 'ltr'
          })}{field('dateLabel', 'برچسب تاریخ', {
            wide: true
          })}{field('date', 'تاریخ دقیق، در صورت تأیید', {
            type: 'date',
            dir: 'ltr',
            wide: true
          })}<p className="full-field field-help">برچسب‌های فعلی سال ندارند. تاریخ دقیق در این پیش‌نمایش اختیاری است.</p></>}
    {type === 'collections' && <>{field('title', 'عنوان مجموعه', {
            wide: true
          })}<label className="field full-field">مخاطب مجموعه<select value={form.audience} onChange={e => set('audience', e.target.value)}><option value="women">زنانه</option><option value="men">مردانه</option></select></label></>}
    {type === 'galleryItems' && <label className="field full-field">مجموعهٔ آیتم<select aria-label="مجموعهٔ آیتم" value={form.collectionId} onChange={e => set('collectionId', e.target.value)} aria-invalid={!!errors.collectionId} aria-describedby={errors.collectionId ? 'error-collectionId' : undefined}><option value="">انتخاب مجموعه</option>{['women', 'men'].map(audience => <optgroup key={audience} label={audience === 'women' ? 'زنانه' : 'مردانه'}>{collections.filter(c => c.audience === audience).map(c => <option key={c.id} value={c.id}>{c.name} {audience === 'women' ? 'زنانه' : 'مردانه'}</option>)}</optgroup>)}</select>{errors.collectionId && <small className="field-error" id="error-collectionId">{errors.collectionId}</small>}</label>}
    {['menu', 'events', 'collections', 'galleryItems'].includes(type) && field('description', 'توضیحات', {
          textarea: true,
          wide: true
        })}
    {type === 'content' && field('text', 'متن بخش', {
          textarea: true,
          wide: true,
          rows: 6
        })}
    {['events', 'collections', 'galleryItems'].includes(type) && <label className="field full-field">وضعیت نمایش<select value={form.status} onChange={e => set('status', e.target.value)}><option value="draft">پیش‌نویس</option><option value="published">منتشرشده</option></select></label>}
    {type === 'menu' && <div className="checkbox-fields full-field"><label><input type="checkbox" checked={form.available} onChange={e => set('available', e.target.checked)} />در دسترس</label><label><input type="checkbox" checked={form.featured} onChange={e => set('featured', e.target.checked)} />نمایش در منتخب‌ها</label></div>}
    {hasImage && <div className="image-field full-field"><div className="image-preview">{form.image ? <img src={asset(form.image)} alt="پیش‌نمایش تصویر انتخابی" /> : <Icon name="image" size={32} />}</div><div><label className="upload-label">انتخاب تصویر<input type="file" accept="image/png,image/jpeg,image/webp" onChange={upload} /></label><small>JPG، PNG یا WebP · تا ۲ مگابایت</small>{form.image && <button type="button" className="text-button" onClick={() => {
              ++fileVersion.current;
              setReading(false);
              set('image', '');
            }}>حذف تصویر</button>}{reading && <p role="status">در حال خواندن تصویر…</p>}{imageError && <p className="field-error" role="alert">{imageError}</p>}</div></div>}
  </div><div className="form-actions"><button className="primary-button" type="submit" disabled={reading}>ذخیره تغییرات <Icon name="check" size={18} /></button><button className="secondary-button" type="button" onClick={onClose}>انصراف</button></div></form></Modal>;
}
