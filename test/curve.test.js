const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../plugin/ui/curve.js');

const REVERSING = new Set(['mid-reverse', 'boomerang-l', 'boomerang', 'boomerang-r']);
const knobs = [];
for (const fast of [0.2, 1, 3]) for (const slow of [0, 1, 3]) for (const smooth of [0, 0.5, 1]) knobs.push({ fast, slow, smooth });

test('każdy styl z każdym ustawieniem suwaków mieści się w klipie', () => {
  for (const p of C.PRESETS) {
    for (const k of knobs) {
      const ys = C.sample(C.reshape(p.anchors, k));
      const what = `${p.id} ${JSON.stringify(k)}`;
      assert.ok(ys.every((y) => Number.isFinite(y) && y >= 0 && y <= 1), what);
      if (REVERSING.has(p.id)) continue; // bumerang może wrócić nieco przed punkt startu
      assert.ok(Math.abs(ys[0]) < 1e-6, `${what} start ${ys[0]}`);
      assert.ok(Math.abs(ys[ys.length - 1] - 1) < 1e-6, `${what} koniec`);
      for (let i = 1; i < ys.length; i++) assert.ok(ys[i] >= ys[i - 1] - 1e-3, `${what} cofa się w ${i}: ${ys[i - 1]} ${ys[i]}`);
    }
  }
});

test('suwaki działają w dobrą stronę', () => {
  const fsf = C.PRESETS.find((p) => p.id === 'fast-slow-fast').anchors;
  const range = (k) => C.slopeRange(C.sample(C.reshape(fsf, k)));
  assert.ok(range({ slow: 0.3 })[0] < range({})[0]);
  assert.ok(range({ fast: 2 })[1] > range({})[1]);
});

test('Freeze Hit zatrzymuje obraz, Bullet zwalnia do 10%', () => {
  const at = (id, x) => C.slopeAt(C.sample(C.PRESETS.find((p) => p.id === id).anchors), x);
  assert.ok(Math.abs(at('freeze-hit', 0.5)) < 1e-6);
  assert.ok(Math.abs(at('bullet', 0.5) - 0.1) < 0.01);
  assert.ok(Math.abs(at('jump-cut', 0.5) - 5) < 0.1);
});

test('Beat Pulse mieści od 1 do 60 uderzeń, także niepełnych', () => {
  for (const b of [0.2, 1, 3.7, 8, 59.99, 500, NaN]) {
    const a = C.beatPulse(b);
    assert.ok(C.isValid(a), String(b));
    const ys = C.sample(C.normalize(a));
    assert.ok(Math.abs(ys[ys.length - 1] - 1) < 1e-6);
  }
});
