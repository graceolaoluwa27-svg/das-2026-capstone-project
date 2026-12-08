import { login, signup } from '../api.js';
import { renderNav, setSession } from '../session.js';

const authError = document.getElementById('auth-error');
const loginForm = document.getElementById('login-form');
const loginSubmit = document.getElementById('login-submit');
const signupForm = document.getElementById('signup-form');
const signupSubmit = document.getElementById('signup-submit');

const params = new URLSearchParams(window.location.search);
const nextPath = params.get('next');

renderNav(document.querySelector('.header-nav'));

function showError(message) {
  authError.textContent = message;
  authError.hidden = false;
}

function finishAuth(result) {
  setSession(result);
  if (nextPath && nextPath.startsWith('/')) {
    window.location.href = nextPath;
    return;
  }
  window.location.href = result.user.role === 'organizer' ? '/organizer' : '/';
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.hidden = true;
  loginSubmit.disabled = true;
  loginSubmit.textContent = 'Signing in...';

  try {
    const result = await login({
      email: document.getElementById('login-email').value,
      password: document.getElementById('login-password').value,
    });
    finishAuth(result);
  } catch (error) {
    showError(error.message || 'Sign in failed.');
    loginSubmit.disabled = false;
    loginSubmit.textContent = 'Sign in';
  }
});

signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.hidden = true;
  signupSubmit.disabled = true;
  signupSubmit.textContent = 'Creating account...';

  try {
    const result = await signup({
      name: document.getElementById('signup-name').value,
      email: document.getElementById('signup-email').value,
      password: document.getElementById('signup-password').value,
      role: document.getElementById('signup-role').value,
    });
    finishAuth(result);
  } catch (error) {
    showError(error.message || 'Could not create account.');
    signupSubmit.disabled = false;
    signupSubmit.textContent = 'Create account';
  }
});
