// SpeedFlow: gotowe style przyspieszania dla DaVinci Resolve Studio.
// Proces główny Electrona; Resolve uruchamia go z Workspace > Workflow Integrations.
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const WI = require('./WorkflowIntegration.node');
const { Bridge } = require('./lib/bridge');
const store = require('./lib/store');
const autostart = require('./lib/autostart');
const update = require('./lib/update');
const { version } = require('./package.json');

const PLUGIN_ID = 'com.fotolot.speedflow';
const ICON = path.join(__dirname, 'img', 'icon.png');
const POLL_MS = 250;

// Errors that would otherwise close the window silently go to
// ~/Library/Application Support/SpeedFlow/plugin.log.
function logError(what, err) {
  try {
    fs.mkdirSync(store.DIR, { recursive: true });
    fs.appendFileSync(path.join(store.DIR, 'plugin.log'), `${new Date().toISOString()} ${what}: ${(err && err.stack) || err}\n`);
  } catch {
    // Nowhere left to report to.
  }
}
process.on('uncaughtException', (e) => logError('uncaught', e));
process.on('unhandledRejection', (e) => logError('unhandled', e));

const bridge = new Bridge(WI, PLUGIN_ID);
let win = null;
let lastSent = '';
let resolveQuits = false;

function publish(ctx) {
  const json = JSON.stringify(ctx);
  if (json === lastSent || !win) return;
  lastSent = json;
  win.webContents.send('speedflow:context', ctx);
}

// One job per kind at a time. A newer request replaces one that is still
// waiting, so dragging a curve only ever sends the latest shape to Resolve.
const slots = {};
function latest(kind, fn) {
  const slot = slots[kind] || (slots[kind] = { running: false, pending: null });
  return new Promise((resolve) => {
    if (slot.pending) slot.pending.resolve({ ok: true, skipped: true });
    slot.pending = { fn, resolve };
    pump(slot);
  });
}
async function pump(slot) {
  if (slot.running || !slot.pending) return;
  const { fn, resolve } = slot.pending;
  slot.pending = null;
  slot.running = true;
  try {
    resolve({ ok: true, result: await bridge.exec(fn) });
  } catch (e) {
    resolve({ ok: false, error: e.message || String(e) });
  } finally {
    slot.running = false;
    pump(slot);
  }
}

async function poll() {
  if (!win) return;
  try {
    publish(await bridge.exec(() => bridge.context()));
  } catch (e) {
    publish({ status: 'error', message: e.message || String(e) });
  }
  setTimeout(poll, POLL_MS);
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, arg) => {
    try {
      return { ok: true, result: await fn(arg) };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  });
}

// "floating" keeps the window above other apps' windows (Resolve), not only
// above this plugin's own.
function setPinned(on) {
  if (win) win.setAlwaysOnTop(on, 'floating');
}

handle('speedflow:getContext', () => bridge.exec(() => bridge.context()));
handle('speedflow:setPinned', (on) => setPinned(Boolean(on)));
handle('speedflow:getPrefs', () => store.load());
handle('speedflow:setPrefs', (prefs) => store.save(prefs));
// Queues are per clip, so a newer edit only replaces an older one for the same clip.
ipcMain.handle('speedflow:applyRamp', (_e, p) => latest(`ramp:${p.mediaId}`, () => bridge.applyRamp(p)));
ipcMain.handle('speedflow:clearRamp', (_e, p) => latest(`ramp:${p.mediaId}`, () => bridge.clearRamp(p)));

handle('speedflow:setSpeed', (p) => bridge.exec(() => bridge.setSpeed(p)));
handle('speedflow:tidyNodes', (p) => bridge.exec(() => bridge.tidyNodes(p)));
handle('speedflow:listClips', (p) => bridge.exec(() => bridge.listClips(p)));

const FILTERS = [{ name: 'Presety SpeedFlow', extensions: ['json'] }];
handle('speedflow:exportPresets', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: 'SpeedFlow-presety.json', filters: FILTERS });
  if (canceled || !filePath) return null;
  const { presets } = store.load();
  fs.writeFileSync(filePath, store.pack(presets));
  return presets.length;
});
handle('speedflow:importPresets', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: FILTERS });
  if (canceled || !filePaths.length) return null;
  if (fs.statSync(filePaths[0]).size > 2e6) throw new Error('To nie jest plik presetów SpeedFlow');
  return store.unpack(fs.readFileSync(filePaths[0], 'utf8'));
});
handle('speedflow:checkUpdate', () => update.check(version));
handle('speedflow:installUpdate', () => update.install(__dirname, version));
handle('speedflow:quit', () => { if (win) win.close(); });

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 900,
    minWidth: 920,
    minHeight: 740,
    title: 'SpeedFlow',
    icon: ICON,
    backgroundColor: '#0f1216',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  setPinned(store.load().pinned);
  win.on('closed', () => {
    if (!resolveQuits) autostart.closedByUser();
    win = null;
  });
}

app.whenReady().then(async () => {
  if (!(await autostart.begin(store.load().autostart))) {
    app.quit();
    return;
  }
  // Resolve runs plugins in a shared Electron app, so the Dock would show
  // Electron's icon. The window icon above only matters on Windows.
  if (app.dock) app.dock.setIcon(ICON);
  try {
    await bridge.connect();
    WI.RegisterCallback('ResolveQuit', () => {
      resolveQuits = true;
      app.quit();
    });
  } catch (e) {
    // The window shows the error from the first poll.
  }
  createWindow();
  poll();
});

app.on('window-all-closed', () => {
  bridge.cleanup();
  app.quit();
});
