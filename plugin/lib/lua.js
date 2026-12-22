// Skrypty Lua uruchamiane w kompozycji Fusion klipu.
//
// Układ węzłów:
//   MediaIn -> [SpeedFlowVectors] -> SpeedFlow -> [SpeedFlowMix1..6] -> reszta -> MediaOut
// SpeedFlow to TimeStretcher (albo FlowStretcher z SpeedFlowVectors dla Optical Flow),
// a jego krzywa SourceTime przechowuje rampę. Rozmycie ruchu uśrednia sąsiednie
// klatki: SpeedFlowSample<n> to przesunięte w czasie kopie, SpeedFlowMix<n> je miesza.

// Turns a JS value into a Lua literal. Arrays become 1-based tables.
function toLua(v) {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`Cannot pass ${v} to Lua`);
    return String(Math.round(v * 1e6) / 1e6);
  }
  if (typeof v === 'string') {
    // Three-digit decimal escapes, so a digit after one is never read into it
    // ("\0341" is quote + "1"). Bytes above 127 (UTF-8) pass through.
    return `"${v.replace(/[\\"\x00-\x1f\x7f]/g, (c) => `\\${String(c.charCodeAt(0)).padStart(3, '0')}`)}"`;
  }
  if (Array.isArray(v)) return `{${v.map(toLua).join(',')}}`;
  if (typeof v === 'object') {
    return `{${Object.entries(v).map(([k, x]) => `[${toLua(k)}]=${toLua(x)}`).join(',')}}`;
  }
  throw new Error(`Cannot pass ${typeof v} to Lua`);
}

const PRELUDE = String.raw`
local RM = {}
function RM.json(v)
  local t = type(v)
  if t == "nil" then return "null" end
  if t == "boolean" then return v and "true" or "false" end
  if t == "number" then
    if v ~= v or v == math.huge or v == -math.huge then return "null" end
    return string.format("%.10g", v)
  end
  if t == "string" then
    return '"' .. v:gsub('[%c"\\]', function(c)
      local m = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
      return m[c] or string.format("\\u%04x", c:byte())
    end) .. '"'
  end
  if t == "table" then
    local parts = {}
    if #v > 0 then
      for i = 1, #v do parts[i] = RM.json(v[i]) end
      return "[" .. table.concat(parts, ",") .. "]"
    end
    for k, x in pairs(v) do parts[#parts + 1] = RM.json(tostring(k)) .. ":" .. RM.json(x) end
    return "{" .. table.concat(parts, ",") .. "}"
  end
  return "null"
end
function RM.tools()
  local list = {}
  for _, t in pairs(comp:GetToolList(false)) do list[#list + 1] = t end
  return list
end
function RM.byReg(reg)
  for _, t in ipairs(RM.tools()) do
    if t:GetAttrs().TOOLS_RegID == reg then return t end
  end
end
function RM.source(tool, inputId)
  local inp = tool[inputId]
  local o = inp and inp:GetConnectedOutput()
  return o and o:GetTool()
end
-- Image inputs fed by tool's output, as { tool, inputId } pairs.
function RM.consumers(tool)
  local res = {}
  local name = tool:GetAttrs().TOOLS_Name
  for _, t in ipairs(RM.tools()) do
    for _, inp in pairs(t:GetInputList()) do
      local a = inp:GetAttrs()
      if a.INPS_DataType == "Image" then
        local o = inp:GetConnectedOutput()
        if o and o:GetTool():GetAttrs().TOOLS_Name == name then res[#res + 1] = { t, a.INPS_ID } end
      end
    end
  end
  return res
end
function RM.add(reg, name, x, y)
  local t = comp:AddTool(reg, x, y)
  if not t then error("Fusion has no tool " .. reg) end
  t:SetAttrs({ TOOLS_Name = name })
  return t
end
-- Deletes the loose PipeRouter the bridge adds from outside before each run.
function RM.sweep()
  for _, t in ipairs(RM.tools()) do
    local a = t:GetAttrs()
    if a.TOOLS_RegID == "PipeRouter" and a.TOOLS_Name:match("^PipeRouter") and
      not t.Input:GetConnectedOutput() and #RM.consumers(t) == 0 then
      t:Delete()
    end
  end
end
function RM.range()
  local a = comp:GetAttrs()
  return a.COMPN_RenderStart, a.COMPN_RenderEnd
end
`;

