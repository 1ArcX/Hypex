// Hypex-model uit de cursus: sweep → close terug → displacement-leg → MSS → FVG (de SMC-indicator zelf staat in lux.js).
// Alleen markeren, geen signalen. Pure functies: candles in ({ timestamp, open, high, low, close }, oud → nieuw).
//
// Regels (coach-review 13 dec 2026):
// - levels: eigen lijnen/alerts, Asia/London-sessie (UK-tijd), maandag high/low, PDH/PDL, PWH/PWL,
//   swings (M15/M30 alleen als het ook een H1-swing is), EQH/EQL
// - sweep: de candle die door het level prikt sluit zelf terug; bij rood nieuws (±15 min) mag het binnen 2 candles
// - displacement-leg: 1–3 candles in de richting, body ≥ 50% van de range, samen ≥ 2× de gemiddelde body
// - MSS: eerste close voorbij de laatste 3-candle-swing aan de andere kant (tussen de vorige swing en de sweep),
//   binnen [begin leg, eind leg + 3]
// - FVG: in de richting, middelste candle binnen [begin leg, eind leg + 1]
// - één keten per (richting, MSS); label = hoogst gerangschikte level
// - M15/M30/H1: venster London 09:00–12:00 / New York 14:00–17:30 NL (di–vr; maandag = "ma"), rollover 23:00–01:00 telt niet

const KETEN = 16
const RECENT = 1400 // alleen de laatste candles bekijken, scheelt rekenwerk
const TF_MS = { M15: 9e5, M30: 18e5, H1: 36e5, H4: 144e5, D: 864e5, W: 6048e5, M: 2592e6 }
export const INTRADAY_TF = new Set(['M15', 'M30', 'H1'])
export const tfMsOf = (tf) => TF_MS[tf] || 9e5

/** Rangorde van levels (hoog = belangrijker). */
export const LEVEL_RANK = { EIGEN: 8, PWH: 7, PWL: 7, PDH: 6, PDL: 6, MoH: 5, MoL: 5, LoH: 4, LoL: 4, AsH: 3, AsL: 3, EQH: 2, EQL: 2, SH: 1, SL: 1 }
const LEVEL_NAME = { EIGEN: 'eigen level', SH: 'swing high', SL: 'swing low' }
export const levelName = (k) => LEVEL_NAME[k] || k

function atrSeries(bars, n = 14) {
  const tr = bars.map((b, i) => { const p = bars[i - 1]; return p ? Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)) : b.high - b.low })
  const out = new Array(bars.length).fill(0)
  let sum = 0
  for (let i = 0; i < bars.length; i++) {
    sum += tr[i]
    if (i >= n) sum -= tr[i - n]
    out[i] = sum / Math.min(i + 1, n)
  }
  return out
}

/** Pivot-highs en -lows: { i, price, type: 'high'|'low', confirmed: index waarop hij vaststaat }. */
export function findSwings(bars, len = 5) {
  const out = []
  for (let i = len; i < bars.length - len; i++) {
    let hi = true, lo = true
    for (let k = 1; k <= len && (hi || lo); k++) {
      if (bars[i - k].high >= bars[i].high || bars[i + k].high > bars[i].high) hi = false
      if (bars[i - k].low <= bars[i].low || bars[i + k].low < bars[i].low) lo = false
    }
    if (hi) out.push({ i, price: bars[i].high, type: 'high', confirmed: i + len })
    if (lo) out.push({ i, price: bars[i].low, type: 'low', confirmed: i + len })
  }
  return out
}

/** Eén candle als displacement: body ≥ 1,5× gemiddelde body (20) en ≥ 60% van de range. */
export function isDisplacement(bars, i, avgBody) {
  const b = bars[i], body = Math.abs(b.close - b.open), range = b.high - b.low
  return range > 0 && body >= 1.5 * avgBody[i] && body / range >= 0.6
}
/** Gemiddelde body van de n candles vóór elke candle (de candle zelf telt niet mee). */
function avgBodies(bars, n = 20) {
  const out = new Array(bars.length).fill(0)
  let sum = 0
  for (let i = 0; i < bars.length; i++) {
    sum += Math.abs(bars[i].close - bars[i].open)
    if (i >= n) sum -= Math.abs(bars[i - n].close - bars[i - n].open)
    out[i] = i ? (sum - Math.abs(bars[i].close - bars[i].open)) / Math.min(i, n) : Infinity
  }
  return out
}

