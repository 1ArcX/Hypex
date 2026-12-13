import { BULLISH, BEARISH, luxAnalyze, mtfLevels } from './lux'
import { analyze as modelAnalyze, dxyMirror, levelName } from './smc'

// Tekent de SMC-indicator (stijl van de bekende TradingView-indicator) in groep 'smc'.
// Alles wordt elke keer opnieuw berekend uit de candles op de grafiek.

const PALETTE = {
  colored: {
    bull: '#089981', bear: '#F23645',
    iobBull: '#3179f5', iobBear: '#f77c80', sobBull: '#1848cc', sobBear: '#b22833',
    fvgBull: '#00ff68', fvgBear: '#ff0008',
    premium: '#F23645', eq: '#878b94', discount: '#089981', mtf: '#2157f3',
  },
  mono: {
    bull: '#b2b5be', bear: '#5d606b',
    iobBull: '#b2b5be', iobBear: '#5d606b', sobBull: '#b2b5be', sobBear: '#5d606b',
    fvgBull: '#b2b5be', fvgBear: '#5d606b',
    premium: '#5d606b', eq: '#878b94', discount: '#b2b5be', mtf: '#878b94',
  },
}
const MODEL = '#a78bfa', SWEEP = '#facc15', GREY = '#8b8b93', SESSION = '#94a3b8'
const INTRADAY = new Set(['M15', 'M30', 'H1', 'H4'])
const HISTORY = 500 // historische structuur alleen in de laatste candles (anders duizenden lijnen)

/**
 * ctx (optioneel): { userLevels: [{price,label}], news: [ms], htfBars (H1 bij M15/M30),
 *                    dxy: { bars, htfBars, userLevels } (alleen bij EURUSD/GBPUSD) }
 */
