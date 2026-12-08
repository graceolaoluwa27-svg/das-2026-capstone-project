import { cancelBooking, listBookings, pay } from '../api.js';
import { getUser, renderNav } from '../session.js';
import { clear, el, formatDate, formatPrice } from '../ui.js';

const errorBox = document.getElementById('tickets-error');
const loadingEl = document.getElementById('tickets-loading');
const ticketsList = document.getElementById('tickets-list');

renderNav(document.querySelector('.header-nav'));

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function renderBookingRow(booking) {
  const badgeClass =
    booking.status === 'paid' || booking.status === 'checked_in'
      ? 'badge-ok'
      : booking.status === 'pending'
        ? 'badge-warn'
        : 'badge-soldout';

  const actions = [];
  if (booking.status === 'pending') {
    const payBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-primary',
        onClick: async () => {
          errorBox.hidden = true;
          payBtn.disabled = true;
          try {
            await pay(booking.reference, { paymentToken: 'tok_success' });
            await loadBookings();
          } catch (error) {
            showError(error.message || 'Payment failed.');
            payBtn.disabled = false;
          }
        },
      },
      'Pay (Mock Visa)',
    );

    const cancelBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-secondary',
        onClick: async () => {
          errorBox.hidden = true;
          cancelBtn.disabled = true;
          try {
            await cancelBooking(booking.reference);
            await loadBookings();
          } catch (error) {
            showError(error.message || 'Could not cancel booking.');
            cancelBtn.disabled = false;
          }
        },
      },
      'Cancel',
    );
    actions.push(payBtn, cancelBtn);
  }

  return el('article', { className: 'tier-row' }, [
    el('div', { className: 'tier-info' }, [
      el('h3', {}, [
        'Reference ',
        el('span', { className: 'code-pill' }, booking.reference),
      ]),
      el('div', { className: 'event-meta' }, [
        el('span', {}, `${booking.quantity} ticket(s) · ${formatPrice(booking.amountCents)}`),
        el('span', {}, `Created ${formatDate(booking.createdAt)}`),
        el('span', { className: `badge ${badgeClass}` }, booking.status),
      ]),
    ]),
    el('div', { className: 'tier-controls' }, actions),
  ]);
}

async function loadBookings() {
  errorBox.hidden = true;
  loadingEl.hidden = false;
  clear(ticketsList);

  if (!getUser()) {
    loadingEl.hidden = true;
    ticketsList.appendChild(
      el('div', { className: 'panel' }, [
        el('p', { className: 'muted' }, 'Sign in to view your tickets.'),
        el('a', { className: 'btn btn-primary', href: '/login?next=/tickets' }, 'Sign in'),
      ]),
    );
    return;
  }

  try {
    const { bookings } = await listBookings();
    loadingEl.hidden = true;
    if (bookings.length === 0) {
      ticketsList.appendChild(
        el('div', { className: 'panel' }, [
          el('p', { className: 'muted' }, 'You have no bookings yet.'),
          el('a', { className: 'btn btn-primary', href: '/' }, 'Browse events'),
        ]),
      );
      return;
    }

    for (const booking of bookings) {
      ticketsList.appendChild(renderBookingRow(booking));
    }
  } catch (error) {
    loadingEl.hidden = true;
    showError(error.message || 'Could not load bookings.');
  }
}

loadBookings();
