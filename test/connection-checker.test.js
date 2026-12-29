const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const ConnectionChecker = require('../src/main/connection-checker');

// A local server whose answer (or absence) the test controls.
async function startServer(t) {
  const state = { status: 200, hang: false, requests: 0, sockets: new Set() };
  const handler = (req, res) => {
    state.requests += 1;
    if (state.hang) return;
    res.writeHead(state.status);
    res.end();
  };
  let server;
  const listen = (port) => new Promise((resolve) => {
    server = http.createServer(handler);
    server.on('connection', (s) => { state.sockets.add(s); s.on('close', () => state.sockets.delete(s)); });
    server.listen(port, '127.0.0.1', resolve);
  });
  await listen(0);
  const { port } = server.address();
  state.url = `http://127.0.0.1:${port}/`;
  state.down = () => new Promise((resolve) => {
    for (const s of state.sockets) s.destroy();
    server.close(resolve);
  });
  state.up = () => listen(port);
  t.after(() => state.down().catch(() => {}));
  return state;
}

function newChecker(url, changes, opts = {}) {
  return new ConnectionChecker(url, { timeout: 300, onStatusChange: (online) => changes.push(online), ...opts });
}

test('a reachable server is online after one probe', async (t) => {
  const server = await startServer(t);
  const changes = [];
  const checker = newChecker(server.url, changes);
  assert.equal(checker.online, false);
  assert.equal(await checker.check(), true);
  assert.deepEqual(changes, [true]);
});

test('one or two failed probes do not take a reachable server offline', async (t) => {
  const server = await startServer(t);
  const changes = [];
  const checker = newChecker(server.url, changes);
  await checker.check();

  await server.down();
  assert.equal(await checker.check(), true);
  assert.equal(await checker.check(), true);
  await server.up();
  assert.equal(await checker.check(), true);
  assert.deepEqual(changes, [true]);

  // The earlier failures were forgotten: it takes three in a row again.
  await server.down();
  assert.equal(await checker.check(), true);
  assert.equal(await checker.check(), true);
  assert.equal(await checker.check(), false);
  assert.deepEqual(changes, [true, false]);
});

test('an unreachable server comes back online with a single successful probe', async (t) => {
  const server = await startServer(t);
  const changes = [];
  const checker = newChecker(server.url, changes);
  await server.down();
  assert.equal(await checker.check(), false);
  assert.deepEqual(changes, []);
  await server.up();
  assert.equal(await checker.check(), true);
  assert.deepEqual(changes, [true]);
});

test('gateway errors mean the server is not available, its own errors mean it is', async (t) => {
  const server = await startServer(t);
  for (const [status, expected] of [
    [200, true], [204, true], [302, true], [401, true], [403, true], [404, true], [405, true],
    [500, true], [501, true],
    [502, false], [503, false], [504, false], [521, false], [530, false],
  ]) {
    server.status = status;
    const checker = newChecker(server.url, []);
    assert.equal(await checker.check(), expected, `status ${status}`);
  }
  assert.equal(ConnectionChecker.isAvailableStatus(501), true);
  assert.equal(ConnectionChecker.isAvailableStatus(502), false);
});

test('a server that does not answer in time counts as a failed probe', async (t) => {
  const server = await startServer(t);
  server.hang = true;
  const checker = newChecker(server.url, [], { timeout: 150 });
  assert.equal(await checker.check(), false);
});

test('checks made while a probe is in flight share that probe', async (t) => {
  const server = await startServer(t);
  const checker = newChecker(server.url, []);
  const results = await Promise.all([checker.check(), checker.check(), checker.check()]);
  assert.deepEqual(results, [true, true, true]);
  assert.equal(server.requests, 1);
  await checker.check();
  assert.equal(server.requests, 2);
});

test('changing the address starts from offline and discards the probe in flight', async (t) => {
  const first = await startServer(t);
  const second = await startServer(t);
  const changes = [];
  const checker = newChecker(first.url, changes);
  await checker.check();
  assert.deepEqual(changes, [true]);

  // A probe of the old address is under way when the address changes.
  first.hang = true;
  const stale = checker.check();
  await second.down();
  checker.setUrl(second.url);
  assert.equal(checker.online, false);

  // The old probe's result is not recorded; the caller gets the new address's answer.
  assert.equal(await stale, false);
  assert.deepEqual(changes, [true]);

  await second.up();
  assert.equal(await checker.check(), true);
  assert.deepEqual(changes, [true, true]);
});

test('setting the same address again keeps the current state', async (t) => {
  const server = await startServer(t);
  const checker = newChecker(server.url, []);
  await checker.check();
  checker.setUrl(server.url);
  assert.equal(checker.online, true);
});

test('addresses that are not http(s) are never online', async () => {
  for (const url of ['ftp://example.com/', 'file:///C:/x', 'not a url']) {
    assert.equal(await newChecker(url, []).check(), false, url);
  }
});
