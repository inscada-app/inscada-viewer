# inSCADA Viewer

A lightweight Electron desktop application that wraps web-based SCADA/HMI panels into a native Windows experience. It loads a configurable server URL while adding native OS integration — system tray, auto-start, window state persistence, connection monitoring, and bilingual UI.

<!-- TODO: Add screenshot of main window -->
<!-- ![Main Window](docs/screenshots/main.png) -->

<!-- TODO: Add screenshot of settings window -->
<!-- ![Settings](docs/screenshots/settings.png) -->

## Features

- **Connection Auto-Retry** — Monitors server availability every 3 seconds; automatically reconnects when the server comes back online
- **Fullscreen** — `F11` toggles, `Esc` leaves; also available from the tray menu and, on touch screens, from a button that slides in when you swipe down from the top edge
- **Web UI Bridge** — The inSCADA web UI can drive the window's fullscreen from its own right-click menu (see [Web UI bridge](#web-ui-bridge))
- **Self-Signed Certificates** — Trust on first use: an unknown certificate is shown with its fingerprint once, and the decision is remembered
- **System Tray Integration** — Minimize to tray instead of closing; double-click tray icon to restore
- **Multi-Window Support** — Open additional windows with `Ctrl+N`
- **Right-Click Menu** — Fullscreen and zoom, on pages that do not replace the browser menu with their own
- **Internationalization (i18n)** — Full Turkish and English UI with 9 browser language options
- **Auto-Start** — Optionally launch on Windows login
- **Window State Persistence** — Remembers position, size, and maximized state across sessions
- **Splash Screen** — Branded loading screen on startup
- **Settings UI** — Built-in settings dialog for all configuration options
- **Single Instance Lock** — Prevents multiple instances from running simultaneously
- **Context Isolation** — Secure architecture with preload scripts and CSP headers
- **Signed Installer** — The Windows installer is code-signed (GlobalSign EV)

## Installation

