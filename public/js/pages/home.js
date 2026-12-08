import { listCities, listEvents } from '../api.js';
import { renderNav } from '../session.js';
import { clear, el, formatDate, formatPrice } from '../ui.js';

const form = document.getElementById('filters-form');
const qInput = document.getElementById('filter-q');
const citySelect = document.getElementById('filter-city');
const maxPriceInput = document.getElementById('filter-max-price');
const sortSelect = document.getElementById('filter-sort');
const clearBtn = document.getElementById('clear-filters');
const resultsCount = document.getElementById('results-count');
const eventsList = document.getElementById('events-list');
const errorBanner = document.getElementById('events-error');

function renderEventCard(event) {
  const soldOut = event.seatsLeft <= 0;
  const priceLabel = event.minPriceCents === 0 ? 'Free' : `From ${formatPrice(event.minPriceCents)}`;

  return el('article', { className: 'panel event-card' }, [
    el('div', {}, [
      el('span', { className: 'city-pill' }, event.city),
      el('h2', {}, event.title),
      el('div', { className: 'event-meta' }, [
        el('span', {}, event.venue || 'Venue TBA'),
        el('span', {}, formatDate(event.startsAt)),
      ]),
    ]),
    el('div', { className: 'event-footer' }, [
      el('div', {}, [
        el('div', { className: 'price-tag' }, priceLabel),
        el(
          'span',
          { className: `badge ${soldOut ? 'badge-soldout' : 'badge-ok'}` },
          soldOut ? 'Sold out' : `${event.seatsLeft} seats left`,
        ),
      ]),
      el('a', { className: 'btn btn-primary', href: `/event?id=${encodeURIComponent(event.id)}` }, 'View event'),
    ]),
  ]);
}

function readCriteria() {
  const rawMax = maxPriceInput.value.trim();
  const maxPriceCents = rawMax === '' ? undefined : Math.round(Number(rawMax) * 100);
  return {
    criteria: {
      q: qInput.value,
      city: citySelect.value,
      maxPriceCents: Number.isFinite(maxPriceCents) && maxPriceCents >= 0 ? maxPriceCents : undefined,
    },
    sortBy: sortSelect.value,
  };
}

async function loadEvents() {
  errorBanner.hidden = true;
  resultsCount.textContent = 'Loading events...';
  try {
    const { criteria, sortBy } = readCriteria();
    const { events } = await listEvents(criteria, sortBy);

    clear(eventsList);
    resultsCount.textContent =
      events.length === 1 ? 'Showing 1 event' : `Showing ${events.length} events`;

    if (events.length === 0) {
      eventsList.appendChild(
        el('div', { className: 'panel' }, [
          el('p', { className: 'muted' }, 'No published events match your filters. If the database is empty, run `npm run seed` or create an event as an organizer.'),
        ]),
      );
      return;
    }

    for (const event of events) {
      eventsList.appendChild(renderEventCard(event));
    }
  } catch (error) {
    resultsCount.textContent = '';
    errorBanner.textContent = error.message || 'Could not load events.';
    errorBanner.hidden = false;
  }
}

let filterTimer = null;
function scheduleLoadEvents() {
  window.clearTimeout(filterTimer);
  filterTimer = window.setTimeout(loadEvents, 180);
}

async function init() {
  renderNav(document.querySelector('.header-nav'));
  const cities = await listCities();
  for (const city of cities) {
    citySelect.appendChild(el('option', { value: city }, city));
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    loadEvents();
  });

  qInput.addEventListener('input', scheduleLoadEvents);
  maxPriceInput.addEventListener('input', scheduleLoadEvents);
  citySelect.addEventListener('change', loadEvents);
  sortSelect.addEventListener('change', loadEvents);

  clearBtn.addEventListener('click', () => {
    form.reset();
    loadEvents();
  });

  await loadEvents();
}

init();
