// Real HTTP API client for Build 7.
// Pages import only from here and never call fetch() directly.

import { getToken } from './session.js';

async function request(method, path, body) {
  const headers = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';

  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error?.message || `Request failed (${response.status})`);
    error.code = payload?.error?.code || 'REQUEST_FAILED';
    error.status = response.status;
    throw error;
  }
  return payload;
}

export function signup(data) {
  return request('POST', '/api/auth/signup', data);
}

export function login(data) {
  return request('POST', '/api/auth/login', data);
}

export function me() {
  return request('GET', '/api/auth/me');
}

export function listEvents(criteria = {}, sortBy = 'date') {
  const params = new URLSearchParams();
  if (criteria.q?.trim()) params.set('q', criteria.q.trim());
  if (criteria.city?.trim()) params.set('city', criteria.city.trim());
  if (criteria.maxPriceCents !== undefined) params.set('maxPriceCents', String(criteria.maxPriceCents));
  if (criteria.onlyAvailable) params.set('onlyAvailable', 'true');
  if (sortBy) params.set('sort', sortBy);

  const qs = params.toString();
  return request('GET', qs ? `/api/events?${qs}` : '/api/events');
}

export async function listCities() {
  const { events } = await listEvents();
  const cities = new Set(events.map((e) => e.city));
  return [...cities].sort();
}

export function getEvent(eventId) {
  return request('GET', `/api/events/${encodeURIComponent(eventId)}`);
}

export function listOrganizerEvents() {
  return request('GET', '/api/organizer/events');
}

export function createEvent(data) {
  return request('POST', '/api/events', data);
}

export function addTier(eventId, data) {
  return request('POST', `/api/events/${encodeURIComponent(eventId)}/tiers`, data);
}

export function publishEvent(eventId) {
  return request('POST', `/api/events/${encodeURIComponent(eventId)}/publish`);
}

export function unpublishEvent(eventId) {
  return request('POST', `/api/events/${encodeURIComponent(eventId)}/unpublish`);
}

export function listBookings() {
  return request('GET', '/api/bookings');
}

export function createBooking({ tierId, quantity }) {
  return request('POST', '/api/bookings', { tierId, quantity });
}

export function getBooking(reference) {
  return request('GET', `/api/bookings/${encodeURIComponent(reference)}`);
}

export function pay(reference, { paymentToken }) {
  return request('POST', `/api/bookings/${encodeURIComponent(reference)}/pay`, { paymentToken });
}

export function cancelBooking(reference) {
  return request('POST', `/api/bookings/${encodeURIComponent(reference)}/cancel`);
}

export function getRefundQuote(reference) {
  return request('GET', `/api/bookings/${encodeURIComponent(reference)}/refund-quote`);
}

export function joinWaitlist({ tierId, quantity = 1 }) {
  return request('POST', '/api/waitlist', { tierId, quantity });
}

export function listWaitlist() {
  return request('GET', '/api/waitlist');
}

export function acceptWaitlistOffer(entryId) {
  return request('POST', `/api/waitlist/${encodeURIComponent(entryId)}/accept`);
}

export function checkIn({ token, eventId }) {
  return request('POST', '/api/checkin', { token, eventId: eventId || undefined });
}
