const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readJson, writeJson } = require('../src/main/json-file');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-json-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('writeJson creates the file and readJson reads it back', (t) => {
  const file = path.join(tempDir(t), 'settings.json');
  writeJson(file, { url: 'https://example.com', n: 1 });
  assert.deepEqual(readJson(file, null), { url: 'https://example.com', n: 1 });
});

test('writeJson replaces an existing file and leaves no temporary file', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'settings.json');
  writeJson(file, { url: 'https://old.example.com', extra: 'x'.repeat(5000) });
  writeJson(file, { url: 'https://new.example.com' });
  assert.deepEqual(readJson(file, null), { url: 'https://new.example.com' });
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
});

test('readJson returns the fallback for a missing or damaged file', (t) => {
  const dir = tempDir(t);
  assert.equal(readJson(path.join(dir, 'missing.json'), null), null);
  const damaged = path.join(dir, 'damaged.json');
  fs.writeFileSync(damaged, '{"url": "https://example.com", "startMin');
  assert.deepEqual(readJson(damaged, { fallback: true }), { fallback: true });
});

test('a write that fails keeps the previous file and cleans up after itself', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'settings.json');
  writeJson(file, { url: 'https://keep.example.com' });

  // Fail the final step, the way a power cut or a locked file would stop it.
  const realRename = fs.renameSync;
  fs.renameSync = () => {
    const e = new Error('ENOSPC: no space left on device');
    e.code = 'ENOSPC';
    throw e;
  };
  t.after(() => { fs.renameSync = realRename; });

  assert.throws(() => writeJson(file, { url: 'https://lost.example.com' }), /ENOSPC/);
  fs.renameSync = realRename;
  assert.deepEqual(readJson(file, null), { url: 'https://keep.example.com' });
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
});

test('a briefly locked file is retried', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'settings.json');
  const realRename = fs.renameSync;
  let calls = 0;
  fs.renameSync = (from, to) => {
    calls += 1;
    if (calls < 3) {
      const e = new Error('EPERM: operation not permitted, rename');
      e.code = 'EPERM';
      throw e;
    }
    return realRename(from, to);
  };
  t.after(() => { fs.renameSync = realRename; });

  writeJson(file, { url: 'https://example.com' });
  assert.equal(calls, 3);
  assert.deepEqual(readJson(file, null), { url: 'https://example.com' });
});
