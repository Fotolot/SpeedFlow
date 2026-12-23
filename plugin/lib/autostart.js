// Resolve potrafi sam otworzyć wtyczkę przy starcie i nie mówi, że to nie był
// użytkownik. Poznajemy to po pierwszym uruchomieniu w nowej sesji Resolve.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const store = require('./store');

const FILE = path.join(store.DIR, 'session.json');
// Ręcznie nie da się tak szybko dojść do menu po starcie Resolve.
const TOO_FAST_S = 20;
const SAME_START_MS = 5000;

// "[[dd-]hh:]mm:ss" z programu ps na sekundy.
function parseEtime(text) {
  const m = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(String(text).trim());
  if (!m) return null;
  const [d, h, min, s] = m.slice(1).map((v) => Number(v || 0));
  return ((d * 24 + h) * 60 + min) * 60 + s;
}

// Wiek najstarszego procesu Resolve w wyniku `ps -axo etime=,comm=`.
function ageFromPs(out) {
  const ages = String(out).split('\n').map((line) => /^\s*(\S+)\s+(.*\/)?Resolve\s*$/.exec(line))
    .filter(Boolean).map((m) => parseEtime(m[1])).filter((v) => v !== null);
  return ages.length ? Math.max(...ages) : null;
}

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 5000, windowsHide: true, maxBuffer: 4e6 }, (e, out) => resolve(e ? '' : out));
  });
}

// Od ilu sekund działa Resolve; null, gdy nie da się tego ustalić.
async function resolveAge() {
  if (process.platform !== 'win32') return ageFromPs(await run('ps', ['-axo', 'etime=,comm=']));
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[int]((Get-Date) - (Get-Process -Name Resolve | Sort-Object StartTime | Select-Object -First 1).StartTime).TotalSeconds']);
  return /^\d+$/.test(out.trim()) ? Number(out.trim()) : null;
}

// last: { start, open } z poprzedniego razu. open = okno było otwarte, gdy Resolve się zamykał.
function isAutomatic(last, age, now) {
  if (age === null) return false;
  const start = now - age * 1000;
  if (last && Math.abs(last.start - start) < SAME_START_MS) return false;
  return Boolean(last && last.open) || age < TOO_FAST_S;
}

function read() {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return Number.isFinite(d.start) ? d : null;
  } catch {
    return null;
  }
}
function write(data) {
  try {
    fs.mkdirSync(store.DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data));
  } catch {
    // Najwyżej okno otworzy się samo.
  }
}

let start = 0;
// Zwraca true, gdy okno ma się pokazać.
async function begin(allowed) {
  const age = await resolveAge();
  const show = allowed || !isAutomatic(read(), age, Date.now());
  start = age === null ? 0 : Date.now() - age * 1000;
  write({ start, open: show });
  return show;
}
const closedByUser = () => write({ start, open: false });

module.exports = { begin, closedByUser, isAutomatic, ageFromPs, parseEtime, resolveAge };
