import { useSyncExternalStore } from 'react';
import english from './en.json';

const storageKey = 'sinadia-admin-language';
const listeners = new Set();
function readLanguage() {
  try { return localStorage.getItem(storageKey) === 'en' ? 'en' : 'fa'; }
  catch { return 'fa'; }
}
let language = readLanguage();
export const getLanguage = () => language;

function applyLanguage() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr';
}
applyLanguage();

export function setLanguage(next) {
  if (!['fa', 'en'].includes(next) || next === language) return;
  language = next;
  applyLanguage();
  try { localStorage.setItem(storageKey, next); } catch { /* Storage may be disabled. */ }
  listeners.forEach(listener => listener());
}

// Persian source strings are stable message keys. Only interface copy is translated;
// user-entered records and the original catalog never pass through this function.
export function translate(message, values = []) {
  if (typeof message !== 'string') return message;
  const text = language === 'en' ? english[message] ?? message : message;
  return text.replace(/\{(\d+)\}/g, (_, index) => String(values[index] ?? `{${index}}`));
}
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export function useLanguage() {
  const current = useSyncExternalStore(subscribe, getLanguage, () => 'fa');
  return { language: current, setLanguage, t: translate };
}
