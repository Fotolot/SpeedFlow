-- Uproszczona atrapa kompozycji Fusion: węzły, połączenia, krzywe i dane.
local tools, data, count = {}, {}, 0
IMAGE = { MediaIn = {}, MediaOut = { "Input" }, Blur = { "Input" }, PipeRouter = { "Input" }, TimeStretcher = { "Input" }, Dissolve = { "Background", "Foreground" },
  ["Dimension.OpticalFlow"] = { "Input" }, ["Dimension.FlowStretcher"] = { "Input" } }
local function new(reg, name)
  local p = { reg = reg, name = name, src = {}, vals = {}, inputs = {} }
  local t = {}
  local function input(id)
    if not p.inputs[id] then
      p.inputs[id] = {
        GetConnectedOutput = function() local s = p.src[id]; return s and tools[s] and { GetTool = function() return s end } or nil end,
        GetAttrs = function() return { INPS_DataType = id == "SourceTime" and "Number" or "Image", INPS_ID = id } end }
    end
    return p.inputs[id]
  end
  local m = {}
  function m:GetAttrs() return { TOOLS_RegID = p.reg, TOOLS_Name = p.name } end
  function m:SetAttrs(a) p.name = a.TOOLS_Name end
  function m:Delete() tools[t] = nil end
  function m:ConnectInput(id, s) assert(tools[s], "połączenie z usuniętym węzłem"); p.src[id] = s end
  function m:GetInputList() local r = {}; for _, id in ipairs(IMAGE[reg]) do r[#r + 1] = input(id) end; return r end
  function m:AddModifier(id, r) p.src[id] = new(r, "Spline"); return true end
  function m:SetKeyFrames(k) p.keys = k end
  function m:P() return p end
  tools[t] = true
  return setmetatable(t, { __index = function(_, k) if m[k] then return m[k] end; if p.vals[k] ~= nil then return p.vals[k] end; return input(k) end,
    __newindex = function(_, k, v) p.vals[k] = v end })
end
comp = {}
function comp:GetToolList() local r = {}; for t in pairs(tools) do if t:P().reg ~= "BezierSpline" then r[#r + 1] = t end end; return r end
function comp:FindTool(n) for t in pairs(tools) do if t:P().name == n then return t end end end
POS = {}
function comp:AddTool(reg, x, y) assert(IMAGE[reg], reg); count = count + 1; local t = new(reg, reg .. count); POS[t] = { x, y }; return t end
VIEW = { GetPos = function(_, t) return POS[t][1], POS[t][2] end, SetPos = function(_, t, x, y) POS[t] = { x, y } end }
function at(n) local p = POS[comp:FindTool(n)]; return p[1] .. "," .. p[2] end
function comp:GetAttrs() return { COMPN_RenderStart = 100, COMPN_RenderEnd = 700 } end
function comp:SetData(k, v) data[k] = v end
function comp:GetData(k) return data[k] end
function comp:Lock() end function comp:Unlock() end function comp:StartUndo() end function comp:EndUndo() end
function chain() -- opis drogi obrazu od MediaOut do MediaIn
  local t, r = comp:FindTool("MediaOut1"), {}
  while t do r[#r + 1] = t:P().name; t = t:P().src.Background or t:P().src.Input end
  return table.concat(r, "<")
end
function total() local n = 0; for _ in pairs(tools) do n = n + 1 end; return n end
function keys(n) return comp:FindTool(n):P().src.SourceTime:P().keys end
local mi, ub, mo = new("MediaIn", "MediaIn1"), new("Blur", "Moj"), new("MediaOut", "MediaOut1")
POS[mi], POS[ub], POS[mo] = { 3, 7 }, { 4, 9 }, { 5, 7 }
ub:ConnectInput("Input", mi); mo:ConnectInput("Input", ub)
function check(ok) local io = data["SpeedFlow.io"]; assert(io and io:match("|ok|"), io or "brak odpowiedzi") end
