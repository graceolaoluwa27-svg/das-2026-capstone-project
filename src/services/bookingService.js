// Booking rules for the API: book, pay (mock), quote refund, cancel.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { requireActor } from './eventService.js';

export const DEFAULT_HOLD_MS = 10 * 60 * 1000;

export function createBookingService({
  repository,
  paymentGateway,
  seatService = null,
  clock = systemClock,
  now,
  holdMs = DEFAULT_HOLD_MS,
  ticketSecret,
}) {
  const currentTime = () => (now ? now() : clock.now());

  function toPublicBooking(booking) {
    const { id, userId, chargeId, ...visible } = booking;
    if (booking.status === 'paid' && ticketSecret) {
      visible.ticketToken = signTicketToken(booking.reference, {
        secret: ticketSecret,
        now: () => currentTime().getTime(),
      });
    }
    return visible;
  }

  async function releaseSeatsAndOffer(tierId, quantity) {
    if (seatService) {
      await seatService.releaseAndOffer(tierId, quantity);
    } else {
      await repository.releaseSeats(tierId, quantity);
    }
  }

  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  return {
    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      if (!(await repository.reserveSeats(tierId, quantity))) {
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: currentTime().toISOString(),
      };
      try {
        return toPublicBooking(await repository.insertBooking(booking));
      } catch (error) {
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async listBookings(actorId) {
      const userId = requireActor(actorId);
      const rows = await repository.listBookingsByUser(userId);
      return rows.map(toPublicBooking);
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      if (booking.status === 'cancelled' && booking.expiredAt) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }
      if (booking.status === 'pending') {
        const nowDate = currentTime();
        if (nowDate.getTime() - new Date(booking.createdAt).getTime() >= holdMs) {
          const expired = await repository.transitionBookingStatus(booking.reference, 'pending', 'cancelled', {
            cancelledAt: nowDate.toISOString(),
            expiredAt: nowDate.toISOString(),
          });
          if (expired) await releaseSeatsAndOffer(booking.tierId, booking.quantity);
          throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
        }
      }

      assertTransition(booking.status, 'paid');
      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: currentTime().toISOString() };
      return toPublicBooking(await repository.updateBooking(paid));
    },

    async quoteCancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');

      if (booking.status === 'pending') {
        return { reference: booking.reference, status: booking.status, amountCents: booking.amountCents, refundCents: 0 };
      }

      const event = await repository.findEvent(booking.eventId);
      const refundCents = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: currentTime(),
      });
      return { reference: booking.reference, status: booking.status, amountCents: booking.amountCents, refundCents };
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');
      const nowIso = currentTime().toISOString();

      if (booking.status === 'pending') {
        const updated = await repository.transitionBookingStatus(booking.reference, 'pending', 'cancelled', {
          cancelledAt: nowIso,
        });
        if (!updated) {
          throw new DomainError('INVALID_TRANSITION', 'Booking state changed before cancellation');
        }
        await releaseSeatsAndOffer(booking.tierId, booking.quantity);
        return toPublicBooking(updated);
      }

      const event = await repository.findEvent(booking.eventId);
      const refundCents = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: currentTime(),
      });
      const targetStatus = refundCents > 0 ? 'refunded' : 'cancelled';

      // Compare-and-set on status ensures seats and refund happen at most once.
      const updated = await repository.transitionBookingStatus(booking.reference, 'paid', targetStatus, {
        refundedCents: refundCents,
        cancelledAt: nowIso,
      });
      if (!updated) {
        throw new DomainError('INVALID_TRANSITION', 'Booking state changed before cancellation');
      }

      await releaseSeatsAndOffer(booking.tierId, booking.quantity);
      if (refundCents > 0 && typeof paymentGateway.refund === 'function') {
        await paymentGateway.refund({
          chargeId: booking.chargeId,
          amountCents: refundCents,
          idempotencyKey: `refund:${booking.reference}`,
        });
      }

      return toPublicBooking(updated);
    },
  };
}
