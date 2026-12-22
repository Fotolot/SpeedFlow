(function () {
  'use strict';
  const C = window.SpeedFlowCurve;
  const { GraphEditor, drawThumb } = window.SpeedFlowGraph;
  const api = window.speedflow;
  const $ = (id) => document.getElementById(id);

  const KNOBS = { fast: 1, slow: 1, smooth: 1 };
  const NOTES = {
    off: 'Najszybszy podgląd. Zwolnienia mogą skakać.',
    blend: 'Nakłada sąsiednie klatki na siebie.',
    flow: 'Dorysowuje brakujące klatki. Podgląd działa wolniej.',
  };

  let prefs = { mode: 'flow', pinned: true, bpm: 120, presets: [] };
  let media = null; // klip pod głowicą
  let applied = false; // klip ma już rampę: zmiany idą na żywo
  let undo = [];
  // anchors to kształt przed suwakami; na wykresie i w klipie jest wynik reshape().
  let cur = { preset: 'linear', name: 'Linear', anchors: C.linear(), ...KNOBS, blur: 0, mode: 'flow' };

  const copy = (v) => JSON.parse(JSON.stringify(v));
  const shape = () => C.reshape(cur.anchors, cur);
  const byId = (id) => C.PRESETS.find((p) => p.id === id);

  const graph = new GraphEditor($('graph'), {
    onChange: (anchors) => edited(anchors),
    onCommit: (anchors) => edited(anchors),
    onHover: () => {},
  });
  // Stan sprzed przeciągnięcia, dwukliku albo usunięcia punktu trafia do historii raz.
  let before = null;
  for (const type of ['pointerdown', 'contextmenu']) $('graph').addEventListener(type, () => { before = copy(cur); }, true);

  function edited(anchors) {
    if (before) {
      undo.push(before);
      before = null;
    }
    cur = { ...cur, preset: null, name: 'Własna krzywa', anchors: C.clone(anchors), ...KNOBS };
    render({ graph: false });
    live();
  }

  function change(patch, { history = true } = {}) {
    if (history) undo.push(copy(cur));
    if (undo.length > 100) undo.shift();
    cur = { ...cur, ...patch };
    render();
    live();
  }

  function message(text, error = false) {
    $('message').textContent = text;
    $('message').classList.toggle('error', error);
  }

  async function call(promise) {
    const res = await promise;
    if (!res.ok) throw new Error(res.error);
    return res.result;
  }

  async function push() {
    if (!media) return false;
    const target = media.id;
    const { preset, name, anchors, fast, slow, smooth, blur, mode } = cur;
    try {
      await call(api.applyRamp({
        mediaId: target,
        samples: C.sample(shape()),
        mode,
        blur: blur / 100,
        state: { v: 1, preset, name, anchors, fast, slow, smooth, blur, mode },
      }));
      return true;
    } catch (e) {
      message(e.message, true);
      return false;
    }
  }
  function live() {
    if (applied) push();
  }

  // Beat Pulse liczy uderzenia z długości klipu i tempa muzyki.
  function beats() {
    if (!media || !media.fps) return 4;
    return ((media.end - media.start) / media.fps) * (prefs.bpm / 60);
  }
  const presetAnchors = (p) => (p.id === 'beat-pulse' ? C.beatPulse(beats()) : C.clone(p.anchors));

  const num = (v) => `×${v.toFixed(1).replace('.', ',')}`;
  function render({ graph: redraw = true } = {}) {
    const anchors = shape();
    if (redraw) graph.setCurve(anchors);
    const base = media && media.speed ? media.speed : 100;
    graph.setBaseSpeed(media ? media.speed : null);
    const [lo, hi] = C.slopeRange(C.sample(anchors));
    $('speed').textContent = `prędkość od ${Math.round(lo * base)}% do ${Math.round(hi * base)}%`;
    $('name').textContent = cur.name;
    for (const k of ['fast', 'slow', 'smooth', 'blur']) if ($(k).value !== String(cur[k])) $(k).value = cur[k];
    $('fastOut').textContent = num(cur.fast);
    $('slowOut').textContent = num(cur.slow);
    $('smoothOut').textContent = `${Math.round(cur.smooth * 100)}%`;
    $('blurOut').textContent = `${cur.blur}%`;
    $('bpmRow').hidden = cur.preset !== 'beat-pulse';
    for (const b of $('modes').children) b.setAttribute('aria-pressed', String(b.dataset.mode === cur.mode));
    $('modeNote').textContent = NOTES[cur.mode];
    $('undo').disabled = !undo.length;
    $('remove').disabled = !applied;
    $('apply').disabled = !media || applied;
    $('apply').textContent = applied ? 'Nałożono. Zmiany trafiają do klipu na żywo' : 'Nałóż na klip';
    for (const b of document.querySelectorAll('.card > button:first-child')) b.setAttribute('aria-pressed', String(b.dataset.id === cur.preset));
  }

  function renderPresets() {
    const all = [...C.PRESETS, ...prefs.presets.map((p, i) => ({ ...p, id: `user-${i}`, user: i }))].filter((p) => C.isValid(p.anchors));
    $('presets').replaceChildren(...all.map((p) => {
      const card = document.createElement('div');
      card.className = 'card';
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.id = p.id;
      const canvas = document.createElement('canvas');
      const label = document.createElement('span');
      label.textContent = p.name;
      button.append(canvas, label);
      button.addEventListener('click', () => change({ preset: p.id, name: p.name, anchors: presetAnchors(p), ...KNOBS }));
      card.append(button);
      if (p.user !== undefined) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'del';
        del.textContent = '×';
        del.setAttribute('aria-label', `Usuń preset ${p.name}`);
        del.addEventListener('click', () => {
          prefs.presets.splice(p.user, 1);
          if (/^user-/.test(cur.preset || '')) cur.preset = null;
          savePrefs();
          renderPresets();
        });
        card.append(del);
      }
      return card;
    }));
    document.querySelectorAll('.card canvas').forEach((c, i) => drawThumb(c, all[i].anchors));
    render();
  }

  const savePrefs = () => call(api.setPrefs(prefs)).catch((e) => message(e.message, true));

  // Klip zmienił długość lub prędkość: rozmycie i Beat Pulse zależą od obu.
  function refit() {
    if (cur.preset === 'beat-pulse') cur.anchors = C.beatPulse(beats());
    live();
  }
  const resized = (a, b) => a.end - a.start !== b.end - b.start || a.speed !== b.speed;

  function showClip() {
    const seconds = ((media.end - media.start) / media.fps).toFixed(1).replace('.', ',');
    $('clip').textContent = `Klip: ${media.name}, ${seconds} s${media.speed ? `, ${media.speed}%` : ''}`;
    $('speedForm').hidden = !media.canSetSpeed;
    for (const b of $('speeds').children) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === media.speed));
  }

  let settingSpeed = false;
  async function setSpeed(percent) {
    if (!media || settingSpeed) return;
    settingSpeed = true;
    const target = media.id;
    for (const b of $('speedForm').querySelectorAll('button')) b.disabled = true;
    message('Zmieniam prędkość klipu…');
    try {
      const res = await call(api.setSpeed({ mediaId: target, percent, ripple: prefs.ripple }));
      if (media && media.id === target) {
        const old = media;
        media = { ...media, ...res.media };
        showClip();
        if (resized(old, media)) refit();
        render();
      }
      message(res.cut
        ? 'Przed następnym klipem zabrakło miejsca, więc koniec ujęcia został ucięty. Cofnij w Resolve albo włącz „Dosuń resztę osi czasu”.'
        : `Klip ma teraz ${percent}%.`, res.cut);
    } catch (e) {
      message(e.message, true);
    }
    for (const b of $('speedForm').querySelectorAll('button')) b.disabled = false;
    settingSpeed = false;
  }

  function onContext(ctx) {
    if (ctx.status !== 'ok' || !ctx.media) {
      media = null;
      applied = false;
      $('speedForm').hidden = true;
      $('clip').textContent = ctx.status === 'error' ? ctx.message
        : ctx.status === 'noTimeline' ? 'Otwórz oś czasu w Resolve' : 'Ustaw głowicę na klipie';
      render({ graph: false });
      return;
    }
    const next = { ...ctx.media, fps: ctx.timeline.fps };
    const changed = !media || media.id !== next.id;
    const stretched = !changed && resized(media, next);
    media = next;
    showClip();
    if (stretched) refit();
    if (changed) {
      undo = [];
      const r = next.ramp;
      applied = Boolean(r && C.isValid(r.anchors));
      if (applied) {
        const n = (v, d) => (Number.isFinite(v) ? v : d);
        cur = {
          preset: typeof r.preset === 'string' && byId(r.preset) ? r.preset : null,
          name: typeof r.name === 'string' ? r.name : 'Własna krzywa',
          anchors: C.normalize(r.anchors),
          fast: n(r.fast, 1), slow: n(r.slow, 1), smooth: n(r.smooth, 1), blur: n(r.blur, 0),
          mode: NOTES[r.mode] ? r.mode : 'flow',
        };
      } else if (cur.preset === 'beat-pulse') {
        cur.anchors = C.beatPulse(beats());
      }
      message(!applied && next.speed && next.speed <= 100
        ? 'Klip ma normalną prędkość, więc wolne miejsca będą wolniejsze niż 100%. Dla szybkiej rampy najpierw przyspiesz klip, np. do 600%.' : '');
    }
    render({ graph: changed || stretched });
  }

  // Suwaki: jeden krok cofania na jedno przeciągnięcie.
  for (const k of ['fast', 'slow', 'smooth', 'blur']) {
    let started = false;
    $(k).addEventListener('input', () => {
      change({ [k]: Number($(k).value) }, { history: !started });
      started = true;
    });
    $(k).addEventListener('change', () => { started = false; });
  }
  $('bpm').addEventListener('change', () => {
    const v = Number($('bpm').value);
    prefs.bpm = Math.min(300, Math.max(30, Number.isFinite(v) && v ? v : 120));
    $('bpm').value = prefs.bpm;
    savePrefs();
    if (cur.preset === 'beat-pulse') change({ anchors: C.beatPulse(beats()) });
  });
  for (const b of $('modes').children) {
    b.addEventListener('click', () => {
      prefs.mode = b.dataset.mode;
      savePrefs();
      change({ mode: b.dataset.mode });
    });
  }
  $('reverse').addEventListener('click', () => {
    change({ anchors: C.reverse(cur.anchors), name: / \(wstecz\)$/.test(cur.name) ? cur.name.replace(/ \(wstecz\)$/, '') : `${cur.name} (wstecz)`, preset: null });
  });
  function doUndo() {
    if (!undo.length) return;
    cur = undo.pop();
    render();
    live();
  }
  $('undo').addEventListener('click', doUndo);
  document.addEventListener('keydown', (e) => {
    const typing = /^(number|text)$/.test(e.target.type || '');
    if (typing) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      doUndo();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      before = copy(cur);
      graph.removeSelected();
      before = null;
    }
  });

  $('save').addEventListener('click', () => {
    $('saveForm').hidden = false;
    $('presetName').value = '';
    $('presetName').focus();
  });
  $('cancelSave').addEventListener('click', () => { $('saveForm').hidden = true; });
  $('saveForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('presetName').value.trim();
    if (!name) return;
    prefs.presets.push({ name, anchors: shape() });
    savePrefs();
    $('saveForm').hidden = true;
    renderPresets();
    message(`Zapisano preset ${name}.`);
  });

  $('apply').addEventListener('click', async () => {
    const id = media && media.id;
    $('apply').disabled = true;
    message('Nakładam…');
    const ok = await push();
    if (ok && media && media.id === id) {
      applied = true;
      message('');
    }
    render({ graph: false });
  });
  $('remove').addEventListener('click', async () => {
    const id = media.id;
    try {
      await call(api.clearRamp({ mediaId: id }));
      if (media && media.id === id) applied = false;
      message('Rampa usunięta z klipu.');
    } catch (e) {
      message(e.message, true);
    }
    render({ graph: false });
  });
  for (const b of $('speeds').children) b.addEventListener('click', () => setSpeed(Number(b.dataset.speed)));
  $('speedForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Number($('customSpeed').value);
    if (v) setSpeed(v);
  });
  $('ripple').addEventListener('change', () => {
    prefs.ripple = $('ripple').checked;
    savePrefs();
  });
  $('pinned').addEventListener('change', () => {
    prefs.pinned = $('pinned').checked;
    savePrefs();
    api.setPinned(prefs.pinned);
  });

  // Aktualizacje: ciche sprawdzenie na starcie, przycisk zmienia rolę po znalezieniu wersji.
  let updateStep = 'check';
  async function checkUpdate(quiet) {
    try {
      const info = await call(api.checkUpdate());
      if (info.available) {
        updateStep = 'install';
        $('update').textContent = `Zaktualizuj do ${info.version}`;
      } else if (!quiet) message(info.note || `Masz najnowszą wersję (${info.current}).`);
    } catch (e) {
      if (!quiet) message(`Nie udało się sprawdzić aktualizacji: ${e.message}`, true);
    }
  }
  $('update').addEventListener('click', async () => {
    if (updateStep === 'quit') {
      api.quit();
      return;
    }
    $('update').disabled = true;
    if (updateStep === 'check') await checkUpdate(false);
    else {
      message('Pobieram aktualizację…');
      try {
        const { version } = await call(api.installUpdate());
        updateStep = 'quit';
        $('update').textContent = 'Zamknij SpeedFlow';
        message(`Zainstalowano wersję ${version}. Zamknij to okno i otwórz SpeedFlow ponownie w Resolve.`);
      } catch (e) {
        message(`Aktualizacja się nie udała: ${e.message}`, true);
      }
    }
    $('update').disabled = false;
  });

  (async () => {
    try {
      prefs = await call(api.getPrefs());
    } catch (e) {
      message(e.message, true);
    }
    cur.mode = prefs.mode;
    $('pinned').checked = prefs.pinned;
    $('ripple').checked = prefs.ripple;
    $('bpm').value = prefs.bpm;
    const start = byId('fast-slow-fast');
    cur = { ...cur, preset: start.id, name: start.name, anchors: C.clone(start.anchors) };
    renderPresets();
    api.onContext(onContext);
    const first = await api.getContext();
    if (first.ok) onContext(first.result);
    checkUpdate(true);
  })();
})();
