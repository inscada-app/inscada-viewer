const test = require('node:test');
const assert = require('node:assert/strict');
const { classify } = require('../src/main/window-open-policy');

const OPENER = 'https://scada.example.com/runtime/report';

test('a blank window is opened inside the Viewer', () => {
  assert.equal(classify('', OPENER), 'internal');
  assert.equal(classify('about:blank', OPENER), 'internal');
});

test("the server's own pages are opened inside the Viewer", () => {
  assert.equal(classify('https://scada.example.com/swagger-ui/index.html', OPENER), 'internal');
  assert.equal(classify('https://scada.example.com/THIRD-PARTY-NOTICES.txt', OPENER), 'internal');
  assert.equal(classify('blob:https://scada.example.com/1d60b80f-7640-4056-9d90-e5ca54b5371c', OPENER), 'internal');
});

test('a different scheme, host or port is not the same server', () => {
  assert.equal(classify('http://scada.example.com/', OPENER), 'external');
  assert.equal(classify('https://scada.example.com:8443/', OPENER), 'external');
  assert.equal(classify('https://scada.example.com.evil.test/', OPENER), 'external');
  assert.equal(classify('https://evil.test/?https://scada.example.com/', OPENER), 'external');
  assert.equal(classify('blob:https://evil.test/1d60b80f-7640-4056-9d90-e5ca54b5371c', OPENER), 'deny');
});

test('other web sites and mail links go to the operating system', () => {
  assert.equal(classify('https://www.inscada.com/', OPENER), 'external');
  assert.equal(classify('http://192.168.1.20/docs', OPENER), 'external');
  assert.equal(classify('mailto:support@example.com', OPENER), 'external');
});

test('nothing else is handed to the operating system', () => {
  for (const url of [
    'file:///C:/Windows/win.ini',
    'ms-settings:display',
    'smb://host/share',
    'custom-handler://payload',
    'javascript:alert(1)',
    'data:text/html,<p>x</p>',
    'about:config',
    'ftp://example.com/file',
    'not a url',
  ]) {
    assert.equal(classify(url, OPENER), 'deny', url);
  }
});

test('a local page has no server: only blank windows stay inside', () => {
  const local = 'file:///C:/app/src/renderer/connecting.html';
  assert.equal(classify('about:blank', local), 'internal');
  assert.equal(classify('file:///C:/app/src/renderer/settings.html', local), 'deny');
  assert.equal(classify('https://www.inscada.com/', local), 'external');
  assert.equal(classify('https://www.inscada.com/', ''), 'external');
});
