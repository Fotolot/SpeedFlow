// Aktualizacje z wydań na GitHubie. Wydanie zawiera plik speedflow-update.json:
//   { "version": "1.2.0", "files": { "main.js": "<base64>", ... } }
// Pobieramy go po HTTPS, sprawdzamy sumę SHA-256 podaną przez GitHub i podmieniamy
// pliki wtyczki. Gdy coś się nie uda, wracają poprzednie pliki.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

const REPO = 'Fotolot/SpeedFlow';
const ASSET = 'speedflow-update.json';
const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 20000;
const REQUIRED = ['main.js', 'preload.js', 'manifest.xml', 'package.json', 'ui/index.html'];

const hostAllowed = (host) => host === 'github.com' || host === 'api.github.com' || host.endsWith('.githubusercontent.com');

function get(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !hostAllowed(u.hostname)) {
      reject(new Error('Niedozwolony adres aktualizacji'));
      return;
    }
    const req = https.get(u, { headers: { 'User-Agent': 'SpeedFlow', Accept: '*/*' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (!redirects) reject(new Error('Za dużo przekierowań'));
        else resolve(get(new URL(res.headers.location, u).href, redirects - 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        const err = new Error(`GitHub odpowiedział kodem ${res.statusCode}`);
        err.status = res.statusCode;
        reject(err);
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_BYTES) req.destroy(new Error('Plik aktualizacji jest za duży'));
        else chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('GitHub nie odpowiada')));
    req.on('error', reject);
  });
}

const parse = (v) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v).trim());
  return m ? m.slice(1).map(Number) : null;
};

function isNewer(candidate, current) {
  const a = parse(candidate);
  const b = parse(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

async function check(current, fetch = get) {
  let release;
  try {
    release = JSON.parse(await fetch(`https://api.github.com/repos/${REPO}/releases/latest`));
  } catch (e) {
    if (e.status === 404) return { current, available: false, note: 'Nie ma jeszcze żadnego wydania' };
    throw e;
  }
  const asset = (release.assets || []).find((a) => a.name === ASSET);
  const version = String(release.tag_name || '').replace(/^v/, '');
  if (!asset || !isNewer(version, current)) return { current, available: false };
  return { current, available: true, version, url: asset.browser_download_url, digest: asset.digest || null, notes: String(release.body || '') };
}

const safeName = (name) => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*(\/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$/.test(name);

// Sprawdza pobraną paczkę i zwraca [[ścieżka, Buffer]].
function unpack(buffer, { version, digest }) {
  const sum = `sha256:${crypto.createHash('sha256').update(buffer).digest('hex')}`;
  if (!digest) throw new Error('Wydanie nie ma sumy kontrolnej');
  if (digest !== sum) throw new Error('Suma kontrolna się nie zgadza');
  const data = JSON.parse(buffer.toString('utf8'));
  if (data.version !== version) throw new Error('Paczka ma inną wersję niż wydanie');
  const files = Object.entries(data.files || {});
  for (const [name, body] of files) {
    if (!safeName(name) || /\.node$/i.test(name) || typeof body !== 'string') throw new Error(`Niedozwolony plik w paczce: ${name}`);
  }
  for (const name of REQUIRED) if (!data.files[name]) throw new Error(`W paczce brakuje pliku ${name}`);
  return files.map(([name, body]) => [name, Buffer.from(body, 'base64')]);
}

// Podmienia pliki w dir. Najpierw zapisuje wszystko obok, dopiero potem zamienia.
function apply(dir, files) {
  const done = [];
  const staged = [];
  try {
    for (const [name, body] of files) {
      const target = path.join(dir, ...name.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(`${target}.new`, body);
      staged.push(target);
    }
    for (const target of staged) {
      const existed = fs.existsSync(target);
      if (existed) fs.copyFileSync(target, `${target}.old`);
      done.push({ target, existed });
      fs.renameSync(`${target}.new`, target);
    }
  } catch (e) {
    for (const { target, existed } of done) {
      if (existed) fs.copyFileSync(`${target}.old`, target);
      else fs.rmSync(target, { force: true });
    }
    if (e.code === 'EACCES' || e.code === 'EPERM') throw new Error('Brak uprawnień do folderu wtyczki. Uruchom instalator jeszcze raz.');
    throw e;
  } finally {
    for (const target of staged) fs.rmSync(`${target}.new`, { force: true });
    for (const { target } of done) fs.rmSync(`${target}.old`, { force: true });
  }
}

async function install(dir, current, fetch = get) {
  const info = await check(current, fetch);
  if (!info.available) throw new Error('Masz już najnowszą wersję');
  apply(dir, unpack(await fetch(info.url), info));
  return { version: info.version };
}

module.exports = { check, install, isNewer, unpack, apply, ASSET };
