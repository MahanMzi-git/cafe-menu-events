import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import type { CafeEvent } from '../types/domain';
import { useCatalog } from '../lib/catalog';

export function Reservation({ eventList }: { eventList?: CafeEvent[] }) {
  const { events, site } = useCatalog();
  const activeEvents = eventList ?? events.data?.events ?? [];
  const siteSettings = site.data?.settings;
  const reservationHelpText = site.data?.editorialBlocks['reservation-help']?.text
    || (site.status === 'ready' ? 'جزئیات درخواستتان را آماده کنید و با کافه تماس بگیرید. ظرفیت و زمان برنامه‌ها در تماس بررسی می‌شود و رزرو پس از تأیید کافه قطعی است.' : '');
  const phoneHref = siteSettings?.phoneHref || '';
  const phoneLabel = siteSettings?.phone || '';
  const location = useLocation();
  const findEvent = (value: string) => activeEvents.find((item) => item.id === value || item.title === value);
  const requestedEvent = findEvent(new URLSearchParams(location.search).get('event') || '')?.id || '';
  const [event, setEvent] = useState(requestedEvent);
  const [request, setRequest] = useState('');
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<'name' | 'phone' | 'date' | 'time', string>>>({});
  const [today] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });

  useEffect(() => {
    setEvent(requestedEvent);
    setRequest('');
    setStatus('');
  }, [requestedEvent]);

  useEffect(() => {
    if (request) summaryRef.current?.focus();
  }, [request]);

  function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = formEvent.currentTarget;
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const phone = String(data.get('phone') || '').trim();
    const selectedEvent = findEvent(String(data.get('event') || ''));
    const guests = Number(data.get('guests') || 1).toLocaleString('fa-IR');
    const date = String(data.get('date') || '').trim();
    const time = String(data.get('time') || '').trim();

    const errors: Partial<Record<'name' | 'phone' | 'date' | 'time', string>> = {};
    if (!name) {
      errors.name = 'لطفاً نام و نام خانوادگی خود را وارد کنید.';
    }
    const normalizedDigits = phone
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\s\-()+]/g, '');
    if (!phone || !/^\d{8,15}$/.test(normalizedDigits)) {
      errors.phone = 'لطفاً یک شماره تلفن معتبر وارد کنید.';
    }
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const parsedDate = dateMatch ? new Date(`${date}T12:00:00`) : null;
    const isCalendarValid = parsedDate !== null
      && !Number.isNaN(parsedDate.getTime())
      && parsedDate.getFullYear() === Number(dateMatch![1])
      && parsedDate.getMonth() + 1 === Number(dateMatch![2])
      && parsedDate.getDate() === Number(dateMatch![3]);
    const maxYear = Number(today.slice(0, 4)) + 2;
    if (!isCalendarValid || date < today || Number(dateMatch![1]) > maxYear) {
      errors.date = 'لطفاً یک تاریخ معتبر (امروز یا روزهای آینده) انتخاب کنید.';
    }
    if (!time || !/^\d{2}:\d{2}$/.test(time)) {
      errors.time = 'لطفاً ساعت درخواستی را انتخاب کنید.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setRequest('');
      const firstKey = (['name', 'phone', 'date', 'time'] as const).find((k) => errors[k])!;
      setStatus(errors[firstKey]!);
      form.querySelector<HTMLInputElement>(`[name="${firstKey}"]`)?.focus();
      return;
    }

    setFieldErrors({});
    const dateLabel = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long' }).format(parsedDate!);
    setRequest([
      'درخواست رزرو در خانه سینادیا',
      `نام: ${name}`,
      `تلفن تماس: ${phone}`,
      `برنامه: ${selectedEvent?.title || 'رزرو میز'}`,
      `تاریخ درخواستی: ${dateLabel}`,
      `ساعت درخواستی: ${time}`,
      `تعداد نفرات: ${guests}`,
    ].join('\n'));
    setStatus('خلاصه آماده است. برای هماهنگی با کافه تماس بگیرید؛ رزرو پس از تأیید کافه قطعی می‌شود.');
  }

  async function copyRequest() {
    try {
      await navigator.clipboard.writeText(request);
      setStatus('خلاصه کپی شد. برای هماهنگی رزرو با کافه تماس بگیرید.');
    } catch {
      summaryRef.current?.focus();
      summaryRef.current?.select();
      setStatus('کپی خودکار در دسترس نیست؛ متن انتخاب‌شده را دستی کپی کنید و با کافه تماس بگیرید.');
    }
  }

  return <section className="section reserve mx-auto grid max-w-none grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)] gap-[clamp(2rem,8vw,8rem)]
    bg-wine px-4 py-20 text-cream [&>div]:mx-auto [&>div]:max-w-[550px] [&_form]:mx-auto [&_form]:grid
    [&_form]:w-full [&_form]:max-w-[550px] [&_form]:gap-[.9rem] [&_.eyebrow]:text-sand [&_label]:grid
    [&_label]:gap-[.3rem] [&_legend]:grid [&_legend]:gap-[.3rem] [&_input]:min-h-11 [&_input]:w-full
    [&_input]:rounded-[.4rem] [&_input]:border [&_input]:border-sand [&_input]:bg-cream [&_input]:px-[.7rem]
    [&_input]:py-2 [&_input]:text-tea [&_select]:min-h-11 [&_select]:w-full [&_select]:rounded-[.4rem]
    [&_select]:border [&_select]:border-sand [&_select]:bg-cream [&_select]:px-[.7rem] [&_select]:py-2
    [&_select]:text-tea max-[700px]:grid-cols-1 max-[700px]:gap-8 max-[700px]:py-14 [&_h2]:m-0 [&_h2]:font-display
    [&_h2]:text-[clamp(2.1rem,4.5vw,4rem)] [&_h2]:font-normal [&_h2]:leading-[1.2] [&_h2]:text-balance" id="reserve">
    <div><h2>برای میزتان هماهنگ کنید</h2>{site.status === 'error' ? (
      <p role="alert">اطلاعات تماس کافه از سرور دریافت نشد. <button className="underline cursor-pointer border-0 bg-transparent p-0 text-inherit" type="button" onClick={site.retry}>تلاش مجدد</button></p>
    ) : (
      <>{reservationHelpText && <p id="reservation-help">{reservationHelpText}</p>}{phoneHref && phoneLabel && <a className="inline-flex min-h-11 items-center" href={phoneHref}>تماس با کافه: <bdi className="ms-2">{phoneLabel}</bdi></a>}</>
    )}</div>
    <form noValidate onSubmit={submit} aria-describedby="reservation-help" onChange={() => { setRequest(''); setStatus(''); setFieldErrors({}); }}>
      <label>انتخاب رویداد<select name="event" value={event} onChange={(e) => setEvent(e.target.value)}><option value="">فقط رزرو میز</option>{activeEvents.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <label>نام و نام خانوادگی<input name="name" autoComplete="name" required pattern=".*\S.*" maxLength={100} aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? 'reserve-error-name' : undefined} placeholder="نام و نام خانوادگی…" />{fieldErrors.name && <span id="reserve-error-name" className="reserve-field-error" role="alert">{fieldErrors.name}</span>}</label>
      <label>شماره تلفن<input name="phone" type="tel" inputMode="tel" autoComplete="tel" required aria-invalid={Boolean(fieldErrors.phone)} aria-describedby={fieldErrors.phone ? 'reserve-error-phone' : undefined} placeholder="۰۹۱۲۳۴۵۶۷۸۹…" />{fieldErrors.phone && <span id="reserve-error-phone" className="reserve-field-error" role="alert">{fieldErrors.phone}</span>}</label>
      <div className="form-grid grid min-w-0 grid-cols-2 gap-3 max-[360px]:grid-cols-1"><label className="min-w-0">تاریخ درخواستی<input className="min-w-0" name="date" type="date" min={today} required aria-invalid={Boolean(fieldErrors.date)} aria-describedby={fieldErrors.date ? 'reserve-error-date' : undefined} />{fieldErrors.date && <span id="reserve-error-date" className="reserve-field-error" role="alert">{fieldErrors.date}</span>}</label><label className="min-w-0">ساعت درخواستی<input className="min-w-0" name="time" type="time" required aria-invalid={Boolean(fieldErrors.time)} aria-describedby={fieldErrors.time ? 'reserve-error-time' : undefined} />{fieldErrors.time && <span id="reserve-error-time" className="reserve-field-error" role="alert">{fieldErrors.time}</span>}</label></div>
      <fieldset><legend>تعداد نفرات</legend><div className="guest-options flex gap-[.4rem] [&_label]:relative [&_label]:block! [&_input]:absolute [&_input]:inset-0 [&_input]:m-0 [&_input]:size-full [&_input]:min-h-0! [&_input]:cursor-pointer [&_input]:border-0! [&_input]:p-0! [&_input]:opacity-0 [&_span]:grid
        [&_span]:size-11 [&_span]:cursor-pointer [&_span]:place-items-center [&_span]:rounded-[.4rem] [&_span]:border
        [&_span]:border-sand [&_input:checked+span]:bg-cream [&_input:checked+span]:text-wine [&_input:focus-visible+span]:outline-3 [&_input:focus-visible+span]:outline-ivory [&_input:focus-visible+span]:outline-offset-3 max-[400px]:grid
        max-[400px]:grid-cols-[repeat(3,2.75rem)]">{[1, 2, 3, 4, 5, 6].map((count) => <label key={count}><input type="radio" name="guests" value={count} defaultChecked={count === 1} /><span>{count.toLocaleString('fa-IR')}</span></label>)}</div></fieldset>
      <button className="button primary inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-[1.1rem]
        py-[.55rem] no-underline transition-[background-color,color,border-color] duration-200 ease-[ease]
        motion-reduce:transition-none border-transparent bg-red text-cream hover:bg-[#7c2d22]
        focus-visible:bg-[#7c2d22]" type="submit">آماده کردن درخواست</button>
      {request && <div className="grid min-w-0 gap-3">
        <label>خلاصهٔ درخواست<textarea ref={summaryRef} className="min-h-56 w-full rounded-[.4rem] border border-sand bg-cream p-3 text-tea" readOnly value={request} /></label>
        <button className="min-h-11 cursor-pointer rounded-full border border-sand px-4 py-2 hover:bg-cream hover:text-wine" type="button" onClick={copyRequest}>کپی جزئیات درخواست</button>
        {phoneLabel && <a className="inline-flex min-h-11 items-center justify-center rounded-full bg-cream px-4 py-2 text-wine" href={phoneHref}>تماس برای هماهنگی رزرو <bdi className="ms-2">{phoneLabel}</bdi></a>}
      </div>}
      <p className="form-status m-0 min-h-[1.7rem] text-ivory" role="status" aria-live="polite">{status}</p>
    </form>
  </section>;
}
