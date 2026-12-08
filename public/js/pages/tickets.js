import {
  acceptWaitlistOffer,
  cancelBooking,
  getRefundQuote,
  listBookings,
  listWaitlist,
  pay,
} from '../api.js';
import { getUser, renderNav } from '../session.js';
import { renderQrSvg } from '../qr.js';
import { clear, el, formatCountdown, formatDate, formatPrice } from '../ui.js';

const errorBox = document.getElementById('tickets-error');
const statusBox = document.getElementById('tickets-status');
const loadingEl = document.getElementById('tickets-loading');
const waitlistSection = document.getElementById('waitlist-section');
const waitlistList = document.getElementById('waitlist-list');
const ticketsList = document.getElementById('tickets-list');

let offerTimerId = null;

renderNav(document.querySelector('.header-nav'));

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  statusBox.hidden = true;
}

function showStatus(message) {
  statusBox.textContent = message;
  statusBox.hidden = false;
  errorBox.hidden = true;
}

function renderBookingRow(booking) {
  const badgeClass =
    booking.status === 'paid' || booking.status === 'checked_in'
      ? 'badge-ok'
      : booking.status === 'pending'
        ? 'badge-warn'
        : 'badge-soldout';

  const actions = [];
  const cancelConfirmArea = el('div', { className: 'field-actions', hidden: true });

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
            showStatus(`Booking ${booking.reference} paid.`);
            await loadAll();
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
          cancelBtn.disabled = true;
          try {
            await cancelBooking(booking.reference);
            showStatus(`Booking ${booking.reference} cancelled.`);
            await loadAll();
          } catch (error) {
            showError(error.message || 'Could not cancel booking.');
            cancelBtn.disabled = false;
          }
        },
      },
      'Cancel',
    );
    actions.push(payBtn, cancelBtn);
  } else if (booking.status === 'paid') {
    const previewCancelBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-secondary',
        onClick: async () => {
          previewCancelBtn.disabled = true;
          try {
            const quote = await getRefundQuote(booking.reference);
            clear(cancelConfirmArea);
            const confirmBtn = el(
              'button',
              {
                type: 'button',
                className: 'btn btn-primary',
                onClick: async () => {
                  confirmBtn.disabled = true;
                  try {
                    const updated = await cancelBooking(booking.reference);
                    showStatus(
                      `Booking ${booking.reference} ${updated.status}. Refund: ${formatPrice(updated.refundedCents ?? 0)}.`,
                    );
                    await loadAll();
                  } catch (error) {
                    showError(error.message || 'Could not cancel booking.');
                    confirmBtn.disabled = false;
                  }
                },
              },
              `Confirm cancel (Refund: ${formatPrice(quote.refundCents)})`,
            );
            const keepBtn = el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary',
                onClick: () => {
                  cancelConfirmArea.hidden = true;
                  previewCancelBtn.disabled = false;
                },
              },
              'Keep ticket',
            );
            cancelConfirmArea.appendChild(confirmBtn);
            cancelConfirmArea.appendChild(keepBtn);
            cancelConfirmArea.hidden = false;
          } catch (error) {
            showError(error.message || 'Could not calculate refund.');
            previewCancelBtn.disabled = false;
          }
        },
      },
      'Cancel & refund',
    );
    actions.push(previewCancelBtn);
  }

  return el('article', { className: 'tier-row' }, [
    el('div', { className: 'tier-info' }, [
      el('h3', {}, ['Reference ', el('span', { className: 'code-pill' }, booking.reference)]),
      el('div', { className: 'event-meta' }, [
        el('span', {}, `${booking.quantity} ticket(s) · ${formatPrice(booking.amountCents)}`),
        el('span', {}, `Created ${formatDate(booking.createdAt)}`),
        booking.refundedCents !== undefined
          ? el('span', {}, `Refunded: ${formatPrice(booking.refundedCents)}`)
          : null,
        booking.checkedInAt
          ? el('span', {}, `Checked in: ${formatDate(booking.checkedInAt)}`)
          : null,
        el('span', { className: `badge ${badgeClass}` }, booking.status),
      ]),
      booking.ticketToken
        ? el('div', { className: 'event-meta' }, [
            renderQrSvg(booking.ticketToken, 136),
            el('span', { className: 'code-pill' }, booking.ticketToken),
          ])
        : null,
    ]),
    el('div', { className: 'tier-controls' }, [...actions, cancelConfirmArea]),
  ]);
}

function renderWaitlist(entries) {
  if (offerTimerId !== null) {
    window.clearInterval(offerTimerId);
    offerTimerId = null;
  }
  clear(waitlistList);
  const active = entries.filter((e) => e.status === 'waiting' || e.status === 'offered');
  if (active.length === 0) {
    waitlistSection.hidden = true;
    return;
  }

  waitlistSection.hidden = false;
  const countdownNodes = [];

  for (const entry of active) {
    const isOffered = entry.status === 'offered';
    const countdownSpan = isOffered ? el('span', { className: 'code-pill' }, '--:--') : null;
    if (isOffered && entry.offerExpiresAt) {
      countdownNodes.push({ node: countdownSpan, expiresAt: new Date(entry.offerExpiresAt).getTime() });
    }

    const acceptBtn = isOffered
      ? el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary',
            onClick: async () => {
              acceptBtn.disabled = true;
              try {
                const { booking } = await acceptWaitlistOffer(entry.id);
                showStatus(`Offer accepted! Booking ${booking.reference} created — complete payment below.`);
                await loadAll();
              } catch (error) {
                showError(error.message || 'Could not accept offer.');
                await loadAll();
              }
            },
          },
          'Accept offer',
        )
      : null;

    waitlistList.appendChild(
      el('div', { className: 'tier-row' }, [
        el('div', { className: 'tier-info' }, [
          el('h3', {}, `Waitlist (${entry.quantity} ticket${entry.quantity > 1 ? 's' : ''})`),
          el('div', { className: 'event-meta' }, [
            el('span', { className: `badge ${isOffered ? 'badge-ok' : 'badge-warn'}` }, entry.status),
            isOffered ? el('span', {}, ['Offer expires in ', countdownSpan]) : el('span', {}, 'Waiting for a freed seat'),
          ]),
        ]),
        el('div', { className: 'tier-controls' }, [acceptBtn]),
      ]),
    );
  }

  if (countdownNodes.length > 0) {
    const tick = () => {
      const nowMs = Date.now();
      for (const item of countdownNodes) {
        const secs = Math.max(0, Math.floor((item.expiresAt - nowMs) / 1000));
        item.node.textContent = formatCountdown(secs);
      }
    };
    tick();
    offerTimerId = window.setInterval(tick, 1000);
  }
}

async function loadAll() {
  errorBox.hidden = true;
  loadingEl.hidden = false;
  clear(ticketsList);

  if (!getUser()) {
    loadingEl.hidden = true;
    waitlistSection.hidden = true;
    ticketsList.appendChild(
      el('div', { className: 'panel' }, [
        el('p', { className: 'muted' }, 'Sign in to view your tickets and waitlist offers.'),
        el('a', { className: 'btn btn-primary', href: '/login?next=/tickets' }, 'Sign in'),
      ]),
    );
    return;
  }

  try {
    const [{ bookings }, { entries }] = await Promise.all([listBookings(), listWaitlist()]);
    loadingEl.hidden = true;
    renderWaitlist(entries);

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

loadAll();
