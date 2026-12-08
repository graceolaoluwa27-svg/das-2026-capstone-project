// Mock events and tiers for Build 6 (frontend on mock data).
// All prices are whole cents (kobo): 250000 === ₦2,500.

export const mockEvents = [
  {
    id: 'evt-lagos-tech',
    organizerId: 'org-1',
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Landmark Centre, Victoria Island',
    startsAt: '2026-12-15T17:00:00Z',
    status: 'published',
    tiers: [
      { id: 'tier-tech-early', eventId: 'evt-lagos-tech', name: 'Early Bird', priceCents: 250000, capacity: 50, sold: 50 },
      { id: 'tier-tech-ga', eventId: 'evt-lagos-tech', name: 'General', priceCents: 500000, capacity: 120, sold: 92 },
      { id: 'tier-tech-vip', eventId: 'evt-lagos-tech', name: 'VIP', priceCents: 1500000, capacity: 20, sold: 17 },
    ],
  },
  {
    id: 'evt-abuja-jazz',
    organizerId: 'org-2',
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'Transcorp Hilton Gardens',
    startsAt: '2026-12-18T19:30:00Z',
    status: 'published',
    tiers: [
      { id: 'tier-jazz-std', eventId: 'evt-abuja-jazz', name: 'Standard', priceCents: 800000, capacity: 80, sold: 35 },
      { id: 'tier-jazz-table', eventId: 'evt-abuja-jazz', name: 'Front Table', priceCents: 2500000, capacity: 10, sold: 8 },
    ],
  },
  {
    id: 'evt-lagos-food',
    organizerId: 'org-1',
    title: 'Yaba Street Food Fair',
    city: 'Lagos',
    venue: 'Freedom Park',
    startsAt: '2026-12-15T11:00:00Z',
    status: 'published',
    tiers: [
      { id: 'tier-food-free', eventId: 'evt-lagos-food', name: 'Community Entry', priceCents: 0, capacity: 300, sold: 180 },
      { id: 'tier-food-tasting', eventId: 'evt-lagos-food', name: 'Tasting Pass', priceCents: 350000, capacity: 60, sold: 40 },
    ],
  },
  {
    id: 'evt-ibadan-indie',
    organizerId: 'org-3',
    title: 'Ibadan Indie Showcase',
    city: 'Ibadan',
    venue: 'Cocoa House Courtyard',
    startsAt: '2026-12-22T18:00:00Z',
    status: 'published',
    tiers: [
      { id: 'tier-indie-ga', eventId: 'evt-ibadan-indie', name: 'General', priceCents: 200000, capacity: 40, sold: 40 },
    ],
  },
  {
    id: 'evt-ph-design',
    organizerId: 'org-2',
    title: 'Port Harcourt Design Conf',
    city: 'Port Harcourt',
    venue: 'Hotel Presidential',
    startsAt: '2026-12-28T09:00:00Z',
    status: 'published',
    tiers: [
      { id: 'tier-ph-student', eventId: 'evt-ph-design', name: 'Student', priceCents: 150000, capacity: 30, sold: 12 },
      { id: 'tier-ph-pro', eventId: 'evt-ph-design', name: 'Professional', priceCents: 750000, capacity: 70, sold: 25 },
    ],
  },
];
