// Pure frontend helpers. Replace the state boundary with an approved adapter later.
import { getLanguage, translate } from '../i18n/index.js';
export const asset = path => path?.startsWith('/assets/') ? `${import.meta.env.BASE_URL}${path.slice(1)}` : path;
export const fa = value => new Intl.NumberFormat(getLanguage() === 'en' ? 'en-US' : 'fa-IR').format(value);
export const normalize = value => String(value).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u064b-\u065f]/g, '').toLowerCase().trim();
export const digits = value => String(value).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
export const statusLabel = status => translate(status === 'published' ? 'منتشرشده' : status === 'hidden' ? 'پنهان' : 'پیش‌نویس');
export const nav = [{
  id: 'dashboard',
  label: 'داشبورد',
  icon: 'home'
}, {
  id: 'menu',
  label: 'منوی کافه',
  icon: 'coffee'
}, {
  id: 'events',
  label: 'رویدادها',
  icon: 'calendar'
}, {
  id: 'collections',
  label: 'گالری زیورآلات',
  icon: 'gem'
}, {
  id: 'content',
  label: 'محتوای سایت',
  icon: 'file'
}, {
  id: 'settings',
  label: 'تنظیمات',
  icon: 'settings'
}];
