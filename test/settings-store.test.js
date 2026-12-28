const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// settings-store asks Electron where the data folder is. Outside Electron there is
// no such module, so hand it a stand-in that points at a temporary folder.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-settings-'));
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dataDir } };
  return realLoad.call(this, request, ...rest);
};
const store = require('../src/main/settings-store');
Module._load = realLoad;

const file = path.join(dataDir, 'settings.json');
const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf-8'));

test.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
test.beforeEach(() => fs.rmSync(file, { force: true }));

test('load returns the defaults when nothing is stored', () => {
  assert.deepEqual(store.load(), store.DEFAULTS);
});

test('a partial save keeps every other stored setting', () => {
  store.save({ url: 'https://scada.example.com', minimizeToTray: false });
  store.save({ startMinimized: true });
  assert.equal(onDisk().url, 'https://scada.example.com');
  assert.equal(onDisk().minimizeToTray, false);
  assert.equal(onDisk().startMinimized, true);
});

test('a setting the Settings dialog does not send survives a save', () => {
  fs.writeFileSync(file, JSON.stringify({ url: 'https://scada.example.com', futureOption: 'keep-me' }));
  // What the dialog sends: its six fields.
  const saved = store.save({
    url: 'https://other.example.com',
    appLanguage: 'tr',
    language: 'tr',
    autoStart: false,
    minimizeToTray: true,
    startMinimized: false,
  });
  assert.equal(saved.futureOption, 'keep-me');
  assert.equal(onDisk().futureOption, 'keep-me');
  assert.equal(onDisk().url, 'https://other.example.com');
});

test('save fills in defaults for settings that were never stored', () => {
  const saved = store.save({ url: 'https://scada.example.com' });
  assert.deepEqual(saved, { ...store.DEFAULTS, url: 'https://scada.example.com' });
  assert.deepEqual(onDisk(), saved);
});

test('a file that is not a settings object reads as the defaults', () => {
  for (const content of ['[1, 2, 3]', 'null', '"text"', '{"url": "https://x', '']) {
    fs.writeFileSync(file, content);
    assert.deepEqual(store.load(), store.DEFAULTS, content);
  }
});