// Wraps a body so it runs under one undo step and reports back through comp data.
// The bridge polls SpeedFlow.io for "<token>|ok|<json>" or "<token>|err|<message>".
// The script is compiled with loadstring so a syntax error comes back as an
// error message instead of the script silently never running.
function wrap(token, body) {
  const inner = `${PRELUDE}
local __ok, __res = pcall(function()
  comp:Lock()
  comp:StartUndo("SpeedFlow")
  local ok, res = pcall(function()
RM.sweep()
${body}
  end)
  comp:EndUndo(true)
  comp:Unlock()
  if not ok then error(res, 0) end
  return res
end)
if __ok then
  comp:SetData("SpeedFlow.io", ${toLua(token)} .. "|ok|" .. RM.json(__res))
else
  comp:SetData("SpeedFlow.io", ${toLua(token)} .. "|err|" .. tostring(__res))
end
`;
  return `local __f, __e = loadstring(${toLua(inner)}, "SpeedFlow")
if __f then __f() else comp:SetData("SpeedFlow.io", ${toLua(token)} .. "|err|" .. tostring(__e)) end
`;
}

// Przesunięcia próbek rozmycia w obrębie otwarcia migawki (-0.5..0.5).
const BLUR_OFFSETS = [-0.5, -1 / 3, -1 / 6, 1 / 6, 1 / 3, 0.5];

const HELPERS = String.raw`
local function ours(name) return name:match("^SpeedFlow") ~= nil end
local function wipe()
  local names = { "SpeedFlow", "SpeedFlowVectors", "SpeedFlowTime" }
  for i = 1, 6 do
    for _, p in ipairs({ "SpeedFlowMix", "SpeedFlowSample", "SpeedFlowTime" }) do names[#names + 1] = p .. i end
  end
  for _, n in ipairs(names) do
    local t = comp:FindTool(n)
    if t then t:Delete() end
  end
end
-- Węzły użytkownika, które biorą obraz z końca naszego łańcucha (albo z MediaIn).
local function outside(mi)
  local tail = comp:FindTool("SpeedFlowMix6") or comp:FindTool("SpeedFlow") or mi
  local keep = {}
  for _, c in ipairs(RM.consumers(tail)) do
    if not ours(c[1]:GetAttrs().TOOLS_Name) then keep[#keep + 1] = c end
  end
  return keep
end

-- Układ: jeden rząd od MediaIn do MediaOut, próbki rozmycia rząd niżej.
local STEP, BELOW = 1.25, 2
-- Widok węzłów istnieje tylko wtedy, gdy strona Fusion pokazuje tę kompozycję.
local function flowView()
  local ok, fv = pcall(function() return comp.CurrentFrame.FlowView end)
  return ok and fv or nil
end
local function posOf(fv, t)
  local ok, x, y = pcall(function() return fv:GetPos(t) end)
  if not ok then return nil end
  if type(x) == "table" then x, y = x[1], x[2] end
  if type(x) == "number" and type(y) == "number" then return x, y end
end
-- Początek rzędu. Bez widoku nie znamy pozycji MediaIn, więc rząd staje poniżej.
local function origin(mi)
  local fv = flowView()
  if fv then
    local x, y = posOf(fv, mi)
    if x then return x, y end
  end
  return 0, 4
end
-- Ustawia węzły w rzędzie. Zwraca false, gdy strona Fusion nie jest otwarta.
local function tidy(mi)
  local fv = flowView()
  if not fv then return false end
  local x0, y0 = posOf(fv, mi)
  if not x0 then return false end
  local x = x0
  local row = { "SpeedFlowVectors", "SpeedFlow" }
  for i = 1, 6 do row[#row + 1] = "SpeedFlowMix" .. i end
  for _, name in ipairs(row) do
    local t = comp:FindTool(name)
    if t then
      x = x + STEP
      fv:SetPos(t, x, y0)
      local i = name:match("^SpeedFlowMix(%d)$")
      local smp = i and comp:FindTool("SpeedFlowSample" .. i)
      if smp then fv:SetPos(smp, x, y0 + BELOW) end
    end
  end
  local rest = outside(mi)
  if #rest == 1 and rest[1][1]:GetAttrs().TOOLS_RegID == "MediaOut" then
    fv:SetPos(rest[1][1], x + STEP, y0)
  else
    -- Węzły użytkownika zachowują swój układ, tylko robią miejsce dla rzędu.
    local right, first = {}, nil
    for _, t in ipairs(RM.tools()) do
      if not ours(t:GetAttrs().TOOLS_Name) then
        local tx, ty = posOf(fv, t)
        if tx and tx > x0 then
          right[#right + 1] = { t, tx, ty }
          first = math.min(first or tx, tx)
        end
      end
    end
    local d = first and x + STEP - first or 0
    if d > 0 then for _, r in ipairs(right) do fv:SetPos(r[1], r[2] + d, r[3]) end end
  end
  comp:SetData("SpeedFlow.tidy", true)
  return true
end
`;

