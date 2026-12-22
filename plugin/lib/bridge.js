// Rozmowa z DaVinci Resolve przez Workflow Integration API.
//
// API nie pozwala ustawić krzywej prędkości, więc wszystko dzieje się w kompozycji
// Fusion klipu. Jej czas biegnie w klatkach źródła, a prędkość ze strony Edit działa
// po Fusion. Rampa rozkłada więc prędkość inaczej, a długość klipu się nie zmienia.

const lua = require('./lua');
const { tcToFrame, frameToTc } = require('./timecode');

const ITEMS_TTL_MS = 1500;
const GAP_RESCAN_MS = 600;
const STATE_TTL_MS = 2000;
const MARKERS_TTL_MS = 1000;
const LUA_TIMEOUT_MS = 8000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The JS API throws where Python returns None (GetMediaPoolItem on an adjustment
// clip, GetData on a key that was never set).
const safe = async (fn) => {
  try {
    return await fn();
  } catch {
    return null;
  }
};

const parseJson = (s) => {
  if (typeof s !== 'string' || !s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

class Bridge {
  constructor(WI, pluginId) {
    this.WI = WI;
    this.pluginId = pluginId;
    this.resolve = null;
    this.queue = Promise.resolve();
    this.seq = 0;
    this.tl = null; // { id, obj, name, fps, df, items, itemsAt }
    this.states = new Map(); // item id -> { at, ramp, hasComp }
    this.meta = new Map(); // item id -> { name, isMedia, enabled }
  }

  // Runs Resolve calls one at a time so polling never interleaves with an apply.
  exec(fn) {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    return run;
  }

  async connect() {
    if (this.resolve) return this.resolve;
    if (!(await this.WI.Initialize(this.pluginId))) throw new Error('Brak połączenia z DaVinci Resolve');
    this.resolve = await this.WI.GetResolve();
    if (!this.resolve) throw new Error('Brak połączenia z DaVinci Resolve');
    return this.resolve;
  }

  cleanup() {
    this.resolve = null;
    return this.WI.CleanUp();
  }

  // Runs Lua inside a comp and returns its result. Comp.Execute returns before
  // the script finishes, so the script writes "<token>|ok|<json>" to comp data.
  async lua(comp, body) {
    const token = `t${++this.seq}x${Date.now()}`;
    // Resolve skips a comp it still considers untouched (as AddFusionComp makes
    // it), and edits made from inside the comp do not change that. Adding a tool
    // through the API does; the Lua side deletes this loose router again.
    await safe(() => comp.AddTool('PipeRouter', -32768, -32768));
    try {
      await comp.Execute(lua.wrap(token, body));
    } catch (e) {
      // Execute returns nothing and the bridge fails to parse that; the script still runs.
      if (!/Unknown object type/.test(String(e))) throw e;
    }
    const t0 = Date.now();
    for (let i = 0; ; i++) {
      const io = await safe(() => comp.GetData('SpeedFlow.io'));
      if (typeof io === 'string' && io.startsWith(`${token}|`)) {
        const rest = io.slice(token.length + 1);
        if (rest.startsWith('ok|')) return parseJson(rest.slice(3));
        throw new Error(`Fusion: ${rest.slice(4)}`);
      }
      if (Date.now() - t0 > LUA_TIMEOUT_MS) throw new Error('Fusion nie odpowiedziało na czas');
      await sleep(i < 20 ? 2 : 15);
    }
  }

  async timeline() {
    const r = await this.connect();
    const project = await (await r.GetProjectManager()).GetCurrentProject();
    if (!project) return null;
    const tl = await project.GetCurrentTimeline();
    if (!tl) return null;
    const id = await tl.GetUniqueId();
    if (!this.tl || this.tl.id !== id) {
      const fps = parseFloat(await tl.GetSetting('timelineFrameRate')) || 24;
      const df = String(await tl.GetSetting('timelineDropFrameTimecode')) === '1';
      this.tl = { id, obj: tl, name: await tl.GetName(), fps, df, items: null, itemsAt: 0 };
      this.states.clear();
      this.meta.clear();
    }
    this.tl.obj = tl;
    return this.tl;
  }

  // Video items of the current timeline. Each API call costs ~0.1 ms, so only
  // id and position are read on every scan; name and type are kept per id.
  // maxAge 0 forces a fresh scan.
  async items(maxAge = ITEMS_TTL_MS) {
    const t = this.tl;
    if (t.items && Date.now() - t.itemsAt < maxAge) return t.items;
    const tl = t.obj;
    const count = await tl.GetTrackCount('video');
    const list = [];
    for (let track = 1; track <= count; track++) {
      if (!(await tl.GetIsTrackEnabled('video', track))) continue;
      for (const obj of (await tl.GetItemListInTrack('video', track)) || []) {
        const id = await obj.GetUniqueId();
        let meta = this.meta.get(id);
        if (!meta) {
          const mpi = await safe(() => obj.GetMediaPoolItem());
          const type = mpi ? String(await safe(() => mpi.GetClipProperty('Type'))) : '';
          meta = { name: await obj.GetName(), isMedia: Boolean(mpi) && !/^audio$/i.test(type), enabled: await obj.GetClipEnabled() };
          this.meta.set(id, meta);
        }
        if (!meta.enabled) continue;
        list.push({ obj, track, id, ...meta, start: await obj.GetStart(), end: await obj.GetEnd() });
      }
    }
    t.items = list;
    t.itemsAt = Date.now();
    return list;
  }

  async readState(item, force = false) {
    const cached = this.states.get(item.id);
    if (!force && cached && Date.now() - cached.at < STATE_TTL_MS) return cached;
    const state = { at: Date.now(), ramp: null, hasComp: false };
    if ((await item.obj.GetFusionCompCount()) > 0) {
      const comp = await item.obj.GetFusionCompByIndex(1);
      if (comp) {
        state.hasComp = true;
        state.ramp = parseJson(await safe(() => comp.GetData('SpeedFlow.state')));
      }
    }
    this.states.set(item.id, state);
    return state;
  }

  // Base speed from the edit page, in percent of real time. The source times are
  // those of the first and last frame shown, so they span duration - 1 frames.
  async speedOf(item) {
    const known = await this.nativeSpeed(item);
    if (known) return Math.round(known * 100) / 100;
    try {
      const startT = await item.obj.GetSourceStartTime();
      const endT = await item.obj.GetSourceEndTime();
      const dur = item.end - item.start;
      if (dur > 1 && endT > startT) {
        const raw = ((endT - startT) * this.tl.fps * 100) / (dur - 1);
        // The source times land a fraction of a frame off; 601.3% is really 600%.
        const round5 = Math.round(raw / 5) * 5;
        return Math.abs(raw - round5) <= Math.max(1, raw * 0.004) ? round5 : Math.round(raw);
      }
    } catch {
      // Older Resolve versions lack the time getters.
    }
    return null;
  }

  // Prędkość według Resolve 21.1+, w procentach. null, gdy API jej nie podaje.
  async nativeSpeed(item) {
    if (typeof item.obj.GetSpeed !== 'function') return null;
    const res = await safe(() => item.obj.GetSpeed());
    return res && Number.isFinite(res.Percentage) ? res.Percentage : null;
  }

  // Markery osi czasu jako klatki liczone tak jak GetStart() klipów.
  async markers() {
    const t = this.tl;
    if (t.markers && Date.now() - t.markersAt < MARKERS_TTL_MS) return t.markers;
    const start = Number(await safe(() => t.obj.GetStartFrame())) || 0;
    const list = (await safe(() => t.obj.GetMarkers())) || {};
    t.markers = Object.keys(list).map(Number).filter(Number.isFinite).map((f) => f + start).sort((a, b) => a - b);
    t.markersAt = Date.now();
    return t.markers;
  }

  // Zakres In/Out w tych samych klatkach albo null.
  async inOut() {
    const t = this.tl;
    const marks = await safe(() => t.obj.GetMarkInOut());
    const v = marks && marks.video;
    if (!v || !Number.isFinite(v.in) || !Number.isFinite(v.out)) return null;
    const start = Number(await safe(() => t.obj.GetStartFrame())) || 0;
    const shift = start > 0 && v.in >= start ? 0 : start;
    return [v.in + shift, v.out + shift];
  }

  // Klipy do nałożenia rampy naraz. scope: track | after | marks.
  async listClips({ mediaId, scope }) {
    const media = await this.find(mediaId);
    if (!media) throw new Error('Tego klipu nie ma już na osi czasu');
    let list = (await this.items(0)).filter((i) => i.isMedia);
    if (scope === 'marks') {
      const marks = await this.inOut();
      if (!marks) throw new Error('Ustaw na osi czasu punkty In i Out (klawisze I oraz O)');
      list = list.filter((i) => i.track === media.track && i.start <= marks[1] && i.end > marks[0]);
    } else {
      list = list.filter((i) => i.track === media.track && (scope !== 'after' || i.start >= media.start));
    }
    list.sort((a, b) => a.start - b.start);
    const out = [];
    for (const item of list) out.push({ ...(await this.describe(item)), hasRamp: Boolean((await this.readState(item, true)).ramp) });
    return out;
  }

  async describe(item) {
    const native = await this.nativeSpeed(item);
    return {
      id: item.id,
      name: item.name,
      track: item.track,
      start: item.start,
      end: item.end,
      markers: (await this.markers()).filter((f) => f >= item.start && f < item.end),
      speed: await this.speedOf(item),
      canSetSpeed: native !== null && typeof item.obj.SetSpeed === 'function',
    };
  }

  async sourceLength(item) {
    const a = await safe(() => item.obj.GetSourceStartTime());
    const b = await safe(() => item.obj.GetSourceEndTime());
    return Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
  }

  // Zmienia stałą prędkość klipu. cut: ujęcie straciło koniec, bo zabrakło
  // miejsca przed następnym klipem.
  async setSpeed({ mediaId, percent, ripple }) {
    if (!Number.isFinite(percent) || percent < 5 || percent > 5000) throw new Error('Podaj prędkość od 5 do 5000%');
    const media = await this.find(mediaId);
    if (!media || !media.isMedia) throw new Error('Tego klipu nie ma już na osi czasu');
    if (typeof media.obj.SetSpeed !== 'function') throw new Error('Zmiana prędkości wymaga Resolve Studio 21.1 lub nowszego');
    const before = await this.sourceLength(media);
    const t = this.tl;
    const frame = tcToFrame(await t.obj.GetCurrentTimecode(), t.fps, t.df);
    const under = frame !== null && frame >= media.start && frame < media.end;
    const ok = await media.obj.SetSpeed({ Percentage: percent, RippleTimeline: Boolean(ripple) });
    if (ok === false) throw new Error('Resolve nie zmienił prędkości tego klipu');
    await this.items(0);
    const now = await this.find(mediaId);
    if (!now) throw new Error('Resolve zmienił klip, ustaw na nim głowicę jeszcze raz');
    const speed = await this.nativeSpeed(now);
    if (speed !== null && Math.abs(speed - percent) > Math.max(0.5, percent * 0.01)) {
      throw new Error(`Resolve ustawił ${Math.round(speed)}% zamiast ${percent}%`);
    }
    // Krótszy klip mógł uciec spod głowicy.
    if (under && (frame < now.start || frame >= now.end)) {
      await safe(() => t.obj.SetCurrentTimecode(frameToTc(now.start, t.fps, t.df)));
    }
    const after = await this.sourceLength(now);
    const cut = before !== null && after !== null && before - after > 3 / t.fps * Math.max(1, percent / 100);
    return { media: await this.describe(now), cut };
  }

  // Snapshot of what is under the playhead, safe to send to the window.
  async context() {
    const t = await this.timeline();
    if (!t) {
      return { status: 'noTimeline' };
    }
    const frame = tcToFrame(await t.obj.GetCurrentTimecode(), t.fps, t.df);
    let items = await this.items();
    const at = (list) => list.filter((i) => i.start <= frame && frame < i.end).sort((a, b) => b.track - a.track);
    let here = at(items);
    // The cache may be stale after an edit; look again before saying "nothing
    // here", but not on every poll while the playhead sits in a gap.
    if (!here.length) {
      items = await this.items(GAP_RESCAN_MS);
      here = at(items);
    }
    const media = here.find((i) => i.isMedia) || null;

    const ctx = { status: 'ok', timeline: { name: t.name, fps: t.fps }, frame, media: null };
    if (media) {
      const state = await this.readState(media);
      ctx.media = { ...(await this.describe(media)), ramp: state.ramp };
    }
    return ctx;
  }

  // Edits name their target by id: the playhead may have moved on by the time
  // a queued edit runs, and it must still land on the clip it was made for.
  async find(id) {
    if (!this.tl) await this.timeline();
    if (!this.tl) return null;
    const hit = (await this.items()).find((i) => i.id === id);
    return hit || (await this.items(0)).find((i) => i.id === id) || null;
  }

  async ensureComp(item) {
    if ((await item.obj.GetFusionCompCount()) === 0) {
      if (!(await item.obj.AddFusionComp())) throw new Error(`Nie udało się dodać kompozycji Fusion do klipu ${item.name}`);
    }
    const comp = await item.obj.GetFusionCompByIndex(1);
    if (!comp) throw new Error(`Nie udało się otworzyć kompozycji Fusion klipu ${item.name}`);
    return comp;
  }

  async applyRamp({ mediaId, state, samples, mode, blur }) {
    const media = await this.find(mediaId);
    if (!media || !media.isMedia) throw new Error('Tego klipu nie ma już na osi czasu');
    const comp = await this.ensureComp(media);
    const res = await this.lua(comp, lua.rampApply({ samples, mode, blur, duration: media.end - media.start, state: JSON.stringify(state) }));
    // Resolve resamples the comp output to the edit-page speed; nearest keeps
    // the comp's frames exact instead of blending them a second time.
    await media.obj.SetProperty('RetimeProcess', 1);
    const cached = await this.readState(media);
    cached.ramp = state;
    cached.hasComp = true;
    return res;
  }

  async clearRamp({ mediaId }) {
    const media = await this.find(mediaId);
    if (!media || !media.isMedia) throw new Error('Tego klipu nie ma już na osi czasu');
    if ((await media.obj.GetFusionCompCount()) === 0) return { empty: true };
    const comp = await media.obj.GetFusionCompByIndex(1);
    const res = await this.lua(comp, lua.rampClear());
    const cached = await this.readState(media);
    cached.ramp = null;
    return res;
  }

  // Układa węzły w rzędzie. Fusion pozwala na to tylko przy otwartej kompozycji.
  async tidyNodes({ mediaId }) {
    const media = await this.find(mediaId);
    if (!media || !media.isMedia) throw new Error('Tego klipu nie ma już na osi czasu');
    const comp = (await media.obj.GetFusionCompCount()) ? await media.obj.GetFusionCompByIndex(1) : null;
    if (!comp) throw new Error('Na tym klipie nie ma rampy SpeedFlow');
    const res = await this.lua(comp, lua.rampTidy());
    if (!res || !res.done) throw new Error('Otwórz ten klip na stronie Fusion i kliknij „Ułóż węzły” jeszcze raz');
    return res;
  }

}

module.exports = { Bridge };
