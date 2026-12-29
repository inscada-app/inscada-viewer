const path = require('path');
const { isAvailableStatus } = require('./connection-checker');

// Keeps every window that shows the server (the main window and Ctrl+N windows) on
// the right page: the app while the server is reachable, the waiting page while it
// is not, and back to where the user was once it returns. Uses only the window and
// checker objects it is given, so it can be unit-tested without Electron.

const WAITING_PAGE = path.join(__dirname, '../renderer/connecting.html');

// net::ERR_ABORTED: the load was replaced by another one. Not a failure.
const ERR_ABORTED = -3;

// A page that failed to load is tried again after this long; every further failure
// doubles the wait up to the cap, so a server that keeps refusing the page is not
// hammered and the window does not flicker.
const RETRY_FIRST_MS = 3000;
const RETRY_MAX_MS = 30000;
// A failure this long after the page was loaded is a new incident, not a repeat.
const STABLE_MS = 60000;

// A page asked for without a valid session is answered with the server's "401" page,
// also when the session only needs renewing: returning to the page the user was on
// after an outage longer than the session's access time (five minutes on a default
// inSCADA server) is exactly that. The UI renews the session, or asks for the user,
// on the server's first page. So the window goes there, and comes back to the page it
// wanted as soon as the server lets it through. A page that keeps being refused is
// given up on after this many tries in a row.
const UNAUTHORIZED = 401;
const MAX_DETOURS = 3;
const DETOUR_WINDOW_MS = 60000;
// Cookies change in bursts when the UI signs in: ask once, after the burst.
const SESSION_SETTLE_MS = 400;

// window -> { page, base, resumeUrl, failures, loadedAt, retryTimer, wanted, detours }
//   page:      null (nothing shown yet) | 'app' | 'waiting'
//   base:      the server address the app was last loaded for
//   resumeUrl: where to return to once the app can be shown again
//   failures:  failed loads in a row, which sets the next retry delay
//   loadedAt:  when the app was last loaded
//   wanted:    the page to go to once the session is valid again
//   detours:   when the window was last sent to sign in
const entries = new Map();
let checker = null;
// Asks, from inside the window's page, how the server answers a request for a page:
// resolves to the HTTP status. Without one, a window stays where signing in left it.
let probe = null;
let sessionTimer = null;

function init(connectionChecker, options = {}) {
  checker = connectionChecker;
  probe = options.probe || null;
}

function isOnServer(url) {
  try {
    const target = new URL(url);
    return (target.protocol === 'http:' || target.protocol === 'https:')
      && target.origin === new URL(checker.url).origin;
  } catch {
    return false;
  }
}

function rememberLocation(entry, url) {
  if (!isOnServer(url)) return false;
  entry.resumeUrl = url;
  return true;
}

function clearRetry(entry) {
  clearTimeout(entry.retryTimer);
  entry.retryTimer = null;
}

function isFirstPage(url) {
  try {
    const page = new URL(url);
    const first = new URL(checker.url);
    const path = (u) => u.pathname.replace(/\/+$/, '');
    return page.origin === first.origin && path(page) === path(first);
  } catch {
    return false;
  }
}

// The server refused a page for want of a session: sign in on its first page, then
// return (see sessionChanged).
function signIn(win, entry, url) {
  const now = Date.now();
  entry.detours = entry.detours.filter((at) => now - at < DETOUR_WINDOW_MS);
  if (entry.detours.length >= MAX_DETOURS) {
    // Signing in does not open this page: stay on the first page
    entry.wanted = null;
    entry.detours = [];
  } else {
    entry.detours.push(now);
    entry.wanted = url;
  }
  entry.loadedAt = Date.now();
  win.loadURL(checker.url).catch(() => {});
}

// The session's cookies changed: someone may have signed in, or the UI renewed the
// session. Windows waiting for that try their page again.
function sessionChanged() {
  if (!probe || sessionTimer) return;
  sessionTimer = setTimeout(async () => {
    sessionTimer = null;
    for (const [win, entry] of entries) {
      if (!entry.wanted || entry.page !== 'app' || !isOnServer(win.webContents.getURL())) continue;
      const url = entry.wanted;
      let status = 0;
      try {
        status = await probe(win, url);
      } catch {
        // The page was replaced meanwhile: the next change asks again
      }
      // Anything but "no session" is for the page itself to show
      if (status === 0 || status === UNAUTHORIZED || entry.wanted !== url || entry.page !== 'app') continue;
      entry.wanted = null;
      entry.loadedAt = Date.now();
      win.loadURL(url).catch(() => {});
    }
  }, SESSION_SETTLE_MS);
}

