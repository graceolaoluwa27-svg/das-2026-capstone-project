import { cancelBooking, createBooking, getEvent, joinWaitlist, pay } from '../api.js';
import { renderNav } from '../session.js';
import { clear, el, formatCountdown, formatDate, formatPrice } from '../ui.js';

const MAX_PER_BOOKING = 10;
const HOLD_SECONDS = 10 * 60;

const eventError = document.getElementById('event-error');
const eventLayout = document.getElementById('event-layout');
const eventHeader = document.getElementById('event-header');
const tiersList = document.getElementById('tiers-list');
const checkoutSection = document.getElementById('checkout-section');

const params = new URLSearchParams(window.location.search);
const eventId = params.get('id');

let currentEvent = null;
let currentBooking = null;
let holdTimerId = null;
let remainingSeconds = 0;

function stopHoldTimer() {
  if (holdTimerId !== null) {
    window.clearInterval(holdTimerId);
    holdTimerId = null;
  }
}

function showPageError(message) {
  eventError.textContent = message;
  eventError.hidden = false;
}

function clearPageError() {
  eventError.textContent = '';
  eventError.hidden = true;
}

function renderHeader(event) {
  clear(eventHeader);
  document.title = `${event.title} — Event Ticketing`;

  eventHeader.appendChild(el('h1', {}, event.title));
  eventHeader.appendChild(
    el('div', { className: 'event-meta' }, [
      el('span', {}, `${event.city} · ${event.venue || 'Venue TBA'}`),
      el('span', {}, formatDate(event.startsAt)),
      el('span', {}, `${event.seatsLeft} total seats remaining`),
    ]),
  );
}

function renderTiers(event) {
  clear(tiersList);

  for (const tier of event.tiers) {
    const soldOut = tier.seatsLeft <= 0;
    const maxQty = Math.min(MAX_PER_BOOKING, tier.seatsLeft);
    const selectId = `qty-${tier.id}`;

    const select = el('select', { id: selectId, disabled: soldOut });
    if (soldOut) {
      select.appendChild(el('option', { value: '0' }, '0'));
    } else {
      for (let q = 1; q <= maxQty; q += 1) {
        select.appendChild(el('option', { value: String(q) }, String(q)));
      }
    }

    const bookBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-primary',
        disabled: soldOut,
        onClick: () => handleBook(tier.id, Number(select.value), bookBtn),
      },
      soldOut ? 'Sold out' : 'Book tickets',
    );

    const waitlistBtn = soldOut
      ? el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary',
            onClick: async () => {
              clearPageError();
              waitlistBtn.disabled = true;
              try {
                const entry = await joinWaitlist({ tierId: tier.id, quantity: 1 });
                waitlistBtn.textContent = `On waitlist (#${entry.position})`;
              } catch (error) {
                if (error.status === 401) {
                  clear(eventError);
                  eventError.appendChild(document.createTextNode('Please '));
                  eventError.appendChild(
                    el(
                      'a',
                      { href: `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}` },
                      'sign in',
                    ),
                  );
                  eventError.appendChild(document.createTextNode(' to join the waitlist.'));
                  eventError.hidden = false;
                } else {
                  showPageError(error.message || 'Could not join waitlist.');
                }
                waitlistBtn.disabled = false;
              }
            },
          },
          'Join waitlist',
        )
      : null;

    const row = el('div', { className: `tier-row ${soldOut ? 'is-sold-out' : ''}` }, [
      el('div', { className: 'tier-info' }, [
        el('h3', {}, tier.name),
        el('div', { className: 'event-meta' }, [
          el('span', { className: 'price-tag' }, tier.priceCents === 0 ? 'Free' : formatPrice(tier.priceCents)),
          el(
            'span',
            { className: `badge ${soldOut ? 'badge-soldout' : 'badge-ok'}` },
            soldOut ? 'Sold out' : `${tier.seatsLeft} of ${tier.capacity} left`,
          ),
        ]),
      ]),
      el('div', { className: 'tier-controls' }, [
        el('div', { className: 'field' }, [
          el('label', { htmlFor: selectId }, 'Quantity'),
          select,
        ]),
        bookBtn,
        waitlistBtn,
      ]),
    ]);

    tiersList.appendChild(row);
  }
}

async function handleBook(tierId, quantity, button) {
  clearPageError();
  button.disabled = true;
  try {
    const booking = await createBooking({ tierId, quantity });
    currentBooking = booking;
    remainingSeconds = HOLD_SECONDS;
    await refreshEvent();
    renderCheckout();
  } catch (error) {
    if (error.status === 401) {
      clear(eventError);
      eventError.appendChild(document.createTextNode('Please '));
      eventError.appendChild(el('a', { href: `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}` }, 'sign in'));
      eventError.appendChild(document.createTextNode(' to book tickets.'));
      eventError.hidden = false;
    } else {
      showPageError(error.message || 'Could not create booking.');
    }
    button.disabled = false;
  }
}

