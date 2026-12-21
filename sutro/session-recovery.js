// Worker session (cookie) recovery shared by the basic page and the full app.
// Firebase sign-in and the Worker session are separate: Firebase remembers the
// user, the Worker cookie lasts at most one hour. This module turns a valid
// Firebase sign-in back into a Worker session, once at a time, and handles
// logout so that a late request cannot silently sign the user back in.
const CHANNEL = 'sutro-auth';
const MARK = 'sutro-session-recovery-v1';
const COOLDOWN_MS = 60_000;       // no automatic retry within a minute of a failure
const REDIRECT_WINDOW_MS = 120_000; // at most one automatic redirect per cycle
const FRESH_TOKEN_MS = 50 * 60_000; // mint with a token that still has ~50+ minutes

export const STATES = Object.freeze({
  CHECKING: 'checking', SIGNED_OUT: 'signed-out', RESTORING: 'restoring',
  READY: 'ready', OFFLINE: 'offline', DENIED: 'denied', ERROR: 'error',
  LOGGING_OUT: 'logging-out', LOGGED_OUT: 'logged-out'
});

function readMark() {
  try { return JSON.parse(sessionStorage.getItem(MARK) || 'null'); } catch { return null; }
}
function writeMark(value) {
  try { value ? sessionStorage.setItem(MARK, JSON.stringify(value)) : sessionStorage.removeItem(MARK); } catch {}
}

