// Build 9: HMAC-SHA256 signed ticket tokens for QR check-in.
// Payload holds only { ref, iat } (never personal data like name or email).
// Uses TICKET_SECRET (separate from AUTH_SECRET) with no hardcoded default.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function sign(payloadB64, secret) {
  return createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('TICKET_SECRET environment variable must be set');
  }
  return secret;
}

export function signTicketToken(reference, { secret = process.env.TICKET_SECRET, now = () => Date.now() } = {}) {
  const key = requireSecret(secret);
  const payload = { ref: String(reference), iat: Math.floor(now() / 1000) };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = sign(payloadB64, key);
  return `${payloadB64}.${sigB64}`;
}

export function verifyTicketToken(token, { secret = process.env.TICKET_SECRET } = {}) {
  const key = requireSecret(secret);
  if (typeof token !== 'string') {
    throw new DomainError('INVALID_TICKET', 'Ticket code is invalid');
  }
  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new DomainError('INVALID_TICKET', 'Ticket code is invalid');
  }

  const [payloadB64, sigB64] = parts;
  let actualSig;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    throw new DomainError('INVALID_TICKET', 'Ticket code is invalid');
  }
  const expectedSig = Buffer.from(sign(payloadB64, key), 'base64url');
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError('INVALID_TICKET', 'Ticket code is invalid');
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new DomainError('INVALID_TICKET', 'Ticket code is invalid');
  }

  if (!payload || typeof payload.ref !== 'string' || typeof payload.iat !== 'number') {
    throw new DomainError('INVALID_TICKET', 'Ticket code is invalid');
  }

  return payload;
}
