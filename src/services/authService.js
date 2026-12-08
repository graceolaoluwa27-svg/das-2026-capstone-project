// Build 7: signup, login, and profile lookup.
// Passwords are only ever stored as scrypt hashes and never returned or logged.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { requireText } from '../domain/validation.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const ROLES = new Set(['attendee', 'organizer', 'staff']);
const MIN_PASSWORD_LENGTH = 8;

function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name ?? null,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function normalizeEmail(value) {
  const email = requireText(value, 'email').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError('VALIDATION', 'email must be a valid email address');
  }
  return email;
}

function requirePassword(value) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH) {
    throw new DomainError('VALIDATION', `password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  return value;
}

function requireObject(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return input;
}

export function createAuthService({ repository, tokenOptions = {} }) {
  function issueToken(user) {
    return signToken({ sub: user.id, role: user.role }, tokenOptions);
  }

  return {
    async signup(input) {
      const body = requireObject(input);
      const email = normalizeEmail(body.email);
      const password = requirePassword(body.password);
      const name = body.name === undefined ? '' : String(body.name).trim();
      const role = body.role === undefined ? 'attendee' : body.role;

      if (!ROLES.has(role)) {
        throw new DomainError('VALIDATION', 'role must be attendee, organizer, or staff');
      }

      if (await repository.findUserByEmail(email)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }

      const passwordHash = await hashPassword(password);
      const user = await repository.insertUser({
        id: newId(),
        name: name || null,
        email,
        passwordHash,
        role,
        createdAt: new Date().toISOString(),
      });

      return { user: toPublicUser(user), token: issueToken(user) };
    },

    async login(input) {
      const body = requireObject(input);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';

      const user = email ? await repository.findUserByEmail(email) : undefined;
      const valid = user?.passwordHash ? await verifyPassword(password, user.passwordHash) : false;
      if (!user || !valid) {
        throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
      }

      return { user: toPublicUser(user), token: issueToken(user) };
    },

    async me(userId) {
      const user = await repository.findUserById(userId);
      if (!user) {
        throw new DomainError('UNAUTHENTICATED', 'Account not found');
      }
      return { user: toPublicUser(user) };
    },
  };
}
