const fs = require('fs');

// Small JSON files the app keeps in its data folder (settings, trusted certificates,
// window state). Kept free of Electron so it can be unit-tested.

// Codes Windows reports when something else (antivirus, indexer) briefly holds the file.
const BUSY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_ATTEMPTS = 10;
const RENAME_RETRY_MS = 50;

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Returns the parsed file, or `fallback` when it is missing or is not valid JSON.
function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

// Replaces the file without ever leaving it half-written: the data goes to a
// temporary file next to it, is flushed to disk, and is then renamed over the
// target. If power is lost at any point the file is either the old one or the new
// one, never a truncated mix that would read back as "no settings".
function writeJson(filePath, data) {
  const tmpPath = `${filePath}.tmp`;
  try {
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeFileSync(fd, JSON.stringify(data, null, 2), 'utf-8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    for (let attempt = 1; ; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath);
        return;
      } catch (e) {
        if (attempt >= RENAME_ATTEMPTS || !BUSY_CODES.has(e.code)) throw e;
        pause(RENAME_RETRY_MS);
      }
    }
  } catch (e) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Nothing more to clean up
    }
    throw e;
  }
}

module.exports = { readJson, writeJson };