/** Fair value gaps met vulling. merge = opeenvolgende gaps in dezelfde richting worden één zone. */
export function findFvgs(bars, atr, minAtr = 0.15, merge = true) {
  const raw = []
  for (let i = 2; i < bars.length; i++) {
    const a = bars[i - 2], c = bars[i]
    let g = null
    if (c.low > a.high && c.low - a.high >= minAtr * atr[i]) g = { dir: 'bull', top: c.low, bottom: a.high }
    else if (c.high < a.low && a.low - c.high >= minAtr * atr[i]) g = { dir: 'bear', top: a.low, bottom: c.high }
    if (!g) continue
    g.i = i - 1 // middelste candle
    g.last = i // candle die het gat maakt
    const prev = raw.at(-1)
    if (merge && prev && prev.dir === g.dir && g.i - prev.last <= 1 && g.bottom <= prev.top && g.top >= prev.bottom) {
      prev.top = Math.max(prev.top, g.top); prev.bottom = Math.min(prev.bottom, g.bottom); prev.last = g.last
      continue
    }
    raw.push(g)
  }
  for (const fvg of raw) {
    fvg.end = null
    fvg.edge = fvg.dir === 'bull' ? fvg.top : fvg.bottom
    for (let k = fvg.last + 1; k < bars.length; k++) {
      if (fvg.dir === 'bull') {
        if (bars[k].low < fvg.edge) fvg.edge = Math.max(bars[k].low, fvg.bottom)
        if (bars[k].low <= fvg.bottom) { fvg.end = k; break }
      } else {
        if (bars[k].high > fvg.edge) fvg.edge = Math.min(bars[k].high, fvg.top)
        if (bars[k].high >= fvg.top) { fvg.end = k; break }
      }
    }
    fvg.filled = (fvg.dir === 'bull' ? fvg.top - fvg.edge : fvg.edge - fvg.bottom) / (fvg.top - fvg.bottom)
  }
  return raw
}

// ── tijd ─────────────────────────────────────────────────────────────────────
const fmt = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const FMT = { nl: fmt('Europe/Amsterdam'), uk: fmt('Europe/London'), ny: fmt('America/New_York') }
function parts(f, ts) {
  const o = {}
  for (const p of f.formatToParts(new Date(ts))) o[p.type] = p.value
  return { date: `${o.year}-${o.month}-${o.day}`, wd: o.weekday, h: Number(o.hour), m: Number(o.minute) }
}
/** Per candle: NL-tijd, UK-uur en handelsdag (start 17:00 New York). */
function timeInfo(bars) {
  return bars.map(b => {
    const nl = parts(FMT.nl, b.timestamp), uk = parts(FMT.uk, b.timestamp), td = parts(FMT.ny, b.timestamp + 7 * 3600000)
    return { nl, ukH: uk.h, tday: td.date, twd: td.wd }
  })
}
export const nlTime = (ts) => parts(FMT.nl, ts)
/** Rollover 23:00–01:00 NL. */
export const isRollover = (nl) => nl.h === 23 || nl.h === 0
/** Venster: London 09:00–12:00 of New York 14:00–17:30 NL, ma–vr. */
export function inWindow(nl) {
  if (nl.wd === 'Sat' || nl.wd === 'Sun') return false
  const t = nl.h * 60 + nl.m
  return (t >= 540 && t < 720) || (t >= 840 && t < 1050)
}

