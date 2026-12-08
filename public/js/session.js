import { clear, el } from './ui.js';

const STORAGE_KEY = 'ticketing.session';

export function getSession() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function getUser() {
  return getSession()?.user ?? null;
}

export function setSession(session) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: session.token, user: session.user }));
}

export function clearSession() {
  window.localStorage.removeItem(STORAGE_KEY);
}

export function renderNav(navElement) {
  if (!navElement) return;
  clear(navElement);

  const user = getUser();
  navElement.appendChild(el('a', { href: '/' }, 'Events'));
  if (user) {
    navElement.appendChild(el('a', { href: '/tickets' }, 'My Tickets'));
    if (user.role === 'organizer') {
      navElement.appendChild(el('a', { href: '/organizer' }, 'Organizer'));
    }
    if (user.role === 'staff') {
      navElement.appendChild(el('a', { href: '/checkin' }, 'Check-in'));
    }
  }
  navElement.appendChild(el('a', { href: '/docs' }, 'API Docs'));

  if (user) {
    navElement.appendChild(el('span', { className: 'muted' }, `${user.email} (${user.role})`));
    navElement.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            clearSession();
            window.location.href = '/';
          },
        },
        'Sign out',
      ),
    );
  } else {
    navElement.appendChild(el('a', { className: 'btn btn-secondary', href: '/login' }, 'Sign in'));
  }
}
