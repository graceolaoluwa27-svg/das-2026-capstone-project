// Coordinates releasing seats and offering them in FIFO order to the waitlist.

import { systemClock } from '../lib/clock.js';

export const DEFAULT_OFFER_TTL_MS = 10 * 60 * 1000;

export function createSeatService({ repository, clock = systemClock, offerTtlMs = DEFAULT_OFFER_TTL_MS }) {
  async function offerNextForTier(tierId) {
    const waiting = await repository.listWaitingForTier(tierId);
    const head = waiting[0];
    if (!head) return null;

    // Atomically hold the seats for the person at the head of the line.
    if (!(await repository.reserveSeats(tierId, head.quantity))) {
      return null;
    }

    const offerExpiresAt = new Date(clock.now().getTime() + offerTtlMs).toISOString();
    return repository.updateWaitlistEntry({
      ...head,
      status: 'offered',
      offerExpiresAt,
    });
  }

  async function releaseAndOffer(tierId, quantity) {
    const released = await repository.releaseSeats(tierId, quantity);
    if (!released) return null;
    return offerNextForTier(tierId);
  }

  return {
    offerNextForTier,
    releaseAndOffer,
  };
}