function showApp(win, entry) {
  clearRetry(entry);
  const url = entry.resumeUrl && isOnServer(entry.resumeUrl) ? entry.resumeUrl : checker.url;
  entry.resumeUrl = null;
  entry.page = 'app';
  entry.base = checker.url;
  entry.loadedAt = Date.now();
  // A failed load is reported through 'did-fail-load'; the promise only repeats it.
  win.loadURL(url).catch(() => {});
}

function showWaiting(win, entry, query = {}) {
  entry.page = 'waiting';
  win.loadFile(WAITING_PAGE, { query }).catch(() => {});
}

// The page could not be shown although the server counts as reachable: say why and
// try again without waiting for the user.
function loadFailed(win, entry, reason, failedUrl) {
  // Counting restarts once a page has stayed up: a page that loads and then dies
  // straight away (a crash on every load) keeps lengthening the wait instead.
  if (Date.now() - entry.loadedAt >= STABLE_MS) entry.failures = 0;
  entry.failures += 1;
  // Return to the page that failed, or else to the one the window was on.
  if (!rememberLocation(entry, failedUrl)) rememberLocation(entry, win.webContents.getURL());
  showWaiting(win, entry, { reason });

  const delay = Math.min(RETRY_FIRST_MS * 2 ** (entry.failures - 1), RETRY_MAX_MS);
  clearRetry(entry);
  entry.retryTimer = setTimeout(() => {
    entry.retryTimer = null;
    // While the server is unreachable, its return triggers the reload instead.
    if (entry.page === 'waiting' && checker.online) showApp(win, entry);
  }, delay);
}

// Registers a window that shows the server. Call show() to put its first page up.
function track(win) {
  const entry = { page: null, base: null, resumeUrl: null, failures: 0, loadedAt: 0, retryTimer: null, wanted: null, detours: [] };
  entries.set(win, entry);
  const { webContents } = win;

  webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === ERR_ABORTED || entry.page !== 'app') return;
    loadFailed(win, entry, errorDescription || `error ${errorCode}`, validatedURL);
  });

  // A gateway's error page loads "successfully"; it is still not the app.
  webContents.on('did-navigate', (_event, url, httpResponseCode) => {
    if (entry.page !== 'app' || httpResponseCode < 100) return;
    if (httpResponseCode === UNAUTHORIZED && isOnServer(url) && !isFirstPage(url)) {
      signIn(win, entry, url);
      return;
    }
    if (isAvailableStatus(httpResponseCode)) return;
    loadFailed(win, entry, `HTTP ${httpResponseCode}`, url);
  });

  webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    if (entry.page === 'app') {
      loadFailed(win, entry, `renderer-${details.reason}`, webContents.getURL());
    } else if (entry.page === 'waiting') {
      showWaiting(win, entry);
    }
  });

  win.on('closed', () => {
    clearRetry(entry);
    entries.delete(win);
  });
}

// Puts a tracked window on the page that matches the current connection state.
function show(win) {
  const entry = entries.get(win);
  if (!entry) return;
  if (checker && checker.online) {
    showApp(win, entry);
  } else {
    showWaiting(win, entry);
  }
}

// The connection checker's status changed.
function setOnline(online) {
  for (const [win, entry] of entries) {
    if (online) {
      if (entry.page !== 'app') showApp(win, entry);
    } else if (entry.page === 'app') {
      rememberLocation(entry, win.webContents.getURL());
      clearRetry(entry);
      showWaiting(win, entry);
    }
  }
}

// The configured server address changed: nothing remembered about the old one applies.
function setServerUrl(url) {
  if (url === checker.url) return;
  checker.setUrl(url);
  for (const entry of entries.values()) {
    entry.resumeUrl = null;
    entry.wanted = null;
    entry.detours = [];
    entry.failures = 0;
    clearRetry(entry);
  }
}

// Brings every window in line with the checker after Settings were saved: windows
// already showing the configured server are left alone, everything else (another
// address, a failed load, a rejected certificate) is loaded again.
function refresh() {
  for (const [win, entry] of entries) {
    if (entry.page === 'app' && entry.base === checker.url) continue;
    show(win);
  }
}

// The user refused the server's certificate. No automatic retry from here: the
// decision is theirs, and saving Settings is how they ask to be prompted again.
function certRejected(webContents) {
  if (!webContents || webContents.isDestroyed()) return;
  for (const [win, entry] of entries) {
    if (win.webContents === webContents) {
      clearRetry(entry);
      showWaiting(win, entry, { certRejected: '1' });
      return;
    }
  }
  // Not a server window (e.g. one opened by a page): show the page there directly.
  webContents.loadFile(WAITING_PAGE, { query: { certRejected: '1' } }).catch(() => {});
}

module.exports = { init, track, show, sessionChanged, setOnline, setServerUrl, refresh, certRejected };
