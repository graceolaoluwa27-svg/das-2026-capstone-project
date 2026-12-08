import { checkIn, listEvents } from '../api.js';
import { getUser, renderNav } from '../session.js';
import { el, formatDate } from '../ui.js';

const errorBox = document.getElementById('checkin-error');
const successBox = document.getElementById('checkin-success');
const panel = document.getElementById('checkin-panel');
const form = document.getElementById('checkin-form');
const tokenInput = document.getElementById('checkin-token');
const eventSelect = document.getElementById('checkin-event');
const submitBtn = document.getElementById('checkin-submit');

renderNav(document.querySelector('.header-nav'));

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  successBox.hidden = true;
}

function showSuccess(message) {
  successBox.textContent = message;
  successBox.hidden = false;
  errorBox.hidden = true;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  submitBtn.disabled = true;
  submitBtn.textContent = 'Checking...';
  try {
    const result = await checkIn({
      token: tokenInput.value,
      eventId: eventSelect.value,
    });
    showSuccess(
      `Admitted ${result.booking.reference} (${result.booking.quantity} ticket(s)) at ${formatDate(result.checkedInAt)}.`,
    );
    tokenInput.value = '';
  } catch (error) {
    showError(error.message || 'Ticket rejected.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Verify & admit';
  }
});

async function init() {
  const user = getUser();
  if (!user) {
    showError('Please sign in with a staff account to scan tickets.');
    return;
  }
  if (user.role !== 'staff') {
    showError(`Signed in as ${user.role}. Only staff accounts can check in tickets.`);
    return;
  }

  panel.hidden = false;
  try {
    const { events } = await listEvents();
    for (const event of events) {
      eventSelect.appendChild(el('option', { value: event.id }, `${event.title} (${event.city})`));
    }
  } catch {
    // Optional event filter
  }
}

init();
