// SPTS 2024 — getallen, progressie-data en trainingsplekken ("ladders").
// De standaardwaarden komen uit Fachri's referentie; het script mag ze aanvullen/overschrijven via detail.progression
// (zelfde vorm als DEFAULT_PROGRESSION). Onbekende eisen (null) tellen als 0 en worden in de UI als "eis onbekend" gemarkeerd.

export const STATS = ['FS', 'BT', 'PP', 'MS', 'JF']
export const STAT_NAME = { FS: 'Fist Strength', BT: 'Body Toughness', PP: 'Psychic Power', MS: 'Movement Speed', JF: 'Jump Force' }

const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc', 'Ud', 'Dd', 'Td']
const SUFFIX_POW = Object.fromEntries(SUFFIX.map((s, i) => [s.toLowerCase(), i * 3]))

/** "296Qa", "1,5Qi", "2.5e18", 1e15 → getal (NaN als het niet lukt). */
export function parseNum(x) {
  if (typeof x === 'number') return x
  if (x == null) return NaN
  const s = String(x).trim().replace(/\s+/g, '').replace(',', '.')
  if (!s) return NaN
  const m = s.match(/^(-?\d*\.?\d+(?:e[+-]?\d+)?)([a-z]{0,2})$/i)
  if (!m) return NaN
  const pow = SUFFIX_POW[m[2].toLowerCase()]
  if (pow == null) return NaN
  return Number(m[1]) * 10 ** pow
}
export const num = (x, d = 0) => { const n = parseNum(x); return Number.isFinite(n) ? n : d }

/** 2.96e17 → "296Qa", 1234 → "1.23K". */
export function fmtNum(n, digits = 3) {
  n = parseNum(n)
  if (!Number.isFinite(n)) return n === Infinity ? '∞' : '–'
  const neg = n < 0; n = Math.abs(n)
  if (n < 1000) return (neg ? '−' : '') + (n >= 100 || Number.isInteger(n) ? Math.round(n) : n.toPrecision(digits).replace(/\.?0+$/, ''))
  const i = Math.min(SUFFIX.length - 1, Math.floor(Math.log10(n) / 3))
  const v = n / 10 ** (i * 3)
  const txt = v >= 100 ? Math.round(v).toString() : v.toPrecision(digits).replace(/\.?0+$/, '')
  return `${neg ? '−' : ''}${txt}${SUFFIX[i]}`
}

/** seconden → "3u 20m" / "2d 4u" / "45s". */
export function fmtDur(sec) {
  if (sec == null || Number.isNaN(sec)) return '–'
  if (!Number.isFinite(sec)) return '∞'
  if (sec <= 0) return 'nu'
  if (sec < 60) return `${Math.ceil(sec)}s`
  const m = Math.round(sec / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60), mm = m % 60
  if (h < 48) return mm ? `${h}u ${mm}m` : `${h}u`
  const d = Math.floor(h / 24), hh = h % 24
  if (d < 365) return hh ? `${d}d ${hh}u` : `${d}d`
  return `${(d / 365).toFixed(1).replace('.', ',')} jaar`
}

const T = 1e12, Qa = 1e15, Qi = 1e18, Sx = 1e21, Sp = 1e24, Oc = 1e27
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']
export const roman = (n) => ROMAN[n] || String(n)

