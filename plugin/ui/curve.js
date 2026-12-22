// Speed-ramp curve model shared by the UI and the tests.
//
// A curve maps timeline position x (0..1 across the clip) to source position y
// (0 = first source frame of the clip, 1 = last). It is a chain of cubic Bezier
// segments between anchors. The slope dy/dx is the speed relative to the clip's
// base speed: slope 1 keeps the edit-page speed, slope 1/6 on a 600% clip is 100%.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpeedFlowCurve = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SAMPLES = 1001;
  const MIN_GAP = 0.01;

  // Anchor: { x, y, ix, iy, ox, oy } where (ix, iy) and (ox, oy) are the in/out
  // handles as offsets from the anchor.
  function anchor(x, y, ix = 0, iy = 0, ox = 0, oy = 0) {
    return { x, y, ix, iy, ox, oy };
  }

  // Builds anchors from rows [x, y, slopeIn, slopeOut, weightIn, weightOut].
  // A handle is weight * gap / 3 long, so weight 1 gives an even Bezier.
  function fromSlopes(rows) {
    return rows.map((row, i) => {
      const [x, y, sIn, sOut = sIn, wIn = 1, wOut = wIn] = row;
      const a = anchor(x, y);
      const prev = rows[i - 1];
      const next = rows[i + 1];
      if (prev) {
        const dx = -wIn * (x - prev[0]) / 3;
        a.ix = dx;
        a.iy = dx * sIn;
      }
      if (next) {
        const dx = wOut * (next[0] - x) / 3;
        a.ox = dx;
        a.oy = dx * sOut;
      }
      return a;
    });
  }

  const PRESETS = [
    { id: 'linear', name: 'Linear', anchors: fromSlopes([[0, 0, 1], [1, 1, 1]]) },
    { id: 'fast-slow-fast', name: 'Fast-Slow-Fast', anchors: fromSlopes([[0, 0, 3], [0.5, 0.5, 0.18], [1, 1, 3]]) },
    { id: 'slow-fast-slow', name: 'Slow-Fast-Slow', anchors: fromSlopes([[0, 0, 0.15, 0.15, 1.4], [1, 1, 0.15, 0.15, 1.4]]) },
    { id: 'speed-up', name: 'Speed Up', anchors: fromSlopes([[0, 0, 0.15], [1, 1, 2.5]]) },
    { id: 'slow-down', name: 'Slow Down', anchors: fromSlopes([[0, 0, 2.5], [1, 1, 0.15]]) },
    { id: 'mid-reverse', name: 'Mid Reverse', anchors: fromSlopes([[0, 0, 2.5], [0.33, 0.55, 0], [0.55, 0.42, 0], [1, 1, 2.5]]) },
    // Pushes: slow stretches with short fast bursts at the inner anchors.
    { id: 'mid-push', name: 'Mid Push', anchors: fromSlopes([[0, 0, 0.2, 0.2, 1, 1.2], [0.5, 0.5, 3.5, 3.5, 0.45], [1, 1, 0.2, 0.2, 1.2]]) },
    { id: '2-push', name: '2-Push', anchors: fromSlopes([[0, 0, 0.2, 0.2, 1, 1.2], [1 / 3, 1 / 3, 3.5, 3.5, 0.4], [2 / 3, 2 / 3, 3.5, 3.5, 0.4], [1, 1, 0.2, 0.2, 1.2]]) },
    { id: '3-push', name: '3-Push', anchors: fromSlopes([[0, 0, 0.2, 0.2, 1, 1.2], [0.25, 0.25, 3.5, 3.5, 0.4], [0.5, 0.5, 3.5, 3.5, 0.4], [0.75, 0.75, 3.5, 3.5, 0.4], [1, 1, 0.2, 0.2, 1.2]]) },
    { id: 'boomerang-l', name: 'Boomerang L', anchors: fromSlopes([[0, 0, 4], [0.3, 1, 0], [1, 0, -2]]) },
    { id: 'boomerang', name: 'Boomerang', anchors: fromSlopes([[0, 0, 3], [0.5, 1, 0], [1, 0, -3]]) },
    { id: 'boomerang-r', name: 'Boomerang R', anchors: fromSlopes([[0, 0, 2], [0.7, 1, 0], [1, 0, -4]]) },
    // Bullet, Freeze Hit, Jump Cut, Flash: stałe prędkości połączone krótkimi przejściami.
    { id: 'bullet', name: 'Bullet', anchors: fromSlopes([[0, 0, 1.6], [0.27, 0.432, 1.6], [0.33, 0.483, 0.1], [0.67, 0.517, 0.1], [0.73, 0.568, 1.6], [1, 1, 1.6]]) },
    { id: 'freeze-hit', name: 'Freeze Hit', anchors: fromSlopes([[0, 0, 1.25], [0.38, 0.475, 1.25], [0.42, 0.5, 0], [0.58, 0.5, 0], [0.62, 0.525, 1.25], [1, 1, 1.25]]) },
    { id: 'jump-cut', name: 'Jump Cut', anchors: fromSlopes([[0, 0, 0.5056], [0.43, 0.2174, 0.5056], [0.46, 0.3, 5], [0.54, 0.7, 5], [0.57, 0.7826, 0.5056], [1, 1, 0.5056]]) },
    { id: 'flash-in', name: 'Flash In', anchors: fromSlopes([[0, 0, 4.5], [0.12, 0.54, 4.5], [0.22, 0.7792, 0.2831], [1, 1, 0.2831]]) },
    { id: 'flash-out', name: 'Flash Out', anchors: fromSlopes([[0, 0, 0.2831], [0.78, 0.2208, 0.2831], [0.88, 0.46, 4.5], [1, 1, 4.5]]) },
    { id: 'beat-pulse', name: 'Beat Pulse', anchors: beatPulse(4) },
    { id: 'soft-start', name: 'Soft Start', anchors: steps([[0.1, 0.25], [1.3, 0.75]], 0.9) },
    { id: 'soft-stop', name: 'Soft Stop', anchors: steps([[1.3, 0.75], [0.1, 0.25]], 0.9) },
    { id: 'hero', name: 'Hero', anchors: steps([[3, 0.25], [0.25, 0.5], [3, 0.25]], 0.9) },
    { id: 'slow-early', name: 'Slow Early', anchors: steps([[3, 0.12], [0.25, 0.35], [1.6, 0.53]], 0.7) },
    { id: 'slow-late', name: 'Slow Late', anchors: steps([[1.6, 0.53], [0.25, 0.35], [3, 0.12]], 0.7) },
    { id: 'montage', name: 'Montage', anchors: steps([[3, 0.16], [0.35, 0.22], [3, 0.24], [0.35, 0.22], [3, 0.16]], 0.8) },
    { id: 'freeze-start', name: 'Freeze Start', anchors: steps([[0, 0.2], [1, 0.8]], 0.4) },
    { id: 'freeze-end', name: 'Freeze End', anchors: steps([[1, 0.8], [0, 0.2]], 0.4) },
    { id: 'flash-in-out', name: 'Flash In-Out', anchors: steps([[5, 0.1], [0.5, 0.8], [5, 0.1]], 0.6) },
    { id: 'double-cut', name: 'Double Cut', anchors: steps([[0.6, 0.27], [5, 0.08], [0.6, 0.3], [5, 0.08], [0.6, 0.27]], 0.5) },
    { id: 'whip', name: 'Whip', anchors: steps([[0.6, 0.6], [6, 0.14], [0.6, 0.26]], 0.6) },
    { id: 'heartbeat', name: 'Heartbeat', anchors: steps(repeat(2, [[4, 0.06], [0.5, 0.06], [4, 0.06], [0.4, 0.32]]), 0.4) },
    { id: 'stutter', name: 'Stutter', anchors: steps(repeat(8, [[2.5, 0.08], [0, 0.045]]), 0.3) },
    { id: 'stop-go', name: 'Stop & Go', anchors: steps(repeat(4, [[2, 0.125], [0, 0.125]]), 0.5) },
    { id: 'rewind', name: 'Rewind', anchors: steps([[1, 0.5], [-3, 0.15], [1.2, 0.35]], 0.5) },
    { id: 'scratch', name: 'Scratch', anchors: steps([[1.4, 0.3], [-3, 0.06], [3, 0.06], [-3, 0.06], [3, 0.06], [1, 0.46]], 0.6) },
    { id: 'reverse', name: 'Reverse', anchors: fromSlopes([[0, 1, -1], [1, 0, -1]]) },
    { id: 'boomerang-2', name: 'Boomerang x2', anchors: steps(repeat(2, [[1, 0.25], [-1, 0.25]]), 0.5) },
  ];

  // group: zakładka w oknie. key: chwila, która trafia na marker.
  // lift: razem z chwilą przesuwa się klatka źródła, więc prędkości zostają podobne.
  // each: styl trafia na każdy marker, nie tylko na pierwszy.
  const TRAITS = {
    base: { 'linear': {}, 'fast-slow-fast': { key: 0.5, lift: true }, 'slow-fast-slow': { key: 0.5, lift: true }, 'speed-up': {}, 'slow-down': {}, 'soft-start': {}, 'soft-stop': {} },
    slow: { 'hero': { key: 0.5, lift: true }, 'bullet': { key: 0.5, lift: true }, 'slow-early': { key: 0.295 }, 'slow-late': { key: 0.705 }, 'montage': {}, 'freeze-hit': { key: 0.42, lift: true }, 'freeze-start': {}, 'freeze-end': { key: 0.8 } },
    push: { 'mid-push': { each: 'push' }, '2-push': { each: 'push' }, '3-push': { each: 'push' }, 'jump-cut': { key: 0.5, lift: true }, 'double-cut': {}, 'whip': { key: 0.67 }, 'flash-in': { key: 0.22 }, 'flash-out': { key: 0.78 }, 'flash-in-out': {} },
    beat: { 'beat-pulse': { each: 'beat' }, 'heartbeat': {}, 'stutter': {}, 'stop-go': {} },
    back: { 'reverse': {}, 'mid-reverse': { key: 0.33 }, 'rewind': { key: 0.5 }, 'scratch': { key: 0.3 }, 'boomerang-l': { key: 0.3 }, 'boomerang': { key: 0.5 }, 'boomerang-r': { key: 0.7 }, 'boomerang-2': {} },
  };
  for (const [group, list] of Object.entries(TRAITS)) {
    for (const [id, traits] of Object.entries(list)) Object.assign(PRESETS.find((p) => p.id === id), { group, ...traits });
  }
  const ORDER = Object.values(TRAITS).flatMap((list) => Object.keys(list));
  PRESETS.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));

  function repeat(n, list) {
    return Array.from({ length: n }, () => list).flat();
  }

  // Odcinki [prędkość, szerokość] połączone przejściami. soft (0..1) to część
  // krótszego odcinka zajęta przez przejście. Wynik wypełnia cały zakres źródła.
  function steps(segs, soft) {
    const total = segs.reduce((a, s) => a + s[1], 0);
    const rows = [[0, 0, segs[0][0]]];
    let x = 0;
    let y = 0;
    let used = 0; // połowa poprzedniego przejścia
    segs.forEach(([v, width], i) => {
      const w = width / total;
      const next = segs[i + 1];
      const t = next ? (soft * Math.min(w, next[1] / total)) / 2 : 0;
      y += v * (w - used - t);
      x += w;
      rows.push([next ? x - t : 1, y, v]);
      if (next) {
        // Zmiana kierunku: osobny punkt tam, gdzie prędkość spada do zera.
        if (v * next[0] < 0) {
          const turn = (v / (v - next[0])) * 2 * t;
          rows.push([x - t + turn, y + (v * turn) / 2, 0]);
        }
        y += (v + next[0]) * t;
        rows.push([x + t, y, next[0]]);
      }
      used = t;
    });
    const ys = rows.map((r) => r[1]);
    const lo = Math.min(...ys);
    const k = 1 / (Math.max(...ys) - lo);
    return fromSlopes(rows.map(([rx, ry, s]) => [rx, (ry - lo) * k, s * k]));
  }

  // Markery (0..1), których można użyć: nie przy samych brzegach i nie za gęsto.
  function usableMarkers(xs) {
    const out = [];
    for (const x of [...(xs || [])].sort((a, b) => a - b)) {
      if (x < 0.03 || x > 0.97 || (out.length && x - out[out.length - 1] < 0.03)) continue;
      if (out.length < 40) out.push(x);
    }
    return out;
  }

  const canAlign = (preset) => Boolean(preset && (preset.each || preset.key));

  // Przesuwa styl tak, żeby jego najważniejsza chwila wypadła na markerze.
  function alignTo(preset, markers) {
    const xs = usableMarkers(markers);
    if (!xs.length || !canAlign(preset)) return clone(preset.anchors);
    if (preset.each === 'beat') return fromSlopes([[0, 0, 0.2, 3], ...xs.map((x) => [x, x, 0.2, 3]), [1, 1, 0.2]]);
    if (preset.each === 'push') {
      return fromSlopes([[0, 0, 0.2, 0.2, 1, 1.2], ...xs.map((x) => [x, x, 3.5, 3.5, 0.4]), [1, 1, 0.2, 0.2, 1.2]]);
    }
    const { key } = preset;
    const target = xs[0];
    let list = clone(preset.anchors);
    if (!list.some((a) => Math.abs(a.x - key) < 1e-6)) list = insertAnchor(list, key, sample(list)).anchors;
    const mid = list.reduce((best, a) => (Math.abs(a.x - key) < Math.abs(best.x - key) ? a : best));
    const y0 = mid.y;
    const yt = preset.lift ? clamp(y0 + target - key, 0, 1) : y0;
    const lx = target / key;
    const rx = (1 - target) / (1 - key);
    const ly = y0 > 0 ? yt / y0 : 1;
    const ry = y0 < 1 ? (1 - yt) / (1 - y0) : 1;
    return normalize(list.map((a) => {
      const left = a.x < key - 1e-6;
      const right = a.x > key + 1e-6;
      return anchor(
        left ? a.x * lx : right ? 1 - (1 - a.x) * rx : target,
        left ? a.y * ly : right ? 1 - (1 - a.y) * ry : yt,
        a.ix * (right ? rx : lx), a.iy * (right ? ry : ly),
        a.ox * (left ? lx : rx), a.oy * (left ? ly : ry),
      );
    }));
  }

  // Zryw na każde uderzenie, potem zwolnienie. beats może być ułamkiem:
  // ostatnie uderzenie jest wtedy krótsze.
  function beatPulse(beats) {
    const count = clamp(Number.isFinite(beats) ? beats : 4, 1, 60);
    const rows = [];
    for (let k = 0; k / count < 1 - MIN_GAP / 2; k++) rows.push([k / count, k / count, 0.2, 3]);
    rows.push([1, 1, 0.2, 0.2]);
    return fromSlopes(rows);
  }

  // Przelicza prędkości krzywej: fast mnoży nadwyżkę ponad prędkość bazową
  // (i ruch wstecz), slow mnoży prędkość wolnych miejsc, smooth skraca uchwyty,
  // czyli zaostrza przejścia. Zakres klatek źródła zostaje ten sam.
  function reshape(anchors, { fast = 1, slow = 1, smooth = 1 } = {}) {
    if (fast === 1 && slow === 1 && smooth === 1) return clone(anchors);
    const speed = (v) => (v < 0 ? v * fast : v < 1 ? v * (slow + (1 - slow) * v) : 1 + (v - 1) * fast);
    const ys = sample(anchors);
    const n = ys.length - 1;
    const out = [0];
    for (let i = 0; i < n; i++) out.push(out[i] + speed((ys[i + 1] - ys[i]) * n) / n);
    const span = (a) => [Math.min(...a), Math.max(...a)];
    const [lo0, hi0] = span(ys);
    const [lo1, hi1] = span(out);
    const k = hi1 - lo1 > 1e-6 ? (hi0 - lo0) / (hi1 - lo1) : 1;
    const fitted = out.map((y) => lo0 + (y - lo1) * k);
    const len = 0.1 + 0.9 * clamp(smooth, 0, 1);
    const handle = (dx, dy) => (dx === 0 ? [0, dy * k * len] : [dx * len, dx * len * speed(dy / dx) * k]);
    return normalize(anchors.map((a) => {
      const [ix, iy] = handle(a.ix, a.iy);
      const [ox, oy] = handle(a.ox, a.oy);
      return anchor(a.x, valueAt(fitted, a.x), ix, iy, ox, oy);
    }));
  }

  function clone(anchors) {
    return anchors.map((a) => ({ x: a.x, y: a.y, ix: a.ix, iy: a.iy, ox: a.ox, oy: a.oy }));
  }

  function linear() {
    return clone(PRESETS[0].anchors);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // Keeps a handle on its own side of the anchor (at worst vertical) and scales
  // it down, keeping its slope, so it does not reach past the next anchor.
  function fitHandle(dx, dy, sign, maxDx) {
    if (dx === 0 && dy === 0) return [0, 0];
    let x = sign > 0 ? Math.max(1e-4, dx) : Math.min(-1e-4, dx);
    let y = dy;
    const limit = Math.max(1e-4, maxDx);
    if (Math.abs(x) > limit) {
      const f = limit / Math.abs(x);
      x *= f;
      y *= f;
    }
    return [x, y];
  }

  // Puts anchors back into a valid shape: ends at x = 0 and 1, x strictly
  // increasing, y in 0..1, handles pointing forward/backward and never
  // reaching past the neighbouring anchor (keeps x(t) monotonic per segment).
  function normalize(anchors) {
    const out = clone(anchors).sort((a, b) => a.x - b.x);
    const n = out.length;
    out[0].x = 0;
    out[n - 1].x = 1;
    for (let i = 1; i < n - 1; i++) {
      out[i].x = clamp(out[i].x, out[i - 1].x + MIN_GAP, 1 - MIN_GAP * (n - 1 - i));
    }
    for (let i = 0; i < n; i++) {
      const a = out[i];
      a.y = clamp(a.y, 0, 1);
      if (i === 0) {
        a.ix = 0;
        a.iy = 0;
      } else {
        [a.ix, a.iy] = fitHandle(a.ix, a.iy, -1, a.x - out[i - 1].x);
      }
      if (i === n - 1) {
        a.ox = 0;
        a.oy = 0;
      } else {
        [a.ox, a.oy] = fitHandle(a.ox, a.oy, 1, out[i + 1].x - a.x);
      }
    }
    return out;
  }

  function bezier(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  }

  // Returns the curve as y values at n evenly spaced x positions, y clamped to 0..1.
  // Works on a dense polyline with x forced non-decreasing, so any handle
  // layout still gives a function of x and the editor draws what gets applied.
  function sample(anchors, n = SAMPLES) {
    const pts = [];
    const STEPS = 128;
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i];
      const b = anchors[i + 1];
      for (let s = i === 0 ? 0 : 1; s <= STEPS; s++) {
        const t = s / STEPS;
        pts.push([
          bezier(a.x, a.x + a.ox, b.x + b.ix, b.x, t),
          bezier(a.y, a.y + a.oy, b.y + b.iy, b.y, t),
        ]);
      }
    }
    let maxX = 0;
    for (const p of pts) {
      p[0] = clamp(Math.max(maxX, p[0]), 0, 1);
      maxX = p[0];
    }
    const ys = new Array(n);
    let j = 0;
    for (let k = 0; k < n; k++) {
      const x = k / (n - 1);
      while (j < pts.length - 2 && pts[j + 1][0] < x) j++;
      const [x0, y0] = pts[j];
      const [x1, y1] = pts[Math.min(j + 1, pts.length - 1)];
      const y = x1 > x0 ? y0 + (y1 - y0) * clamp((x - x0) / (x1 - x0), 0, 1) : y1;
      ys[k] = clamp(y, 0, 1);
    }
    return ys;
  }

  // Interpolated y at x from samples.
  function valueAt(ys, x) {
    const p = clamp(x, 0, 1) * (ys.length - 1);
    const i = Math.floor(p);
    if (i >= ys.length - 1) return ys[ys.length - 1];
    return ys[i] + (ys[i + 1] - ys[i]) * (p - i);
  }

  // Slope dy/dx at x from samples (relative speed; negative means reverse).
  function slopeAt(ys, x) {
    const n = ys.length - 1;
    const i = clamp(Math.round(clamp(x, 0, 1) * n), 0, n);
    const a = Math.max(0, i - 2);
    const b = Math.min(n, i + 2);
    return (ys[b] - ys[a]) / ((b - a) / n);
  }

  // Lowest and highest slope over the curve, ignoring the very ends.
  function slopeRange(ys) {
    let lo = Infinity;
    let hi = -Infinity;
    const n = ys.length - 1;
    for (let i = 2; i <= n - 2; i += 2) {
      const s = slopeAt(ys, i / n);
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    return [lo, hi];
  }

  // Prędkość klipu (%), przy której najwolniejsza część gra na 100%.
  // null, gdy styl staje albo się cofa: tam żadna prędkość tego nie da.
  function fullSpeed(ys) {
    const [lo] = slopeRange(ys);
    return lo >= 0.02 ? Math.round(100 / lo) : null;
  }

  // Plays the source the other way round: y -> 1 - y.
  function reverse(anchors) {
    return anchors.map((a) => ({ x: a.x, y: 1 - a.y, ix: a.ix, iy: -a.iy, ox: a.ox, oy: -a.oy }));
  }

  // Adds an anchor on the curve at x, with handles along the local slope.
  function insertAnchor(anchors, x, ys) {
    const i = anchors.findIndex((a) => a.x > x);
    if (i <= 0) return { anchors, index: -1 };
    const prev = anchors[i - 1];
    const next = anchors[i];
    if (x - prev.x < MIN_GAP || next.x - x < MIN_GAP) return { anchors, index: -1 };
    const y = valueAt(ys, x);
    const s = slopeAt(ys, x);
    const inDx = -(x - prev.x) / 3;
    const outDx = (next.x - x) / 3;
    const added = anchor(x, y, inDx, inDx * s, outDx, outDx * s);
    const list = clone(anchors);
    list.splice(i, 0, added);
    // Shorten the neighbours' facing handles so they do not cross the new anchor.
    return { anchors: normalize(list), index: i };
  }

  function removeAnchor(anchors, index) {
    if (index <= 0 || index >= anchors.length - 1) return anchors;
    const list = clone(anchors);
    list.splice(index, 1);
    return normalize(list);
  }

  function same(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    const eq = (p, q) => Math.abs(p - q) < 1e-6;
    return a.every((p, i) => ['x', 'y', 'ix', 'iy', 'ox', 'oy'].every((k) => eq(p[k], b[i][k])));
  }

  // Checks untrusted data (saved presets, comp data) before use.
  function isValid(anchors) {
    return Array.isArray(anchors) && anchors.length >= 2 && anchors.length <= 64 &&
      anchors.every((a) => a && ['x', 'y', 'ix', 'iy', 'ox', 'oy'].every((k) => Number.isFinite(a[k])));
  }

  return {
    SAMPLES,
    PRESETS,
    anchor,
    fromSlopes,
    clone,
    linear,
    normalize,
    sample,
    valueAt,
    slopeAt,
    slopeRange,
    fullSpeed,
    reverse,
    reshape,
    beatPulse,
    alignTo,
    canAlign,
    usableMarkers,
    insertAnchor,
    removeAnchor,
    same,
    isValid,
  };
});
