# SPTS telemetry → HypexDash (voor SPTS_Hub.lua)

Het script stuurt elke **3–5 s per account** één heartbeat. Het dashboard (Dash → SPTS) toont alles live via Supabase Realtime.

## Endpoint

```
POST https://wvxeyfbrwmksixrkfocz.supabase.co/rest/v1/rpc/spts_heartbeat
```

| Header | Waarde |
|---|---|
| `Content-Type` | `application/json` |
| `apikey` | Supabase anon key (openbaar, staat in `src/publicConfig.js`) |
| `Authorization` | `Bearer <dezelfde anon key>` |
| `x-spts-key` | persoonlijke sleutel uit Dash → SPTS → Koppeling (geheim) |

De body is direct het JSON-object hieronder (niet ingepakt).

**Antwoorden**
- `200` → `{"ok":true,"serverTime":"…","calibrated":1,"calibrationRejected":0,"commands":[]}`
- `403` → `invalid x-spts-key` / `missing x-spts-key`
- `400` → `userId (number) required` / `payload too large (max 64 KB)`
- Bij een fout: niet sneller opnieuw proberen; gewoon de volgende tick weer sturen.

## Ritme (belangrijk voor de gratis limieten)

- `live`-velden: elke 3–5 s.
- `detail` (quests, progressie): **alleen** elke ~30 s of als er iets veranderd is. Weglaten = vorige waarde blijft staan.
- `calibration`: alleen meesturen voor een stat die je **nu echt traint** en waarvan de meting klaar is (gemiddeld over echte stat-ticks, ±45 s). Niet voor stats die stilstaan.
- Online = laatste heartbeat < 20 s geleden.

## JSON-schema

Alle getallen mogen een JSON-getal zijn (`2.96e17`) **of** een string met suffix (`"296Qa"`, `"1.5Qi"`). Suffixen: K M B T Qa Qi Sx Sp Oc No Dc. Gebruik bij voorkeur gewone getallen.

```jsonc
{
  "v": 1,                          // schema-versie
  "userId": 123456789,             // VERPLICHT: Roblox UserId (LocalPlayer.UserId)
  "username": "xFachri",           // Player.Name
  "displayName": "Fachri",         // Player.DisplayName
  "isMain": true,                  // optioneel: main of alt (badge). Script: config.HypexIsMain (true/false), anders alt = Rep Farm aan of RepFarmTarget ingevuld
  "jobId": "a1b2c3d4-…",           // game.JobId → accounts met dezelfde jobId = zelfde server
  "placeId": 1234567,              // game.PlaceId
  "serverPlayers": 9,              // #Players:GetPlayers()
  "maxPlayers": 12,                // Players.MaxPlayers

  "live": {
    "rank": "Legend",              // tekst of getal
    "status": "Hero",              // "Hero" | "Protector" | "Villain"
    "reputation": 12500,
    "tokens": 340,
    "aliveTime": 1834,             // seconden
    "hp": 5.2e15,
    "maxHp": 1e16,

    // Wat het account nu doet. Mag ook gewoon een string zijn.
    "activity": {
      "text": "BT Death Training (Chains II • Zone #2)",   // wordt letterlijk getoond
      "mode": "train",             // train | heal-swap | quest | rep | meditate | mobs | idle
      "stat": "BT",                // FS | BT | PP | MS | JF (als er getraind wordt)
      "zone": 2,
      "spot": "death",             // "death" | "safe" (BT)
      "target": "xNemesio",        // bij Hero Rep Farm
      "cooldown": 34               // seconden
    },

    "gear": {
      "dumbbell": 2,               // 0–7
      "chain": 2,                  // 0–4
      "legWeight": 10,             // 0–24
      "mobZone": 6,                // actieve mob-zone
      "sessionDrops": 42           // drops deze sessie
    },

    "stats":       { "FS": 2.96e17, "BT": 4.46e17, "PP": 1.2e16, "MS": 3e8, "JF": 2e8 },
    "multipliers": { "FS": 12.5,    "BT": 8,       "PP": 4,      "MS": 2,   "JF": 2   },  // FSMultiplier, BTMultiplier, …
    "gamepasses":  { "VIP": true, "x2FS": true, "x2BT": false, "x2PP": false, "x2SkillSpeed": true },

    // Alleen voor de stat(s) die NU getraind worden (anders weglaten of 0):
    "gainPerSec": { "BT": 1.4e14 },       // echte gemeten gain/sec (gemiddelde over stat-ticks)
    "spotGive":   { "BT": 2e10 },         // Give van de plek waar nu getraind wordt (incl. chain/dumbbell/zone)

    // Optioneel:
    "tickSeconds": 1,                      // tijd tussen stat-ticks (voor de grove schatting)
    "estBaseRate": { "PP": 48 }            // eigen schatting per eenheid Give als het script die beter weet
  },

  // Persistente kalibratie (wordt per userId + stat in de database bewaard).
  "calibration": {
    "BT": {
      "liveGainPerSec": 1.4e14,    // gemeten gain/sec over het meetvenster
      "spotGive": 2e10,            // Give van de plek
      "baseRate": 7000,            // = liveGainPerSec / spotGive (mag weg; dan rekent de server het uit)
      "statMulti": 8,              // BTMultiplier op het moment van meten
      "spot": "Chains II • Zone #2 (Death)",
      "windowSec": 45,
      "ticks": 45
    }
  },

  // Traag veranderend: elke ~30 s of bij wijziging.
  "detail": {
    "mainQuest": {
      "number": 27,
      "name": "The Next Level",
      "goals": [
        { "label": "FS", "stat": "FS", "current": 2.96e17, "target": 1e19 },
        { "label": "BT", "stat": "BT", "current": 4.46e17, "target": 5e18 },
        { "label": "Defeat Rogue", "current": 0, "target": 10 },
        { "label": "PP", "stat": "PP", "current": 1e18, "target": 1e18, "done": true }
      ]
    },
    "quests": {
      "daily":  [ { "name": "Train FS 10 min", "current": 4, "target": 10, "done": false, "claimable": false, "reward": "50 tokens" } ],
      "weekly": [ { "name": "Defeat 50 players", "current": 12, "target": 50 } ],
      "grim":   [ { "name": "…", "done": true } ]
    },

    // Optioneel: progressie aanvullen/overschrijven (zelfde vorm als DEFAULT_PROGRESSION in src/spts/lib/progression.js).
    // Handig voor eisen die het dashboard nog niet kent (FS-zones, BT-basiszones, alle MS/JF-gewichten).
    "progression": {
      "FS": { "zoneReq": [0, 100, 1e4, 1e6, 1e9, 1e12] },
      "BT": { "zoneReq": [0, 100, 1e4, 1e6, 1e8, 1e10, 1e11, 1e12] },
      "weights": [ { "name": "100 LB", "multi": 2, "req": { "JF": 500 } } ],
      // Of per stat de exacte plekken (gaat voor alle formules): safeReq = eis voor Safe (BT)
      "PP": { "spots": [ { "label": "Zone #7", "req": 1e17, "give": 2e9 } ] }
    }
  }
}
```

