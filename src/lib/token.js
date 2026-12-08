import { createHmac, timingSafeEqual } from 'node:crypto';
import { AUTH_SECRET, TOKEN_TTL_SECONDS } from '../config.js';
import { DomainError } from '../domain/errors.js';

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeJson(segment) {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function signInput(input, secret) {
  return createHmac('sha256', secret).update(input).digest();
}

export function signToken(
  payload,
  { secret = AUTH_SECRET, expiresInSeconds = TOKEN_TTL_SECONDS, now = () => Date.now() } = {},
) {
  const iat = Math.floor(now() / 1000);
  const exp = iat + expiresInSeconds;
  const headerB64 = encodeJson({ alg: 'HS256', typ: 'JWT' });
  const payloadB64 = encodeJson({ ...payload, iat, exp });
  const signingInput = `${headerB64}.${payloadB64}`;
  const signatureB64 = signInput(signingInput, secret).toString('base64url');
  return `${signingInput}.${signatureB64}`;
}

export function verifyToken(token, { secret = AUTH_SECRET, now = () => Date.now() } = {}) {
  if (typeof token !== 'string') {
    throw new DomainError('UNAUTHENTICATED', 'Authentication token is required');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeJson(headerB64);
  if (!header || header.alg !== 'HS256') {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }

  let actualSig;
  try {
    actualSig = Buffer.from(signatureB64, 'base64url');
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }
  const expectedSig = signInput(`${headerB64}.${payloadB64}`, secret);
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }

  const payload = decodeJson(payloadB64);
  if (!payload || typeof payload.exp !== 'number') {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }
  const nowSeconds = Math.floor(now() / 1000);
  if (nowSeconds >= payload.exp) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication token has expired');
  }

  return payload;
}
