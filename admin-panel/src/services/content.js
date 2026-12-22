// Pure frontend helpers. Replace the state boundary with an approved adapter later.
import { getLanguage, translate } from '../i18n/index.js';
export const asset = path => path?.startsWith('/assets/') ? `${import.meta.env.BASE_URL}${path.slice(1)}` : path;
export const fa = value => new Intl.NumberFormat('en-US').format(value);
export const normalize = value => String(value).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u064b-\u065f]/g, '').toLowerCase().trim();
export const digits = value => String(value).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
export const formatPriceEN = value => {
  const raw = digits(value ?? '').replace(/[^\d]/g, '');
  if (!raw) return '';
  return Number(raw).toLocaleString('en-US');
};
export const formatTomanEN = value => {
  const num = Number(digits(value ?? 0).replace(/[,٬\s]/g, ''));
  if (!Number.isFinite(num)) return '0';
  return Math.trunc(num).toLocaleString('en-US');
};
export const statusLabel = status => translate(status === 'published' ? 'منتشرشده' : status === 'hidden' ? 'پنهان' : 'پیش‌نویس');
export const nav = [{
  id: 'dashboard',
  label: 'داشبورد',
  icon: 'home'
}, {
  id: 'sales',
  label: 'ثبت خرید',
  icon: 'receipt'
}, {
  id: 'menu',
  label: 'منوی کافه',
  icon: 'coffee'
}, {
  id: 'expenses',
  label: 'هزینه‌ها',
  icon: 'wallet'
}, {
  id: 'reports',
  label: 'گزارش‌های مالی',
  icon: 'chart'
}, {
  id: 'access',
  label: 'دسترسی و ممیزی',
  icon: 'shield'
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
