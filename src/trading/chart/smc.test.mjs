// Unittests voor het Hypex-model (nepcandles). Draaien: node src/trading/chart/smc.test.mjs
import { analyze, resolveLevel, inWindow, isRollover, nlTime } from './smc.js'
import assert from 'node:assert/strict'
// Nepcandles: M15 vanaf di 8 dec 2026 13:00 UTC (= 14:00 NL)
const T0 = Date.parse('2026-12-08T13:00:00Z'), M = 9e5
const mk = (rows, t0 = T0) => rows.map(([o, h, l, c], i) => ({ timestamp: t0 + i * M, open: o, high: h, low: l, close: c }))
const flat = (n, p = 100, t0) => mk(Array.from({ length: n }, (_, i) => { const w = i % 2 ? 0.05 : -0.05; return [p, p + 0.1, p - 0.1, p + w] }), t0)
const ti = (bars) => bars.map(b => ({ nl: nlTime(b.timestamp) }))
const ctxNo = { intraday: true, newsNear: () => false }, ctxNews = { intraday: true, newsNear: () => true }
let ok = 0; const t = (name, fn) => { fn(); ok++; console.log('ok', name) }

t('sweep: prik + close terug in dezelfde candle', () => {
  const b = flat(10); b[5] = { ...b[5], high: 100.5, close: 99.98 }
  assert.equal(resolveLevel(b, ti(b), { side: 'high', price: 100.3, from: 0 }, ctxNo).kind, 'sweep')
})
t('close voorbij, volgende candle terug, geen nieuws = break', () => {
  const b = flat(10); b[5] = { ...b[5], high: 100.5, close: 100.4 }; b[6] = { ...b[6], close: 100.0 }
  assert.equal(resolveLevel(b, ti(b), { side: 'high', price: 100.3, from: 0 }, ctxNo).kind, 'break')
})
t('nieuws: close terug binnen 2 candles = late sweep', () => {
  const b = flat(10); b[5] = { ...b[5], high: 100.5, close: 100.4 }; b[6] = { ...b[6], high: 100.45, close: 100.35 }; b[7] = { ...b[7], close: 100.0 }
  const r = resolveLevel(b, ti(b), { side: 'high', price: 100.3, from: 0 }, ctxNews)
  assert.equal(r.kind, 'sweep'); assert.equal(r.late, true); assert.equal(r.closeBack, 7)
})
t('nieuws: pas na 3 candles terug = break', () => {
  const b = flat(10); for (const k of [5, 6, 7]) b[k] = { ...b[k], high: 100.5, close: 100.4 }; b[8] = { ...b[8], close: 100 }
  assert.equal(resolveLevel(b, ti(b), { side: 'high', price: 100.3, from: 0 }, ctxNews).kind, 'break')
})
t('rollover 23:00–01:00 telt niet', () => {
  const b = flat(10, 100, Date.parse('2026-12-08T21:00:00Z')) // 22:00 NL
  b[5] = { ...b[5], high: 100.5, close: 99.98 } // 23:15 NL
  assert.equal(resolveLevel(b, ti(b), { side: 'high', price: 100.3, from: 0 }, ctxNo).kind, 'rollover')
})
t('venster: London 09–12, NY 14:00–17:30, niet in het weekend', () => {
  const at = (iso) => inWindow(nlTime(Date.parse(iso)))
  assert.equal(at('2026-12-08T08:30:00Z'), true) // 09:30 NL
  assert.equal(at('2026-12-08T11:15:00Z'), false) // 12:15
  assert.equal(at('2026-12-08T16:15:00Z'), true) // 17:15
  assert.equal(at('2026-12-08T16:30:00Z'), false) // 17:30
  assert.equal(at('2026-12-12T09:00:00Z'), false) // za
  assert.equal(isRollover(nlTime(Date.parse('2026-12-08T22:30:00Z'))), true)
})

