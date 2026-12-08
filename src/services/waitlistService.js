// Waitlist join, offer acceptance, and user waitlist listing.

import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText, seatsLeft } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { requireActor } from './eventService.js';

export function createWaitlistService({ repository, seatService, clock = systemClock }) {
  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  return {
    async join(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const tierId = requireText(input.tierId, 'tierId');
      const quantity = input.quantity === undefined ? 1 : requireQuantity(input.quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');

      if (seatsLeft(tier) >= quantity) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }

      if (await repository.findActiveWaitlistEntry(tierId, userId)) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
      }

      const entry = await repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        createdAt: clock.now().toISOString(),
      });
      const queue = await repository.listWaitingForTier(tierId);
      return { ...entry, position: queue.length };
    },

    async acceptOffer(actorId, entryId) {
      const userId = requireActor(actorId);
      const entry = await repository.findWaitlistEntryById(entryId);
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
      if (entry.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person offered this seat can accept it');
      }

      const now = clock.now();
      const expiredByTime = entry.offerExpiresAt && new Date(entry.offerExpiresAt).getTime() <= now.getTime();
      if (entry.status === 'expired' || (entry.status === 'offered' && expiredByTime)) {
        if (entry.status === 'offered') {
          await repository.updateWaitlistEntry({ ...entry, status: 'expired' });
          await seatService.releaseAndOffer(entry.tierId, entry.quantity);
        }
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'This waitlist entry does not have an active offer');
      }

      const tier = await repository.findTier(entry.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');

      // Seats were already reserved when the offer was created.
      const booking = await repository.insertBooking({
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: tier.eventId,
        tierId: tier.id,
        quantity: entry.quantity,
        amountCents: tier.priceCents * entry.quantity,
        status: 'pending',
        createdAt: now.toISOString(),
      });

      const updatedEntry = await repository.updateWaitlistEntry({
        ...entry,
        status: 'accepted',
        bookingReference: booking.reference,
      });

      const { id, userId: _u, chargeId, ...publicBooking } = booking;
      return { booking: publicBooking, entry: updatedEntry };
    },

    async listMine(actorId) {
      const userId = requireActor(actorId);
      return repository.listWaitlistForUser(userId);
    },
  };
}