// ── levels ───────────────────────────────────────────────────────────────────
/** Sessie-, dag-, maandag- en week-levels met het stuk waarin ze actief zijn. */
export function timeLevels(bars, ti) {
  const days = []
  for (let i = 0; i < bars.length; i++) {
    const t = ti[i], b = bars[i]
    let d = days.at(-1)
    if (!d || d.key !== t.tday) { d = { key: t.tday, wd: t.twd, start: i, end: i, hi: -Infinity, lo: Infinity, as: null, lon: null, asEnd: null, lonEnd: null }; days.push(d) }
    d.end = i
    d.hi = Math.max(d.hi, b.high); d.lo = Math.min(d.lo, b.low)
    if (t.ukH < 8) { // Asia 00:00–08:00 UK
      d.as = d.as ? { hi: Math.max(d.as.hi, b.high), lo: Math.min(d.as.lo, b.low) } : { hi: b.high, lo: b.low }
    } else if (t.ukH < 11) { // London 08:00–11:00 UK
      if (d.asEnd == null) d.asEnd = i
      d.lon = d.lon ? { hi: Math.max(d.lon.hi, b.high), lo: Math.min(d.lon.lo, b.low) } : { hi: b.high, lo: b.low }
    } else if (t.ukH < 22) {
      if (d.asEnd == null) d.asEnd = i
      if (d.lonEnd == null) d.lonEnd = i
    }
  }
  const out = []
  const push = (key, price, side, from, until) => { if (from != null && until != null && from <= until && Number.isFinite(price)) out.push({ key, price, side, from, until, rank: LEVEL_RANK[key] }) }
  days.forEach((d, n) => {
    if (d.as && d.asEnd != null) { push('AsH', d.as.hi, 'high', d.asEnd, d.end); push('AsL', d.as.lo, 'low', d.asEnd, d.end) }
    if (d.lon && d.lonEnd != null) { push('LoH', d.lon.hi, 'high', d.lonEnd, d.end); push('LoL', d.lon.lo, 'low', d.lonEnd, d.end) }
    const p = days[n - 1]
    if (p) { push('PDH', p.hi, 'high', d.start, d.end); push('PDL', p.lo, 'low', d.start, d.end) }
  })
  // weken: een maandag (of de eerste dag na een gat van > 2 dagen) begint een nieuwe week
  const weeks = []
  days.forEach((d, n) => {
    const gap = n && Date.parse(d.key) - Date.parse(days[n - 1].key) > 2 * 864e5
    if (!weeks.length || d.wd === 'Mon' || gap) weeks.push({ days: [] })
    weeks.at(-1).days.push(d)
  })
  weeks.forEach((w, n) => {
    const first = w.days[0], lastDay = w.days.at(-1)
    const mon = w.days.find(d => d.wd === 'Mon')
    const tue = mon && w.days.find(d => d.start > mon.end)
    if (mon && tue) { push('MoH', mon.hi, 'high', tue.start, lastDay.end); push('MoL', mon.lo, 'low', tue.start, lastDay.end) }
    const p = weeks[n - 1]
    if (p) {
      push('PWH', Math.max(...p.days.map(d => d.hi)), 'high', first.start, lastDay.end)
      push('PWL', Math.min(...p.days.map(d => d.lo)), 'low', first.start, lastDay.end)
    }
  })
  return out
}

/**
 * M15/M30-swing telt alleen als dezelfde prijs op H1 ook een swing is (3 candles): de 3 H1-candles ervoor lager/hoger,
 * en de H1-candles erna lager/hoger tot de candle die er doorheen gaat (die sweep zelf telt niet tegen), minstens 1.
 * Tolerantie 0,15 ATR, want DXY is berekend.
 */
function htfConfirmed(sw, bars, htf, atr) {
  const t = bars[sw.i].timestamp
  let lo = 0, hi = htf.length - 1, k = -1
  while (lo <= hi) { const m = (lo + hi) >> 1; if (htf[m].timestamp <= t) { k = m; lo = m + 1 } else hi = m - 1 }
  if (k < 3 || t - htf[k].timestamp >= 36e5) return false
  const isHigh = sw.type === 'high', p = isHigh ? htf[k].high : htf[k].low
  if (Math.abs(p - sw.price) > Math.max(1e-9, 0.15 * atr[sw.i])) return false
  for (let q = k - 3; q < k; q++) if (isHigh ? htf[q].high >= p : htf[q].low <= p) return false
  let right = 0
  for (let q = k + 1; q < Math.min(htf.length, k + 4); q++) {
    if (isHigh ? htf[q].high > p : htf[q].low < p) break
    right++
  }
  return right >= 1
}

/**
 * Een level volgen vanaf `from` t/m `until`: de eerste candle die erdoor prikt.
 * Sweep = die candle sluit zelf terug (bij rood nieuws mag het binnen 2 candles: late). Anders gebroken.
 */
