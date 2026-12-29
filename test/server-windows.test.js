const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');

const SERVER = 'https://scada.example.com/';
const WAITING = path.join(__dirname, '../src/renderer/connecting.html');

// The module keeps its windows in module state: give every test a fresh copy.
function freshModule() {
  delete require.cache[require.resolve('../src/main/server-windows')];
  return require('../src/main/server-windows');
}

// Stand-ins for the two Electron objects the module touches.
function fakeWindow() {
  const win = new EventEmitter();
  win.loads = [];
  win.webContents = new EventEmitter();
  win.webContents.url = '';
  win.webContents.getURL = () => win.webContents.url;
  win.webContents.isDestroyed = () => false;
  const loadFile = (file, opts = {}) => {
    assert.equal(file, WAITING);
    win.loads.push({ waiting: opts.query || {} });
    win.webContents.url = 'file:///connecting.html';
    return Promise.resolve();
  };
  win.loadFile = loadFile;
  win.webContents.loadFile = loadFile;
  win.loadURL = (url) => {
    win.loads.push({ app: url });
    win.webContents.url = url;
    return Promise.resolve();
  };
  win.last = () => win.loads[win.loads.length - 1];
  return win;
}

function fakeChecker(online = false) {
  return { url: SERVER, online, setUrl(url) { this.url = url; this.online = false; } };
}

function setup(online = false) {
  const windows = freshModule();
  const checker = fakeChecker(online);
  windows.init(checker);
  const goOnline = (value) => { checker.online = value; windows.setOnline(value); };
  return { windows, checker, goOnline };
}

test('a window shows the waiting page while offline and the app once online', () => {
  const { windows, goOnline } = setup(false);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  assert.deepEqual(win.last(), { waiting: {} });
  goOnline(true);
  assert.deepEqual(win.last(), { app: SERVER });
});

test('every tracked window follows the connection, closed ones are dropped', () => {
  const { windows, goOnline } = setup(true);
  const a = fakeWindow();
  const b = fakeWindow();
  for (const w of [a, b]) { windows.track(w); windows.show(w); }

  goOnline(false);
  assert.deepEqual(a.last(), { waiting: {} });
  assert.deepEqual(b.last(), { waiting: {} });

  b.emit('closed');
  const before = b.loads.length;
  goOnline(true);
  assert.deepEqual(a.last(), { app: SERVER });
  assert.equal(b.loads.length, before);
});

test('after an outage the window returns to the page it was on', () => {
  const { windows, goOnline } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  win.webContents.url = 'https://scada.example.com/runtime/screen-7?tab=2';

  goOnline(false);
  goOnline(true);
  assert.deepEqual(win.last(), { app: 'https://scada.example.com/runtime/screen-7?tab=2' });

  // The remembered page is used once: the next outage remembers afresh.
  win.webContents.url = SERVER;
  goOnline(false);
  goOnline(true);
  assert.deepEqual(win.last(), { app: SERVER });
});

test('a page of another site is not what the window returns to', () => {
  const { windows, goOnline } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  win.webContents.url = 'https://elsewhere.example.org/page';
  goOnline(false);
  goOnline(true);
  assert.deepEqual(win.last(), { app: SERVER });
});

test('a failed load shows the reason and is retried with a growing delay', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  const fail = () => win.webContents.emit('did-fail-load', {}, -101, 'ERR_CONNECTION_RESET', win.webContents.url, true);

  fail();
  assert.deepEqual(win.last(), { waiting: { reason: 'ERR_CONNECTION_RESET' } });
  t.mock.timers.tick(2999);
  assert.deepEqual(win.last(), { waiting: { reason: 'ERR_CONNECTION_RESET' } });
  t.mock.timers.tick(1);
  assert.deepEqual(win.last(), { app: SERVER });

  // Fails again: 6 s, then 12 s, ... capped at 30 s.
  for (const delay of [6000, 12000, 24000, 30000, 30000]) {
    fail();
    t.mock.timers.tick(delay - 1);
    assert.ok(win.last().waiting, `still waiting just before ${delay} ms`);
    t.mock.timers.tick(1);
    assert.deepEqual(win.last(), { app: SERVER });
  }

  // Just under a minute up is still the same incident...
  t.mock.timers.tick(59999);
  fail();
  t.mock.timers.tick(29999);
  assert.ok(win.last().waiting);
  t.mock.timers.tick(1);
  assert.deepEqual(win.last(), { app: SERVER });

  // ...a page that stayed up for a minute starts over at 3 s.
  t.mock.timers.tick(60000);
  fail();
  t.mock.timers.tick(3000);
  assert.deepEqual(win.last(), { app: SERVER });
});

