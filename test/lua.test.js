const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const lua = require('../plugin/lib/lua.js');
const C = require('../plugin/ui/curve.js');

const LUAJIT = process.env.LUAJIT || 'luajit';
const samples = C.sample(C.PRESETS.find((p) => p.id === 'bullet').anchors);
const ramp = (mode, blur) => lua.wrap('t', lua.rampApply({ samples, mode, blur, duration: 101, state: '{"a":"ł \\"x\\""}' }));
const run = (mode, blur) => `${ramp(mode, blur)}\ncheck()\n`;

test('teksty i liczby przechodzą do Lua bez zmian', () => {
  assert.equal(lua.toLua('["4434"]'), '"[\\0344434\\034]"');
  assert.throws(() => lua.toLua(NaN));
});

test('rampa buduje się, zmienia tryb i znika w atrapie Fusion', () => {
  const code = `${fs.readFileSync(path.join(__dirname, 'fusion-mock.lua'), 'utf8')}
local start = total()
${run('off', 0)}
assert(chain() == "MediaOut1<Moj<SpeedFlow<MediaIn1", chain())
local k = keys("SpeedFlow")
assert(k[100][1] == 100 and k[700][1] == 700)
assert(math.abs(k[400][1] - 400) < 0.01)
assert(comp:GetData("SpeedFlow.state") == '{"a":"ł "x""}' or comp:GetData("SpeedFlow.state"):find("ł", 1, true))
local n = total()
${run('blend', 0)}
assert(total() == n and comp:FindTool("SpeedFlow").InterpolateBetweenFrames == 1)
${run('flow', 0)}
assert(chain() == "MediaOut1<Moj<SpeedFlow<SpeedFlowVectors<MediaIn1", chain())
assert(comp:FindTool("SpeedFlow").InterpolateBetweenFrames == 2)
${run('flow', 0.5)}
assert(chain():match("^MediaOut1<Moj<SpeedFlowMix6<.*SpeedFlowMix1<SpeedFlow<SpeedFlowVectors<MediaIn1$"), chain())
-- 600 klatek źródła na 100 odstępów osi czasu: k = 6, przesunięcie 0.5 * 0.5 * 6 = 1.5 klatki
local s = keys("SpeedFlowSample6")
assert(math.abs((s[150][1] - keys("SpeedFlow")[150][1]) - 1.5 * 1.6) < 0.01)
assert(s[700][1] == 700)
${run('blend', 0.5)}
${run('off', 0)}
assert(total() == n, total() .. " zamiast " .. n)
${lua.wrap('t', lua.rampClear())}
check()
assert(chain() == "MediaOut1<Moj<MediaIn1", chain())
assert(total() == start and comp:GetData("SpeedFlow.state") == nil)
print("DOBRZE")`;
  const r = spawnSync(LUAJIT, ['-'], { input: code, encoding: 'utf8' });
  assert.equal(r.error, undefined, 'brak programu luajit');
  assert.equal(r.stdout.trim(), 'DOBRZE', r.stderr);
});
