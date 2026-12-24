import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import {
  JALALI_MONTH_NAMES,
  JALALI_WEEKDAYS_SHORT,
  formatIsoDate,
  formatJalaliDisplay,
  getTodayIsoLocal,
  gregorianToJalali,
  jalaliDayOfWeek,
  jalaliMonthLength,
  jalaliToGregorian,
  parseDateValue,
  toFaDigits,
} from '../services/jalali.js';

/**
 * Branded Sinadia Persian RTL Jalali DatePicker & DateTimePicker.
 * Displays Jalali calendar & Persian digits while serializing backend-safe
 * ISO Gregorian strings (`YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`).
 */
export default function PersianDatePicker({
  id,
  name,
  value = '',
  onChange,
  withTime = false,
  placeholder,
  ariaLabel,
  disabled = false,
  clearable = true,
  testId,
  className = '',
}) {
  const autoId = useId();
  const controlId = id || autoId;
  const popoverId = `${controlId}-calendar`;
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  const parsed = useMemo(() => parseDateValue(value), [value]);
  const todayIso = useMemo(() => getTodayIsoLocal(), []);
  const todayJalali = useMemo(() => {
    const [gy, gm, gd] = todayIso.split('-').map(Number);
    return gregorianToJalali(gy, gm, gd);
  }, [todayIso]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => parsed?.jy ?? todayJalali.jy);
  const [viewMonth, setViewMonth] = useState(() => parsed?.jm ?? todayJalali.jm);
  const [hour, setHour] = useState(() => (parsed?.time ? parsed.time.slice(0, 2) : '09'));
  const [minute, setMinute] = useState(() => (parsed?.time ? parsed.time.slice(3, 5) : '00'));

  useEffect(() => {
    if (parsed) {
      setViewYear(parsed.jy);
      setViewMonth(parsed.jm);
      if (parsed.time) {
        setHour(parsed.time.slice(0, 2));
        setMinute(parsed.time.slice(3, 5));
      }
    }
  }, [parsed]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey, true);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const daysInMonth = jalaliMonthLength(viewYear, viewMonth);
    const firstWeekday = jalaliDayOfWeek(viewYear, viewMonth, 1);
    const cells = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(day);
    }
    return cells;
  }, [viewYear, viewMonth]);

  function emitDate(jy, jm, jd, h = hour, m = minute) {
    const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
    const iso = formatIsoDate(gy, gm, gd);
    if (withTime) {
      onChange?.(`${iso}T${h}:${m}`);
    } else {
      onChange?.(iso);
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  function handleTimeChange(nextH, nextM) {
    setHour(nextH);
    setMinute(nextM);
    if (parsed) {
      onChange?.(`${parsed.isoDate}T${nextH}:${nextM}`);
    }
  }

  function stepMonth(delta) {
    let nextMonth = viewMonth + delta;
    let nextYear = viewYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setViewYear(nextYear);
    setViewMonth(nextMonth);
  }

  function selectToday() {
    setViewYear(todayJalali.jy);
    setViewMonth(todayJalali.jm);
    emitDate(todayJalali.jy, todayJalali.jm, todayJalali.jd);
  }

  function handleClear() {
    onChange?.('');
    setOpen(false);
    triggerRef.current?.focus();
  }

  const displayText = formatJalaliDisplay(value, { withTime });
  const fallbackPlaceholder = placeholder || (withTime ? 'انتخاب تاریخ و ساعت…' : 'انتخاب تاریخ شمسی…');

  return (
    <div
      ref={rootRef}
      className={`sn-datepicker ${open ? 'is-open' : ''} ${className}`.trim()}
      data-value={value || ''}
    >
      {name && <input type="hidden" name={name} value={value || ''} />}
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        disabled={disabled}
        className="sn-datepicker-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={ariaLabel || fallbackPlaceholder}
        data-testid={testId}
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className={`sn-datepicker-value ${!displayText ? 'is-placeholder' : ''}`}>
          <bdi>{displayText || fallbackPlaceholder}</bdi>
        </span>
        <span className="sn-datepicker-icon" aria-hidden="true">
          <Icon name="calendar" size={17} />
        </span>
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="تقویم شمسی"
          className="sn-datepicker-popover"
        >
          <div className="sn-dp-header">
            <button
              type="button"
              className="sn-dp-nav"
              onClick={() => stepMonth(-1)}
              aria-label="ماه قبل"
            >
              ‹
            </button>
            <strong className="sn-dp-month-label">
              {JALALI_MONTH_NAMES[viewMonth - 1]} {toFaDigits(viewYear)}
            </strong>
            <button
              type="button"
              className="sn-dp-nav"
              onClick={() => stepMonth(1)}
              aria-label="ماه بعد"
            >
              ›
            </button>
          </div>

          <div className="sn-dp-weekdays" aria-hidden="true">
            {JALALI_WEEKDAYS_SHORT.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>

          <div className="sn-dp-grid" role="grid">
            {calendarCells.map((day, idx) => {
              if (!day) return <span key={`empty-${idx}`} className="sn-dp-empty" />;
              const isSelected =
                parsed && parsed.jy === viewYear && parsed.jm === viewMonth && parsed.jd === day;
              const isToday =
                todayJalali.jy === viewYear && todayJalali.jm === viewMonth && todayJalali.jd === day;
              return (
                <button
                  key={`${viewYear}-${viewMonth}-${day}`}
                  type="button"
                  className={`sn-dp-day ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`.trim()}
                  aria-pressed={Boolean(isSelected)}
                  onClick={() => emitDate(viewYear, viewMonth, day)}
                >
                  {toFaDigits(day)}
                </button>
              );
            })}
          </div>

          {withTime && (
            <div className="sn-dp-time-row">
              <span>ساعت:</span>
              <div className="sn-dp-time-inputs" dir="ltr">
                <select
                  aria-label="ساعت"
                  value={hour}
                  onChange={(e) => handleTimeChange(e.target.value, minute)}
                >
                  {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map((h) => (
                    <option key={h} value={h}>{toFaDigits(h)}</option>
                  ))}
                </select>
                <span>:</span>
                <select
                  aria-label="دقیقه"
                  value={minute}
                  onChange={(e) => handleTimeChange(hour, e.target.value)}
                >
                  {['00', '15', '30', '45'].map((m) => (
                    <option key={m} value={m}>{toFaDigits(m)}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="sn-dp-done-btn"
                onClick={() => {
                  if (!parsed) {
                    emitDate(todayJalali.jy, todayJalali.jm, todayJalali.jd, hour, minute);
                  }
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                تأیید
              </button>
            </div>
          )}

          <div className="sn-dp-footer">
            <button type="button" className="sn-dp-action" onClick={selectToday}>
              امروز
            </button>
            {clearable && value && (
              <button type="button" className="sn-dp-action is-muted" onClick={handleClear}>
                پاک کردن
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