test('a page that crashes on every load is not reloaded in a tight loop', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);

  const waits = [];
  for (let i = 0; i < 5; i++) {
    // The page arrives, then its process dies a second later.
    win.webContents.emit('did-navigate', {}, SERVER, 200);
    t.mock.timers.tick(1000);
    win.webContents.emit('render-process-gone', {}, { reason: 'oom' });
    assert.deepEqual(win.last(), { waiting: { reason: 'renderer-oom' } });
    let waited = 0;
    while (win.last().waiting) { t.mock.timers.tick(1000); waited += 1000; }
    waits.push(waited);
  }
  assert.deepEqual(waits, [3000, 6000, 12000, 24000, 30000]);
});

test('a failed load returns to the page that failed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  const deep = 'https://scada.example.com/runtime/screen-7';
  win.webContents.emit('did-fail-load', {}, -101, 'ERR_CONNECTION_RESET', deep, true);
  t.mock.timers.tick(3000);
  assert.deepEqual(win.last(), { app: deep });
});

test('aborted loads, sub-frame failures and failures of the waiting page are ignored', () => {
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  const loads = win.loads.length;
  win.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', SERVER, true);
  win.webContents.emit('did-fail-load', {}, -101, 'ERR_CONNECTION_RESET', 'https://ads.example.org/', false);
  assert.equal(win.loads.length, loads);

  const offline = setup(false);
  const waiting = fakeWindow();
  offline.windows.track(waiting);
  offline.windows.show(waiting);
  waiting.webContents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:///connecting.html', true);
  assert.equal(waiting.loads.length, 1);
});

test('a gateway error page is treated as a failed load, a server error page is not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);

  win.webContents.emit('did-navigate', {}, SERVER, 500);
  assert.deepEqual(win.last(), { app: SERVER });

  win.webContents.emit('did-navigate', {}, SERVER, 502);
  assert.deepEqual(win.last(), { waiting: { reason: 'HTTP 502' } });
  t.mock.timers.tick(3000);
  assert.deepEqual(win.last(), { app: SERVER });
});

test('a crashed page is loaded again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  win.webContents.url = 'https://scada.example.com/runtime/screen-7';

  win.webContents.emit('render-process-gone', {}, { reason: 'clean-exit' });
  assert.deepEqual(win.last(), { app: SERVER });

  win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  assert.deepEqual(win.last(), { waiting: { reason: 'renderer-crashed' } });
  t.mock.timers.tick(3000);
  assert.deepEqual(win.last(), { app: 'https://scada.example.com/runtime/screen-7' });
});

test('a pending retry does nothing while the server is unreachable', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { windows, goOnline } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  win.webContents.emit('did-fail-load', {}, -101, 'ERR_CONNECTION_RESET', SERVER, true);
  goOnline(false);
  const loads = win.loads.length;
  t.mock.timers.tick(60000);
  assert.equal(win.loads.length, loads);
  goOnline(true);
  assert.deepEqual(win.last(), { app: SERVER });
});

test('a rejected certificate is not retried until Settings are saved', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);

  windows.certRejected(win.webContents);
  assert.deepEqual(win.last(), { waiting: { certRejected: '1' } });
  // The failed navigation is reported after the rejection: it must not start a retry.
  win.webContents.emit('did-fail-load', {}, -202, 'ERR_CERT_AUTHORITY_INVALID', SERVER, true);
  t.mock.timers.tick(120000);
  assert.deepEqual(win.last(), { waiting: { certRejected: '1' } });

  windows.refresh();
  assert.deepEqual(win.last(), { app: SERVER });
});

test('refresh leaves windows that already show the server alone', () => {
  const { windows } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  const loads = win.loads.length;
  windows.refresh();
  assert.equal(win.loads.length, loads);
});

test('a new server address moves every window to it and forgets the old location', () => {
  const { windows, checker, goOnline } = setup(true);
  const a = fakeWindow();
  const b = fakeWindow();
  for (const w of [a, b]) { windows.track(w); windows.show(w); }
  a.webContents.url = 'https://scada.example.com/runtime/screen-7';
  goOnline(false); // a remembers screen-7

  windows.setServerUrl('https://scada.example.com/other-app/');
  assert.equal(checker.url, 'https://scada.example.com/other-app/');
  goOnline(true);
  windows.refresh();
  assert.deepEqual(a.last(), { app: 'https://scada.example.com/other-app/' });
  assert.deepEqual(b.last(), { app: 'https://scada.example.com/other-app/' });
});

