/* Pi App Studio authentication for this static, public educational app. */
(() => {
  'use strict';

  const LOGIN_URL = 'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
  const signIn = document.getElementById('piSignIn');
  const signOut = document.getElementById('piSignOut');
  const status = document.getElementById('piAuthStatus');
  const name = document.getElementById('piAccountName');

  // Only the App Studio-verified response may establish the identity.
  // Both the session token and verified identity stay private, in page memory.
  let session = null;
  let initializing = null;
  let busy = false;
  let sdkTimedOut = false;

  function show(message) {
    name.textContent = session ? 'Signed in as @' + session.user.username : 'Guest';
    status.textContent = message;
    signIn.hidden = Boolean(session);
    signIn.disabled = busy;
    signIn.textContent = busy ? 'Signing in…' : 'Sign in with Pi';
    signOut.hidden = !session;
  }

  function onIncompletePaymentFound() {
    // No payment scopes or payment operations are used by the Academy.
    // Never initiate, approve, complete or cancel a payment from this callback.
  }

  function deadline(promise, ms) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          sdkTimedOut = true;
          reject(new Error('Pi Browser did not respond.'));
        }, ms);
      })
    ]).finally(() => clearTimeout(timer));
  }

  async function signInWithPi() {
    if (busy || session) return;
    if (sdkTimedOut) {
      show('Pi Browser did not respond. Reload this page in Pi Browser before retrying.');
      return;
    }
    if (!window.Pi || typeof window.Pi.init !== 'function' || typeof window.Pi.authenticate !== 'function') {
      show('Pi SDK unavailable. Open this page in Pi Browser and reload.');
      return;
    }

    busy = true;
    show('Waiting for Pi Browser authorization…');
    let accessToken;
    let controller;
    let timer;
    try {
      // Initialize once and wait for the SDK bridge before requesting permission.
      if (!initializing) {
        initializing = Promise.resolve().then(() => window.Pi.init({ version: '2.0' }));
      }
      try {
        await deadline(initializing, 45000);
      } catch (error) {
        initializing = null;
        throw error;
      }

      const auth = await deadline(window.Pi.authenticate(['username'], onIncompletePaymentFound), 90000);
      // Ignore auth.user, auth.uid, and auth.username entirely.
      accessToken = auth && auth.accessToken;
      if (typeof accessToken !== 'string' || !accessToken.trim()) {
        throw new Error('No Pi access token returned.');
      }

      show('Verifying your Pi account with App Studio…');
      controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 30000);
      // Exactly one exchange per sign-in; no direct calls to the Pi Platform API.
      const response = await fetch(LOGIN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal
      });
      if (response.status !== 200) throw new Error('App Studio verification failed.');

      const result = await response.json();
      const user = result && result.user;
      if (!result || typeof result.sessionToken !== 'string' || !result.sessionToken.trim() ||
          !user || typeof user.uid !== 'string' || !user.uid.trim() ||
          typeof user.username !== 'string' || !user.username.trim()) {
        throw new Error('App Studio returned an invalid session.');
      }
      session = {
        sessionToken: result.sessionToken,
        user: { uid: user.uid, username: user.username }
      };
      show('Pi account verified. Signed in for this browser session.');
    } catch (_) {
      session = null;
      show(sdkTimedOut
        ? 'Pi Browser did not respond. Reload the page in Pi Browser to retry.'
        : 'Sign-in not completed. Please retry in Pi Browser.');
    } finally {
      accessToken = undefined;
      if (timer !== undefined) clearTimeout(timer);
      busy = false;
      signIn.disabled = false;
      signIn.textContent = 'Sign in with Pi';
    }
  }

  signIn.addEventListener('click', signInWithPi);
  signOut.addEventListener('click', () => {
    if (busy) return;
    session = null;
    show('Signed out. Your learning progress remains saved on this device.');
  });
})();
