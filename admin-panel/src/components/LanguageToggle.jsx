import { useId, useRef, useState } from 'react';
import { useLanguage } from '../i18n/index.js';
import { asset } from '../services/content.js';

export default function LanguageToggle() {
  const { language, setLanguage } = useLanguage();
  const [position, setPosition] = useState(null);
  const gesture = useRef(null);
  const suppressClick = useRef(false);
  const track = useRef(null);
  const statusId = useId();
  const visibleLanguage = position === null ? language : position < 0.5 ? 'en' : 'fa';

  function start(event) {
    if (event.button !== 0 || gesture.current) return;
    const thumb = track.current.querySelector('.language-toggle-thumb');
    const scale = track.current.getBoundingClientRect().width / track.current.offsetWidth;
    const travel = (track.current.clientWidth - thumb.offsetWidth - 6) * scale;
    gesture.current = { pointerId: event.pointerId, x: event.clientX, travel, origin: language === 'fa' ? 1 : 0, moved: false };
    suppressClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event) {
    const drag = gesture.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const delta = event.clientX - drag.x;
    if (Math.abs(delta) < 4 && !drag.moved) return;
    drag.moved = true;
    setPosition(Math.min(1, Math.max(0, drag.origin + delta / drag.travel)));
  }

  function finish(event) {
    const drag = gesture.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.moved) {
      const next = Math.min(1, Math.max(0, drag.origin + (event.clientX - drag.x) / drag.travel));
      setLanguage(next < 0.5 ? 'en' : 'fa');
      suppressClick.current = true;
    }
    gesture.current = null;
    setPosition(null);
  }

  function cancel() {
    gesture.current = null;
    setPosition(null);
  }

  return <>
    <button
      type="button"
      role="switch"
      className={`language-toggle ${position !== null ? 'is-dragging' : ''}`}
      dir="ltr"
      data-language={visibleLanguage}
      aria-checked={language === 'fa'}
      aria-label={language === 'fa' ? 'زبان فارسی' : 'Persian language'}
      aria-describedby={statusId}
      title={language === 'fa' ? 'English ← · → فارسی' : 'English ← · → Persian'}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onClick={event => {
        if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; return; }
        suppressClick.current = false;
        setLanguage(language === 'fa' ? 'en' : 'fa');
      }}
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        setLanguage(['ArrowLeft', 'Home'].includes(event.key) ? 'en' : 'fa');
      }}
    >
      <span className="language-toggle-visual">
      <span className="language-toggle-label" lang="en" aria-hidden="true">EN</span>
      <span className="language-toggle-track" ref={track} aria-hidden="true">
        <span className="language-toggle-thumb" style={position === null ? undefined : { '--thumb-position': position }}>
          <img className="language-toggle-flag flag-english" src={asset('/assets/flags/united-kingdom.svg')} alt="" width="28" height="28" draggable="false" />
          <img className="language-toggle-flag flag-persian" src={asset('/assets/flags/iran.webp')} alt="" width="28" height="28" draggable="false" />
        </span>
      </span>
      <span className="language-toggle-label" lang="fa" aria-hidden="true">فا</span>
      </span>
    </button>
    <span className="sr-only" id={statusId} aria-live="polite">{language === 'fa' ? 'زبان انتخابی فارسی است. برای انگلیسی به چپ و برای فارسی به راست بکشید.' : 'English selected. Slide left for English or right for Persian.'}</span>
  </>;
}
