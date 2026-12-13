// Smart Money Concepts zoals de bekende TradingView-indicator: zelfde opbouw, zelfde regels, eigen code.
// Loopt candle voor candle door de reeks (zoals Pine), alleen markeren, geen signalen.
//
// - legs: een candle `size` terug is een top als zijn high hoger is dan de `size` candles erna
//   (swing = 50, intern = 5, gelijke toppen/bodems = 3)
// - structuur: close kruist de laatste top/bodem → BOS (met de trend mee) of CHoCH (trend draait)
// - order block: bij een breuk de candle met de laagste low (bull) / hoogste high (bear) tussen pivot en breuk;
//   candles met range ≥ 2× ATR(200) tellen omgedraaid; weg zodra de prijs er doorheen gaat
// - EQH/EQL: twee pivots (size 3) binnen 0,1 × ATR(200)
// - FVG: gat tussen candle 1 en 3, middelste candle sluit erbuiten en is groter dan 2× de gemiddelde body-%; weg als gevuld
// - Strong/Weak High/Low + Premium/Equilibrium/Discount uit de laatste swing-top en -bodem
// - vorige dag/week/maand high-low (handelsdag start 17:00 New York)

export const BULLISH = 1, BEARISH = -1

// Standaard = wat de cursus gebruikt (coach-review 13 dec 2026). FVG staat bewust aan (bij de indicator standaard uit).
export const SMC_DEFAULT = {
  on: true,
  mode: 'historical', // 'historical' | 'present'
  style: 'colored', // 'colored' | 'mono'
  internal: false, internalFilter: 'all', // 'all' | 'bos' | 'choch'
  swing: true, swingFilter: 'all',
  swingLabels: false,
  strongWeak: false,
  iob: false, iobCount: 5,
  sob: false, sobCount: 5,
  eq: true,
  fvg: true,
  pdl: true, pwl: true, pml: false,
  pd: false,
  model: true, sweeps: true, // Hypex-model 1–5 en sweeps
  sessions: true, monday: true, // Asia/London-sessie en maandag high/low
}

const nyFmt = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }) : null
function tradingDay(ts) {
  const parts = nyFmt.formatToParts(new Date(ts + 7 * 3600000))
  const get = (t) => parts.find(p => p.type === t)?.value
  return { day: `${get('year')}-${get('month')}-${get('day')}`, month: `${get('year')}-${get('month')}`, wd: get('weekday') }
}

/** Vorige dag/week/maand high-low met de candle waar het extreem lag. */
export function mtfLevels(bars) {
  if (!nyFmt || bars.length < 2) return []
  const per = { D: [], W: [], M: [] }
  let prevDay = null
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], { day, month, wd } = tradingDay(b.timestamp)
    const newDay = day !== prevDay
    const keys = { D: day, W: null, M: month }
    for (const tf of ['D', 'W', 'M']) {
      const list = per[tf], cur = list.at(-1)
      const isNew = tf === 'W' ? (!cur || (newDay && wd === 'Mon')) : (!cur || cur.key !== keys[tf])
      if (isNew) list.push({ key: keys[tf], high: b.high, hi: i, low: b.low, li: i, start: i })
      else {
        if (b.high > cur.high) { cur.high = b.high; cur.hi = i }
        if (b.low < cur.low) { cur.low = b.low; cur.li = i }
      }
    }
    prevDay = day
  }
  const out = []
  for (const tf of ['D', 'W', 'M']) {
    const p = per[tf].at(-2)
    if (!p) continue
    out.push({ tf, key: `P${tf}H`, price: p.high, i: p.hi }, { tf, key: `P${tf}L`, price: p.low, i: p.li })
  }
  return out
}

function newPivot() { return { level: null, last: null, i: null, crossed: false } }

/**
 * bars: [{ timestamp, open, high, low, close }] oud → nieuw.
 * → { structures, swingPoints, iobs, sobs, eqs, fvgs, trailing, swingBias, internalBias }
 */
