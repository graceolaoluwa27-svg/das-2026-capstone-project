// Build 9: staff QR ticket check-in service.
// Uses a single atomic UPDATE (checkInBooking) so simultaneous scans admit at most once.

import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService({ repository, clock = systemClock, ticketSecret }) {
  return {
    async checkIn(staffId, input) {
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const token = requireText(input.token, 'token');
      const payload = verifyTicketToken(token, { secret: ticketSecret });

      const booking = await repository.findBookingByReference(payload.ref);
      if (!booking) {
        throw new DomainError('INVALID_TICKET', 'Ticket booking not found');
      }

      if (input.eventId && booking.eventId !== input.eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event');
      }

      const checkedInAt = clock.now().toISOString();
      const updated = await repository.checkInBooking(booking.reference, checkedInAt);
      if (!updated) {
        const current = await repository.findBookingByReference(booking.reference);
        if (current?.status === 'checked_in') {
          throw new DomainError(
            'ALREADY_CHECKED_IN',
            `Ticket already checked in at ${current.checkedInAt}`,
            { checkedInAt: current.checkedInAt },
          );
        }
        throw new DomainError('INVALID_STATE', `Cannot check in a ${current?.status ?? booking.status} booking`);
      }

      const { id, userId, chargeId, ...visible } = updated;
      return {
        admitted: true,
        checkedInBy: staffId,
        checkedInAt: updated.checkedInAt,
        booking: visible,
      };
    },
  };
}
