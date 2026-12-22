import { useLanguage } from "../i18n/index.js";
import { useEffect, useId, useRef } from 'react';
import Icon from './Icon.jsx';
export default function Modal({
  title,
  children,
  onClose,
  small = false
}) {
  const {
    t
  } = useLanguage();
  const titleId = useId();
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Retain keyboard focus after the native file chooser returns, including
    // Chromium configurations that briefly move focus back to the document.
    const containFocus = event => {
      if (event.key !== 'Tab' || !dialog.open) return;
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(element => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);
      const active = document.activeElement;
      if (!first) return;
      if (!dialog.contains(active) || !event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      }
    };
    document.addEventListener('keydown', containFocus, true);
    return () => {
      document.removeEventListener('keydown', containFocus, true);
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, []);
  return <dialog className={`modal sn-modal ${small ? 'modal-small' : ''}`} ref={ref} aria-modal="true" aria-labelledby={titleId} onCancel={e => {
    e.preventDefault();
    onClose();
  }} onClick={e => {
    if (e.target === ref.current) {
      const b = ref.current.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) onClose();
    }
  }}>
    <div className="modal-heading"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" onClick={onClose} aria-label={t("بستن پنجره")}><Icon name="close" /></button></div>
    {children}
  </dialog>;
}
