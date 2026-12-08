// Single data-access module for the frontend.
// Pages import only from here and never call fetch() directly.
// In Build 6 this reads/updates mockData.js; Build 7 swaps the internals to fetch().

import { mockEvents } from './mockData.js';

const MAX_TICKETS_PER_BOOKING = 10;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const bookings = new Map();

function apiError(code, message, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function summarize(event) {
  const tiers = event.tiers;
  return {
    id: event.id,
    title: event.title,
    city: event.city,
    venue: event.venue,
    startsAt: event.startsAt,
    status: event.status,
    tierCount: tiers.length,
    minPriceCents: tiers.length ? Math.min(...tiers.map((t) => t.priceCents)) : null,
    seatsLeft: tiers.reduce((sum, t) => sum + (t.capacity - t.sold), 0),
  };
}

function withTiers(event) {
  return {
    ...summarize(event),
    organizerId: event.organizerId,
    tiers: event.tiers.map((tier) => ({
      ...tier,
      seatsLeft: tier.capacity - tier.sold,
    })),
  };
}

function generateReference() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let code = '';
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length];
  return code;
}

export async function listEvents(criteria = {}, sortBy = 'date') {
  const { q, city, maxPriceCents, onlyAvailable } = criteria;
  const text = q?.trim().toLowerCase();
  const wantedCity = city?.trim().toLowerCase();

  let list = mockEvents
    .filter((event) => event.status === 'published')
    .map(summarize)
    .filter((event) => {
      if (text && !`${event.title} ${event.venue}`.toLowerCase().includes(text)) return false;
      if (wantedCity && event.city.toLowerCase() !== wantedCity) return false;
      if (maxPriceCents !== undefined && (event.minPriceCents === null || event.minPriceCents > maxPriceCents)) {
        return false;
      }
      if (onlyAvailable && event.seatsLeft <= 0) return false;
      return true;
    });

  const byTitleThenId = (a, b) =>
    a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.id.localeCompare(b.id);

  if (sortBy === 'price') {
    list = [...list].sort(
      (a, b) => (a.minPriceCents ?? Infinity) - (b.minPriceCents ?? Infinity) || byTitleThenId(a, b),
    );
  } else if (sortBy === 'availability') {
    list = [...list].sort((a, b) => b.seatsLeft - a.seatsLeft || byTitleThenId(a, b));
  } else {
    list = [...list].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || byTitleThenId(a, b));
  }

  return { events: list };
}

export async function listCities() {
  const cities = new Set(mockEvents.filter((e) => e.status === 'published').map((e) => e.city));
  return [...cities].sort();
}

export async function getEvent(eventId) {
  const event = mockEvents.find((e) => e.id === eventId && e.status === 'published');
  if (!event) throw apiError('NOT_FOUND', 'Event not found', 404);
  return withTiers(event);
}

export async function createBooking({ tierId, quantity }) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
    throw apiError('VALIDATION', `Quantity must be between 1 and ${MAX_TICKETS_PER_BOOKING}`, 400);
  }

  let targetEvent;
  let targetTier;
  for (const event of mockEvents) {
    const found = event.tiers.find((t) => t.id === tierId);
    if (found) {
      targetEvent = event;
      targetTier = found;
      break;
    }
  }
  if (!targetTier) throw apiError('NOT_FOUND', 'Ticket tier not found', 404);

  const left = targetTier.capacity - targetTier.sold;
  if (left < quantity) {
    const msg = left <= 0 ? `${targetTier.name} is sold out` : `Only ${left} ticket(s) left in ${targetTier.name}`;
    throw apiError('SOLD_OUT', msg, 409);
  }

  targetTier.sold += quantity;

  let reference;
  do {
    reference = generateReference();
  } while (bookings.has(reference));

  const booking = {
    reference,
    eventId: targetEvent.id,
    tierId: targetTier.id,
    tierName: targetTier.name,
    quantity,
    amountCents: targetTier.priceCents * quantity,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  bookings.set(reference, booking);
  return { ...booking };
}

export async function pay(reference, { paymentToken }) {
  const booking = bookings.get(reference);
  if (!booking) throw apiError('NOT_FOUND', 'Booking not found', 404);
  if (booking.status !== 'pending') {
    throw apiError('INVALID_TRANSITION', `Cannot pay a ${booking.status} booking`, 409);
  }
  if (paymentToken !== 'tok_success') {
    throw apiError('PAYMENT_DECLINED', 'The card was declined. Try another card.', 402);
  }

  booking.status = 'paid';
  booking.paidAt = new Date().toISOString();
  return { ...booking };
}

export async function cancelBooking(reference) {
  const booking = bookings.get(reference);
  if (!booking) throw apiError('NOT_FOUND', 'Booking not found', 404);
  if (booking.status !== 'pending') {
    throw apiError('INVALID_STATE', 'Only unpaid bookings can be cancelled for now', 409);
  }

  for (const event of mockEvents) {
    const tier = event.tiers.find((t) => t.id === booking.tierId);
    if (tier) {
      tier.sold = Math.max(0, tier.sold - booking.quantity);
      break;
    }
  }

  booking.status = 'cancelled';
  booking.cancelledAt = new Date().toISOString();
  return { ...booking };
}
