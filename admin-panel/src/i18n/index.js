// Keep the existing message helper for interpolated Persian interface text.
export const getLanguage = () => 'fa';
export function translate(message, values = []) {
  if (typeof message !== 'string') return message;
  return message.replace(/\{(\d+)\}/g, (_, index) => String(values[index] ?? ('{' + index + '}')));
}
export function useLanguage() {
  return { language: 'fa', t: translate };
}
