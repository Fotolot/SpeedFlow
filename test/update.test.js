const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../plugin/lib/update.js');

const b64 = (s) => Buffer.from(s).toString('base64');
const names = ['main.js', 'preload.js', 'manifest.xml', 'package.json', 'ui/index.html'];
const bundle = (version, extra = {}) => Buffer.from(JSON.stringify({ version, files: { ...Object.fromEntries(names.map((n) => [n, b64(`nowy ${n}`)])), ...extra } }));
const sha = (b) => `sha256:${crypto.createHash('sha256').update(b).digest('hex')}`;
const server = (body, digest = sha(body), tag = 'v1.1.0') => async (url) => (url.includes('api.github.com')
  ? Buffer.from(JSON.stringify({ tag_name: tag, assets: [{ name: U.ASSET, browser_download_url: 'https://github.com/x', digest }] })) : body);
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-'));
  fs.writeFileSync(path.join(dir, 'main.js'), 'stary');
  fs.writeFileSync(path.join(dir, 'WorkflowIntegration.node'), 'blackmagic');
  return dir;
}

test('porównuje wersje liczbowo', () => {
  assert.ok(U.isNewer('1.10.0', '1.9.9'));
  assert.ok(!U.isNewer('1.0.0', '1.0.0'));
  assert.ok(!U.isNewer('0.9.0', '1.0.0'));
  assert.ok(!U.isNewer('nightly', '1.0.0'));
});

test('instaluje nową wersję i nie rusza modułu Blackmagic', async () => {
  const dir = folder();
  assert.deepEqual(await U.install(dir, '1.0.0', server(bundle('1.1.0'))), { version: '1.1.0' });
  assert.equal(fs.readFileSync(path.join(dir, 'main.js'), 'utf8'), 'nowy main.js');
  assert.equal(fs.readFileSync(path.join(dir, 'ui/index.html'), 'utf8'), 'nowy ui/index.html');
  assert.equal(fs.readFileSync(path.join(dir, 'WorkflowIntegration.node'), 'utf8'), 'blackmagic');
  assert.ok(!fs.readdirSync(dir).some((f) => /\.(new|old)$/.test(f)));
});

test('odrzuca złą sumę, złe ścieżki i niepełną paczkę', async () => {
  const good = bundle('1.1.0');
  const cases = [
    server(good, sha(Buffer.from('inne'))),
    server(good, null),
    server(bundle('1.2.0')),
    server(bundle('1.1.0', { '../zly.js': b64('x') })),
    server(bundle('1.1.0', { 'a/../../zly.js': b64('x') })),
    server(bundle('1.1.0', { 'WorkflowIntegration.node': b64('x') })),
    server(bundle('1.1.0', { 'main.js': '' })),
  ];
  for (const s of cases) {
    const dir = folder();
    await assert.rejects(U.install(dir, '1.0.0', s));
    assert.equal(fs.readFileSync(path.join(dir, 'main.js'), 'utf8'), 'stary');
  }
});

test('przy błędzie w połowie przywraca stare pliki', () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'preload.js')); // nie da się podmienić folderu plikiem
  assert.throws(() => U.apply(dir, [['main.js', Buffer.from('nowy')], ['preload.js', Buffer.from('x')]]));
  assert.equal(fs.readFileSync(path.join(dir, 'main.js'), 'utf8'), 'stary');
});

test('brak wydań to nie błąd', async () => {
  const r = await U.check('1.0.0', async () => { throw Object.assign(new Error('404'), { status: 404 }); });
  assert.equal(r.available, false);
});
