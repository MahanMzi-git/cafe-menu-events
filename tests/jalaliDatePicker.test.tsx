import { describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
// @ts-expect-error Admin panel JS utility module
import { formatJalaliDisplay, getTodayIsoLocal, gregorianToJalali, jalaliMonthLength, jalaliToGregorian, parseDateValue, toEnDigits, toFaDigits } from '../admin-panel/src/services/jalali.js';
// @ts-expect-error Admin panel JSX component
import PersianDatePicker from '../admin-panel/src/components/PersianDatePicker.jsx';
// @ts-expect-error Admin panel JSX page helper
import { isValidExpenseDateInput } from '../admin-panel/src/pages/ExpensesPage.jsx';

describe('Jalali date conversion & serialization', () => {
  it('accurately converts known Gregorian ↔ Jalali dates including leap years', () => {
    // 2026-03-21 is 1405-01-01 (Nowruz 1405)
    expect(gregorianToJalali(2026, 3, 21)).toEqual({ jy: 1405, jm: 1, jd: 1 });
    expect(jalaliToGregorian(1405, 1, 1)).toEqual({ gy: 2026, gm: 3, gd: 21 });

    // 2025-03-20 is 1403-12-30 (1403 is a Jalali leap year -> Esfand has 30 days)
    expect(jalaliMonthLength(1403, 12)).toBe(30);
    expect(jalaliMonthLength(1404, 12)).toBe(29);
    expect(gregorianToJalali(2025, 3, 20)).toEqual({ jy: 1403, jm: 12, jd: 30 });
    expect(jalaliToGregorian(1403, 12, 30)).toEqual({ gy: 2025, gm: 3, gd: 20 });

    // Roundtrip check across a full year (2026)
    for (let m = 1; m <= 12; m += 1) {
      const j = gregorianToJalali(2026, m, 15);
      const g = jalaliToGregorian(j.jy, j.jm, j.jd);
      expect(g).toEqual({ gy: 2026, gm: m, gd: 15 });
    }
  });

  it('parses ISO Gregorian, Jalali, and datetime strings cleanly', () => {
    expect(parseDateValue('2026-12-23')).toEqual({
      isoDate: '2026-12-23',
      jy: 1405,
      jm: 10,
      jd: 2,
      time: '',
    });
    expect(parseDateValue('2026-12-23T14:35')).toEqual({
      isoDate: '2026-12-23',
      jy: 1405,
      jm: 10,
      jd: 2,
      time: '14:35',
    });
    // Persian digits Jalali date 1405-01-01 -> 2026-03-21
    expect(parseDateValue('۱۴۰۵/۰۱/۰۱')).toEqual({
      isoDate: '2026-03-21',
      jy: 1405,
      jm: 1,
      jd: 1,
      time: '',
    });
    expect(toFaDigits('1405/01/01')).toBe('۱۴۰۵/۰۱/۰۱');
    expect(toEnDigits('۱۴۰۵-۱۰-۰۲')).toBe('1405-10-02');
    expect(formatJalaliDisplay('2026-03-21')).toBe('۱۴۰۵/۰۱/۰۱');
  });

  it('renders PersianDatePicker and serializes selected Jalali day to ISO YYYY-MM-DD', async () => {
    const onChange = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <PersianDatePicker
          id="test-date"
          value="2026-03-21"
          onChange={onChange}
          ariaLabel="تاریخ آزمایشی"
          testId="test-picker"
        />
      );
    });

    const trigger = container.querySelector('[data-testid="test-picker"]') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    expect(trigger.textContent).toContain('۱۴۰۵/۰۱/۰۱');

    // Open popover
    await act(async () => {
      trigger.click();
    });

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain('فروردین');

    // Pick day 10 of Farvardin 1405 (= 2026-03-30)
    const dayButtons = Array.from(container.querySelectorAll('.sn-dp-day')) as HTMLButtonElement[];
    const day10 = dayButtons.find((btn) => btn.textContent === toFaDigits(10));
    expect(day10).toBeTruthy();

    await act(async () => {
      day10!.click();
    });

    expect(onChange).toHaveBeenCalledWith('2026-03-30');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('serializes YYYY-MM-DDTHH:MM when withTime is enabled', async () => {
    const onChange = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <PersianDatePicker
          id="test-dt"
          withTime
          value="2026-03-21T09:15"
          onChange={onChange}
          ariaLabel="تاریخ و ساعت"
          testId="test-dt-picker"
        />
      );
    });

    const trigger = container.querySelector('[data-testid="test-dt-picker"]') as HTMLButtonElement;
    await act(async () => {
      trigger.click();
    });

    const selects = container.querySelectorAll('.sn-dp-time-inputs select');
    expect(selects.length).toBe(2);

    // Pick day 5 of Farvardin 1405 (= 2026-03-25) keeping 09:15
    const dayButtons = Array.from(container.querySelectorAll('.sn-dp-day')) as HTMLButtonElement[];
    const day5 = dayButtons.find((btn) => btn.textContent === toFaDigits(5));
    await act(async () => {
      day5!.click();
    });

    expect(onChange).toHaveBeenCalledWith('2026-03-25T09:15');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('returns valid Asia/Tehran ISO date across UTC midnight boundary and validates Jalali leap-year Esfand 30', () => {
    expect(getTodayIsoLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // At 2026-03-20T22:00:00Z, UTC is still 2026-03-20, but Asia/Tehran (+03:30) is already 2026-03-21 (1405-01-01)
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-03-20T22:00:00Z'));
      expect(getTodayIsoLocal()).toBe('2026-03-21');
    } finally {
      vi.useRealTimers();
    }
    expect(isValidExpenseDateInput('1403-12-30')).toBe(true);
    expect(isValidExpenseDateInput('1404-12-30')).toBe(false);
    expect(isValidExpenseDateInput('1405-12-30')).toBe(false);
    expect(isValidExpenseDateInput('1405-12-29')).toBe(true);
  });
});
