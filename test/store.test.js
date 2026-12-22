const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../plugin/lib/store.js');

test('presety przechodzą przez plik, obcy plik daje błąd', () => {
  const presets = [{ name: 'Mój', anchors: [{ x: 0 }, { x: 1 }] }];
  assert.deepEqual(store.unpack(store.pack(presets)), presets);
  for (const bad of ['', '[]', '{"presets":[]}', '{"app":"SpeedFlow"}']) assert.throws(() => store.unpack(bad), /nie jest plik/);
});