export function drawSmc(chart, s, tfKey, ctx = {}) {
  chart.removeOverlay({ groupId: 'smc' })
  if (!s?.on) return null
  const data = chart.getDataList()
  if (data.length < 20) return null
  const P = PALETTE[s.style] || PALETTE.colored
  const r = luxAnalyze(data)
  const last = data.length - 1
  const ts = (i) => data[Math.max(0, Math.min(last, i))].timestamp
  const pt = (i, value) => ({ timestamp: ts(i), value })
  const add = (name, points, extendData, z = 0) => chart.createOverlay({ name, groupId: 'smc', lock: true, zLevel: z, points, extendData })
  const present = s.mode === 'present'
  const recent = (i) => last - i <= HISTORY

  // Premium / Equilibrium / Discount (onderop)
  const t = r.trailing
  if (s.pd && t?.top != null && t.bottom != null && t.top > t.bottom) {
    const from = Math.max(t.ti, t.bi), top = t.top, bot = t.bottom
    add('luxBox', [pt(from, top), pt(last, 0.95 * top + 0.05 * bot)], { color: P.premium, alpha: 0.12, extend: true, text: 'Premium', textColor: P.premium }, -1)
    add('luxBox', [pt(from, 0.525 * top + 0.475 * bot), pt(last, 0.525 * bot + 0.475 * top)], { color: P.eq, alpha: 0.12, extend: true, text: 'Equilibrium', textAlign: 'right', textColor: P.eq }, -1)
    add('luxBox', [pt(from, 0.95 * bot + 0.05 * top), pt(last, bot)], { color: P.discount, alpha: 0.12, extend: true, text: 'Discount', textColor: P.discount }, -1)
  }

  // Order blocks (intern + swing), alleen die nog niet geraakt zijn
  const obs = (list, count, bull, bear) => list.filter(o => o.end == null).slice(0, count).forEach(o => {
    add('luxBox', [pt(o.i, o.top), pt(last, o.bottom)], { color: o.bias === BULLISH ? bull : bear, alpha: 0.2, border: 0.35, extend: true }, -1)
  })
  if (s.iob) obs(r.iobs, s.iobCount ?? 5, P.iobBull, P.iobBear)
  if (s.sob) obs(r.sobs, s.sobCount ?? 5, P.sobBull, P.sobBear)

  // FVG's: twee helften (zoals de indicator), weg zodra gevuld
  if (s.fvg) {
    for (const g of r.fvgs.filter(x => x.end == null && (present ? last - x.i <= 100 : recent(x.i)))) {
      const c = g.bias === BULLISH ? P.fvgBull : P.fvgBear
      add('luxBox', [pt(g.i, g.top), pt(Math.min(last, g.i + 2), g.bottom)], { color: c, alpha: 0.28, mid: true }, -1)
    }
  }

  // Structuur: intern gestippeld, swing doorgetrokken; label in het midden
  const pass = (st, filter) => filter === 'all' || (filter === 'bos' ? st.tag === 'BOS' : st.tag === 'CHoCH')
  for (const internal of [true, false]) {
    if (internal ? !s.internal : !s.swing) continue
    let list = r.structures.filter(st => st.internal === internal && pass(st, internal ? s.internalFilter : s.swingFilter))
    list = present ? list.slice(-1) : list.filter(st => recent(st.to))
    for (const st of list) {
      const c = st.bias === BULLISH ? P.bull : P.bear
      add('luxLine', [pt(st.from, st.price), pt(st.to, st.price)], { color: c, style: internal ? 'dashed' : 'solid', text: st.tag, above: st.bias === BULLISH, fontSize: internal ? 9 : 11 })
    }
  }

  // Swing-punten HH / HL / LH / LL
  if (s.swingLabels) {
    const pts = present ? r.swingPoints.slice(-4) : r.swingPoints.filter(p => recent(p.i))
    for (const p of pts) add('luxLabel', [pt(p.i, p.price)], { text: p.text, color: p.high ? P.bear : P.bull, above: p.high })
  }

  // Gelijke toppen / bodems
  if (s.eq) {
    const list = present ? r.eqs.slice(-2) : r.eqs.filter(e => recent(e.to))
    for (const e of list) {
      const c = e.type === 'EQH' ? P.bear : P.bull
      add('luxLine', [pt(e.from, e.price1), pt(e.to, e.price2)], { color: c, style: 'dotted', text: e.type, above: e.type === 'EQH' })
    }
  }

  // Strong / Weak High en Low
  if (s.strongWeak && t?.top != null) {
    add('luxLine', [pt(t.ti, t.top)], { color: P.bear, extend: true, text: r.swingBias === BEARISH ? 'Strong High' : 'Weak High', textAt: 'right', above: true })
    add('luxLine', [pt(t.bi, t.bottom)], { color: P.bull, extend: true, text: r.swingBias === BULLISH ? 'Strong Low' : 'Weak Low', textAt: 'right', above: false })
  }

  // Vorige dag / week / maand
  for (const l of mtfLevels(data)) {
    if (!s[`p${l.tf.toLowerCase()}l`]) continue
    if (l.tf === 'D' && !INTRADAY.has(tfKey)) continue
    if (l.tf === 'W' && !(INTRADAY.has(tfKey) || tfKey === 'D')) continue
    if (l.tf === 'M' && (tfKey === 'M' || tfKey === 'W')) continue
    add('luxLine', [pt(l.i, l.price)], { color: P.mtf, extend: true, text: l.key, textAt: 'right', above: l.key.endsWith('H') })
  }

  // Hypex-model: sessie-/maandag-levels, sweeps (✕) en de keten 1–5
  let m = null
  if (s.model || s.sweeps || s.sessions || s.monday) {
    const opts = { tf: tfKey, userLevels: ctx.userLevels || [], news: ctx.news || [], htfBars: ctx.htfBars || null }
    m = modelAnalyze(data, opts)
    if (ctx.dxy?.bars?.length) {
      const dx = modelAnalyze(ctx.dxy.bars, { ...opts, userLevels: ctx.dxy.userLevels || [], htfBars: ctx.dxy.htfBars || null })
      for (const c of m.chains) c.dxy = dxyMirror(c, data, dx.chains, tfKey)
    }
    // Asia / London / maandag: lijn vanaf het einde van de sessie tot hij geraakt wordt of de dag om is
    const kinds = { AsH: 'sessions', AsL: 'sessions', LoH: 'sessions', LoL: 'sessions', MoH: 'monday', MoL: 'monday' }
    for (const l of m.levels) {
      const on = kinds[l.key]
      if (!on || !s[on] || l.from == null || !recent(l.from)) continue
      const end = l.at ?? l.until
      if (present && end < last) continue
      add('luxLine', [pt(l.from, l.price), pt(end, l.price)], { color: SESSION, style: on === 'monday' ? 'dashed' : 'dotted', text: l.key, textAt: 'right', above: l.side === 'high', fontSize: 9 })
    }
    const chainBars = new Set()
    if (s.model) {
      const done = m.chains.filter(c => c.complete).slice(-6)
      const rest = m.chains.filter(c => !c.complete).slice(-3)
      for (const c of [...done, ...rest]) {
        const side = c.dir === 'bear' ? 'high' : 'low'
        const color = c.complete && c.venster ? MODEL : GREY
        const rows = {}
        for (const st of c.steps) {
          const row = rows[st.i] = (rows[st.i] ?? -1) + 1
          let text = st.text
          if (st.n === 1 && !c.venster) text += ' · buiten venster'
          else if (st.n === 1 && c.ma) text += ' · ma'
          if (st.n === 4 && c.dxy) text += ' · DXY ✓'
          if (st.n === 4 && !c.complete) text += ' · geen FVG'
          add('smcMark', [pt(st.i, side === 'high' ? data[st.i].high : data[st.i].low)], { badge: st.n, text, color, side, row: row + 1 })
          chainBars.add(st.i)
        }
      }
    }
    if (s.sweeps) {
      for (const sw of m.sweeps.filter(x => last - x.i <= 200).slice(-10)) {
        if (chainBars.has(sw.i)) continue
        add('smcMark', [pt(sw.i, sw.side === 'high' ? data[sw.i].high : data[sw.i].low)], { text: sw.key === 'EIGEN' ? '✕ eigen' : '✕', color: SWEEP, side: sw.side, row: 1 })
      }
    }
  }
  return { lux: r, model: m }
}

