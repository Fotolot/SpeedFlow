// Ustawienia i zapisane presety. Leżą poza folderem wtyczki, więc
// aktualizacja ani ponowna instalacja ich nie kasuje.
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.platform === 'win32'
  ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  : path.join(os.homedir(), 'Library', 'Application Support');
const DIR = path.join(BASE, 'SpeedFlow');
const FILE = path.join(DIR, 'prefs.json');
const MODES = ['off', 'blend', 'flow'];

function clean(data) {
  const d = data && typeof data === 'object' ? data : {};
  return {
    mode: MODES.includes(d.mode) ? d.mode : 'flow',
    pinned: d.pinned !== false,
    autostart: d.autostart === true,
    ripple: d.ripple === true,
    full: d.full !== false,
    bpm: Number.isFinite(d.bpm) ? Math.min(300, Math.max(30, d.bpm)) : 120,
    presets: Array.isArray(d.presets) ? d.presets.filter((p) => p && typeof p.name === 'string') : [],
  };
}

function load() {
  try {
    return clean(JSON.parse(fs.readFileSync(FILE, 'utf8')));
  } catch {
    return clean(null);
  }
}

function save(prefs) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean(prefs), null, 2));
  fs.renameSync(tmp, FILE);
}

// Plik do przenoszenia presetów między komputerami.
const pack = (presets) => JSON.stringify({ app: 'SpeedFlow', v: 1, presets }, null, 2);

function unpack(text) {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Błąd niżej.
  }
  if (!data || data.app !== 'SpeedFlow' || !Array.isArray(data.presets)) throw new Error('To nie jest plik presetów SpeedFlow');
  return data.presets.filter((p) => p && typeof p.name === 'string' && Array.isArray(p.anchors))
    .slice(0, 500).map((p) => ({ name: p.name.slice(0, 40), anchors: p.anchors }));
}

module.exports = { load, save, clean, pack, unpack, DIR };
