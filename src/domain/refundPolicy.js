// Pure refund policy calculation (whole cents).
// >= 7 days before start: 100%
// >= 2 days before start: 50% (Math.floor)
// <  2 days before start: 0%
// Event already started: throws EVENT_STARTED

import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function calculateRefund({ amountCents, startsAt, now = new Date() }) {
  const startMs = new Date(startsAt).getTime();
  const nowMs = new Date(now).getTime();

  if (Number.isNaN(startMs) || Number.isNaN(nowMs)) {
    throw new DomainError('VALIDATION', 'startsAt and now must be valid dates');
  }

  const remainingMs = startMs - nowMs;
  if (remainingMs <= 0) {
    throw new DomainError('EVENT_STARTED', 'Cannot cancel a booking after the event has started');
  }

  if (remainingMs >= 7 * DAY_MS) {
    return amountCents;
  }
  if (remainingMs >= 2 * DAY_MS) {
    return Math.floor(amountCents * 0.5);
  }
  return 0;
}
