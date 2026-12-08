// API routes. Each handler only translates HTTP into a service call and the
// result back into HTTP. No business rules here.

import { optionalUser, requireRole, requireUser } from './guards.js';
import { openApiDocument } from './openapi.js';

function toNumber(value) {
  return value === undefined || value === '' ? undefined : Number(value);
}

function searchCriteria(query) {
  return {
    q: query.q,
    city: query.city,
    from: query.from,
    to: query.to,
    maxPriceCents: toNumber(query.maxPriceCents),
    onlyAvailable: query.onlyAvailable === 'true' || query.onlyAvailable === '1',
  };
}

function clientIp(request) {
  return request.socket?.remoteAddress || 'unknown';
}

export function registerApiRoutes(
  router,
  { authService, eventService, bookingService, waitlistService, checkinService, loginLimiter, checkinLimiter },
) {
  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument }));

  router.post('/api/auth/signup', async ({ body }) => ({
    status: 201,
    body: await authService.signup(body),
  }));

  router.post('/api/auth/login', async ({ request, body }) => {
    loginLimiter?.check(clientIp(request));
    return { status: 200, body: await authService.login(body) };
  });

  router.get('/api/auth/me', async ({ request }) => {
    const user = requireUser(request);
    return { status: 200, body: await authService.me(user.id) };
  });

  router.get('/api/organizer/events', async ({ request }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return { status: 200, body: { events: await eventService.listOrganizerEvents(user.id) } };
  });

  router.post('/api/events', async ({ request, body }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return { status: 201, body: await eventService.createEvent(user.id, body) };
  });

  router.get('/api/events', async ({ query }) => ({
    status: 200,
    body: { events: await eventService.searchPublishedEvents(searchCriteria(query), query.sort || 'date') },
  }));

  router.get('/api/events/:id', async ({ request, params }) => {
    const user = optionalUser(request);
    return { status: 200, body: await eventService.getEvent(user?.id ?? null, params.id) };
  });

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return { status: 201, body: await eventService.addTier(user.id, params.id, body) };
  });

  router.post('/api/events/:id/publish', async ({ request, params }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return { status: 200, body: await eventService.publishEvent(user.id, params.id) };
  });

  router.post('/api/events/:id/unpublish', async ({ request, params }) => {
    const user = requireRole(requireUser(request), 'organizer');
    return { status: 200, body: await eventService.unpublishEvent(user.id, params.id) };
  });

  router.get('/api/bookings', async ({ request }) => {
    const user = requireUser(request);
    return { status: 200, body: { bookings: await bookingService.listBookings(user.id) } };
  });

  router.post('/api/bookings', async ({ request, body }) => {
    const user = requireUser(request);
    return { status: 201, body: await bookingService.book(user.id, body) };
  });

  router.get('/api/bookings/:reference', async ({ request, params }) => {
    const user = requireUser(request);
    return { status: 200, body: await bookingService.getBooking(user.id, params.reference) };
  });

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => {
    const user = requireUser(request);
    return { status: 200, body: await bookingService.pay(user.id, params.reference, body) };
  });

  router.get('/api/bookings/:reference/refund-quote', async ({ request, params }) => {
    const user = requireUser(request);
    return { status: 200, body: await bookingService.quoteCancel(user.id, params.reference) };
  });

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => {
    const user = requireUser(request);
    return { status: 200, body: await bookingService.cancel(user.id, params.reference) };
  });

  router.post('/api/waitlist', async ({ request, body }) => {
    const user = requireUser(request);
    return { status: 201, body: await waitlistService.join(user.id, body) };
  });

  router.get('/api/waitlist', async ({ request }) => {
    const user = requireUser(request);
    return { status: 200, body: { entries: await waitlistService.listMine(user.id) } };
  });

  router.post('/api/waitlist/:id/accept', async ({ request, params }) => {
    const user = requireUser(request);
    return { status: 201, body: await waitlistService.acceptOffer(user.id, params.id) };
  });

  router.post('/api/checkin', async ({ request, body }) => {
    checkinLimiter?.check(clientIp(request));
    const user = requireRole(requireUser(request), 'staff');
    return { status: 200, body: await checkinService.checkIn(user.id, body) };
  });

  return router;
}
