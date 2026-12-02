import { useLanguage } from "../i18n/index.js";
import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import { digits } from '../services/content.js';
export default function Settings({
  settings,
  save
}) {
  const {
    t
  } = useLanguage();
  const [form, setForm] = useState(settings),
    [errors, setErrors] = useState({});
  function submit(e) {
    e.preventDefault();
    const next = {};
    for (const key of ['name', 'phone', 'address', 'hours', 'instagram']) if (!form[key].trim()) next[key] = 'این بخش را کامل کنید.';
    if (form.phone && !/^\+?[\d\s()-]{7,20}$/.test(digits(form.phone))) next.phone = 'شماره تماس معتبر بنویسید.';
    if (form.instagram && !/^[a-zA-Z0-9._]{1,30}$/.test(form.instagram)) next.instagram = 'فقط نام کاربری اینستاگرام را وارد کنید.';
    setErrors(next);
    if (Object.keys(next).length) {
      requestAnimationFrame(() => document.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    save(form);
  }
  return <><div className="management-title"><div><h2>{t("جزئیات خانه سینادیا")}</h2><p>{t("اطلاعات تماس و هماهنگیِ موجود در سایت.")}</p></div></div><div className="settings-layout"><form className="surface settings-form" onSubmit={submit} noValidate><h3>{t("اطلاعات مجموعه")}</h3>{[['name', t("نام مجموعه")], ['phone', t("شماره تماس")], ['address', t("نشانی")], ['hours', t("ساعت کاری")], ['instagram', t("نام کاربری اینستاگرام")]].map(([key, label]) => <label className="field" key={key}>{t(label)}<input name={key} aria-label={t(label)} type={key === 'phone' ? 'tel' : 'text'} maxLength={250} dir={['phone', 'instagram'].includes(key) ? 'ltr' : 'auto'} value={form[key]} onChange={e => {
            setForm({
              ...form,
              [key]: e.target.value
            });
            setErrors({
              ...errors,
              [key]: ''
            });
          }} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `settings-${key}` : undefined} />{errors[key] && <small id={`settings-${key}`} className="field-error">{t(errors[key])}</small>}</label>)}<button type="submit" className="primary-button">{t("ذخیره اطلاعات")} <Icon name="check" size={18} /></button></form><aside className="surface settings-note"><Icon name="leaf" size={36} /><h3>{t("فضایی برای تمرین")}</h3><p>{t("این پنل به سایت اصلی متصل نیست. اطلاعات را می‌توانید ویرایش کنید و نتیجه را در همین نشست ببینید.")}</p><p>{t("با بارگذاری مجدد صفحه، اطلاعات اولیه برمی‌گردند.")}</p><hr /><p>{t("رزرو میز و هماهنگی گالری در سایت اصلی از راه تماس انجام می‌شود.")}</p></aside></div></>;
}
