# Security Checklist

| Area | What we protect | How it is enforced |
|---|---|---|
| Passwords | Never stored or returned in plaintext | `scrypt` with 16-byte random salt per password + `timingSafeEqual` (`src/lib/password.js`) |
| Auth tokens | Stateless session identity & expiry | HS256 HMAC-SHA256 tokens; rejects `alg !== 'HS256'` and expired tokens (`src/lib/token.js`) |
| Ticket QR tokens | Forgery & personal data exposure | Separate `TICKET_SECRET` HMAC-SHA256 signature over `{ ref, iat }` only — no name/email (`src/lib/ticketToken.js`) |
| Authorization | Private bookings, organizer events, staff door check-in | `requireUser` + `requireRole` guards (`src/http/guards.js`) and ownership checks in services |
| Race conditions | Overselling, double refunds, duplicate QR check-ins | Single atomic SQL `UPDATE` statements (`reserveSeats`, `transitionBookingStatus`, `checkInBooking`) |
| SQL injection | Database queries | Parameterised `?` prepared statements only (`src/repositories/sqlite.js`) |
| XSS & clickjacking | Browser pages | `textContent` only in DOM builder (`public/js/ui.js`) + strict `Content-Security-Policy` (no inline scripts), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` (`src/http/securityHeaders.js`) |
| Brute force / abuse | Login & check-in endpoints | Per-IP rate limiting returning `429 RATE_LIMITED` (`src/lib/rateLimit.js`) |
| Secrets | Production credentials | Loaded from environment variables (`AUTH_SECRET`, `TICKET_SECRET`); `.env` ignored by Git; `.env.example` holds placeholders only |
