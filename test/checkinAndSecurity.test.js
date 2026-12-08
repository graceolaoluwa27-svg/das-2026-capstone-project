import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createTicketingServer } from '../src/server.js';

describe('ticketToken', () => {
  const secret = 'ticket-secret-for-test';

  it('signs and verifies reference + iat only (no personal data)', () => {
    const token = signTicketToken('A4WMMBBT', { secret, now: () => 10_000 });
    const payload = verifyTicketToken(token, { secret });
    assert.deepEqual(payload, { ref: 'A4WMMBBT', iat: 10 });
  });

  it('rejects forged or edited tokens', () => {
    const token = signTicketToken('A4WMMBBT', { secret });
    const [, sig] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ ref: 'HACKED99', iat: 10 })).toString('base64url');
    assert.throws(() => verifyTicketToken(`${forgedPayload}.${sig}`, { secret }), { code: 'INVALID_TICKET' });
    assert.throws(() => verifyTicketToken('garbage', { secret }), { code: 'INVALID_TICKET' });
  });
});

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`Build 9: check-in and security (${name})`, () => {
    let server;
    let baseUrl;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      server = createTicketingServer({
        repository: makeRepository(),
        ticketSecret: 'test-ticket-secret',
        loginLimit: 3,
        checkinLimit: 10,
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
      return { status: res.status, headers: res.headers, body: await res.json() };
    }

    async function signup(email, role) {
      return (await api('POST', '/api/auth/signup', { body: { email, password: 'password123', role } })).body.token;
    }

    async function setupPaidBooking() {
      const org = await signup('org@example.com', 'organizer');
      const att = await signup('att@example.com', 'attendee');
      const staff = await signup('staff@example.com', 'staff');

      const event = (await api('POST', '/api/events', {
        token: org,
        body: { title: 'Door Event', city: 'Lagos', startsAt: '2026-12-25T18:00:00Z' },
      })).body;
      const tier = (await api('POST', `/api/events/${event.id}/tiers`, {
        token: org,
        body: { name: 'GA', priceCents: 5000, capacity: 5 },
      })).body;
      await api('POST', `/api/events/${event.id}/publish`, { token: org });

      const booking = (await api('POST', '/api/bookings', { token: att, body: { tierId: tier.id, quantity: 1 } })).body;
      const paid = (await api('POST', `/api/bookings/${booking.reference}/pay`, {
        token: att,
        body: { paymentToken: 'tok_success' },
      })).body;

      return { org, att, staff, event, paid };
    }

    it('admits a paid ticket once and rejects duplicate scans with first check-in time', async () => {
      const { staff, paid } = await setupPaidBooking();
      assert.ok(paid.ticketToken);

      const first = await api('POST', '/api/checkin', { token: staff, body: { token: paid.ticketToken } });
      assert.equal(first.status, 200);
      assert.equal(first.body.admitted, true);
      assert.equal(first.body.booking.status, 'checked_in');

      const dup = await api('POST', '/api/checkin', { token: staff, body: { token: paid.ticketToken } });
      assert.equal(dup.status, 409);
      assert.equal(dup.body.error.code, 'ALREADY_CHECKED_IN');
      assert.match(dup.body.error.message, new RegExp(first.body.checkedInAt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    });

    it('rejects forged tokens, wrong event, wrong role, and cancelled bookings', async () => {
      const { att, staff, paid } = await setupPaidBooking();

      // Wrong role (attendee)
      const wrongRole = await api('POST', '/api/checkin', { token: att, body: { token: paid.ticketToken } });
      assert.equal(wrongRole.status, 403);
      assert.equal(wrongRole.body.error.code, 'FORBIDDEN');

      // Forged token
      const forged = await api('POST', '/api/checkin', { token: staff, body: { token: 'forged.token' } });
      assert.equal(forged.status, 400);
      assert.equal(forged.body.error.code, 'INVALID_TICKET');

      // Wrong event
      const wrongEvent = await api('POST', '/api/checkin', {
        token: staff,
        body: { token: paid.ticketToken, eventId: 'different-event-id' },
      });
      assert.equal(wrongEvent.status, 409);
      assert.equal(wrongEvent.body.error.code, 'WRONG_EVENT');

      // Cancelled booking
      await api('POST', `/api/bookings/${paid.reference}/cancel`, { token: att });
      const cancelledScan = await api('POST', '/api/checkin', { token: staff, body: { token: paid.ticketToken } });
      assert.equal(cancelledScan.status, 409);
      assert.equal(cancelledScan.body.error.code, 'INVALID_STATE');
    });

    it('admits at most once when two staff scan the same ticket simultaneously', async () => {
      const { staff, paid } = await setupPaidBooking();
      const [r1, r2] = await Promise.all([
        api('POST', '/api/checkin', { token: staff, body: { token: paid.ticketToken } }),
        api('POST', '/api/checkin', { token: staff, body: { token: paid.ticketToken } }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      assert.deepEqual(statuses, [200, 409]);
    });

    it('includes security headers and rate-limits login attempts', async () => {
      const health = await api('GET', '/health');
      assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(health.headers.get('referrer-policy'), 'no-referrer');
      assert.match(health.headers.get('content-security-policy'), /script-src 'self'/);

      for (let i = 0; i < 3; i += 1) {
        await api('POST', '/api/auth/login', { body: { email: 'a@b.com', password: 'wrongpassword' } });
      }
      const limited = await api('POST', '/api/auth/login', { body: { email: 'a@b.com', password: 'wrongpassword' } });
      assert.equal(limited.status, 429);
      assert.equal(limited.body.error.code, 'RATE_LIMITED');
    });
  });
}
