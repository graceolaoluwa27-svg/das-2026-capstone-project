// Security headers applied to HTTP responses.
// Strict CSP forbids inline scripts on all application pages.

const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

export function applySecurityHeaders(response, pathname = '') {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  // /docs uses Scalar's external CDN bundle; keep strict CSP everywhere else.
  if (pathname !== '/docs' && pathname !== '/docs.html') {
    response.setHeader('Content-Security-Policy', APP_CSP);
  }
}