// Volledige bear-keten: oploop, swing low, hogere high, sweep van een eigen level, 2-candle leg, MSS, FVG
function bearChain(t0 = T0, legTwo = true) {
  const r = []
  for (let i = 0; i < 25; i++) r.push([100 + i * 0.01, 100.06 + i * 0.01, 99.98 + i * 0.01, 100.01 + i * 0.01 + (i % 2 ? 0.02 : -0.02)])
  // swing high ~100.35, dip naar 100.10 (swing low), weer op
  r.push([100.25, 100.35, 100.22, 100.30], [100.30, 100.31, 100.20, 100.22], [100.22, 100.23, 100.12, 100.14], [100.14, 100.16, 100.10, 100.13], [100.13, 100.20, 100.12, 100.18], [100.18, 100.26, 100.17, 100.24], [100.24, 100.30, 100.22, 100.28], [100.28, 100.32, 100.25, 100.30])
  // sweep: prik door 100.40 (eigen level), close terug onder
  r.push([100.30, 100.45, 100.29, 100.33])
  if (legTwo) r.push([100.33, 100.34, 100.20, 100.21], [100.21, 100.22, 100.02, 100.03]) // leg van 2: elk ~0,12/0,18 body
  else r.push([100.33, 100.34, 100.00, 100.01])
  r.push([100.03, 100.06, 99.95, 99.97], [99.97, 100.05, 99.94, 100.0], [100.0, 100.04, 99.95, 99.99], [99.99, 100.03, 99.94, 100.0])
  return mk(r, t0)
}
t('2-candle displacement-leg → complete keten, volgorde 1≤2≤3≤4, FVG in de leg', () => {
  const b = bearChain()
  const r = analyze(b, { tf: 'M15', userLevels: [{ price: 100.40 }] })
  const c = r.chains.find(x => x.complete && x.dir === 'bear')
  assert.ok(c, 'geen complete keten: ' + JSON.stringify(r.chains.map(x => x.steps.map(s => s.n))))
  const [s1, s2, s3, s4, s5] = c.steps
  assert.ok(s1.i <= s2.i && s2.i <= s3.i && s3.i <= s4.i)
  assert.equal(c.leg.end - c.leg.start + 1, 2)
  assert.ok(s5.i >= c.leg.start && s5.i <= c.leg.end + 1)
  assert.equal(c.key, 'EIGEN')
})
t('dedupe: twee levels in dezelfde candle = één sweep/keten met het hoogste level', () => {
  const b = bearChain()
  const r = analyze(b, { tf: 'M15', userLevels: [{ price: 100.40 }, { price: 100.38 }] })
  const s = r.sweeps.filter(x => x.side === 'high' && x.i === 33)
  assert.equal(s.length, 1)
  assert.equal(r.chains.filter(x => x.dir === 'bear' && x.complete).length, 1)
})
t('sessiefilter: keten om 14:15 NL = venster, om 19:00 NL = buiten venster', () => {
  const inside = analyze(bearChain(Date.parse('2026-12-08T13:15:00Z') - 33 * M), { tf: 'M15', userLevels: [{ price: 100.40 }] }).chains.find(x => x.complete)
  assert.equal(inside.venster, true)
  const out = analyze(bearChain(Date.parse('2026-12-08T18:00:00Z') - 33 * M), { tf: 'M15', userLevels: [{ price: 100.40 }] }).chains.find(x => x.complete)
  assert.equal(out.venster, false)
  const h4 = analyze(bearChain(Date.parse('2026-12-08T18:00:00Z') - 33 * M), { tf: 'H4', userLevels: [{ price: 100.40 }] }).chains.find(x => x.complete)
  assert.equal(h4?.venster ?? true, true) // geen filter op H4
})
t('displacement ná de MSS telt niet (MSS vóór de leg)', () => {
  const b = bearChain()
  // sweep-candle sluit al onder de swing low, leg komt pas later → geen MSS binnen de leg
  b[33] = { ...b[33], close: 100.05, low: 100.04 }
  const r = analyze(b, { tf: 'M15', userLevels: [{ price: 100.40 }] })
  assert.ok(!r.chains.some(c => c.complete && c.steps[3] && c.steps[3].i < c.steps[2].i))
})
console.log(`\n${ok} tests geslaagd`)