export function resolveLevel(bars, ti, lv, ctx) {
  const { side, price } = lv
  const end = Math.min(lv.until ?? bars.length - 1, bars.length - 1)
  for (let k = lv.from; k <= end; k++) {
    const b = bars[k]
    if (!(side === 'high' ? b.high > price : b.low < price)) continue
    if (k === bars.length - 1) return null // loopt nog
    if (ctx.intraday && isRollover(ti[k].nl)) return { kind: 'rollover', at: k }
    if (side === 'high' ? b.close < price : b.close > price) return { kind: 'sweep', at: k, closeBack: k, late: false }
    if (ctx.newsNear(k)) {
      for (let j = k + 1; j <= Math.min(k + 2, bars.length - 1); j++) {
        if (side === 'high' ? bars[j].close < price : bars[j].close > price) return { kind: 'sweep', at: k, closeBack: j, late: true }
      }
    }
    return { kind: 'break', at: k }
  }
  return null
}

/**
 * Eigen levels werken van beide kanten en vaker: na een aanraking telt het level pas weer als de prijs
 * er minstens 1 ATR vandaan heeft gesloten (anders telt elk heen-en-weer rond de lijn).
 */
function userLevelEvents(bars, ti, price, ctx, atr) {
  const out = []
  let armed = false
  for (let k = 1; k < bars.length - 1; k++) {
    const prev = bars[k - 1], b = bars[k]
    if (!armed) { if (Math.abs(prev.close - price) >= 3 * atr[k - 1]) armed = true; else continue }
    const side = prev.close < price && b.high > price ? 'high' : prev.close > price && b.low < price ? 'low' : null
    if (!side) continue
    armed = false
    const r = resolveLevel(bars, ti, { side, price, from: k, until: k }, ctx)
    if (r?.kind === 'sweep') out.push({ ...r, side })
  }
  return out
}

/**
 * Alle model-markeringen.
 * opts: { tf, userLevels: [{ price, label }], news: [ms], htfBars (H1 bij M15/M30), len }
 * → { fvgs, levels, sweeps, chains } met indexen in `allBars`.
 */