function renderCheckout() {
  stopHoldTimer();
  clear(checkoutSection);
  if (!currentBooking) {
    checkoutSection.hidden = true;
    return;
  }

  checkoutSection.hidden = false;

  if (currentBooking.status === 'paid') {
    checkoutSection.appendChild(
      el('div', { className: 'alert alert-success', role: 'status' }, [
        'Payment confirmed! Your booking reference is ',
        el('span', { className: 'code-pill' }, currentBooking.reference),
        '.',
      ]),
    );
    checkoutSection.appendChild(
      el('dl', { className: 'summary-list' }, [
        el('dt', {}, 'Reference'),
        el('dd', {}, currentBooking.reference),
        el('dt', {}, 'Tier'),
        el('dd', {}, currentBooking.tierName),
        el('dt', {}, 'Tickets'),
        el('dd', {}, String(currentBooking.quantity)),
        el('dt', {}, 'Total paid'),
        el('dd', {}, formatPrice(currentBooking.amountCents)),
        el('dt', {}, 'Status'),
        el('dd', {}, 'Paid'),
      ]),
    );
    checkoutSection.appendChild(el('a', { className: 'btn btn-secondary', href: '/' }, 'Browse more events'));
    return;
  }

  checkoutSection.appendChild(el('h2', {}, 'Checkout'));

  const countdownSpan = el('span', { className: 'code-pill' }, formatCountdown(remainingSeconds));
  const countdownBox = el('div', { className: 'countdown-box' }, [
    el('span', {}, 'Seats held for'),
    countdownSpan,
  ]);
  checkoutSection.appendChild(countdownBox);

  const paymentAlert = el('div', { className: 'alert alert-error', role: 'alert', hidden: true });
  checkoutSection.appendChild(paymentAlert);

  checkoutSection.appendChild(
    el('dl', { className: 'summary-list' }, [
      el('dt', {}, 'Reference'),
      el('dd', {}, el('span', { className: 'code-pill' }, currentBooking.reference)),
      el('dt', {}, 'Tier'),
      el('dd', {}, currentBooking.tierName),
      el('dt', {}, 'Quantity'),
      el('dd', {}, String(currentBooking.quantity)),
      el('dt', {}, 'Total due'),
      el('dd', {}, formatPrice(currentBooking.amountCents)),
    ]),
  );

  const cardSelectId = 'mock-card-token';
  const cardSelect = el('select', { id: cardSelectId }, [
    el('option', { value: 'tok_success' }, 'Mock Visa •••• 4242 (Succeeds)'),
    el('option', { value: 'tok_declined' }, 'Mock Card •••• 0002 (Declined)'),
  ]);
  const payBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, 'Pay now');
  const cancelBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-secondary',
      onClick: async () => {
        stopHoldTimer();
        await cancelBooking(currentBooking.reference);
        currentBooking = null;
        await refreshEvent();
        renderCheckout();
      },
    },
    'Cancel hold',
  );

  const form = el(
    'form',
    {
      className: 'payment-form',
      onSubmit: async (e) => {
        e.preventDefault();
        paymentAlert.hidden = true;
        payBtn.disabled = true;
        try {
          currentBooking = await pay(currentBooking.reference, { paymentToken: cardSelect.value });
          renderCheckout();
        } catch (error) {
          paymentAlert.textContent = error.message || 'Payment failed. Please try another card.';
          paymentAlert.hidden = false;
          payBtn.disabled = false;
        }
      },
    },
    [
      el('div', { className: 'field' }, [
        el('label', { htmlFor: cardSelectId }, 'Mock payment card'),
        cardSelect,
      ]),
      el('div', { className: 'field-actions' }, [payBtn, cancelBtn]),
    ],
  );

  checkoutSection.appendChild(form);

  holdTimerId = window.setInterval(async () => {
    remainingSeconds -= 1;
    countdownSpan.textContent = formatCountdown(remainingSeconds);
    if (remainingSeconds <= 0) {
      stopHoldTimer();
      countdownBox.textContent = 'Hold expired — your seats were released.';
      payBtn.disabled = true;
      cardSelect.disabled = true;
      try {
        await cancelBooking(currentBooking.reference);
        await refreshEvent();
      } catch {
        // Already cancelled or expired.
      }
    }
  }, 1000);
}

async function refreshEvent() {
  currentEvent = await getEvent(eventId);
  renderHeader(currentEvent);
  renderTiers(currentEvent);
}

async function init() {
  renderNav(document.querySelector('.header-nav'));
  if (!eventId) {
    showPageError('Missing event id. Pick an event from the events list.');
    return;
  }

  try {
    await refreshEvent();
    eventLayout.hidden = false;
  } catch (error) {
    showPageError(error.message || 'Event not found.');
  }
}

init();
