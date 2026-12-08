// Simple per-IP fixed-window rate limiter for sensitive endpoints (login, check-in).

import { DomainError } from '../domain/errors.js';

export function createRateLimiter({ windowMs = 60_000, max = 30, now = () => Date.now() } = {}) {
  const hits = new Map();

  return {
    check(key) {
      const current = now();
      const entry = hits.get(key);

      if (!entry || current - entry.windowStart >= windowMs) {
        hits.set(key, { windowStart: current, count: 1 });
        return;
      }

      entry.count += 1;
      if (entry.count > max) {
        throw new DomainError('RATE_LIMITED', 'Too many requests. Please wait a moment and try again.');
      }
    },
  };
}