test('a new server address replaces the page even when the old one was showing', () => {
  const { windows, checker } = setup(true);
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);

  windows.setServerUrl('https://new.example.com/');
  checker.online = true; // the re-check found the new server
  windows.refresh();
  assert.deepEqual(win.last(), { app: 'https://new.example.com/' });

  // ...and the waiting page when it is not reachable.
  windows.setServerUrl('https://gone.example.com/');
  windows.refresh();
  assert.deepEqual(win.last(), { waiting: {} });
});

test('a certificate rejected in a window that is not tracked shows the page there', () => {
  const { windows } = setup(true);
  const popup = fakeWindow();
  windows.certRejected(popup.webContents);
  assert.deepEqual(popup.last(), { waiting: { certRejected: '1' } });
  windows.certRejected(null);
});

// ---- a page refused for want of a session ---------------------------------------

const settle = () => new Promise((resolve) => setTimeout(resolve, 450));

function setupWithProbe(answers) {
  const windows = freshModule();
  const checker = fakeChecker(true);
  const asked = [];
  windows.init(checker, {
    probe: (_win, url) => { asked.push(url); return Promise.resolve(answers.shift()); },
  });
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  return { windows, checker, win, asked };
}

test('a page refused with 401 sends the window to the first page to sign in', () => {
  const { win } = setupWithProbe([]);
  win.webContents.emit('did-navigate', {}, `${SERVER}visualization?project=3`, 401);
  assert.deepEqual(win.last(), { app: SERVER });
});

test('once the session lets the page through the window returns to it', async () => {
  const { windows, win, asked } = setupWithProbe([401, 200]);
  const wanted = `${SERVER}visualization?project=3`;
  win.webContents.emit('did-navigate', {}, wanted, 401);
  win.webContents.emit('did-navigate', {}, SERVER, 200);

  windows.sessionChanged(); // a cookie was set, but the session is not valid yet
  await settle();
  assert.deepEqual(asked, [wanted]);
  assert.deepEqual(win.last(), { app: SERVER }, 'still signing in');

  windows.sessionChanged(); // signed in
  windows.sessionChanged(); // several cookies at once ask only once
  await settle();
  assert.deepEqual(asked, [wanted, wanted]);
  assert.deepEqual(win.last(), { app: wanted });

  windows.sessionChanged(); // nothing is waiting any more
  await settle();
  assert.equal(asked.length, 2);
});

test('the page the user was on is returned to after an outage that outlasted the session', async () => {
  const { windows, checker, win } = setupWithProbe([200]);
  const page = `${SERVER}runtime/screen-7`;
  win.webContents.url = page;
  checker.online = false;
  windows.setOnline(false);
  checker.online = true;
  windows.setOnline(true);
  assert.deepEqual(win.last(), { app: page });
  // the session's access time ran out meanwhile: the server refuses the page
  win.webContents.emit('did-navigate', {}, page, 401);
  assert.deepEqual(win.last(), { app: SERVER });
  windows.sessionChanged(); // the UI renewed the session on the first page
  await settle();
  assert.deepEqual(win.last(), { app: page });
});

test('the first page itself answering 401 is not a reason to go to the first page', () => {
  const { win } = setupWithProbe([]);
  const loads = win.loads.length;
  win.webContents.emit('did-navigate', {}, SERVER, 401);
  assert.equal(win.loads.length, loads);
});

test('a page that stays refused after signing in is given up on', async () => {
  const { windows, win } = setupWithProbe([200, 200, 200, 200]);
  const wanted = `${SERVER}visualization?project=3`;
  for (let i = 0; i < 3; i++) {
    win.webContents.emit('did-navigate', {}, wanted, 401);
    windows.sessionChanged();
    await settle();
    assert.deepEqual(win.last(), { app: wanted }, `try ${i + 1}`);
  }
  win.webContents.emit('did-navigate', {}, wanted, 401);
  assert.deepEqual(win.last(), { app: SERVER });
  windows.sessionChanged();
  await settle();
  assert.deepEqual(win.last(), { app: SERVER }, 'no fourth try');
});

test('a new server address forgets the page that was waiting for a session', async () => {
  const { windows, win, asked } = setupWithProbe([200]);
  win.webContents.emit('did-navigate', {}, `${SERVER}alarms`, 401);
  windows.setServerUrl('https://other.example.com/');
  windows.sessionChanged();
  await settle();
  assert.equal(asked.length, 0);
});

test('without a way to ask the server, a 401 still leads to the first page', () => {
  const windows = freshModule();
  windows.init(fakeChecker(true));
  const win = fakeWindow();
  windows.track(win);
  windows.show(win);
  win.webContents.emit('did-navigate', {}, `${SERVER}alarms`, 401);
  assert.deepEqual(win.last(), { app: SERVER });
  windows.sessionChanged(); // nothing to ask with: no error, no load
  assert.deepEqual(win.last(), { app: SERVER });
});
