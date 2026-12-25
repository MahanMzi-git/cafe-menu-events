import { useLanguage } from "../i18n/index.js";
import { useEffect, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import Icon from './Icon.jsx';
import PersianDatePicker from './PersianDatePicker.jsx';
import SelectMenu from './SelectMenu.jsx';
import { asset, digits, formatPriceEN, normalize } from '../services/content.js';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const labels = {
  menu: 'آیتم منو',
  events: 'رویداد',
  collections: 'مجموعه',
  galleryItems: 'آیتم گالری',
  categories: 'دسته‌بندی',
  eventCategories: 'دسته‌بندی رویداد',
  content: 'محتوا'
};
function formatUploadError(err) {
  if (!err) return 'بارگذاری تصویر ناموفق بود؛ دوباره تلاش کنید.';
  if (err.status === 413 || err.code === 'PAYLOAD_TOO_LARGE') {
    return 'حجم تصویر بیش از ۲ مگابایت مجاز است.';
  }
  if (err.status === 429 || err.code === 'THROTTLED') {
    return 'تعداد درخواست‌های بارگذاری بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.';
  }
  const msg = typeof err.message === 'string' ? err.message.trim() : '';
  if (!msg) return 'بارگذاری تصویر ناموفق بود؛ دوباره تلاش کنید.';
  const lower = msg.toLowerCase();
  if (lower.includes('exceed 2 mb') || lower.includes('2 mb size limit')) {
    return 'حجم تصویر بیش از ۲ مگابایت مجاز است.';
  }
  if (lower.includes('dimensions') || lower.includes('pixel count')) {
    return 'ابعاد تصویر بیش از حد مجاز است.';
  }
  if (
    lower.includes('only jpg, png, and webp') ||
    lower.includes('unsupported') ||
    lower.includes('unrecognized') ||
    lower.includes('does not match') ||
    lower.includes('not a valid') ||
    lower.includes('truncated') ||
    lower.includes('corrupt') ||
    lower.includes('trailing data') ||
    lower.includes('invalid filename') ||
    lower.includes('animated images')
  ) {
    return 'فایل انتخاب‌شده یک تصویر معتبر JPG، PNG یا WebP نیست.';
  }
  return msg;
}
export default function RecordEditor({
  type,
  item,
  categories,
  eventCategories,
  collections,
  defaults,
  onSave,
  onClose,
  onUploadImage = null,
  isLiveMode = false,
  submitting = false,
  serverError = '',
}) {
  const {
    t
  } = useLanguage();
  const [form, setForm] = useState(() => {
    const initial = {
      name: '',
      title: '',
      description: '',
      category: type === 'events' ? eventCategories[0]?.id || '' : type === 'collections' ? 'custom' : categories[0]?.id || '',
      price: '',
      image: '',
      imageWidth: null,
      imageHeight: null,
      available: true,
      featured: false,
      audience: 'women',
      status: 'draft',
      date: '',
      jalaliDate: '',
      dateLabel: '',
      time: '',
      recurrence: 'once',
      text: '',
      collectionId: '',
      ...defaults,
      ...item
    };
    if (type === 'menu' && isLiveMode && initial.price !== '' && initial.price !== null && initial.price !== undefined) {
      initial.price = formatPriceEN(initial.price);
    }
    return initial;
  });
  const [errors, setErrors] = useState({}),
    [imageError, setImageError] = useState(''),
    [reading, setReading] = useState(false),
    [uploading, setUploading] = useState(false),
    [uploadProgress, setUploadProgress] = useState(null),
    [failedFile, setFailedFile] = useState(null);
  const formRef = useRef(null),
    fileInputRef = useRef(null),
    fileVersion = useRef(0),
    uploadAbortRef = useRef(null);
  useEffect(() => () => {
    uploadAbortRef.current?.abort();
  }, []);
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
  const busyImage = reading || uploading;
  const field = (key, label, options = {}) => <label className={options.wide ? 'field full-field' : 'field'} key={key}>{t(label)}{options.textarea ? <textarea name={key} aria-label={t(label)} value={form[key] || ''} onChange={e => set(key, e.target.value)} rows={options.rows || 3} maxLength={2000} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `error-${key}` : undefined} /> : <input name={key} aria-label={t(label)} type={options.type || 'text'} inputMode={options.inputMode} value={form[key] || ''} onChange={e => set(key, e.target.value)} maxLength={options.maxLength || 200} dir={options.dir} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `error-${key}` : undefined} />}{errors[key] && <small id={`error-${key}`} className="field-error">{t(errors[key])}</small>}</label>;
  async function startLiveUpload(file) {
    if (!file || uploading || submitting) return;
    if (file.size === 0) {
      setFailedFile(null);
      setImageError('فایل انتخاب‌شده خالی است.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFailedFile(null);
      setImageError('حجم تصویر بیش از ۲ مگابایت مجاز است.');
      return;
    }
    const typeOk = file.type ? ALLOWED_IMAGE_TYPES.has(file.type) : ALLOWED_IMAGE_EXT.test(file.name || '');
    if (!typeOk) {
      setFailedFile(null);
      setImageError('تصویر JPG، PNG یا WebP تا ۲ مگابایت انتخاب کنید.');
      return;
    }
    if (typeof onUploadImage !== 'function') {
      setFailedFile(null);
      setImageError('سرویس بارگذاری تصویر در دسترس نیست.');
      return;
    }
    const version = ++fileVersion.current;
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setUploading(true);
    setUploadProgress(0);
    setImageError('');
    setFailedFile(null);
    try {
      const result = await onUploadImage(file, {
        onProgress: percent => {
          if (version === fileVersion.current) {
            setUploadProgress(percent);
          }
        },
        signal: controller.signal
      });
      if (version !== fileVersion.current || controller.signal.aborted) return;
      if (!result || typeof result.url !== 'string' || !result.url.trim()) {
        throw new Error('پاسخ سرور برای آدرس تصویر معتبر نیست.');
      }
      setForm(f => ({
        ...f,
        image: result.url,
        ...(type === 'collections' && Number.isInteger(result.width) && Number.isInteger(result.height) ? {
          imageWidth: result.width,
          imageHeight: result.height
        } : {})
      }));
      setImageError('');
      setFailedFile(null);
    } catch (err) {
      if (version !== fileVersion.current || controller.signal.aborted || err?.code === 'ABORTED') return;
      setImageError(formatUploadError(err));
      const retryable = !err?.status || err.status >= 500 || err.status === 429;
      setFailedFile(retryable ? file : null);
    } finally {
      if (version === fileVersion.current) {
        setUploading(false);
        setUploadProgress(null);
        uploadAbortRef.current = null;
      }
    }
  }
  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (isLiveMode) {
      await startLiveUpload(file);
      return;
    }
    const typeOk = file.type ? ALLOWED_IMAGE_TYPES.has(file.type) : ALLOWED_IMAGE_EXT.test(file.name || '');
    if (!typeOk || file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      setImageError('تصویر JPG، PNG یا WebP تا ۲ مگابایت انتخاب کنید.');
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
      if (version === fileVersion.current) {
        setReading(false);
        setImageError('خواندن تصویر ممکن نشد؛ دوباره انتخاب کنید.');
      }
    };
    reader.readAsDataURL(file);
  }
  function removeImage() {
    ++fileVersion.current;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setReading(false);
    setUploading(false);
    setUploadProgress(null);
    setImageError('');
    setFailedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setForm(f => ({
      ...f,
      image: '',
      imageWidth: null,
      imageHeight: null
    }));
  }
  function submit(e) {
    e.preventDefault();
    if (busyImage || submitting) return;
    const next = {},
      key = namedTitle ? 'title' : 'name';
    if (!form[key].trim()) next[key] = 'این عنوان را وارد کنید.';
    if (type === 'galleryItems' && !collections.some(c => c.id === form.collectionId)) next.collectionId = 'مجموعهٔ این آیتم را انتخاب کنید.';
    if (['categories', 'eventCategories'].includes(type) && categories.some(c => c.id !== item?.id && normalize(c.name) === normalize(form.name))) next.name = 'این نام دسته‌بندی از قبل وجود دارد.';
    if (type === 'menu') {
      const normalizedPrice = digits(form.price).replace(/[,٬\s]/g, '');
      if (isLiveMode) {
        if (!/^\d+$/.test(normalizedPrice) || Number(normalizedPrice) < 0) next.price = 'قیمت را به صورت عدد صحیح تومان (مثلاً 190000) وارد کنید.';
      } else if (!/^\d+(\.\d+)?$/.test(normalizedPrice) || Number(normalizedPrice) <= 0) {
        next.price = 'یک قیمت بیشتر از صفر بنویسید.';
      }
    }
    if (type === 'menu' && !categories.some(c => String(c.id) === String(form.category))) next.category = 'دسته‌بندی را انتخاب کنید.';
    if (type === 'events' && !eventCategories.some(c => String(c.id) === String(form.category))) next.category = 'دسته‌بندی رویداد را انتخاب کنید.';
    if (type === 'events' && isLiveMode && !item && !form.date && !String(form.jalaliDate || '').trim()) next.jalaliDate = 'تاریخ شمسی (مثلاً 1405-09-25) یا تاریخ میلادی را وارد کنید.';
    if (type === 'events' && !isLiveMode && !form.dateLabel.trim() && !form.date) next.dateLabel = 'برچسب تاریخ یا تاریخ دقیق را وارد کنید.';
    if (type === 'events' && !isLiveMode && !form.time) next.time = 'ساعت رویداد را وارد کنید.';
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
    if (type === 'menu' && isLiveMode) {
      record.price = digits(form.price).replace(/[,٬\s]/g, '');
    }
    if (type === 'collections' && !record.title.trim()) record.title = record.name;
    if (type === 'events' && form.date && !form.dateLabel.trim()) record.dateLabel = new Intl.DateTimeFormat('fa-IR', {
      dateStyle: 'long'
    }).format(new Date(`${form.date}T12:00:00`));
    onSave(record);
  }
  return <Modal title={`${item ? t("ویرایش") : t("افزودن")} ${t(labels[type])}`} onClose={onClose} small={['categories', 'eventCategories'].includes(type)}><form className="record-form" onSubmit={submit} ref={formRef} noValidate><p className="form-note">{isLiveMode ? t("تغییرات مستقیماً در پایگاه‌داده سینادیا ذخیره می‌شوند.") : t("تغییرات این فرم فقط در نسخهٔ نمایشی اعمال می‌شوند.")}</p>{serverError && <p className="field-error" role="alert">{t(serverError)}</p>}<div className="form-fields">
    {field(namedTitle ? 'title' : 'name', type === 'content' ? t("عنوان بخش") : t("نام"), {
          wide: true
        })}
    {type === 'menu' && <><div className="field"><span>{t("دسته‌بندی")}</span><SelectMenu name="category" ariaLabel={t("دسته‌بندی")} value={form.category} onChange={v => set('category', v)} ariaInvalid={!!errors.category} options={categories.map(c => ({ value: String(c.id), label: c.name }))} />{errors.category && <small className="field-error">{t(errors.category)}</small>}</div><label className="field" key="price">{isLiveMode ? t("قیمت (تومان)") : t("قیمت، مطابق مقدار منبع")}<div className="price-input-wrap"><input name="price" aria-label={isLiveMode ? t("قیمت (تومان)") : t("قیمت، مطابق مقدار منبع")} type="text" inputMode={isLiveMode ? 'numeric' : 'decimal'} dir="ltr" placeholder="190,000" value={form.price || ''} onChange={e => set('price', isLiveMode ? formatPriceEN(e.target.value) : e.target.value)} maxLength={24} aria-invalid={!!errors.price} aria-describedby={errors.price ? 'error-price' : undefined} />{isLiveMode && <span className="price-unit-badge">تومان</span>}</div>{errors.price && <small id="error-price" className="field-error">{t(errors.price)}</small>}</label><p className="full-field field-help">{isLiveMode ? t("مبلغ به تومان کامل با جداکننده سه‌رقمی نمایش داده می‌شود (مثلاً 190,000).") : t("مقدار فعلی منبع حفظ می‌شود. مقیاس قیمت‌ها پیش از اتصال باید تأیید شود.")}</p></>}
    {type === 'events' && <><div className="field"><span>{t("دسته‌بندی")}</span><SelectMenu name="category" ariaLabel={t("دسته‌بندی رویداد")} value={form.category} onChange={v => set('category', v)} ariaInvalid={!!errors.category} ariaDescribedby={errors.category ? 'error-category' : undefined} placeholder={t("انتخاب دسته‌بندی")} options={[{ value: '', label: t("انتخاب دسته‌بندی") }, ...eventCategories.map(category => ({ value: String(category.id), label: category.name }))]} />{errors.category && <small className="field-error" id="error-category">{t(errors.category)}</small>}</div>{field('time', t("ساعت رویداد"), {
            type: 'time',
            dir: 'ltr'
          })}{isLiveMode && !item && <>{field('jalaliDate', t("تاریخ شمسی (YYYY-MM-DD)"), {
            dir: 'ltr'
          })}<div className="field"><span>{t("تکرار")}</span><SelectMenu name="recurrence" ariaLabel={t("تکرار")} value={form.recurrence || 'once'} onChange={v => set('recurrence', v)} options={[{ value: 'once', label: t("یک‌باره") }, { value: 'weekly', label: t("هفتگی") }]} /></div></>}{!isLiveMode && field('dateLabel', t("برچسب تاریخ"), {
            wide: true
          })}{(!isLiveMode || !item) && <div className="field full-field"><span>{t("تاریخ دقیق، در صورت تأیید")}</span><PersianDatePicker id="record-event-date" value={form.date || ''} onChange={v => set('date', v)} placeholder={t("انتخاب تاریخ رویداد")} ariaLabel={t("تاریخ دقیق، در صورت تأیید")} />{errors.date && <small className="field-error">{t(errors.date)}</small>}</div>}<p className="full-field field-help">{isLiveMode ? t("تقویم اصلی شمسی (Asia/Tehran) است. برای رویدادهای قدیمی بدون تاریخ تأییدشده، انتشار عمومی مسدود است.") : t("برچسب‌های فعلی سال ندارند. تاریخ دقیق در این پیش‌نمایش اختیاری است.")}</p></>}
    {type === 'collections' && <>{field('title', t("عنوان مجموعه"), {
            wide: true
          })}<div className="field full-field"><span>{t("مخاطب مجموعه")}</span><SelectMenu ariaLabel={t("مخاطب مجموعه")} value={form.audience} onChange={v => set('audience', v)} options={[{ value: 'women', label: t("زنانه") }, { value: 'men', label: t("مردانه") }]} /></div></>}
    {type === 'galleryItems' && <div className="field full-field"><span>{t("مجموعهٔ آیتم")}</span><SelectMenu ariaLabel={t("مجموعهٔ آیتم")} value={form.collectionId} onChange={v => set('collectionId', v)} ariaInvalid={!!errors.collectionId} ariaDescribedby={errors.collectionId ? 'error-collectionId' : undefined} placeholder={t("انتخاب مجموعه")} options={[{ value: '', label: t("انتخاب مجموعه") }, ...collections.map(c => ({ value: String(c.id), label: c.name, group: c.audience === 'women' ? t("زنانه") : t("مردانه") }))]} />{errors.collectionId && <small className="field-error" id="error-collectionId">{t(errors.collectionId)}</small>}</div>}
    {['menu', 'events', 'collections', 'galleryItems'].includes(type) && field('description', t("توضیحات"), {
          textarea: true,
          wide: true
        })}
    {type === 'content' && field('text', t("متن بخش"), {
          textarea: true,
          wide: true,
          rows: 6
        })}
    {['events', 'collections', 'galleryItems'].includes(type) && <div className="field full-field"><span>{t("وضعیت نمایش")}</span><SelectMenu ariaLabel={t("وضعیت نمایش")} value={form.status} onChange={v => set('status', v)} options={[{ value: 'draft', label: t("پیش‌نویس") }, ...(type === 'events' && isLiveMode ? [{ value: 'hidden', label: t("پنهان") }] : []), { value: 'published', label: t("منتشرشده") }]} /></div>}
    {type === 'menu' && <div className="checkbox-fields full-field"><label><input type="checkbox" checked={form.available} onChange={e => set('available', e.target.checked)} />{t("در دسترس")}</label><label><input type="checkbox" checked={form.featured} onChange={e => set('featured', e.target.checked)} />{t("نمایش در منتخب‌ها")}</label></div>}
    {hasImage && <div className="image-field full-field"><div className="image-preview">{form.image ? <img src={asset(form.image)} alt={t("پیش‌نمایش تصویر انتخابی")} /> : <Icon name="image" size={32} />}</div><div><div className="upload-actions"><label className={`upload-label ${uploading || submitting ? 'is-disabled' : ''}`}>{uploading ? t("در حال بارگذاری…") : t("انتخاب تصویر")}<input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={upload} disabled={uploading || submitting} /></label>{form.image && <button type="button" className="text-button" onClick={removeImage} disabled={uploading || submitting}>{t("حذف تصویر")}</button>}</div><small>{t("JPG، PNG یا WebP · تا ۲ مگابایت")}</small>{reading && <p role="status">{t("در حال خواندن تصویر…")}</p>}{uploading && <div className="upload-progress" role="status" aria-live="polite"><span>{uploadProgress !== null ? t("در حال بارگذاری تصویر… {0}٪", [uploadProgress]) : t("در حال بارگذاری تصویر…")}</span><progress value={uploadProgress ?? 0} max="100" /></div>}{imageError && <div className="upload-error-row" role="alert"><p className="field-error">{t(imageError)}</p>{isLiveMode && failedFile && !uploading && <button type="button" className="text-button" onClick={() => startLiveUpload(failedFile)}>{t("تلاش مجدد")}</button>}</div>}</div></div>}
  </div><div className="form-actions"><button className="primary-button" type="submit" disabled={busyImage || submitting}>{submitting ? t("در حال ذخیره…") : uploading ? t("در حال بارگذاری…") : t("ذخیره تغییرات")} <Icon name="check" size={18} /></button><button className="secondary-button" type="button" onClick={onClose} disabled={submitting}>{t("انصراف")}</button></div></form></Modal>;
}
