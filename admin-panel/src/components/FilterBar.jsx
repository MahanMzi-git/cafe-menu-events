import { useId, useRef, useState } from 'react';
import { formatJalaliDisplay, getTodayIsoLocal, toFaDigits } from '../services/jalali.js';
import '../styles/filters.css';

export function offsetDate(days, today = getTodayIsoLocal()) {
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function ActiveFilters({ items, onClear, restore }) {
  const active = items.filter(item => item.value);
  if (!active.length) return null;
  return <div className="sn-applied" aria-label="فیلترهای فعال" role="group">
    {active.map(({ label, value, remove }) => <button key={label} type="button"
      aria-label={'حذف ' + label + '، ' + value} onClick={() => { remove(); restore(); }}>
      {label}: <bdi>{toFaDigits(value)}</bdi> <span aria-hidden="true">×</span>
    </button>)}
    {onClear && <button type="button" className="sn-reset" onClick={() => { onClear(); restore(); }}>پاک کردن همه</button>}
  </div>;
}

// The owning list controls all values, pagination and API requests.
export default function FilterBar({ name, search, query, onQuery, dates, items = [], children, actions, onReset }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const toggle = useRef(null);
  const root = useRef(null);
  const today = getTodayIsoLocal();
  const active = [...items];
  if (dates) {
    const [from, to, change] = dates;
    active.push({ label: 'از', value: from && formatJalaliDisplay(from), remove: () => change('', to) },
      { label: 'تا', value: to && formatJalaliDisplay(to), remove: () => change(from, '') });
  }
  const count = active.filter(item => item.value).length;
  active.unshift({ label: 'جست‌وجو', value: query, remove: () => onQuery('') });
  const restore = () => (root.current.querySelector('input') || toggle.current)?.focus();
  return <section ref={root} className="sn-filters" aria-label={name} onKeyDown={event => {
    if (event.key === 'Escape' && open && !event.defaultPrevented) {
      event.preventDefault(); setOpen(false); toggle.current.focus();
    }
  }}>
    <div className="sn-filter-line">
      {search}
      {dates && <div className="sn-quick" role="group" aria-label="بازه زمانی">
        {[1, 7, 30].map(n => <button key={n} type="button"
          aria-pressed={dates[0] === offsetDate(n - 1, today) && dates[1] === today}
          onClick={() => dates[2](offsetDate(n - 1, today), today)}>
          {n === 1 ? 'امروز' : toFaDigits(n) + ' روز اخیر'}
        </button>)}
      </div>}
      {children && <button type="button" className="sn-filter-toggle" ref={toggle} aria-expanded={open}
        aria-controls={panel} onClick={() => setOpen(!open)}>
        فیلترهای پیشرفته{count ? ' (' + toFaDigits(count) + ')' : ''} <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>}
      {actions}
    </div>
    {children && <div className="sn-filter-more" id={panel} hidden={!open}>{children}</div>}
    <ActiveFilters items={active} restore={restore} onClear={() => {
      onQuery(''); onReset?.(); if (dates) dates[2]('', '');
    }} />
  </section>;
}
