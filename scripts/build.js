// Buduje dist/speedflow-update.json (aktualizacja z aplikacji) i dist/SpeedFlow/ (instalacja).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugin');
const DIST = path.join(ROOT, 'dist');

const version = require('../plugin/package.json').version;
const manifest = /<Version>(.*?)<\/Version>/.exec(fs.readFileSync(path.join(PLUGIN, 'manifest.xml'), 'utf8'))[1];
if (manifest !== version) throw new Error(`manifest.xml ma wersję ${manifest}, a package.json ${version}`);

const files = {};
(function walk(dir, prefix) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name.startsWith('.') || e.name.endsWith('.node')) continue;
    if (e.isDirectory()) walk(path.join(dir, e.name), `${prefix}${e.name}/`);
    else files[prefix + e.name] = fs.readFileSync(path.join(dir, e.name)).toString('base64');
  }
})(PLUGIN, '');

fs.rmSync(DIST, { recursive: true, force: true });
const pack = path.join(DIST, 'SpeedFlow');
for (const [name, body] of Object.entries(files)) {
  const target = path.join(pack, 'plugin', name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(body, 'base64'));
}
for (const f of ['install-mac.sh', 'install-windows.bat', 'install-windows.ps1']) fs.copyFileSync(path.join(__dirname, f), path.join(pack, f));
fs.writeFileSync(path.join(DIST, 'speedflow-update.json'), JSON.stringify({ version, files }));
console.log(`SpeedFlow ${version}: ${Object.keys(files).length} plików`);
