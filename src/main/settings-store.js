const path = require('path');
const { app } = require('electron');
const { readJson, writeJson } = require('./json-file');

const DEFAULTS = {
  url: 'https://inscada.cloud',
  autoStart: false,
  minimizeToTray: true,
  startMinimized: false,
  language: 'en',
  appLanguage: 'en',
};

let filePath;

function getFilePath() {
  if (!filePath) {
    filePath = path.join(app.getPath('userData'), 'settings.json');
  }
  return filePath;
}

function load() {
  const stored = readJson(getFilePath(), null);
  const isObject = stored !== null && typeof stored === 'object' && !Array.isArray(stored);
  return { ...DEFAULTS, ...(isObject ? stored : {}) };
}

// Applies the given values on top of what is already stored. Starting from the
// defaults instead would reset every setting the caller did not send: a value the
// Settings dialog has no field for, or everything else on a partial save.
function save(settings) {
  const merged = { ...load(), ...settings };
  writeJson(getFilePath(), merged);
  return merged;
}

module.exports = { load, save, DEFAULTS };
