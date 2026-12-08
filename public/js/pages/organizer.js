import { addTier, createEvent, listOrganizerEvents, publishEvent, unpublishEvent } from '../api.js';
import { getUser, renderNav } from '../session.js';
import { clear, el, formatDate, formatPrice } from '../ui.js';

const orgError = document.getElementById('org-error');
const orgStatus = document.getElementById('org-status');
const orgContent = document.getElementById('org-content');
const orgLoading = document.getElementById('org-loading');
const orgEventsList = document.getElementById('org-events-list');
const createForm = document.getElementById('create-event-form');
const createBtn = document.getElementById('create-event-btn');

renderNav(document.querySelector('.header-nav'));

function showError(message) {
  orgError.textContent = message;
  orgError.hidden = false;
  orgStatus.hidden = true;
}

function showStatus(message) {
  orgStatus.textContent = message;
  orgStatus.hidden = false;
  orgError.hidden = true;
}

function renderEventPanel(event) {
  const isPublished = event.status === 'published';

  const toggleBtn = el(
    'button',
    {
      type: 'button',
      className: isPublished ? 'btn btn-secondary' : 'btn btn-primary',
      onClick: async () => {
        toggleBtn.disabled = true;
        try {
          if (isPublished) {
            await unpublishEvent(event.id);
            showStatus(`"${event.title}" is now a draft.`);
          } else {
            await publishEvent(event.id);
            showStatus(`"${event.title}" is now published.`);
          }
          await loadEvents();
        } catch (error) {
          showError(error.message || 'Could not update event status.');
          toggleBtn.disabled = false;
        }
      },
    },
    isPublished ? 'Unpublish' : 'Publish',
  );

  const tierItems = event.tiers.length
    ? event.tiers.map((tier) =>
        el('div', { className: 'event-meta' }, [
          el('span', {}, `${tier.name} — ${formatPrice(tier.priceCents)} (${tier.seatsLeft}/${tier.capacity} left)`),
        ]),
      )
    : [el('p', { className: 'muted' }, 'No tiers yet. Add at least one tier before publishing.')];

  const tierNameId = `tier-name-${event.id}`;
  const tierPriceId = `tier-price-${event.id}`;
  const tierCapId = `tier-cap-${event.id}`;
  const nameInput = el('input', { id: tierNameId, type: 'text', required: true, placeholder: 'General' });
  const priceInput = el('input', { id: tierPriceId, type: 'number', min: '0', step: '1', required: true, placeholder: '5000' });
  const capInput = el('input', { id: tierCapId, type: 'number', min: '1', step: '1', required: true, placeholder: '100' });
  const addBtn = el('button', { type: 'submit', className: 'btn btn-secondary' }, 'Add tier');

  const tierForm = el(
    'form',
    {
      className: 'filters-form',
      onSubmit: async (e) => {
        e.preventDefault();
        addBtn.disabled = true;
        try {
          const priceCents = Math.round(Number(priceInput.value) * 100);
          const capacity = Number(capInput.value);
          await addTier(event.id, { name: nameInput.value, priceCents, capacity });
          showStatus(`Added tier "${nameInput.value}" to "${event.title}".`);
          await loadEvents();
        } catch (error) {
          showError(error.message || 'Could not add tier.');
          addBtn.disabled = false;
        }
      },
    },
    [
      el('div', { className: 'field' }, [el('label', { htmlFor: tierNameId }, 'Tier name'), nameInput]),
      el('div', { className: 'field' }, [el('label', { htmlFor: tierPriceId }, 'Price (₦)'), priceInput]),
      el('div', { className: 'field' }, [el('label', { htmlFor: tierCapId }, 'Capacity'), capInput]),
      el('div', { className: 'field-actions' }, [addBtn]),
    ],
  );

  return el('article', { className: 'panel event-layout' }, [
    el('div', { className: 'event-footer' }, [
      el('div', {}, [
        el('h3', {}, event.title),
        el('div', { className: 'event-meta' }, [
          el('span', {}, `${event.city} · ${event.venue || 'Venue TBA'} · ${formatDate(event.startsAt)}`),
          el('span', { className: `badge ${isPublished ? 'badge-ok' : 'badge-warn'}` }, event.status),
        ]),
      ]),
      el('div', { className: 'field-actions' }, [
        toggleBtn,
        isPublished ? el('a', { className: 'btn btn-secondary', href: `/event?id=${encodeURIComponent(event.id)}` }, 'View') : null,
      ]),
    ]),
    el('div', {}, tierItems),
    tierForm,
  ]);
}

async function loadEvents() {
  orgLoading.hidden = false;
  clear(orgEventsList);
  try {
    const { events } = await listOrganizerEvents();
    orgLoading.hidden = true;
    if (events.length === 0) {
      orgEventsList.appendChild(el('p', { className: 'muted' }, 'You have not created any events yet.'));
      return;
    }
    for (const event of events) {
      orgEventsList.appendChild(renderEventPanel(event));
    }
  } catch (error) {
    orgLoading.hidden = true;
    showError(error.message || 'Could not load your events.');
  }
}

createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  createBtn.disabled = true;
  try {
    const rawDate = document.getElementById('event-date').value;
    const created = await createEvent({
      title: document.getElementById('event-title').value,
      city: document.getElementById('event-city').value,
      venue: document.getElementById('event-venue').value,
      startsAt: new Date(rawDate).toISOString(),
    });
    createForm.reset();
    showStatus(`Created draft "${created.title}". Add a ticket tier and publish it.`);
    await loadEvents();
  } catch (error) {
    showError(error.message || 'Could not create event.');
  } finally {
    createBtn.disabled = false;
  }
});

function init() {
  const user = getUser();
  if (!user) {
    showError('Please sign in with an organizer account to manage events.');
    return;
  }
  if (user.role !== 'organizer') {
    showError(`Signed in as ${user.role}. Only organizer accounts can create or publish events.`);
    return;
  }
  orgContent.hidden = false;
  loadEvents();
}

init();
