-- BSSU player tweaks for a Palworld dedicated server. Runs on the server only; players install nothing.
-- BSSU copies this file and writes config.lua next to it on every server start (see applyTweaks in hub/games/palworld.js).
-- A value missing from config.lua is left at the game's default.
local C = require("config")
local STATUS = "ue4ss/Mods/BSSUTweaks/status.txt" -- relative to the server exe; BSSU reads it and reports in the console
local lines, reported = {}, false

local function note(s) lines[#lines + 1] = s; print("[BSSU] " .. s .. "\n") end
local function report()
  local f = io.open(C.statusFile or STATUS, "w")
  if f then f:write(table.concat(lines, "\n") .. "\n"); f:close() end
end

-- Set a number on the game's settings object and read it back.
local function setNumber(gs, key, value, label)
  local changed = false
  local ok = pcall(function() if math.abs(gs[key] - value) > 0.0001 then gs[key] = value; changed = true end end)
  if reported then
    if changed then print("[BSSU] The game had reset " .. label .. "; set again.\n") end
    return
  end
  local okRead, now = pcall(function() return gs[key] end)
  if ok and okRead and type(now) == "number" and math.abs(now - value) < 0.001 then note("OK " .. label) else note("FAILED " .. label) end
end
local function zeroMap(gs, key)
  local ok = pcall(function() gs[key]:ForEach(function(_, v) if v:get() ~= 0 then v:set(0.0) end end) end)
  local count, left = 0, 0
  pcall(function() gs[key]:ForEach(function(_, v) count = count + 1; if v:get() ~= 0 then left = left + 1 end end) end)
  return ok and count > 0 and left == 0
end

-- Each player's own game also works out max carry weight, with its own unmodified numbers, whenever their stat points or gear
-- bonuses change. That overwrites the server's value on their side, and the server only sends a value again when it changes.
-- So move the server's value back and forth by a tiny amount: it's sent again every time, and their game takes it as it is.
local sent = {}
local function resendWeight()
  local seen = {}
  for _, inv in ipairs(FindAllOf("PalPlayerInventoryData") or {}) do
    pcall(function()
      if not inv:IsValid() then return end
      local id, now = inv:GetAddress(), inv.MaxInventoryWeight
      local s = sent[id]
      if not s or now ~= s.value then s = { base = now, up = false } end -- new player, or the server worked out a new max
      s.up = not s.up
      inv.MaxInventoryWeight = s.up and s.base + math.max(0.02, s.base * 0.000001) or s.base
      s.value = inv.MaxInventoryWeight
      seen[id] = s
    end)
  end
  sent = seen
end

-- Max stamina and work speed are stored with the character and only worked out again when the game runs this (level up, point spent).
-- The stored result is what's sent to the player.
local function recalc(param) FindFirstOf("PalDatabaseCharacterParameter"):UpdateApplyDatabaseToIndividualParameter(param) end
local function paramOf(state)
  local param
  pcall(function() local p = state.PawnPrivate.CharacterParameterComponent:GetIndividualParameter(); if p:IsValid() then param = p end end)
  return param
end
-- Once for each player who joins, so characters from before a setting changed get the new amounts.
local refreshed = {}
local function refreshPlayers()
  local seen = {}
  for _, s in ipairs(FindAllOf("PalPlayerState") or {}) do
    pcall(function()
      local p = s:IsValid() and paramOf(s); if not p then return end
      local id = p:GetAddress(); seen[id] = true
      if not refreshed[id] then recalc(p) end
    end)
  end
  refreshed = seen
end

local function tick()
  local gs = FindFirstOf("PalGameSetting")
  if not gs or not gs:IsValid() then return end
  if C.noTemperature then
    local a = zeroMap(gs, "BodyTemperature_SlipDamage_Percent")
    local b = zeroMap(gs, "BodyTemperature_StomachDecreaceRate")
    if not reported then note((a and b and "OK " or "FAILED ") .. "heat and cold off") end
    -- The game's own switch on each player's body temperature; the server's value is sent to the players.
    for _, c in ipairs(FindAllOf("PalBodyTemperatureComponent") or {}) do
      pcall(function() if c:IsValid() and c.bEnabled then c:SetEnable(false) end end)
    end
  end
  if C.noHunger then setNumber(gs, "StomachDecreace_perSecond_Player", 0.0, "player hunger off") end
  if C.noPalHunger then setNumber(gs, "StomachDecreace_perSecond_Monster", 0.0, "Pal hunger off") end
  if C.carryWeight then setNumber(gs, "DefaultMaxInventoryWeight", C.carryWeight, "carry weight " .. C.carryWeight) end
  if C.weightPerPoint then setNumber(gs, "AddMaxInventoryWeightPerStatusPoint", C.weightPerPoint, "carry weight per stat point " .. C.weightPerPoint) end
  if C.carryWeight or C.weightPerPoint then resendWeight() end
  if C.healthPerPoint then setNumber(gs, "AddMaxHPPerStatusPoint", C.healthPerPoint, "health per stat point " .. C.healthPerPoint) end
  if C.staminaPerPoint then setNumber(gs, "AddMaxSPPerStatusPoint", C.staminaPerPoint, "stamina per stat point " .. C.staminaPerPoint) end
  if C.attackPerPoint then setNumber(gs, "AddPowerPerStatusPoint", C.attackPerPoint, "attack per stat point " .. C.attackPerPoint) end
  if C.workPerPoint then setNumber(gs, "AddWorkSpeedPerStatusPoint", C.workPerPoint, "work speed per stat point " .. C.workPerPoint) end
  if C.capturePerPoint then setNumber(gs, "AddCaptureLevelPerStatusPoint", C.capturePerPoint, "capture power per stat point " .. C.capturePerPoint) end
  refreshPlayers()
  if C.pointsPerLevel then setNumber(gs, "StatusPointPerLevel", C.pointsPerLevel, "stat points per level " .. C.pointsPerLevel) end
  if not reported then note("OK player stat editing"); reported = true; report() end
end

-- Player stat editor. BSSU writes request.txt next to status.txt (id, get/set, player id, player name, then stat=points lines);
-- the answer goes to reply.txt. The game saves stat points with the character and sends them to the player.
local DIR = (C.statusFile or STATUS):match("^(.*/)")
local STATS = { health = "AddMaxHP", stamina = "AddMaxSP", attack = "AddPower", weight = "AddMaxInventoryWeight", work = "AddWorkSpeed" }
local function statName(key) local d = StaticFindObject("/Script/Pal.Default__PalDefine"); return d["StatusPointName_" .. STATS[key]](d) end
local function idOf(g) return string.format("%08X%08X%08X%08X", g.A & 0xFFFFFFFF, g.B & 0xFFFFFFFF, g.C & 0xFFFFFFFF, g.D & 0xFFFFFFFF) end

local function findPlayer(uid, name)
  local byId, byName, names = nil, nil, 0
  for _, s in ipairs(FindAllOf("PalPlayerState") or {}) do
    pcall(function()
      if not s:IsValid() then return end
      if uid ~= "" and idOf(s.PlayerUId) == uid then byId = s end
      if name ~= "" and s:GetPlayerName():ToString() == name then byName = s; names = names + 1 end
    end)
  end
  local state = byId or (names == 1 and byName) or nil
  if not state then return nil end
  local param = paramOf(state)
  if param then return param end
  local id = idOf(state.PlayerUId)
  for _, p in ipairs(FindAllOf("PalIndividualCharacterParameter") or {}) do
    local ok, hit = pcall(function() return p:IsValid() and p.SaveParameter.IsPlayer and idOf(p.IndividualId.PlayerUId) == id end)
    if ok and hit then return p end
  end
end

local function answer(req)
  local p = findPlayer(req[3] or "", req[4] or "")
  if not p then return { "error", "That player isn't in the game right now." } end
  if req[2] == "set" then
    for i = 5, #req do
      local key, points = req[i]:match("^(%w+)=(%d+)$")
      points = tonumber(points)
      if key == "unspent" then p.SaveParameter.UnusedStatusPoint = points
      elseif key and STATS[key] then p:SetStatusPoint(statName(key), points) end
    end
    recalc(p)
  end
  local out = { "ok", "level=" .. p:GetLevel(), "unspent=" .. p:GetUnusedStatusPoint() }
  for key in pairs(STATS) do out[#out + 1] = key .. "=" .. p:GetStatusPoint(statName(key)) end
  return out
end

LoopInGameThreadWithDelay(500, function()
  local f = io.open(DIR .. "request.txt", "r")
  if not f then return end
  local req = {}
  for l in f:lines() do req[#req + 1] = (l:gsub("\r$", "")) end
  f:close(); os.remove(DIR .. "request.txt")
  local ok, out = pcall(answer, req)
  if not ok then print("[BSSU] player editor: " .. tostring(out) .. "\n"); out = { "error", "The game refused that. A Palworld update may have changed something." } end
  local r = io.open(DIR .. "reply.tmp", "w")
  if r then r:write((req[1] or "") .. "\n" .. table.concat(out, "\n") .. "\n"); r:close(); os.remove(DIR .. "reply.txt"); os.rename(DIR .. "reply.tmp", DIR .. "reply.txt") end
end)

-- Repeats so players who join or respawn later are covered too.
LoopInGameThreadWithDelay(1000, function()
  local ok, err = pcall(tick)
  if not ok and not reported then reported = true; note("FAILED " .. tostring(err)); report() end
end)