// samples: wartości y krzywej w równych odstępach x (0..1 na długości klipu).
// mode: off | blend | flow. blur: 0..1, część czasu klatki osi czasu.
// duration: długość klipu na osi czasu w klatkach.
function rampApply({ samples, mode, blur, duration, state }) {
  return `${HELPERS}
local S = ${toLua(samples)}
local OFF = ${toLua(BLUR_OFFSETS)}
local mode, blur, duration = ${toLua(mode)}, ${toLua(blur)}, ${toLua(duration)}
local want = (mode == "flow") and "Dimension.FlowStretcher" or "TimeStretcher"
local R0, R1 = RM.range()
local span = R1 - R0
local mi = RM.byReg("MediaIn")
if not mi then error("Kompozycja Fusion tego klipu nie ma węzła MediaIn") end
local function animate(tool, name)
  tool:AddModifier("SourceTime", "BezierSpline")
  tool.SourceTime:GetConnectedOutput():GetTool():SetAttrs({ TOOLS_Name = name })
end

local rm = comp:FindTool("SpeedFlow")
local built = false
local hasBlur = comp:FindTool("SpeedFlowMix6") ~= nil
if (not rm) or rm:GetAttrs().TOOLS_RegID ~= want or hasBlur ~= (blur > 0) then
  local keep = outside(mi)
  local x, y = origin(mi)
  built = true
  wipe()
  local src = mi
  if mode == "flow" then
    x = x + STEP
    src = RM.add("Dimension.OpticalFlow", "SpeedFlowVectors", x, y)
    src:ConnectInput("Input", mi)
  end
  x = x + STEP
  rm = RM.add(want, "SpeedFlow", x, y)
  rm:ConnectInput("Input", src)
  animate(rm, "SpeedFlowTime")
  local tail = rm
  if blur > 0 then
    for i = 1, #OFF do
      x = x + STEP
      local smp = RM.add("TimeStretcher", "SpeedFlowSample" .. i, x, y + BELOW)
      smp:ConnectInput("Input", mi)
      animate(smp, "SpeedFlowTime" .. i)
      local mix = RM.add("Dissolve", "SpeedFlowMix" .. i, x, y)
      mix:ConnectInput("Background", tail)
      mix:ConnectInput("Foreground", smp)
      mix.Mix = 1 / (i + 1)
      tail = mix
    end
  end
  for _, c in ipairs(keep) do c[1]:ConnectInput(c[2], tail) end
end
-- Ułożenie jest dodatkiem: jego błąd nie może zatrzymać rampy.
if built then comp:SetData("SpeedFlow.tidy", nil) end
if not comp:GetData("SpeedFlow.tidy") then pcall(tidy, mi) end
rm.InterpolateBetweenFrames = (mode == "flow") and 2 or (mode == "blend") and 1 or 0

local n = #S
local step = math.max(1, math.ceil(span / 1500))
local function value(f)
  local x = span > 0 and math.max(0, math.min(1, (f - R0) / span)) or 0
  local p = x * (n - 1) + 1
  local i = math.floor(p)
  local y = i >= n and S[n] or (S[i] + (S[i + 1] - S[i]) * (p - i))
  return R0 + y * span
end
local function write(tool, shift)
  local keys, f = {}, R0
  while true do
    keys[f] = { value(f + shift), Flags = { Linear = true } }
    if f >= R1 then break end
    f = math.min(R1, f + step)
  end
  tool.SourceTime:GetConnectedOutput():GetTool():SetKeyFrames(keys, true)
end
write(rm, 0)
if blur > 0 then
  -- Tyle klatek kompozycji przypada na jedną klatkę osi czasu (prędkość ze strony Edit).
  local k = duration > 1 and span / (duration - 1) or 1
  for i = 1, #OFF do
    local smp = comp:FindTool("SpeedFlowSample" .. i)
    smp.InterpolateBetweenFrames = 1
    write(smp, OFF[i] * blur * k)
  end
end
comp:SetData("SpeedFlow.state", ${toLua(state)})
return { start = R0, finish = R1 }
`;
}

function rampClear() {
  return `${HELPERS}
local mi = RM.byReg("MediaIn")
if comp:FindTool("SpeedFlow") then
  local keep = mi and outside(mi) or {}
  wipe()
  for _, c in ipairs(keep) do c[1]:ConnectInput(c[2], mi) end
  if mi then pcall(tidy, mi) end
end
comp:SetData("SpeedFlow.tidy", nil)
comp:SetData("SpeedFlow.state", nil)
return { cleared = true }
`;
}

function rampTidy() {
  return `${HELPERS}
local mi = RM.byReg("MediaIn")
if not (mi and comp:FindTool("SpeedFlow")) then error("Na tym klipie nie ma rampy SpeedFlow") end
return { done = tidy(mi) }
`;
}

module.exports = { toLua, wrap, rampApply, rampClear, rampTidy, BLUR_OFFSETS };
