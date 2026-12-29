const path = require('path');
const { app } = require('electron');
const { readJson, writeJson } = require('./json-file');

let filePath;

function getFilePath() {
  if (!filePath) {
    filePath = path.join(app.getPath('userData'), 'trusted-certs.json');
  }
  return filePath;
}

function load() {
  const stored = readJson(getFilePath(), null);
  return stored !== null && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
}

function save(store) {
  writeJson(getFilePath(), store);
}

function isTrusted(hostPort, fingerprint) {
  const store = load();
  return store[hostPort] === fingerprint;
}

function trust(hostPort, fingerprint) {
  const store = load();
  store[hostPort] = fingerprint;
  save(store);
}

module.exports = { isTrusted, trust };