export const DEFAULT_PROGRESSION = {
  FS: {
    zoneGive: [1, 10, 100, 2e3, 4e4, 8e5],
    zoneReq: [null, null, null, null, null, null],
    dumbbellReq: [250 * T, 30 * Qa, 3 * Qi, 300 * Qi, 35 * Sx, 3.5 * Sp, 400 * Sp],
    dumbbellGive: [35e6, 700e6, 13e9, 250e9, 5 * T, 100 * T, 1.8 * Qa],
  },
  BT: {
    zoneGive: [5, 10, 20, 50, 100, 2e3, 4e4, 8e5],
    zoneReq: [null, null, null, null, null, null, null, null],
    chainStart: [25 * T, 60 * Qa, 150 * Qi, 400 * Sx],
    chainGiveMulti: [1.5e6, 400e6, 100e9, 25 * T],
    growth: 2.65,          // eis zone i = AreaStartBT × 2.65^(i-1)
    chainGiveGrowth: 2,    // give zone i = GiveMulti × 2^(i-1)
    spotMult: { death: 1, safe: 2.5 },
  },
  PP: {
    zoneReq: [0, 0, 1e6, 1e9, 1 * T, 1 * Qa, 100 * Qa, 10 * Qi, 1 * Sx, 250 * Sx, 60 * Sp, 15 * Oc],
    zoneGive: [1, 10, 100, 1e4, 1e6, 100e6, 2e9, 40e9, 800e9, 60 * T, 5 * Qa, 400 * Qa],
  },
  // MS/JF: gewichten vermenigvuldigen de gain. Alleen begin en eind bekend; het script kan de volledige lijst sturen.
  weights: [
    { name: '100 LB', multi: 2, req: { JF: 500 } },
    { name: '10M TON', multi: 1000, req: { MS: 100e6, JF: 100e6 } },
  ],
}

/** Standaard + override van het script (per stat-object samengevoegd). */
export function mergeProgression(override) {
  const out = JSON.parse(JSON.stringify(DEFAULT_PROGRESSION))
  if (!override || typeof override !== 'object') return out
  for (const [k, v] of Object.entries(override)) {
    if (Array.isArray(v)) out[k] = v
    else if (v && typeof v === 'object') out[k] = { ...(out[k] || {}), ...v }
  }
  return out
}

const reqOf = (r) => { const n = parseNum(r); return Number.isFinite(n) ? n : null }

/**
 * Trainingsplekken voor een stat, oplopend. spot = { key, label, req, give, unknownReq, gear: { kind, tier } }
 * variant voor BT: 'death' | 'safe'.
 */
export function ladder(stat, prog, variant = 'death') {
  const out = []
  // Exacte lijst van het script gaat voor: progression.<stat>.spots = [{ label, req, give, gear?: { kind, tier } }]
  const exact = prog[stat]?.spots
  if (Array.isArray(exact) && exact.length) {
    const mult = stat === 'BT' ? prog.BT?.spotMult?.[variant] ?? 1 : 1
    return exact.map((s, i) => ({
      key: s.key || `s${i}`, label: s.label || `Plek ${i + 1}`, give: num(s.give), gear: s.gear,
      req: variant === 'safe' && s.safeReq != null ? num(s.safeReq) : num(s.req) * mult,
    })).sort((a, b) => a.req - b.req || a.give - b.give)
  }
  if (stat === 'FS') {
    const p = prog.FS
    p.zoneGive.forEach((g, i) => { const r = reqOf(p.zoneReq?.[i]); out.push({ key: `z${i + 1}`, label: `Zone #${i + 1}`, req: r ?? 0, unknownReq: r == null, give: num(g) }) })
    p.dumbbellGive.forEach((g, i) => out.push({ key: `d${i + 1}`, label: `Dumbbell ${roman(i + 1)}`, req: num(p.dumbbellReq[i]), give: num(g), gear: { kind: 'dumbbell', tier: i + 1 } }))
  } else if (stat === 'BT') {
    const p = prog.BT
    const mult = p.spotMult?.[variant] ?? 1
    p.zoneGive.forEach((g, i) => { const r = reqOf(p.zoneReq?.[i]); out.push({ key: `z${i + 1}`, label: `Zone #${i + 1}`, req: r == null ? 0 : r * mult, unknownReq: r == null, give: num(g) }) })
    p.chainStart.forEach((start, c) => {
      p.zoneGive.forEach((g, i) => out.push({
        key: `c${c + 1}z${i + 1}`, label: `Chains ${roman(c + 1)} • Zone #${i + 1}`,
        // Give = GiveMulti × 2^(i-1): exact wat SPTS_Hub.lua als spotGive meestuurt
        req: num(start) * p.growth ** i * mult, give: num(p.chainGiveMulti[c]) * (p.chainGiveGrowth ?? 2) ** i, gear: { kind: 'chain', tier: c + 1 },
      }))
    })
  } else if (stat === 'PP') {
    const p = prog.PP
    p.zoneGive.forEach((g, i) => out.push({ key: `z${i + 1}`, label: `Zone #${i + 1}`, req: num(p.zoneReq[i]), give: num(g) }))
  } else if (stat === 'MS' || stat === 'JF') {
    out.push({ key: 'w0', label: 'Geen gewicht', req: 0, give: 1 })
    ;(prog.weights || []).forEach((w, i) => {
      const r = reqOf(w.req?.[stat])
      out.push({ key: `w${i + 1}`, label: w.name, req: r ?? 0, unknownReq: r == null, give: num(w.multi, 1), gear: { kind: 'legWeight', tier: w.tier ?? i + 1 } })
    })
  }
  return out.sort((a, b) => a.req - b.req || a.give - b.give)
}

