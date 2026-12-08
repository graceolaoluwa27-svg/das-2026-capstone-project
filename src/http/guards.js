import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export function extractBearerToken(request) {
  const header = request.headers?.authorization;
  if (typeof header !== 'string') return null;
  const [scheme, token, ...rest] = header.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length > 0) return null;
  return token;
}

export function requireUser(request, tokenOptions) {
  const token = extractBearerToken(request);
  if (!token) {
    throw new DomainError('UNAUTHENTICATED', 'Sign in to continue');
  }
  const payload = verifyToken(token, tokenOptions);
  if (!payload?.sub || !payload?.role) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }
  return { id: payload.sub, role: payload.role };
}

export function optionalUser(request, tokenOptions) {
  const token = extractBearerToken(request);
  if (!token) return null;
  try {
    const payload = verifyToken(token, tokenOptions);
    if (!payload?.sub || !payload?.role) return null;
    return { id: payload.sub, role: payload.role };
  } catch {
    return null;
  }
}

export function requireRole(user, ...roles) {
  if (!user || !roles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', 'You do not have permission to perform this action');
  }
  return user;
}