export function createSessionManager({ auth, onState = () => {}, fetcher = (...a) => fetch(...a), now = () => Date.now(), online = () => navigator.onLine }) {
  let generation = 0, inflight = null, loggingOut = false, state = STATES.CHECKING, detail = '';
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
  const set = (s, d = '') => { state = s; detail = d; onState(s, d); };

  async function token(user, force) {
    if (!force) {
      try {
        const r = await user.getIdTokenResult();
        if (Date.parse(r.expirationTime) - now() < FRESH_TOKEN_MS) force = true;
        else return r.token;
      } catch { force = true; }
    }
    return user.getIdToken(true);
  }
  const outKey='study-logout-v1';
  function marker(){try{return localStorage.getItem(outKey)||''}catch{return ''}}
  function mark(value){try{localStorage.setItem(outKey,value)}catch{}}
  async function mint(user, force, stale) {
    const idToken=await token(user,force);
    if(stale())return null;
    return fetcher('/sutro/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', cache: 'no-store',
      body: JSON.stringify({ idToken })
    });
  }
  async function confirmed() {
    const r = await fetcher('/sutro/session-status', { credentials: 'same-origin', cache: 'no-store' });
    return r.status === 204;
  }

  // Returns 'ready' | 'signed-out' | 'offline' | 'denied' | 'error' | 'stale' | 'cooldown'.
  async function run(manual) {
    if (loggingOut) return 'stale';
    const start=generation;
    if(marker()){set(STATES.LOGGED_OUT);return 'stale'}
    await auth.authStateReady();
    if(start!==generation||loggingOut||marker())return 'stale';
    const user = auth.currentUser, uid = user?.uid || null, gen = ++generation;
    const stale = () => gen !== generation || !!marker() || loggingOut || auth.currentUser?.uid !== uid;
    if (!uid) { writeMark(null); set(STATES.SIGNED_OUT); return 'signed-out'; }
    if (!online()) { set(STATES.OFFLINE); return 'offline'; }
    const mark = readMark();
    if (!manual && mark && mark.uid === uid && mark.failed && now() - mark.t < COOLDOWN_MS) {
      set(STATES.ERROR, mark.code || 'cooldown'); return 'cooldown';
    }
    set(STATES.RESTORING);
    try {
      let r = await mint(user, false, stale);
      if (stale()) return 'stale';
      if (r.status === 401) { r = await mint(user, true, stale); if (stale()) return 'stale'; }
      if (r.status === 403) { writeMark({ uid, t: now(), failed: true, code: '403' }); set(STATES.DENIED, '403'); return 'denied'; }
      if (!r.ok) {
        const code = String(r.status) + (r.headers.get('X-Sutro-Error') ? ' · ' + r.headers.get('X-Sutro-Error').replace(/[^a-z0-9_ :-]/gi, '').slice(0, 60) : '');
        writeMark({ uid, t: now(), failed: true, code }); set(STATES.ERROR, code); return 'error';
      }
      // Do not trust r.ok alone (cookies can be blocked): confirm the server sees it.
      const ok = await confirmed();
      if (stale()) return 'stale';
      if (!ok) { writeMark({ uid, t: now(), failed: true, code: 'cookie-not-stored' }); set(STATES.ERROR, 'cookie-not-stored'); return 'error'; }
      writeMark({ uid, t: now(), failed: false });
      set(STATES.READY); return 'ready';
    } catch (e) {
      if (stale()) return 'stale';
      const code = online() ? String(e?.code || 'network').replace(/[^a-z0-9/_-]/gi, '').slice(0, 60) : 'offline';
      writeMark({ uid, t: now(), failed: true, code });
      set(online() ? STATES.ERROR : STATES.OFFLINE, code); return online() ? 'error' : 'offline';
    }
  }

  // Single-flight: initial load, auth events, visibility, timers and the retry
  // button all share one in-progress attempt.
  function ensure({ manual = false } = {}) {
    if (!inflight) inflight = run(manual).finally(() => { inflight = null; });
    return inflight;
  }

  // Recovery on the basic page: redirect to the full app at most once per cycle.
  async function recoverToApp() {
    const mark = readMark();
    if (mark?.redirected && now() - mark.redirected < REDIRECT_WINDOW_MS) {
      writeMark({ ...mark, redirected: 0 });
      set(STATES.ERROR, 'cookie-not-stored');
      return 'error';
    }
    const result = await ensure();
    if (result === 'ready') { writeMark({ ...readMark(), redirected: now() }); location.replace('/sutro/'); }
    return result;
  }

  function stopLocal() {
    if(typeof window!=='undefined')window.dispatchEvent(new Event('study-signout'));
    generation++; loggingOut = true; }

  // Logout: stop recovery, wait for any request already sent, clear the server
  // cookie (and mark older tokens/sessions invalid), then sign out of Firebase.
  async function logout() {
    mark(String(now()+120000));
    stopLocal();
    set(STATES.LOGGING_OUT);
    channel?.postMessage({ type: 'logout-start' });
    if (inflight) { try { await inflight; } catch {} }
    const r = await fetcher('/sutro/logout', { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) { loggingOut = false; set(STATES.ERROR, 'logout-' + r.status); throw Error('logout-failed'); }
    await auth.signOut();
    mark('out');
    writeMark(null);
    channel?.postMessage({ type: 'logged-out' });
    set(STATES.LOGGED_OUT);
  }

  // Another tab is logging out: stop here too and drop late results.
  channel?.addEventListener('message', e => {
    if(e.data?.type==='logout-start'){stopLocal();set(STATES.LOGGING_OUT)}
    if(e.data?.type==='logged-out'){stopLocal();set(STATES.LOGGED_OUT)}
  });
  // After a new sign-in in this tab, allow recovery again.
  function resume() {
    if(Number(marker())>now())return false;
    mark('');loggingOut = false; generation++; writeMark(null); return true; }

  return { ensure, recoverToApp, logout, resume, get state() { return state; }, get detail() { return detail; } };
}

export const STATE_TEXT = Object.freeze({
  checking: 'লগইন যাচাই হচ্ছে…',
  'signed-out': 'Google দিয়ে লগইন করলে AI Tutor চালু হবে।',
  restoring: 'AI Tutor-এর সেশন নবায়ন হচ্ছে…',
  ready: 'AI Tutor প্রস্তুত।',
  offline: 'ইন্টারনেট নেই। সাধারণ পড়া চালু আছে।',
  denied: 'এই Google অ্যাকাউন্টে AI Tutor চালু নেই।',
  error: 'AI Tutor-এর সেশন নবায়ন হয়নি',
  'logging-out': 'সাইন আউট হচ্ছে…',
  'logged-out': 'সাইন আউট হয়েছে। লোকাল অগ্রগতি এই ডিভাইসে আছে।'
});