`stat` in een quest-doel mag weg als `label` met FS/BT/PP/MS/JF begint; `done` mag weg (dan current ≥ target).

## Bediening vanuit Dash (opdrachten)

Het antwoord van `spts_heartbeat` bevat `commands`: opdrachten die in Dash zijn aangemaakt voor dit account (max. 10, ouder dan 5 min vervallen).

```jsonc
// antwoord
{ "ok": true, "commands": [ { "id": 42, "cmd": "toggle", "args": { "key": "BTDeath", "value": true } } ] }
// volgende heartbeat: uitkomst terugmelden
{ "...": "...", "acks": [ { "id": 42, "ok": true, "msg": "BTDeath on" } ] }
```

| `cmd` | `args` | Wat het script doet |
|---|---|---|
| `toggle` | `key`, `value` (bool; weglaten = omdraaien) | zet die toggle (zelfde als klikken, slaat config op) |
| `claim_quests` | – | claimt alle klare Daily/Weekly quests |
| `hop` | – | na 5 s naar een rustigere server |
| `rejoin` | – | na 5 s dezelfde server opnieuw joinen |
| `stop_all` | – | FS, BT, BTDeath, PP, MS, JF, MobFarm en AutoMainQuest uit |
| `ping` | `text` | toont een melding in-game (test) |

Toggle-sleutels (ook in `live.flags`, de huidige stand): `FS BT BTDeath BTHealSwap PP MS JF AutoMainQuest MainQuestBTDeath AutoClaim MobFarm AutoTP AutoWeight AutoDumbbell AutoChain SafeHP AntiAFK AutoRejoin AutoLowServer`.

## Meldingen

De heartbeat houdt per account `alert_state` bij en zet meldingen in `spts_alerts`: `quest` (alle doelen in `detail.mainQuest.goals` gehaald, één keer per `number`) en `idle` (`activity.mode` is train / heal-swap / meditate / quest, maar de som van de stats stijgt `idle_min` minuten niet). `offline` komt van pg_cron (geen heartbeat meer na `offline_min`). Instellingen: Dash → SPTS → Koppeling.

## Hoe de planner rekent

- gain/sec op een plek = `baseRate × Give(plek) × (huidige multiplier ÷ statMulti bij kalibratie)`.
- Bron per stat: **Live** (`live.gainPerSec` + `live.spotGive`, account online) → **Gekalibreerd** (opgeslagen `calibration`) → **Geschat** (`multiplier × 2 bij x2-pass ÷ tickSeconds`).
- BT-plekken: zone *i* van Chains *c* vraagt `AreaStartBT[c] × 2.65^(i-1)` (Safe × 2.5) en geeft `GiveMulti[c] × 2^(i-1)` (= `spotGive` van het script).
- Huidige plek: `live.gear.chain` / `live.gear.dumbbell` (getal, `"2"`, `"II"` of `"Chains II"` mag); 0 (niet vastgehouden, bv. tijdens een heal-swap) of onbekend = beste vrijgespeelde plek voor je stat.
- Kalibratie wordt genegeerd bij `ticks < 3` of als `baseRate ÷ statMulti` meer dan 50× lager is dan wat er al staat (`calibrationRejected` in het antwoord). Resetten kan per stat in Dash → SPTS → Planner → Kalibratie.
- Multi-stage: de planner springt naar de beste plek zodra die vrij is (zones, Dumbbells I–VII, Chains I–IV) en vergelijkt met "zonder upgrades".

## Voorbeeld (Luau, Potassium)

```lua
local HttpService = game:GetService("HttpService")
local URL = "https://wvxeyfbrwmksixrkfocz.supabase.co/rest/v1/rpc/spts_heartbeat"
local ANON = "<Supabase anon key>"
local KEY = "<jouw x-spts-key>"

local function sendHeartbeat(payload)
    local ok, res = pcall(request, {
        Url = URL,
        Method = "POST",
        Headers = {
            ["Content-Type"] = "application/json",
            ["apikey"] = ANON,
            ["Authorization"] = "Bearer " .. ANON,
            ["x-spts-key"] = KEY,
        },
        Body = HttpService:JSONEncode(payload),
    })
    if not ok or not res or res.StatusCode ~= 200 then
        warn("[HypeX] heartbeat mislukt", ok and res and res.StatusCode, ok and res and res.Body)
    end
end
```
