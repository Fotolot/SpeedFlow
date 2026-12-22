const test = require('node:test');
const assert = require('node:assert/strict');
const { Bridge } = require('../plugin/lib/bridge.js');
const { tcToFrame, frameToTc } = require('../plugin/lib/timecode.js');

// Oś czasu 25 kl./s z jednym klipem; room = miejsce do następnego klipu.
function setup({ api = true, room = Infinity, refuse = false } = {}) {
  const log = [];
  const c = { start: 90000, src: 24, speed: 100, len: 600, tc: '01:00:20:00' };
  const obj = {
    GetUniqueId: () => 'id1', GetName: () => 'a.mov', GetClipEnabled: () => true,
    GetMediaPoolItem: () => ({ GetClipProperty: () => 'Video' }),
    GetStart: () => c.start, GetEnd: () => c.start + c.len, GetFusionCompCount: () => 0,
    GetSourceStartTime: () => 0, GetSourceEndTime: () => c.src,
  };
  if (api) {
    obj.GetSpeed = () => ({ Percentage: c.speed });
    obj.SetSpeed = (o) => {
      log.push(o);
      if (refuse) return false;
      const want = Math.round((c.src * 25 * 100) / o.Percentage);
      c.len = Math.min(want, room);
      c.src = (c.len * o.Percentage) / 2500;
      c.speed = o.Percentage;
      return true;
    };
  }
  const tl = {
    GetUniqueId: () => 't', GetName: () => 'T', GetTrackCount: () => 1, GetIsTrackEnabled: () => true,
    GetSetting: (k) => (k === 'timelineFrameRate' ? '25' : '0'), GetItemListInTrack: () => [obj],
    GetStartFrame: () => 90000, GetMarkers: () => ({ 50: {}, 5000: {} }), GetMarkInOut: () => c.marks,
    GetCurrentTimecode: () => c.tc, SetCurrentTimecode: (v) => { c.tc = v; return true; },
  };
  const resolve = { GetProjectManager: () => ({ GetCurrentProject: () => ({ GetCurrentTimeline: () => tl }) }) };
  return { b: new Bridge({ Initialize: () => true, GetResolve: () => resolve }, 'x'), log, c };
}

test('ustawia prędkość i trzyma głowicę na krótszym klipie', async () => {
  const { b, log, c } = setup();
  const ctx = await b.context();
  assert.equal(ctx.media.canSetSpeed, true);
  assert.equal(ctx.media.speed, 100);
  const r = await b.setSpeed({ mediaId: 'id1', percent: 600, ripple: false });
  assert.deepEqual(log, [{ Percentage: 600, RippleTimeline: false }]);
  assert.equal(r.media.end - r.media.start, 100);
  assert.equal(r.media.speed, 600);
  assert.equal(r.cut, false);
  assert.equal(c.tc, '01:00:00:00');
  assert.equal((await b.context()).media.speed, 600);
});

test('ostrzega, gdy przy zwolnieniu zabrakło miejsca', async () => {
  const { b } = setup({ room: 700 });
  await b.context();
  assert.equal((await b.setSpeed({ mediaId: 'id1', percent: 50 })).cut, true);
});

test('starszy Resolve: pole ukryte, prędkość liczona ze źródła', async () => {
  const { b } = setup({ api: false });
  const { media } = await b.context();
  assert.equal(media.canSetSpeed, false);
  assert.equal(media.speed, 100);
  await assert.rejects(b.setSpeed({ mediaId: 'id1', percent: 200 }), /21\.1/);
});

test('odmowa Resolve i złe wartości dają błąd', async () => {
  const { b, log } = setup({ refuse: true });
  await b.context();
  await assert.rejects(b.setSpeed({ mediaId: 'id1', percent: 200 }), /nie zmienił/);
  for (const percent of [0, -100, NaN, 99999]) await assert.rejects(b.setSpeed({ mediaId: 'id1', percent }));
  assert.equal(log.length, 1);
});

test('frameToTc odwraca tcToFrame', () => {
  for (const [fps, df] of [[24, false], [25, false], [29.97, true], [59.94, true], [23.976, false]]) {
    for (let f = 0; f < 200000; f += 7) assert.equal(tcToFrame(frameToTc(f, fps, df), fps, df), f, `${fps} ${f}`);
  }
});

test('markery i zakres In/Out liczą się od początku osi czasu', async () => {
  const { b, c } = setup();
  assert.deepEqual((await b.context()).media.markers, [90050]);
  const names = async (scope) => (await b.listClips({ mediaId: 'id1', scope })).map((i) => i.name);
  assert.deepEqual(await names('track'), ['a.mov']);
  await assert.rejects(b.listClips({ mediaId: 'id1', scope: 'marks' }), /In i Out/);
  c.marks = { video: { in: 100, out: 200 } };
  assert.deepEqual(await names('marks'), ['a.mov']);
  c.marks = { video: { in: 700, out: 800 } };
  assert.deepEqual(await names('marks'), []);
  c.marks = { video: { in: 90100, out: 90200 } };
  assert.deepEqual(await names('marks'), ['a.mov']);
});

test('zmiana prędkości innego klipu nie rusza głowicy', async () => {
  const { b, c } = setup();
  await b.context();
  c.tc = '01:05:00:00';
  await b.setSpeed({ mediaId: 'id1', percent: 600 });
  assert.equal(c.tc, '01:05:00:00');
});
