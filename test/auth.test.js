import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('password hashing', () => {
  it('hashes with a random salt and verifies in constant time', async () => {
    const hash1 = await hashPassword('supersecret1');
    const hash2 = await hashPassword('supersecret1');
    assert.notEqual(hash1, hash2);
    assert.equal(hash1.includes('supersecret1'), false);
    assert.equal(await verifyPassword('supersecret1', hash1), true);
    assert.equal(await verifyPassword('wrongpassword', hash1), false);
    assert.equal(await verifyPassword('supersecret1', 'not-a-hash'), false);
  });
});

describe('HS256 token', () => {
  const secret = 'test-secret';

  it('signs and verifies a payload', () => {
    const token = signToken({ sub: 'u1', role: 'attendee' }, { secret, expiresInSeconds: 60, now: () => 1000 });
    const payload = verifyToken(token, { secret, now: () => 1000 });
    assert.equal(payload.sub, 'u1');
    assert.equal(payload.role, 'attendee');
  });

  it('rejects expired tokens', () => {
    const token = signToken({ sub: 'u1', role: 'attendee' }, { secret, expiresInSeconds: 60, now: () => 0 });
    assert.throws(() => verifyToken(token, { secret, now: () => 61_000 }), { code: 'UNAUTHENTICATED' });
  });

  it('rejects tokens with alg other than HS256', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ sub: 'u1', role: 'organizer', exp: 9999999999 })).toString('base64url');
    assert.throws(() => verifyToken(`${header}.${body}.`, { secret }), { code: 'UNAUTHENTICATED' });
  });

  it('rejects tampered tokens', () => {
    const token = signToken({ sub: 'u1', role: 'attendee' }, { secret, expiresInSeconds: 60 });
    const [h, , s] = token.split('.');
    const forgedBody = Buffer.from(JSON.stringify({ sub: 'u1', role: 'organizer', exp: 9999999999 })).toString('base64url');
    assert.throws(() => verifyToken(`${h}.${forgedBody}.${s}`, { secret }), { code: 'UNAUTHENTICATED' });
  });
});

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`auth & ownership (${name} repository)`, () => {
    let server;
    let baseUrl;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      server = createTicketingServer({ repository: makeRepository() });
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

    it('signs up, logs in, and returns /api/auth/me without password fields', async () => {
      const signup = await api('POST', '/api/auth/signup', {
        body: { name: 'Ada', email: 'ada@example.com', password: 'password123' },
      });
      assert.equal(signup.status, 201);
      assert.equal(signup.body.user.role, 'attendee');
      assert.equal('password' in signup.body.user, false);
      assert.equal('passwordHash' in signup.body.user, false);
      assert.ok(signup.body.token);

      const me = await api('GET', '/api/auth/me', { token: signup.body.token });
      assert.equal(me.status, 200);
      assert.equal(me.body.user.email, 'ada@example.com');

      const login = await api('POST', '/api/auth/login', {
        body: { email: 'ADA@example.com', password: 'password123' },
      });
      assert.equal(login.status, 200);
      assert.ok(login.body.token);
    });

    it('rejects duplicate email with EMAIL_TAKEN and short password with VALIDATION', async () => {
      await api('POST', '/api/auth/signup', { body: { email: 'ada@example.com', password: 'password123' } });
      const dup = await api('POST', '/api/auth/signup', { body: { email: 'ada@example.com', password: 'password123' } });
      assert.equal(dup.status, 409);
      assert.equal(dup.body.error.code, 'EMAIL_TAKEN');

      const short = await api('POST', '/api/auth/signup', { body: { email: 'b@example.com', password: 'short' } });
      assert.equal(short.status, 400);
      assert.equal(short.body.error.code, 'VALIDATION');
    });

    it('gives the same INVALID_CREDENTIALS error for unknown email and wrong password', async () => {
      await api('POST', '/api/auth/signup', { body: { email: 'ada@example.com', password: 'password123' } });
      const badEmail = await api('POST', '/api/auth/login', { body: { email: 'nope@example.com', password: 'password123' } });
      const badPass = await api('POST', '/api/auth/login', { body: { email: 'ada@example.com', password: 'wrongpassword' } });
      assert.equal(badEmail.status, 401);
      assert.equal(badPass.status, 401);
      assert.deepEqual(badEmail.body, badPass.body);
      assert.equal(badEmail.body.error.code, 'INVALID_CREDENTIALS');
    });

    it('rejects missing or invalid bearer tokens with UNAUTHENTICATED', async () => {
      const missing = await api('GET', '/api/auth/me');
      assert.equal(missing.status, 401);
      assert.equal(missing.body.error.code, 'UNAUTHENTICATED');

      const bad = await api('GET', '/api/auth/me', { token: 'not.a.token' });
      assert.equal(bad.status, 401);
      assert.equal(bad.body.error.code, 'UNAUTHENTICATED');
    });

    it('enforces organizer roles and private booking ownership (S13)', async () => {
      const orgA = (await api('POST', '/api/auth/signup', { body: { email: 'orga@example.com', password: 'password123', role: 'organizer' } })).body;
      const orgB = (await api('POST', '/api/auth/signup', { body: { email: 'orgb@example.com', password: 'password123', role: 'organizer' } })).body;
      const attA = (await api('POST', '/api/auth/signup', { body: { email: 'atta@example.com', password: 'password123', role: 'attendee' } })).body;
      const attB = (await api('POST', '/api/auth/signup', { body: { email: 'attb@example.com', password: 'password123', role: 'attendee' } })).body;

      // Attendee cannot create an event.
      const forbiddenCreate = await api('POST', '/api/events', {
        token: attA.token,
        body: { title: 'Hack', city: 'Lagos', startsAt: '2026-12-20T18:00:00Z' },
      });
      assert.equal(forbiddenCreate.status, 403);
      assert.equal(forbiddenCreate.body.error.code, 'FORBIDDEN');

      // Organizer A creates, adds tier, publishes.
      const event = (await api('POST', '/api/events', {
        token: orgA.token,
        body: { title: 'Org A Event', city: 'Lagos', startsAt: '2026-12-20T18:00:00Z' },
      })).body;
      const tier = (await api('POST', `/api/events/${event.id}/tiers`, {
        token: orgA.token,
        body: { name: 'GA', priceCents: 1000, capacity: 10 },
      })).body;
      await api('POST', `/api/events/${event.id}/publish`, { token: orgA.token });

      // Organizer B cannot edit Organizer A's event.
      const forbiddenEdit = await api('POST', `/api/events/${event.id}/unpublish`, { token: orgB.token });
      assert.equal(forbiddenEdit.status, 403);
      assert.equal(forbiddenEdit.body.error.code, 'FORBIDDEN');

      // Attendee A books; Attendee B cannot read it and sees only their own bookings.
      const booking = (await api('POST', '/api/bookings', { token: attA.token, body: { tierId: tier.id, quantity: 1 } })).body;
      const readOther = await api('GET', `/api/bookings/${booking.reference}`, { token: attB.token });
      assert.equal(readOther.status, 403);
      assert.equal(readOther.body.error.code, 'FORBIDDEN');

      const listA = await api('GET', '/api/bookings', { token: attA.token });
      const listB = await api('GET', '/api/bookings', { token: attB.token });
      assert.equal(listA.body.bookings.length, 1);
      assert.equal(listB.body.bookings.length, 0);
    });
  });
}
