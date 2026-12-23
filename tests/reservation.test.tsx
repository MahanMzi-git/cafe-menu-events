import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reservation } from '../src/components/Reservation';
import type { CafeEvent } from '../src/types/domain';

describe('reservation contact handoff', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(createElement(MemoryRouter, { initialEntries: ['/index.html?event=program-music#reserve'] }, createElement(Reservation))));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function prepare() {
    for (const [name, value] of Object.entries({ name: 'سارا رضایی', phone: '۰۹۱۲۳۴۵۶۷۸۹', date: '2027-01-10', time: '18:30' })) {
      container.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value = value;
    }
    container.querySelector<HTMLInputElement>('[name="guests"][value="3"]')!.checked = true;
    act(() => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  }

  it('excludes unconfirmed hidden legacy events from booking selection and falls back to table reservation', () => {
    const select = container.querySelector<HTMLSelectElement>('[name="event"]')!;
    expect(select.value).toBe('');
    expect([...select.options].map((opt) => opt.value)).toEqual(['']);
    expect(container.querySelector<HTMLInputElement>('[name="date"]')!.readOnly).toBe(false);
    prepare();
    const summary = container.querySelector('textarea')!;
    expect(summary.value).toContain('سارا رضایی');
    expect(summary.value).toContain('۰۹۱۲۳۴۵۶۷۸۹');
    expect(summary.value).toContain('برنامه: رزرو میز');
    expect(summary.value).toContain('18:30');
    expect(summary.value).toContain('تعداد نفرات: ۳');
    expect(document.activeElement).toBe(summary);
    expect(container.querySelector('[role="status"]')!.textContent).toContain('پس از تأیید کافه');
    expect(container.querySelectorAll('a[href="tel:+989158585443"]')).toHaveLength(2);
    expect(container.querySelector<HTMLInputElement>('[name="name"]')!.value).toBe('سارا رضایی');
  });

  it('preselects eligible published events when present while legacy events remain hidden', () => {
    const eligible: CafeEvent[] = [{
      id: 'confirmed-music-night',
      category: 'music',
      title: 'شب موسیقی تاییدشده',
      description: 'برنامهٔ دارای تاریخ قطعی.',
      dateLabel: '۲۵ آذر ۱۴۰۵ · جمعه',
      time: '۲۰:۰۰',
      image: '/assets/cafe/images/event-music-opt-320.webp',
      alt: 'تصویر شب موسیقی',
    }];
    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(createElement(
      MemoryRouter,
      { initialEntries: ['/index.html?event=confirmed-music-night#reserve'] },
      createElement(Reservation, { eventList: eligible }),
    )));
    const select = container.querySelector<HTMLSelectElement>('[name="event"]')!;
    expect(select.value).toBe('confirmed-music-night');
    expect([...select.options].map((opt) => opt.value)).toEqual(['', 'confirmed-music-night']);
    prepare();
    expect(container.querySelector('textarea')!.value).toContain('شب موسیقی تاییدشده');
  });

  it('copies the prepared request and provides manual selection when clipboard access fails', async () => {
    prepare();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const copy = container.querySelector<HTMLButtonElement>('button[type="button"]')!;
    await act(async () => copy.click());
    expect(writeText).toHaveBeenCalledWith(container.querySelector('textarea')!.value);
    expect(container.querySelector('[role="status"]')!.textContent).toContain('خلاصه کپی شد');
    writeText.mockRejectedValueOnce(new Error('denied'));
    await act(async () => copy.click());
    const summary = container.querySelector('textarea')!;
    expect(summary.selectionEnd).toBe(summary.value.length);
    expect(container.querySelector('[role="status"]')!.textContent).toContain('دستی کپی');
  });

  it('removes a stale summary when the request changes', () => {
    prepare();
    act(() => container.querySelector<HTMLSelectElement>('[name="event"]')!.dispatchEvent(new Event('change', { bubbles: true })));
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.querySelector('[role="status"]')!.textContent).toBe('');
  });

  it('validates empty submission, missing name, invalid phone, invalid/past dates, and missing time in Persian without throwing', () => {
    // 1. Completely empty submission
    act(() => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(container.querySelector('textarea')).toBeNull();
    expect(container.querySelector('#reserve-error-name')?.textContent).toContain('نام');
    expect(container.querySelector('#reserve-error-phone')?.textContent).toContain('شماره تلفن');
    expect(container.querySelector('#reserve-error-date')?.textContent).toContain('تاریخ معتبر');
    expect(container.querySelector('#reserve-error-time')?.textContent).toContain('ساعت');

    // 2. Invalid, impossible, and past dates with valid other fields
    for (const badDate of ['', 'not-a-date', '2027-02-31', '2020-01-01']) {
      container.querySelector<HTMLInputElement>('[name="name"]')!.value = 'سارا رضایی';
      container.querySelector<HTMLInputElement>('[name="phone"]')!.value = '۰۹۱۲۳۴۵۶۷۸۹';
      container.querySelector<HTMLInputElement>('[name="date"]')!.value = badDate;
      container.querySelector<HTMLInputElement>('[name="time"]')!.value = '18:30';
      act(() => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      expect(container.querySelector('textarea')).toBeNull();
      expect(container.querySelector('[role="status"]')!.textContent).toContain('تاریخ معتبر');
      expect(container.querySelector('#reserve-error-date')?.textContent).toContain('تاریخ معتبر');
    }
  });
});
