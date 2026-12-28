const { shell } = require('electron');
const path = require('path');
const contextMenu = require('./context-menu');
const fullscreen = require('./fullscreen');
const { classify } = require('./window-open-policy');

const PRELOAD = path.join(__dirname, '../preload/preload.js');

// Applies the window-open rules to a window: the server's own pages open inside the
// Viewer, other web sites in the default browser, and nothing else leaves the app.
function register(win) {
  const { webContents } = win;

  webContents.setWindowOpenHandler(({ url, disposition }) => {
    const decision = classify(url, webContents.getURL());

    if (decision === 'internal') {
      const options = {
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          preload: PRELOAD,
        },
      };
      // A popup keeps the size the page asked for; a plain new tab gets a full window.
      if (disposition !== 'new-window') {
        options.width = 1280;
        options.height = 800;
      }
      return { action: 'allow', overrideBrowserWindowOptions: options };
    }

    if (decision === 'external') {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // A window opened this way behaves like any other Viewer window, including for
  // the windows it opens in turn.
  webContents.on('did-create-window', (child) => {
    contextMenu.register(child);
    fullscreen.register(child);
    register(child);
  });
}

module.exports = { register };
