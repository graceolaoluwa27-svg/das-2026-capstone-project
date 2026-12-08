import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { runMaintenance } from '../src/jobs/maintenance.js';
import { createClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createTicketingServer } from '../src/server.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe('refundPolicy boundaries', () => {
  const startsAt = '2026-12-20T12:00:00.000Z';
  const startMs = new Date(startsAt).getTime();

  it('gives 100% at exactly 7 days or more before start', () => {
    assert.equal(calculateRefund({ amountCents: 1001, startsAt, now: new Date(startMs - 7 * DAY) }), 1001);
    assert.equal(calculateRefund({ amountCents: 1001, startsAt, now: new Date(startMs - 10 * DAY) }), 1001);
  });

  it('gives 50% (floored) at 6d 23h and at exactly 2 days before start', () => {
    assert.equal(calculateRefund({ amountCents: 1001, startsAt, now: new Date(startMs - (7 * DAY - HOUR)) }), 500);
    assert.equal(calculateRefund({ amountCents: 1001, startsAt, now: new Date(startMs - 2 * DAY) }), 500);
  });

  it('gives 0% at 1d 23h before start', () => {
    assert.equal(calculateRefund({ amountCents: 1001, startsAt, now: new Date(startMs - (2 * DAY - HOUR)) }), 0);
  });

  it('throws EVENT_STARTED once the event has started', () => {
    assert.throws(
      () => calculateRefund({ amountCents: 1000, startsAt, now: new Date(startMs) }),
      { code: 'EVENT_STARTED' },
    );
  });
});

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`Build 8: refunds, expiry, and waitlist (${name})`, () => {
    let clock;
    let gateway;
    let repository;
    let server;
    let baseUrl;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      clock = createClock('2026-12-10T12:00:00.000Z');
      gateway = createMockPaymentGateway();
      repository = makeRepository();
      server = createTicketingServer({
        repository,
        paymentGateway: gateway,
        clock,
        holdMs: 10 * 60 * 1000,
        offerTtlMs: 5 * 60 * 1000,
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
    });

    async function api(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    }

    async function signup(email, role = 'attendee') {
      const res = await api('POST', '/api/auth/signup', { body: { email, password: 'password123', role } });
      return res.body.token;
    }

    async function setupEvent({ startsAt = '2026-12-20T12:00:00.000Z', capacity = 2 } = {}) {
      const orgToken = await signup('org@example.com', 'organizer');
      const event = (await api('POST', '/api/events', {
        token: orgToken,
        body: { title: 'Concert', city: 'Lagos', startsAt },
      })).body;
      const tier = (await api('POST', `/api/events/${event.id}/tiers`, {
        token: orgToken,
        body: { name: 'GA', priceCents: 10_000, capacity },
      })).body;
      await api('POST', `/api/events/${event.id}/publish`, { token: orgToken });
      return { event, tier };
    }

    it('cancelling a paid booking refunds by policy and never releases seats twice', async () => {
      const { event, tier } = await setupEvent({ startsAt: '2026-12-20T12:00:00.000Z', capacity: 2 });
      const ada = await signup('ada@example.com');

      const booking = (await api('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;
      await api('POST', `/api/bookings/${booking.reference}/pay`, { token: ada, body: { paymentToken: 'tok_success' } });

      const quote = await api('GET', `/api/bookings/${booking.reference}/refund-quote`, { token: ada });
      assert.equal(quote.status, 200);
      assert.equal(quote.body.refundCents, 10_000);

      // Simultaneous cancel requests: exactly one succeeds and releases the seat once.
      const [r1, r2] = await Promise.all([
        api('POST', `/api/bookings/${booking.reference}/cancel`, { token: ada }),
        api('POST', `/api/bookings/${booking.reference}/cancel`, { token: ada }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      assert.deepEqual(statuses, [200, 409]);
      assert.equal(gateway.refundCount, 1);

      const ev = await api('GET', `/api/events/${event.id}`);
      assert.equal(ev.body.tiers[0].seatsLeft, 2);
    });

    it('expires unpaid holds, leaves paid bookings alone, and rejects late payment with BOOKING_EXPIRED', async () => {
      const { event, tier } = await setupEvent({ capacity: 2 });
      const ada = await signup('ada@example.com');
      const bayo = await signup('bayo@example.com');

      const pending = (await api('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body;
      const paid = (await api('POST', '/api/bookings', { token: bayo, body: { tierId: tier.id, quantity: 1 } })).body;
      await api('POST', `/api/bookings/${paid.reference}/pay`, { token: bayo, body: { paymentToken: 'tok_success' } });

      clock.advanceBy(11 * 60 * 1000);
      const result = await runMaintenance({
        repository,
        seatService: server.context.seatService,
        clock,
        holdMs: 10 * 60 * 1000,
      });
      assert.equal(result.expiredBookings, 1);

      const payLate = await api('POST', `/api/bookings/${pending.reference}/pay`, {
        token: ada,
        body: { paymentToken: 'tok_success' },
      });
      assert.equal(payLate.status, 409);
      assert.equal(payLate.body.error.code, 'BOOKING_EXPIRED');

      const paidCheck = await api('GET', `/api/bookings/${paid.reference}`, { token: bayo });
      assert.equal(paidCheck.body.status, 'paid');

      const ev = await api('GET', `/api/events/${event.id}`);
      assert.equal(ev.body.tiers[0].seatsLeft, 1);
    });

    it('enforces waitlist rules, FIFO offer hold, expiry pass-on, and OFFER_EXPIRED', async () => {
      const { event, tier } = await setupEvent({ capacity: 1 });
      const holder = await signup('holder@example.com');
      const a = await signup('a@example.com');
      const b = await signup('b@example.com');
      const c = await signup('c@example.com');

      // Cannot join waitlist while seats are available.
      const earlyJoin = await api('POST', '/api/waitlist', { token: a, body: { tierId: tier.id, quantity: 1 } });
      assert.equal(earlyJoin.status, 409);
      assert.equal(earlyJoin.body.error.code, 'NOT_SOLD_OUT');

      // Sell out the tier.
      const held = (await api('POST', '/api/bookings', { token: holder, body: { tierId: tier.id, quantity: 1 } })).body;

      // A, B, C join in order.
      const joinA = await api('POST', '/api/waitlist', { token: a, body: { tierId: tier.id, quantity: 1 } });
      assert.equal(joinA.status, 201);
      assert.equal(joinA.body.position, 1);

      // Duplicate join is rejected.
      const dupA = await api('POST', '/api/waitlist', { token: a, body: { tierId: tier.id, quantity: 1 } });
      assert.equal(dupA.status, 409);
      assert.equal(dupA.body.error.code, 'ALREADY_ON_WAITLIST');

      await api('POST', '/api/waitlist', { token: b, body: { tierId: tier.id, quantity: 1 } });
      await api('POST', '/api/waitlist', { token: c, body: { tierId: tier.id, quantity: 1 } });

      // Holder cancels -> seat is offered to A (and held, so seatsLeft stays 0).
      await api('POST', `/api/bookings/${held.reference}/cancel`, { token: holder });

      const listA = (await api('GET', '/api/waitlist', { token: a })).body.entries;
      const listB = (await api('GET', '/api/waitlist', { token: b })).body.entries;
      assert.equal(listA[0].status, 'offered');
      assert.equal(listB[0].status, 'waiting');
      assert.equal((await api('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 0);

      // A's offer expires -> maintenance passes it to B.
      clock.advanceBy(6 * 60 * 1000);
      await runMaintenance({ repository, seatService: server.context.seatService, clock });

      // A trying to accept expired offer gets OFFER_EXPIRED.
      const lateAccept = await api('POST', `/api/waitlist/${listA[0].id}/accept`, { token: a });
      assert.equal(lateAccept.status, 409);
      assert.equal(lateAccept.body.error.code, 'OFFER_EXPIRED');

      // B now has the offer and can accept it into a pending booking.
      const listBAfter = (await api('GET', '/api/waitlist', { token: b })).body.entries;
      assert.equal(listBAfter[0].status, 'offered');
      const accepted = await api('POST', `/api/waitlist/${listBAfter[0].id}/accept`, { token: b });
      assert.equal(accepted.status, 201);
      assert.equal(accepted.body.booking.status, 'pending');
    });
  });
}
