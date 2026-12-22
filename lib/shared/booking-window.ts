export const BOOKING_WINDOW_DAYS = 45;

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Inclusive calendar-day window: today through 45 days ahead, in Japan time. */
export function bookingWindow(now: Date = new Date()) {
  const todayStartMs = Math.floor((now.getTime() + JST_OFFSET_MS) / DAY_MS) * DAY_MS - JST_OFFSET_MS;
  return {
    start: new Date(todayStartMs),
    endExclusive: new Date(todayStartMs + (BOOKING_WINDOW_DAYS + 1) * DAY_MS),
  };
}

export function isWithinBookingWindow(value: string | Date, now: Date = new Date()) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(timestamp)) return false;
  const { start, endExclusive } = bookingWindow(now);
  return timestamp >= start.getTime() && timestamp < endExclusive.getTime();
}

export const bookingWindowError = () => `予約できるのは今日から${BOOKING_WINDOW_DAYS}日先までです。`;
