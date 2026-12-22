import assert from 'node:assert/strict';
import test from 'node:test';
import { BOOKING_WINDOW_DAYS, bookingWindow, isWithinBookingWindow } from '../lib/shared/booking-window.ts';

test('booking window is today through 45 days ahead in Japan time', () => {
  const now = new Date('2026-12-04T03:00:00.000Z'); // 12:00 JST
  const window = bookingWindow(now);
  assert.equal(BOOKING_WINDOW_DAYS, 45);
  assert.equal(window.start.toISOString(), '2026-12-03T15:00:00.000Z');
  assert.equal(window.endExclusive.toISOString(), '2027-01-18T15:00:00.000Z');
  assert.equal(isWithinBookingWindow('2027-01-18T14:59:59.999Z', now), true);
  assert.equal(isWithinBookingWindow('2027-01-18T15:00:00.000Z', now), false);
  assert.equal(isWithinBookingWindow('2026-12-03T14:59:59.999Z', now), false);
});

test('new 45th day enters the window when the Japan date changes', () => {
  const beforeMidnight = new Date('2026-12-04T14:59:59.000Z');
  const afterMidnight = new Date('2026-12-04T15:00:00.000Z');
  const newlyPublished = '2027-01-19T03:00:00.000Z';
  assert.equal(isWithinBookingWindow(newlyPublished, beforeMidnight), false);
  assert.equal(isWithinBookingWindow(newlyPublished, afterMidnight), true);
});