export function analyze(allBars, { tf = 'M15', userLevels = [], news = [], htfBars = null, len = 5, keepAll = false } = {}) {
  const offset = Math.max(0, allBars.length - RECENT)
  const bars = offset ? allBars.slice(offset) : allBars
  const n = bars.length
  const empty = { fvgs: [], levels: [], sweeps: [], chains: [] }
  if (n < len * 2 + 3) return empty
  const intraday = INTRADAY_TF.has(tf)
  const tfMs = tfMsOf(tf)
  const ti = timeInfo(bars)
  const atr = atrSeries(bars)
  const avgBody = avgBodies(bars)
  const fvgs = findFvgs(bars, atr)
  const rawFvgs = findFvgs(bars, atr, 0.05, false)
  const sw5 = findSwings(bars, len)
  const sw3 = findSwings(bars, 3)
  const newsSorted = [...news].filter(Number.isFinite).sort((a, b) => a - b)
  const ctx = {
    intraday,
    newsNear: (k) => {
      const a = bars[k].timestamp - 15 * 6e4, b = bars[k].timestamp + tfMs + 15 * 6e4
      return newsSorted.some(t => t >= a && t <= b)
    },
  }

  // Levels verzamelen
  const levels = []
  let swings = sw5
  if ((tf === 'M15' || tf === 'M30') && htfBars?.length) {
    swings = sw5.filter(s => htfConfirmed(s, bars, htfBars, atr))
  }
  for (const s of swings) levels.push({ key: s.type === 'high' ? 'SH' : 'SL', price: s.price, side: s.type, from: s.confirmed + 1, until: n - 1, origin: s.i, rank: 1 })
  if (intraday || tf === 'H4') for (const l of timeLevels(bars, ti)) levels.push(l)
  for (const type of ['high', 'low']) { // EQH/EQL: twee 5-candle-swings binnen 0,1 ATR
    const list = sw5.filter(s => s.type === type)
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length && list[b].i - list[a].i <= 80; b++) {
        if (Math.abs(list[a].price - list[b].price) > 0.1 * atr[list[b].i]) continue
        const price = type === 'high' ? Math.max(list[a].price, list[b].price) : Math.min(list[a].price, list[b].price)
        levels.push({ key: type === 'high' ? 'EQH' : 'EQL', price, side: type, from: list[b].confirmed + 1, until: n - 1, origin: list[a].i, to: list[b].i, rank: 2 })
      }
    }
  }

  // Sweeps per level
  const raw = []
  for (const lv of levels) {
    const r = resolveLevel(bars, ti, lv, ctx)
    lv.at = r?.at ?? null
    lv.result = r?.kind ?? null
    if (r?.kind === 'sweep') raw.push({ side: lv.side, price: lv.price, i: r.at, closeBack: r.closeBack, late: r.late, key: lv.key, rank: lv.rank })
  }
  for (const u of userLevels) {
    if (!(u?.price > 0)) continue
    levels.push({ key: 'EIGEN', price: u.price, side: 'both', from: 0, until: n - 1, rank: LEVEL_RANK.EIGEN, label: u.label, user: true })
    for (const ev of userLevelEvents(bars, ti, u.price, ctx, atr)) raw.push({ side: ev.side, price: u.price, i: ev.at, closeBack: ev.closeBack, late: ev.late, key: 'EIGEN', rank: LEVEL_RANK.EIGEN })
  }

  // Eén sweep per (candle, kant): het hoogst gerangschikte level, de rest erbij als `also`
  const byBar = new Map()
  for (const s of raw.sort((a, b) => b.rank - a.rank || a.closeBack - b.closeBack)) {
    const k = `${s.i}:${s.side}`
    const cur = byBar.get(k)
    if (!cur) { byBar.set(k, { ...s, also: [] }); continue }
    const name = levelName(s.key)
    if (name !== levelName(cur.key) && !cur.also.includes(name)) cur.also.push(name)
  }
  // Sweeps aan dezelfde kant binnen 2 candles = één liquiditeitsgrab: de candle met de verste prik, het hoogste level als label
  const sweeps = []
  for (const s of [...byBar.values()].sort((a, b) => a.i - b.i)) {
    const prev = sweeps.findLast(x => x.side === s.side)
    if (!prev || s.i - prev.i > 2) { sweeps.push(s); continue }
    const far = (x) => (x.side === 'high' ? bars[x.i].high : -bars[x.i].low)
    const names = [levelName(prev.key), ...prev.also, levelName(s.key), ...s.also]
    const top = s.rank > prev.rank ? s : prev
    const at = far(s) > far(prev) ? s : prev
    Object.assign(prev, { i: at.i, closeBack: at.closeBack, late: at.late, key: top.key, rank: top.rank, price: top.price })
    prev.also = [...new Set(names)].filter(x => x !== levelName(top.key))
  }
  for (const s of sweeps) s.text = `Sweep ${levelName(s.key)}${s.late ? ' (nieuws)' : ''}`

  // Ketens
  const chains = []
  for (const sw of sweeps) {
    const bear = sw.side === 'high'
    const dirOk = (b) => (bear ? b.close < b.open : b.close > b.open)
    const lim = Math.min(n - 1, sw.i + KETEN)
    const steps = [{ n: 1, i: sw.i, text: sw.text }, { n: 2, i: sw.closeBack, text: 'Close terug' }]
    // (a) displacement-leg: eerste leg vanaf de close-terug-candle
    let leg = null
    for (let s = sw.closeBack; s <= lim && !leg; s++) {
      let run = 0, sum = 0, ok = false
      while (run < 3 && s + run <= lim) {
        const b = bars[s + run], range = b.high - b.low, body = Math.abs(b.close - b.open)
        if (!dirOk(b) || range <= 0 || body / range < 0.5 || (intraday && isRollover(ti[s + run].nl))) break
        sum += body; run++
        if (sum >= 2 * avgBody[s] || (run === 1 && isDisplacement(bars, s, avgBody))) ok = true
      }
      if (ok) leg = { start: s, end: s + run - 1 }
    }
    if (leg) steps.push({ n: 3, i: leg.start, end: leg.end, text: leg.end > leg.start ? `Displacement (${leg.end - leg.start + 1})` : 'Displacement' })
    // (b) MSS: close voorbij de laatste 3-candle-swing aan de andere kant, gevormd na de vorige swing en vóór de sweep.
    //     Is die er niet (de sweep-candle zelf maakt de low/high ongeldig als swing), dan het begin van de beweging
    //     naar de sweep: de laagste low / hoogste high sinds de vorige swing. De MSS-close telt vanaf de leg.
    let mss = -1, ref = null
    if (leg) {
      const prevSame = sw3.filter(s => s.type === sw.side && s.i < sw.i).at(-1)
      const start = prevSame ? prevSame.i + 1 : Math.max(0, sw.i - 30)
      ref = sw3.filter(s => s.type === (bear ? 'low' : 'high') && s.i >= start && s.i < sw.i && s.confirmed < Math.max(sw.i, leg.start)).at(-1) || null
      if (!ref && sw.i - start >= 1) {
        let x = start
        for (let q = start; q < sw.i; q++) if (bear ? bars[q].low < bars[x].low : bars[q].high > bars[x].high) x = q
        ref = { i: x, price: bear ? bars[x].low : bars[x].high, origin: true }
      }
      if (ref) {
        let broken = false // structuur al eerder gebroken (close voorbij vóór de sweep) = geen MSS
        for (let q = ref.i + 1; q < sw.i; q++) if (bear ? bars[q].close < ref.price : bars[q].close > ref.price) broken = true
        if (!broken) {
          for (let k = leg.start; k <= Math.min(lim, leg.end + 3); k++) {
            if (bear ? bars[k].close < ref.price : bars[k].close > ref.price) { mss = k; break }
          }
        }
      }
    }
    if (mss >= 0) steps.push({ n: 4, i: mss, text: 'MSS', from: ref.i, price: ref.price })
    // (c) FVG uit de leg
    if (mss >= 0) {
      const fvg = rawFvgs.find(g => g.dir === (bear ? 'bear' : 'bull') && g.i >= leg.start && g.i <= leg.end + 1)
      if (fvg) steps.push({ n: 5, i: fvg.i, text: 'FVG', fvg })
    }
    const complete = steps.length === 5
    const live = !complete && lim >= n - 1
    if (!complete && !live && mss < 0 && !keepAll) continue // zonder MSS en niet meer bezig = weg
    let venster = true, ma = false
    if (intraday) {
      const cand = [sw.i, mss >= 0 ? mss : null].filter(x => x != null).filter(i => inWindow(ti[i].nl))
      venster = cand.length > 0
      ma = venster && cand.every(i => ti[i].nl.wd === 'Mon')
    }
    chains.push({ dir: bear ? 'bear' : 'bull', steps, complete, price: sw.price, rank: sw.rank, key: sw.key, label: levelName(sw.key), also: sw.also, late: !!sw.late, venster, ma, sweep: sw.i, mss: mss >= 0 ? mss : null, leg })
  }

  // Eén keten per (richting, MSS) of, onvolledig, per (richting, sweep): het hoogste level wint
  const best = new Map()
  for (const c of chains) {
    const k = c.complete ? `${c.dir}:m${c.mss}` : `${c.dir}:s${c.sweep}`
    const cur = best.get(k)
    if (!cur) { best.set(k, c); continue }
    const [win, lose] = c.rank > cur.rank ? [c, cur] : [cur, c]
    for (const x of [lose.label, ...lose.also]) if (x !== win.label && !win.also.includes(x)) win.also.push(x)
    best.set(k, win)
  }
  const out = [...best.values()].sort((a, b) => a.sweep - b.sweep)

  // Indexen terug naar de volledige reeks
  const sh = (i) => (i == null ? i : i + offset)
  return {
    fvgs: fvgs.map(f => ({ ...f, i: sh(f.i), end: sh(f.end), last: sh(f.last) })),
    levels: levels.map(l => ({ ...l, from: sh(l.from), until: sh(l.until), at: sh(l.at), origin: sh(l.origin), to: sh(l.to) })),
    sweeps: sweeps.map(s => ({ ...s, i: sh(s.i), closeBack: sh(s.closeBack) })),
    chains: out.map(c => ({
      ...c, sweep: sh(c.sweep), mss: sh(c.mss), mssTs: c.mss != null ? bars[c.mss].timestamp : null,
      leg: c.leg ? { start: sh(c.leg.start), end: sh(c.leg.end) } : null,
      steps: c.steps.map(s => ({ ...s, i: sh(s.i), end: sh(s.end), from: sh(s.from) })),
    })),
  }
}

/**
 * DXY-spiegel: heeft DXY in de andere richting een keten met een MSS binnen ±1 candle van de MSS van het paar?
 * (DXY-keten met MSS telt, ook als daar geen FVG uit kwam: het gaat om de structuurbreuk op hetzelfde moment.)
 */
export function dxyMirror(chain, pairBars, dxyChains, tf) {
  if (chain?.mss == null || !dxyChains?.length) return false
  const t = pairBars[chain.mss]?.timestamp
  if (t == null) return false
  return dxyChains.some(c => c.dir !== chain.dir && c.mssTs != null && Math.abs(c.mssTs - t) <= tfMsOf(tf))
}
