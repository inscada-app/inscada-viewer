document.addEventListener('DOMContentLoaded', async () => {
  const urlInput = document.getElementById('url');
  const appLanguage = document.getElementById('appLanguage');
  const language = document.getElementById('language');
  const autoStart = document.getElementById('autoStart');
  const minimizeToTray = document.getElementById('minimizeToTray');
  const startMinimized = document.getElementById('startMinimized');
  const btnSave = document.getElementById('btn-save');
  const btnCancel = document.getElementById('btn-cancel');
  const versionEl = document.getElementById('version');
  const urlError = document.getElementById('url-error');
  const saveError = document.getElementById('save-error');
  let strings = {};

  // Load current settings
  const settings = await window.settingsApi.getSettings();
  urlInput.value = settings.url || '';
  appLanguage.value = settings.appLanguage || 'en';
  language.value = settings.language || 'en';
  autoStart.checked = !!settings.autoStart;
  minimizeToTray.checked = !!settings.minimizeToTray;
  startMinimized.checked = !!settings.startMinimized;

  // Apply locale strings to the UI
  async function applyLocaleStrings() {
    strings = await window.settingsApi.getLocaleStrings();
    document.getElementById('settings-title').textContent = strings['settings.title'];
    document.getElementById('label-url').textContent = strings['settings.serverUrl'];
    document.getElementById('label-appLanguage').textContent = strings['settings.appLanguage'];
    document.getElementById('label-language').textContent = strings['settings.browserLanguage'];
    document.getElementById('label-autoStart').textContent = strings['settings.autoStart'];
    document.getElementById('label-minimizeToTray').textContent = strings['settings.minimizeToTray'];
    document.getElementById('label-startMinimized').textContent = strings['settings.startMinimized'];
    btnCancel.textContent = strings['settings.cancel'];
    btnSave.textContent = strings['settings.save'];
  }

  await applyLocaleStrings();

  // Load version
  const ver = await window.settingsApi.getVersion();
  versionEl.textContent = `v${ver}`;

  function showError(el, text) {
    el.textContent = text;
    el.hidden = false;
  }

  function clearErrors() {
    for (const el of [urlError, saveError]) {
      el.textContent = '';
      el.hidden = true;
    }
    urlInput.classList.remove('invalid');
  }

  // Same rule as the main process applies in 'save-settings', which stays the authority.
  // Checking here as well is what lets the dialog say what is wrong with the address.
  function isUsableUrl(value) {
    try {
      const { protocol } = new URL(value);
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }

  urlInput.addEventListener('input', clearErrors);

  btnSave.addEventListener('click', async () => {
    clearErrors();
    const url = urlInput.value.trim() || 'https://inscada.cloud';
    if (!isUsableUrl(url)) {
      urlInput.classList.add('invalid');
      showError(urlError, strings['settings.error.urlInvalid']);
      urlInput.focus();
      return;
    }

    const newSettings = {
      url,
      appLanguage: appLanguage.value,
      language: language.value,
      autoStart: autoStart.checked,
      minimizeToTray: minimizeToTray.checked,
      startMinimized: startMinimized.checked,
    };
    try {
      await window.settingsApi.saveSettings(newSettings);
    } catch (e) {
      // ipcRenderer.invoke wraps the main-process message; show only the message itself
      const detail = String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
      showError(saveError, `${strings['settings.error.saveFailed']} ${detail}`);
      return;
    }
    window.close();
  });

  btnCancel.addEventListener('click', () => {
    window.close();
  });
});
