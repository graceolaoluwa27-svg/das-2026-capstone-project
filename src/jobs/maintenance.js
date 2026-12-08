// Scheduled maintenance: expire unpaid booking holds and timed waitlist offers.

import { systemClock } from '../lib/clock.js';

export const DEFAULT_HOLD_MS = 10 * 60 * 1000;

export async function runMaintenance({
  repository,
  seatService,
  clock = systemClock,
  holdMs = DEFAULT_HOLD_MS,
}) {
  const now = clock.now();
  const nowIso = now.toISOString();
  const cutoffIso = new Date(now.getTime() - holdMs).toISOString();

  let expiredBookings = 0;
  let expiredOffers = 0;

  const staleBookings = await repository.listExpiredPendingBookings(cutoffIso);
  for (const booking of staleBookings) {
    const transitioned = await repository.transitionBookingStatus(booking.reference, 'pending', 'cancelled', {
      cancelledAt: nowIso,
      expiredAt: nowIso,
    });
    if (transitioned) {
      expiredBookings += 1;
      await seatService.releaseAndOffer(booking.tierId, booking.quantity);
    }
  }

  const staleOffers = await repository.listExpiredOffers(nowIso);
  for (const offer of staleOffers) {
    await repository.updateWaitlistEntry({ ...offer, status: 'expired' });
    expiredOffers += 1;
    await seatService.releaseAndOffer(offer.tierId, offer.quantity);
  }

  return { expiredBookings, expiredOffers };
}

export function startMaintenanceJob({
  repository,
  seatService,
  clock = systemClock,
  holdMs = DEFAULT_HOLD_MS,
  intervalMs = 30_000,
}) {
  const timer = setInterval(() => {
    runMaintenance({ repository, seatService, clock, holdMs }).catch(() => {});
  }, intervalMs);
  timer.unref();

  return {
    stop() {
      clearInterval(timer);
    },
  };
}