/** Korte samenvatting van wat er in beeld staat (voor coach-feedback). */
export function summarizeSmc(res, data, from, to) {
  if (!res?.lux) return null
  const T = (i) => (i == null || !data[i] ? null : new Date(data[i].timestamp).toISOString())
  const inView = (i) => i != null && i >= from && i <= to
  const r = res.lux
  return {
    structuur: r.structures.filter(x => inView(x.to) || inView(x.from)).map(x => ({ soort: x.internal ? 'intern' : 'swing', tag: x.tag, richting: x.bias > 0 ? 'bull' : 'bear', prijs: x.price, van: T(x.from), breuk: T(x.to) })),
    order_blocks: [...r.iobs.map(o => ({ ...o, soort: 'intern' })), ...r.sobs.map(o => ({ ...o, soort: 'swing' }))].filter(o => o.end == null && inView(o.i)).map(o => ({ soort: o.soort, richting: o.bias > 0 ? 'bull' : 'bear', top: o.top, bodem: o.bottom, candle: T(o.i) })),
    fvgs: r.fvgs.filter(g => g.end == null && inView(g.i)).map(g => ({ richting: g.bias > 0 ? 'bull' : 'bear', top: g.top, bodem: g.bottom, candle: T(g.i) })),
    eqh_eql: r.eqs.filter(e => inView(e.to)).map(e => ({ soort: e.type, van: T(e.from), tot: T(e.to), prijs: e.price2 })),
    trailing: r.trailing ? { top: r.trailing.top, top_candle: T(r.trailing.ti), bodem: r.trailing.bottom, bodem_candle: T(r.trailing.bi), swing_trend: r.swingBias > 0 ? 'bull' : r.swingBias < 0 ? 'bear' : 'geen' } : null,
    model: res.model ? res.model.chains.filter(c => c.steps.some(st => inView(st.i))).map(c => ({
      richting: c.dir, compleet: c.complete, level: c.label, level_rank: c.rank, ook_geveegd: c.also,
      venster: c.venster ? (c.ma ? 'ma' : 'ja') : 'buiten venster', dxy_spiegel: !!c.dxy, late_sweep: c.late,
      stappen: c.steps.map(st => `${st.n} ${st.text} @ ${T(st.i)}`),
    })) : null,
    sweeps: res.model ? res.model.sweeps.filter(x => inView(x.i)).map(x => ({ label: x.text, prijs: x.price, candle: T(x.i), ook: x.also })) : null,
    sessie_levels: res.model ? res.model.levels.filter(l => /^(As|Lo|Mo)/.test(l.key) && (inView(l.from) || inView(l.at))).map(l => ({ level: l.key, prijs: l.price, vanaf: T(l.from), uitkomst: l.result, bij: T(l.at) })) : null,
    eigen_levels: res.model ? res.model.levels.filter(l => l.user).map(l => ({ prijs: l.price, label: l.label || levelName(l.key) })) : null,
  }
}
