import type { CafeEvent } from '../types/domain';
export const events: CafeEvent[] = [
 { id:'program-reading', category:'arts', title:'نمایشنامه خوانی', description:'خواندن نمایشنامه و همراه شدن با جهان شخصیت‌ها، در جمع خانه.', dateLabel:'۲۷ آبان · عصر چهارشنبه', time:'۱۷:۰۰', image:'/assets/cafe/images/event-reading-opt-320.webp', alt:'نگارهٔ سنتی، تصویر نمادین نمایشنامه‌خوانی' },
 { id:'program-painting', category:'arts', title:'نقاشی بزرگسالان', description:'فرصتی برای کنار هم نقاشی کردن و تجربهٔ رنگ و تصویر.', dateLabel:'۲۷ آبان · عصر چهارشنبه', time:'۱۸:۳۰', image:'/assets/cafe/images/event-painting-opt-320.webp', alt:'نگارگری سنتی دورهٔ قاجار، تصویر نمادین کارگاه نقاشی' },
 { id:'program-music', category:'music', title:'موسیقی سنتی', description:'شبی با نوای موسیقی سنتی و لحظه‌هایی برای شنیدن.', dateLabel:'۲۹ آبان · جمعه شب', time:'۲۰:۰۰', image:'/assets/cafe/images/event-music-opt-320.webp', alt:'نگارهٔ سنتی، تصویر نمادین موسیقی سنتی' },
 { id:'program-kids', category:'kids', title:'نقاشی با کودک', description:'تجربهٔ رنگ و نقاشی در کنار کودک.', dateLabel:'۳۰ آبان · شنبه عصر', time:'۱۷:۰۰', image:'/assets/cafe/images/event-kids-painting-opt-320.webp', alt:'تصویر هنری همراهی بزرگسال و کودک هنگام نقاشی' }
];

/** Preserved legacy records whose historical date labels lack year/recurrence confirmation (D03/D04). */
export const legacyUnconfirmedEventIds = new Set<string>([
  'program-reading',
  'program-painting',
  'program-music',
  'program-kids',
]);

/** Only confirmed scheduled events are exposed publicly; unconfirmed legacy entries stay hidden per D04. */
export const publicEvents: CafeEvent[] = events.filter(
  (event) => !legacyUnconfirmedEventIds.has(event.id),
);

/** Accept old title-based links while using stable IDs for administrative/legacy lookups. */
export function resolveEvent(value: string): CafeEvent | undefined {
  return events.find((event) => event.id === value || event.title === value);
}

/** Resolve only publicly eligible events for reservation and search destinations. */
export function resolvePublicEvent(value: string): CafeEvent | undefined {
  return publicEvents.find((event) => event.id === value || event.title === value);
}