export function luxAnalyze(bars, { swingSize = 50, internalSize = 5, eqSize = 3, eqThreshold = 0.1 } = {}) {
  const n = bars.length
  const out = { structures: [], swingPoints: [], iobs: [], sobs: [], eqs: [], fvgs: [], trailing: null, swingBias: 0, internalBias: 0 }
  if (n < 10) return out

  // ATR(200) (RMA) en omgedraaide highs/lows voor candles met hoge volatiliteit
  const atr = new Array(n)
  let a = 0
  for (let i = 0; i < n; i++) {
    const b = bars[i], p = bars[i - 1]
    const tr = p ? Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)) : b.high - b.low
    a = i < 200 ? (a * i + tr) / (i + 1) : (a * 199 + tr) / 200
    atr[i] = a
  }
  const pHigh = bars.map((b, i) => (b.high - b.low >= 2 * atr[i] ? b.low : b.high))
  const pLow = bars.map((b, i) => (b.high - b.low >= 2 * atr[i] ? b.high : b.low))

  const legs = { [swingSize]: 0, [internalSize]: 0, [eqSize]: 0 }
  const legChange = (i, size) => {
    if (i < size) return 0
    const j = i - size
    let hh = -Infinity, ll = Infinity
    for (let k = j + 1; k <= i; k++) { if (bars[k].high > hh) hh = bars[k].high; if (bars[k].low < ll) ll = bars[k].low }
    const prev = legs[size]
    let leg = prev
    if (bars[j].high > hh) leg = BEARISH
    else if (bars[j].low < ll) leg = BULLISH
    legs[size] = leg
    return leg !== prev ? leg : 0 // BEARISH = nieuwe top op j, BULLISH = nieuwe bodem op j
  }

  const swingHigh = newPivot(), swingLow = newPivot(), intHigh = newPivot(), intLow = newPivot(), eqHigh = newPivot(), eqLow = newPivot()
  const trail = { top: null, ti: null, bottom: null, bi: null }
  let swingBias = 0, internalBias = 0
  let cumDelta = 0

  const storeOb = (list, pivot, i, bias) => {
    if (pivot.i == null || pivot.i >= i) return
    let idx = pivot.i
    for (let k = pivot.i; k < i; k++) {
      if (bias === BULLISH ? pLow[k] < pLow[idx] : pHigh[k] > pHigh[idx]) idx = k
    }
    list.unshift({ bias, i: idx, top: pHigh[idx], bottom: pLow[idx], end: null, at: i })
  }

  for (let i = 0; i < n; i++) {
    const b = bars[i]

    // Trailing extremes (voor Strong/Weak en Premium/Discount)
    if (trail.top == null || b.high > trail.top) { trail.top = b.high; trail.ti = i }
    if (trail.bottom == null || b.low < trail.bottom) { trail.bottom = b.low; trail.bi = i }

    // Pivots: swing, intern, gelijk
    for (const [size, hi, lo, kind] of [[swingSize, swingHigh, swingLow, 'swing'], [internalSize, intHigh, intLow, 'internal'], [eqSize, eqHigh, eqLow, 'eq']]) {
      const ch = legChange(i, size)
      if (!ch) continue
      const j = i - size
      const isHigh = ch === BEARISH
      const p = isHigh ? hi : lo
      const price = isHigh ? bars[j].high : bars[j].low
      if (kind === 'eq') {
        if (p.level != null && Math.abs(p.level - price) < eqThreshold * atr[i]) {
          out.eqs.push({ type: isHigh ? 'EQH' : 'EQL', from: p.i, to: j, price1: p.level, price2: price })
        }
      }
      p.last = p.level; p.level = price; p.crossed = false; p.i = j
      if (kind === 'swing') {
        if (isHigh) { trail.top = price; trail.ti = j; for (let k = j + 1; k <= i; k++) if (bars[k].high > trail.top) { trail.top = bars[k].high; trail.ti = k } }
        else { trail.bottom = price; trail.bi = j; for (let k = j + 1; k <= i; k++) if (bars[k].low < trail.bottom) { trail.bottom = bars[k].low; trail.bi = k } }
        if (p.last != null) out.swingPoints.push({ i: j, price, text: isHigh ? (price > p.last ? 'HH' : 'LH') : (price < p.last ? 'LL' : 'HL'), high: isHigh })
      }
    }

    // Structuur: close kruist de laatste top/bodem
    const prevClose = i ? bars[i - 1].close : b.close
    for (const internal of [true, false]) {
      const hi = internal ? intHigh : swingHigh, lo = internal ? intLow : swingLow
      const bias = internal ? internalBias : swingBias
      const okHi = !internal || hi.level !== swingHigh.level
      const okLo = !internal || lo.level !== swingLow.level
      if (hi.level != null && !hi.crossed && okHi && b.close > hi.level && prevClose <= hi.level) {
        out.structures.push({ internal, bias: BULLISH, tag: bias === BEARISH ? 'CHoCH' : 'BOS', from: hi.i, to: i, price: hi.level })
        hi.crossed = true
        if (internal) internalBias = BULLISH; else swingBias = BULLISH
        storeOb(internal ? out.iobs : out.sobs, hi, i, BULLISH)
      }
      if (lo.level != null && !lo.crossed && okLo && b.close < lo.level && prevClose >= lo.level) {
        out.structures.push({ internal, bias: BEARISH, tag: bias === BULLISH ? 'CHoCH' : 'BOS', from: lo.i, to: i, price: lo.level })
        lo.crossed = true
        if (internal) internalBias = BEARISH; else swingBias = BEARISH
        storeOb(internal ? out.iobs : out.sobs, lo, i, BEARISH)
      }
    }

    // Order blocks die geraakt zijn → weg (high/low als bron)
    for (const list of [out.iobs, out.sobs]) {
      for (const ob of list) {
        if (ob.end != null || i <= ob.at) continue
        if (ob.bias === BULLISH ? b.low < ob.bottom : b.high > ob.top) ob.end = i
      }
    }

    // FVG's
    if (i >= 2) {
      const m = bars[i - 1], f = bars[i - 2]
      const delta = (m.close - m.open) / (m.open * 100)
      cumDelta += Math.abs(delta)
      const threshold = (cumDelta / i) * 2
      if (b.low > f.high && m.close > f.high && delta > threshold) out.fvgs.push({ bias: BULLISH, i: i - 1, top: b.low, bottom: f.high, end: null })
      else if (b.high < f.low && m.close < f.low && -delta > threshold) out.fvgs.push({ bias: BEARISH, i: i - 1, top: f.low, bottom: b.high, end: null })
    }
    for (const g of out.fvgs) {
      if (g.end != null || g.i >= i - 1) continue
      if (g.bias === BULLISH ? b.low < g.bottom : b.high > g.top) g.end = i
    }
  }

  out.trailing = { ...trail }
  out.swingBias = swingBias
  out.internalBias = internalBias
  return out
}
