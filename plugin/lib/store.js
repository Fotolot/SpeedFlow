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
    ripple: d.ripple === true,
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

module.exports = { load, save, clean, DIR };
