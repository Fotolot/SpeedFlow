const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../plugin/ui/curve.js');

const REVERSING = new Set(C.PRESETS.filter((p) => p.group === 'back').map((p) => p.id));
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

test('36 stylów, każdy w kategorii i bez powtórek', () => {
  assert.equal(C.PRESETS.length, 36);
  assert.equal(new Set(C.PRESETS.map((p) => p.id)).size, 36);
  assert.ok(C.PRESETS.every((p) => p.group && C.isValid(p.anchors)));
  for (const p of C.PRESETS) {
    const ys = C.sample(p.anchors);
    assert.ok(Math.max(...ys) > 0.99 && Math.min(...ys) < 0.01, p.id);
    assert.ok(C.sample(C.normalize(p.anchors)).every((y, i) => Math.abs(y - ys[i]) < 0.005), `${p.id} zmienia się po normalize`);
  }
});

test('Stop & Go i Stutter naprawdę stają', () => {
  for (const id of ['stop-go', 'stutter', 'freeze-start', 'freeze-end']) {
    assert.ok(Math.abs(C.slopeRange(C.sample(C.PRESETS.find((p) => p.id === id).anchors))[0]) < 0.02, id);
  }
});

test('markery: chwila stylu trafia na marker, a krzywa zostaje poprawna', () => {
  for (const p of C.PRESETS.filter(C.canAlign)) {
    for (const m of [0.05, 0.2, 0.5, 0.8, 0.95]) {
      const a = C.alignTo(p, [m]);
      assert.ok(C.isValid(a), p.id);
      assert.ok(a.some((q) => Math.abs(q.x - m) < 0.011), `${p.id} ${m}`);
      const ys = C.sample(a);
      if (p.group !== 'back') for (let i = 1; i < ys.length; i++) assert.ok(ys[i] >= ys[i - 1] - 2e-3, `${p.id} ${m} cofa się`);
    }
  }
  const fsf = C.sample(C.alignTo(C.PRESETS.find((p) => p.id === 'fast-slow-fast'), [0.3]));
  assert.ok(Math.abs(C.slopeAt(fsf, 0.3) - 0.18) < 0.05);
  assert.deepEqual(C.usableMarkers([0.5, 0, 0.51, 1, 0.2]), [0.2, 0.5]);
  const push = C.alignTo(C.PRESETS.find((p) => p.id === '2-push'), [0.2, 0.45, 0.9]);
  assert.deepEqual(push.map((q) => q.x), [0, 0.2, 0.45, 0.9, 1]);
});

test('zawracanie nie zatrzymuje obrazu na dłużej', () => {
  for (const p of C.PRESETS.filter((q) => q.group === 'back')) {
    const ys = C.sample(p.anchors);
    let still = 0;
    let longest = 0;
    for (let i = 1; i < ys.length; i++) {
      still = Math.abs(ys[i] - ys[i - 1]) < 1e-9 ? still + 1 : 0;
      longest = Math.max(longest, still);
    }
    assert.ok(longest < 5, `${p.id} stoi przez ${longest} próbek`);
  }
});

test('„Najwolniej 100%”: najwolniejsza część gra normalnie', () => {
  for (const p of C.PRESETS) {
    const ys = C.sample(p.anchors);
    const [lo] = C.slopeRange(ys);
    const v = C.fullSpeed(ys);
    if (lo < 0.02) assert.equal(v, null, p.id);
    else assert.ok(v >= 100 && v <= 5000 && Math.abs(lo * v - 100) < 1, `${p.id} ${v}`);
  }
  assert.equal(C.fullSpeed(C.sample(C.PRESETS.find((p) => p.id === 'freeze-hit').anchors)), null);
});
