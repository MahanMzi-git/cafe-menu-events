import { useLanguage } from "../i18n/index.js";
import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { digits } from '../services/content.js';
export default function Settings({
  settings,
  save,
  isLiveMode = false,
  isManager = true,
  saving = false,
}) {
  const canEdit = !isLiveMode || isManager;
  const {
    t
  } = useLanguage();
  const [form, setForm] = useState(settings),
    [errors, setErrors] = useState({});
  useEffect(() => {
    setForm(settings);
  }, [settings]);
  function submit(e) {
    e.preventDefault();
    if (!canEdit) return;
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
  return <div className="sn-page"><header className="sn-page-header"><div className="sn-page-title-wrap"><h2 className="sn-page-title">{t("جزئیات خانه سینادیا")}</h2><p className="sn-page-subtitle">{t("اطلاعات تماس و هماهنگیِ موجود در سایت.")}</p></div></header><div className="settings-layout"><form className="surface sn-card settings-form" onSubmit={submit} noValidate><h3 className="sn-card-title">{t("اطلاعات مجموعه")}</h3>{!canEdit && <p className="form-note" role="status">{t("تغییر اطلاعات مجموعه فقط برای مدیران مجاز است.")}</p>}{[['name', t("نام مجموعه")], ['phone', t("شماره تماس")], ['address', t("نشانی")], ['hours', t("ساعت کاری")], ['instagram', t("نام کاربری اینستاگرام")]].map(([key, label]) => <label className="field" key={key}>{t(label)}<input name={key} aria-label={t(label)} type={key === 'phone' ? 'tel' : 'text'} maxLength={250} dir={['phone', 'instagram'].includes(key) ? 'ltr' : 'auto'} disabled={!canEdit} value={form[key]} onChange={e => {
            setForm({
              ...form,
              [key]: e.target.value
            });
            setErrors({
              ...errors,
              [key]: ''
            });
          }} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `settings-${key}` : undefined} />{errors[key] && <small id={`settings-${key}`} className="field-error">{t(errors[key])}</small>}</label>)}<button type="submit" className="sn-btn sn-btn-primary" disabled={saving || !canEdit}>{saving ? t("در حال ذخیره…") : t("ذخیره اطلاعات")} <Icon name="check" size={18} /></button></form><aside className="surface sn-card settings-note"><Icon name="leaf" size={32} /><h3 className="sn-card-title">{isLiveMode ? t("ذخیرهٔ مستقیم در سرور") : t("فضایی برای تمرین")}</h3><p>{isLiveMode ? t("تغییرات شما مستقیماً در پایگاه‌داده سینادیا ذخیره می‌شوند.") : t("این پنل به سایت اصلی متصل نیست. اطلاعات را می‌توانید ویرایش کنید و نتیجه را در همین نشست ببینید.")}</p>{!isLiveMode && <p>{t("با بارگذاری مجدد صفحه، اطلاعات اولیه برمی‌گردند.")}</p>}<hr /><p>{t("رزرو میز و هماهنگی گالری در سایت اصلی از راه تماس انجام می‌شود.")}</p></aside></div></div>;
}
