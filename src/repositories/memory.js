// Build 4: a repository that keeps everything in memory.
// It only reads and writes. Every rule lives in the services.
// Build 5 adds src/repositories/sqlite.js with the same async methods. The
// server uses SQLite; this one stays for fast tests and comparison.
//
// Records are copied in and out, so a caller can never change stored data by
// editing an object it was handed. That is how a real database behaves too.

const copy = (record) => (record === undefined ? undefined : structuredClone(record));

export function createMemoryRepository() {
  const users = new Map(); // userId -> user
  const usersByEmail = new Map(); // email -> user
  const events = new Map(); // eventId -> event
  const tiers = new Map(); // tierId -> tier
  const bookings = new Map(); // reference -> booking  (O(1) lookup by reference)
  const waitlist = new Map(); // id -> waitlist entry

  return {
    async insertUser(user) {
      const stored = copy(user);
      users.set(stored.id, stored);
      if (stored.email) usersByEmail.set(stored.email.toLowerCase(), stored);
      return copy(stored);
    },
    async findUserByEmail(email) {
      return copy(usersByEmail.get(String(email).toLowerCase()));
    },
    async findUserById(id) {
      return copy(users.get(id));
    },

    async insertEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async findEvent(id) {
      return copy(events.get(id));
    },
    async updateEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },

    async insertTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async findTier(id) {
      return copy(tiers.get(id));
    },
    async updateTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async listTiersForEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    // The same contract as sqlite.js: check and take the seats in one step.
    // There is no `await` between the check and the change, and JavaScript
    // runs one piece of code at a time, so no other request can get in between.
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold + quantity > tier.capacity) return false;
      tier.sold += quantity;
      return true;
    },
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold < quantity) return false;
      tier.sold -= quantity;
      return true;
    },

    async insertBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async findBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async listBookingsByUser(userId) {
      return [...bookings.values()].filter((booking) => booking.userId === userId).map(copy);
    },
    async transitionBookingStatus(reference, fromStatus, toStatus, fields = {}) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== fromStatus) return null;
      const updated = { ...booking, ...fields, status: toStatus };
      bookings.set(reference, updated);
      return copy(updated);
    },
    async checkInBooking(reference, checkedInAt) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== 'paid') return null;
      const updated = { ...booking, status: 'checked_in', checkedInAt };
      bookings.set(reference, updated);
      return copy(updated);
    },
    async listExpiredPendingBookings(cutoffIso) {
      return [...bookings.values()]
        .filter((b) => b.status === 'pending' && b.createdAt <= cutoffIso)
        .map(copy);
    },

    async insertWaitlistEntry(entry) {
      waitlist.set(entry.id, copy(entry));
      return copy(entry);
    },
    async findWaitlistEntryById(id) {
      return copy(waitlist.get(id));
    },
    async findActiveWaitlistEntry(tierId, userId) {
      return copy(
        [...waitlist.values()].find(
          (e) => e.tierId === tierId && e.userId === userId && (e.status === 'waiting' || e.status === 'offered'),
        ),
      );
    },
    async listWaitingForTier(tierId) {
      return [...waitlist.values()]
        .filter((e) => e.tierId === tierId && e.status === 'waiting')
        .map(copy);
    },
    async listWaitlistForUser(userId) {
      return [...waitlist.values()].filter((e) => e.userId === userId).map(copy);
    },
    async listExpiredOffers(nowIso) {
      return [...waitlist.values()]
        .filter((e) => e.status === 'offered' && e.offerExpiresAt && e.offerExpiresAt <= nowIso)
        .map(copy);
    },
    async updateWaitlistEntry(entry) {
      waitlist.set(entry.id, copy(entry));
      return copy(entry);
    },

    close() {},
  };
}