Download the latest installer from the [Releases](https://github.com/inscada-app/inscada-viewer/releases) page:

1. Download `inSCADA.Viewer.Setup.x.x.x.exe`
2. Run the installer and follow the prompts
3. Launch **inSCADA Viewer** from the Start Menu or Desktop shortcut

## Development

**Prerequisites:** Node.js 22.12 or newer (a current LTS release)

```bash
# Install dependencies
npm install

# Start in development mode
npm run dev

# Build Windows installer
npm run build
```

The build output (NSIS installer) is generated in the `dist/` directory.

`npm run build` signs the application and the installer, which needs the signing token (see [Release](#release)). To build an unsigned installer for local testing, set `SKIP_SIGNING=1`:

```powershell
$env:SKIP_SIGNING = "1"; npm run build
```

## Configuration

All settings are accessible via **File → Settings** (`Ctrl+,`) and persisted to `%AppData%/inscada-viewer/settings.json`.

| Setting | Default | Description |
|---------|---------|-------------|
| Server URL | `https://inscada.cloud` | The web SCADA/HMI URL to display; must start with `http://` or `https://` |
| App Language | `en` | UI language — Turkish or English |
| Browser Language | `en` | Chromium `Accept-Language` header (TR, EN, DE, FR, ES, RU, AR, ZH, JA) |
| Auto-Start | `false` | Launch application on Windows login |
| Minimize to Tray | `true` | Minimize to system tray on close |
| Start Minimized | `false` | Start the application hidden |

The same folder holds `trusted-certs.json` (certificates the user chose to trust, by server address) and `window-state.json` (window position and size).

### Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+N` | New window |
| `Ctrl+,` | Settings |
| `Ctrl+Q` | Quit |
| `F11` | Toggle fullscreen |
| `Esc` | Leave fullscreen |
| `Ctrl+R` / `Ctrl+Shift+R` | Reload / force reload |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Zoom in / zoom out / reset zoom |

## Web UI bridge

Pages shown in the Viewer get a small `window.inscadaViewer` object, so a web UI that draws its own right-click menu can still offer fullscreen. It only reads and changes the fullscreen state of the window the page is in — the same state `F11`, `Esc`, the slide-down button and the tray menu use. A page should feature-detect the object and fall back to the browser Fullscreen API when it is absent.

| Member | Description |
|--------|-------------|
| `apiVersion` | `1` |
| `isFullscreen()` | `Promise<boolean>` — whether the window is fullscreen |
| `toggleFullscreen()` | Enters or leaves fullscreen |
| `setFullscreen(on)` | Enters (`true`) or leaves (`false`) fullscreen |
| `onFullscreenChange(callback)` | Calls `callback(isFullscreen)` on every change; returns a function that unsubscribes |

## Project Structure

```
inscada-viewer/
├── src/
│   ├── main/         # Main process: windows, settings, connection monitoring,
│   │                 # certificate trust, fullscreen, menus, tray, IPC, translations
│   ├── preload/      # Preload scripts: one per window type; the main window's also
│   │                 # carries the web UI bridge and the touch fullscreen button
│   └── renderer/     # The app's own pages: settings, connecting, splash, about
├── assets/           # Application icon, logo, tray icon, menu icons
├── scripts/          # Code-signing hook used by electron-builder
├── electron-builder.yml           # Build configuration
└── package.json
```

`src/main/main.js` is the entry point; each other file in `src/main/` owns one concern and is named after it.

## Localization

The application supports two layers of language settings:

- **App Language** — Controls the UI text (menus, settings dialog, tray, about window). Supports Turkish (`tr`) and English (`en`).
- **Browser Language** — Sets the `Accept-Language` header sent to the SCADA server. Supports 9 languages.

Translation keys are defined in `src/main/locale.js`. To add a new UI language, add a new locale object following the existing `tr`/`en` pattern.

## Release

Releases are built and signed on a developer machine, not on a hosted CI runner: the GlobalSign EV certificate lives on a SafeNet eToken that has to be plugged in. `scripts/electron-builder-sign.js` is called by electron-builder for the application executable and for the installer and signs each with `scripts/sign-one.ps1`; the token asks for its PIN once per build.

GitHub releases in this repository are **immutable**: assets cannot be added after a release is created, and a tag cannot be reused. Follow this order:

1. Bump `version` in `package.json`, commit, `git push`
2. `npm run build` — produces `dist/inSCADA Viewer Setup X.Y.Z.exe`
3. `git tag vX.Y.Z` and `git push origin vX.Y.Z`
4. `gh release create vX.Y.Z "dist/inSCADA Viewer Setup X.Y.Z.exe" --title "vX.Y.Z" --notes "..."` — the installer in the same command

Do not create the release first and upload the installer afterwards (the upload is rejected), and do not delete and recreate a tag. If a step goes wrong after the tag exists, move on to the next version number.

## Tech Stack

- **Electron** — Desktop application framework (version pinned in `package.json`)
- **electron-builder** — Windows NSIS installer packaging
- **Zero runtime dependencies** — Only Electron and build tooling

## License

MIT — © 2025 inSCADA. All rights reserved.

---

## Türkçe

**inSCADA Viewer**, web tabanlı SCADA/HMI panellerini yerel bir Windows masaüstü uygulaması olarak çalıştıran hafif bir Electron uygulamasıdır.

### Temel Özellikler

- Sunucu bağlantısı kesildiğinde otomatik yeniden bağlanma
- Tam ekran: `F11` açar/kapatır, `Esc` çıkar; tepsi menüsünden ve dokunmatik ekranda üst kenardan aşağı kaydırınca inen düğmeden de kullanılabilir
- inSCADA web arayüzünün kendi sağ tık menüsünden tam ekranı yönetebilmesi (`window.inscadaViewer`)
- Kendinden imzalı sertifikalı sunucular: sertifika ilk bağlantıda parmak iziyle gösterilir, verilen karar hatırlanır
- Sistem tepsisine küçültme ve arka planda çalışma
- Windows oturum açılışında otomatik başlatma
- Türkçe ve İngilizce arayüz desteği
- Pencere konumu ve boyutunu hatırlama
- `Ctrl+N` ile çoklu pencere açma
- İmzalı kurulum dosyası

### Kurulum

[Releases](https://github.com/inscada-app/inscada-viewer/releases) sayfasından en güncel kurulum dosyasını (`inSCADA.Viewer.Setup.x.x.x.exe`) indirin ve çalıştırın.

### Ayarlar

**Dosya → Ayarlar** (`Ctrl+,`) menüsünden sunucu adresi, dil, otomatik başlatma ve tepsi davranışı gibi seçenekleri yapılandırabilirsiniz. Ayarlar `%AppData%/inscada-viewer/settings.json` dosyasında saklanır. Varsayılan sunucu adresi `https://inscada.cloud`, varsayılan dil İngilizcedir; adres `http://` ya da `https://` ile başlamalıdır.

### Yayın

Kurulum dosyası geliştirici makinesinde derlenip imzalanır (imza sertifikası fiziksel bir token üzerindedir). Adımlar ve sıralama için yukarıdaki [Release](#release) bölümüne bakın.