const ROMAN_VAL = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 }
const GEAR_KEYS = {
  dumbbell: ['dumbbell', 'dumbbellTier', 'Dumbbell', 'dumbbells', 'DumbbellTier'],
  chain: ['chain', 'chainTier', 'Chain', 'chains', 'Chains', 'ChainTier'],
  legWeight: ['legWeight', 'legWeightTier', 'LegWeight', 'legweight', 'weight'],
}
/** Tier uit gear: 2, "2", "II", "Chains II", "Dumbbell 3" → getal; niets bruikbaars → null. */
export function gearTier(gear, kind) {
  if (!gear) return null
  for (const k of GEAR_KEYS[kind] || [kind]) {
    const raw = gear[k]
    if (raw == null || raw === '') continue
    if (typeof raw === 'number') return raw
    if (typeof raw === 'object') { const t = raw.tier ?? raw.level; if (t != null) return gearTier({ [kind]: t }, kind) ; continue }
    const str = String(raw).trim()
    const d = str.match(/\d+/)
    if (d) return Number(d[0])
    const r = str.toLowerCase().match(/(?:^|[^a-z])(viii|vii|vi|iv|v|iii|ii|i)\s*$/)
    if (r) return ROMAN_VAL[r[1]]
    if (/^(none|geen|no)$/i.test(str)) return 0
  }
  return null
}

/** Plek die het dichtst bij een Give ligt (om een gemeten spotGive een naam te geven). */
export function spotByGive(spots, give) {
  if (!(give > 0)) return null
  let best = null, d = Infinity
  for (const s of spots) { if (!(s.give > 0)) continue; const x = Math.abs(Math.log(s.give / give)); if (x < d) { d = x; best = s } }
  return d < 0.05 ? best : null
}

/** Beste plek bij waarde v; met `gear` alleen wat het account al heeft (dumbbell/chain/legWeight-tier). */
export function bestSpot(spots, v, gear) {
  let best = null
  for (const s of spots) {
    if (s.req > v) continue
    if (gear && s.gear) {
      const t = gearTier(gear, s.gear.kind)
      // gear = wat je NU vasthoudt (het script zet het op 0 bij wisselen chains ↔ dumbbell): 0/onbekend = niet beperken
      if (t != null && t > 0 && t < s.gear.tier) continue
    }
    if (!best || s.give > best.give) best = s
  }
  return best || spots[0] || null
}

/** Eerstvolgende plek die meer geeft dan `cur` en nog niet gehaald is. */
export function nextSpot(spots, v, cur) {
  const g = cur?.give ?? 0
  return spots.filter(s => s.req > v && s.give > g).sort((a, b) => a.req - b.req)[0] || null
}
