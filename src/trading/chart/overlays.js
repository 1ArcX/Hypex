import { registerOverlay } from 'klinecharts'
import { digits } from '../useTradingLive'

// Eigen tekentools voor de Hypex-grafiek (KLineChart). Kleur + extra info in overlay.extendData:
// { color, symbol, alert, risk, base, text }.

export const COLORS = ['#a78bfa', '#22d3ee', '#3b82f6', '#f43f5e', '#f472b6', '#facc15', '#e5e7eb']
const FONT = 11
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const colorOf = (o) => o.extendData?.color || COLORS[0]
const alpha = (hex, a) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`

/** Pips (FX), punten (DXY/NAS100) of $ (goud) voor een prijsverschil. */
export function pipText(symbol, diff) {
  const d = Math.abs(diff)
  if (symbol === 'DXY') return `${d.toFixed(3)} pt`
  if (symbol === 'NAS100') return `${d.toFixed(1)} pt`
  if (symbol === 'XAUUSD') return `$${d.toFixed(2)}`
  return `${(d / (/JPY/.test(symbol) ? 0.01 : 0.0001)).toFixed(1)} pips`
}
export const pipsOf = (symbol, diff) => (/JPY/.test(symbol) ? Math.abs(diff) / 0.01 : Math.abs(diff) / 0.0001)
/** Lots = (startbalans × risico%) ÷ (stop-pips × $10), naar beneden afgerond op 0,01. */
export const lotsFor = (base, riskPct, stopPips) => { const p = Math.round(stopPips * 10) / 10; return p > 0 ? Math.floor(Math.round(((base * riskPct) / 100) / (p * 10) * 1e6) / 1e4) / 100 : null }
const isFx = (s) => !['DXY', 'NAS100', 'XAUUSD'].includes(s)
const price = (s, v) => Number(v).toFixed(digits(s))

function label(x, y, text, color, align = 'right') {
  return { type: 'text', ignoreEvent: true, attrs: { x, y, text, align, baseline: 'middle' },
    styles: { color: '#0b0b0f', size: FONT, weight: 600, backgroundColor: color, paddingLeft: 5, paddingRight: 5, paddingTop: 3, paddingBottom: 3, borderRadius: 3 } }
}

let done = false
export function registerHypexOverlays() {
  if (done) return
  done = true

  // Horizontale lijn (over de hele breedte) met prijslabel rechts; 🔔 als er een alert op staat
  registerOverlay({
    name: 'hxHline', totalStep: 2, needDefaultPointFigure: true, needDefaultXAxisFigure: false, needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const y = coordinates[0].y, c = colorOf(overlay), s = overlay.extendData?.symbol
      return [
        { type: 'line', attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] }, styles: { color: c, size: 1, style: overlay.extendData?.alert ? 'dashed' : 'solid' } },
        label(bounding.width - 4, y - 9, `${overlay.extendData?.alert ? '🔔 ' : ''}${price(s, overlay.points[0].value)}`, c),
      ]
    },
  })

  // Horizontale ray (vanaf het punt naar rechts)
  registerOverlay({
    name: 'hxHray', totalStep: 2, needDefaultPointFigure: true, needDefaultXAxisFigure: false, needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const { x, y } = coordinates[0], c = colorOf(overlay), s = overlay.extendData?.symbol
      return [
        { type: 'line', attrs: { coordinates: [{ x, y }, { x: bounding.width, y }] }, styles: { color: c, size: 1, style: overlay.extendData?.alert ? 'dashed' : 'solid' } },
        label(bounding.width - 4, y - 9, `${overlay.extendData?.alert ? '🔔 ' : ''}${price(s, overlay.points[0].value)}`, c),
      ]
    },
  })

  // Alert-level (los van een tekening): gestippelde amber lijn met 🔔 + soort links en de prijs rechts
  registerOverlay({
    name: 'hxAlert', totalStep: 2, needDefaultPointFigure: true, needDefaultXAxisFigure: false, needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const y = coordinates[0].y, s = overlay.extendData?.symbol, c = '#fbbf24'
      return [
        { type: 'line', attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] }, styles: { color: c, size: 1, style: 'dashed', dashedValue: [6, 4] } },
        label(8, y - 9, overlay.extendData?.text || '🔔 Alert', c, 'left'),
        label(bounding.width - 4, y - 9, price(s, overlay.points[0].value), c),
      ]
    },
  })

  // Zone (FVG / order block): rechthoek tussen twee punten
  registerOverlay({
    name: 'hxZone', totalStep: 3, needDefaultPointFigure: true, needDefaultXAxisFigure: true, needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return []
      const [a, b] = coordinates, c = colorOf(overlay)
      const out = [{ type: 'rect', attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) },
        styles: { style: 'stroke_fill', borderStyle: overlay.extendData?.alert ? 'dashed' : 'solid', color: alpha(c, 0.18), borderColor: alpha(c, 0.7), borderSize: 1 } }]
      if (overlay.extendData?.alert) out.push(label(Math.min(a.x, b.x) + 4, Math.min(a.y, b.y) + 10, '🔔', c, 'left'))
      return out
    },
  })

  // Long/short-positie: klik instap, stop, target → stop/target in pips, RR en lots bij je risico
  registerOverlay({
    name: 'hxPosition', totalStep: 4, needDefaultPointFigure: true, needDefaultXAxisFigure: false, needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, bounding }) => {
      if (coordinates.length < 2) return []
      const s = overlay.extendData?.symbol || 'EURUSD'
      const [e, st, tg] = overlay.points
      const x1 = coordinates[0].x, x2 = Math.max(x1 + 140, ...coordinates.map(p => p.x)), w = Math.min(x2, bounding.width) - x1
      const ye = coordinates[0].y, ys = coordinates[1].y
      const long = st.value < e.value
      const out = [{ type: 'rect', attrs: { x: x1, y: Math.min(ye, ys), width: w, height: Math.abs(ys - ye) }, styles: { style: 'fill', color: 'rgba(244,63,94,0.22)' } }]
      const stopDiff = Math.abs(e.value - st.value)
      const stopPips = pipsOf(s, stopDiff)
      const risk = overlay.extendData?.risk ?? 1, base = overlay.extendData?.base ?? 5000
      const lots = isFx(s) ? lotsFor(base, risk, stopPips) : null
      out.push(label(x1 + w - 4, ys + (long ? 10 : -10), `Stop ${pipText(s, stopDiff)}${lots != null ? ` · ${lots.toFixed(2)} lots ($${Math.round(base * risk / 100)})` : ''}`, '#f43f5e'))
      if (coordinates[2] && tg) {
        const yt = coordinates[2].y
        out.push({ type: 'rect', attrs: { x: x1, y: Math.min(ye, yt), width: w, height: Math.abs(yt - ye) }, styles: { style: 'fill', color: 'rgba(34,197,94,0.20)' } })
        const tgDiff = Math.abs(tg.value - e.value)
        out.push(label(x1 + w - 4, yt + (long ? -10 : 10), `Target ${pipText(s, tgDiff)} · RR ${stopDiff ? (tgDiff / stopDiff).toFixed(2) : '—'}`, '#22c55e'))
      }
      out.push({ type: 'line', attrs: { coordinates: [{ x: x1, y: ye }, { x: x1 + w, y: ye }] }, styles: { color: '#e5e7eb', size: 1 } })
      out.push(label(x1 + 4, ye, `${long ? 'Long' : 'Short'} ${price(s, e.value)}`, '#e5e7eb', 'left'))
      return out
    },
  })

  // Meten: prijsverschil (pips/%), aantal candles
  registerOverlay({
    name: 'hxMeasure', totalStep: 3, needDefaultPointFigure: true, needDefaultXAxisFigure: true, needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return []
      const [a, b] = coordinates, [pa, pb] = overlay.points, s = overlay.extendData?.symbol
      const diff = pb.value - pa.value, up = diff >= 0, c = up ? '#22d3ee' : '#f43f5e'
      const bars = Math.abs((pb.dataIndex ?? 0) - (pa.dataIndex ?? 0))
      const pct = pa.value ? (diff / pa.value) * 100 : 0
      return [
        { type: 'rect', attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }, styles: { style: 'fill', color: alpha(c, 0.15) } },
        { type: 'line', attrs: { coordinates: [a, b] }, styles: { color: c, size: 1, style: 'dashed' } },
        label((a.x + b.x) / 2, Math.min(a.y, b.y) - 12, `${up ? '+' : '−'}${pipText(s, diff)} (${up ? '+' : ''}${pct.toFixed(2)}%) · ${bars} bars`, c, 'center'),
      ]
    },
  })

  // Tekst
  registerOverlay({
    name: 'hxText', totalStep: 2, needDefaultPointFigure: true, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => [{
      type: 'text', attrs: { x: coordinates[0].x, y: coordinates[0].y, text: overlay.extendData?.text || 'Tekst', align: 'left', baseline: 'bottom' },
      styles: { color: colorOf(overlay), size: 13, weight: 600, backgroundColor: 'transparent' },
    }],
  })

  // Handelsvenster (lichte band, niet klikbaar) en nieuwsmarkering
  registerOverlay({
    name: 'hxBand', totalStep: 3, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding }) => coordinates.length < 2 ? [] : [{ type: 'rect', ignoreEvent: true,
      attrs: { x: coordinates[0].x, y: 0, width: Math.max(1, coordinates[1].x - coordinates[0].x), height: bounding.height }, styles: { style: 'fill', color: 'rgba(250,204,21,0.06)' } }],
  })
  registerOverlay({
    name: 'hxNews', totalStep: 2, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => [
      { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: coordinates[0].x, y: 0 }, { x: coordinates[0].x, y: bounding.height }] }, styles: { color: 'rgba(244,63,94,0.7)', size: 1, style: 'dashed' } },
      label(coordinates[0].x + 4, 12 + (overlay.extendData?.row || 0) * 22, overlay.extendData?.text || 'Nieuws', '#f43f5e', 'left'),
    ],
  })
}

/** SMC-markeringen (berekend, niet klikbaar, niet opgeslagen). */
let smcDone = false
export function registerSmcOverlays() {
  if (smcDone) return
  smcDone = true
  const small = (x, y, text, color, align = 'left', baseline = 'middle') => ({ type: 'text', ignoreEvent: true, attrs: { x, y, text, align, baseline },
    styles: { color, size: 10, weight: 600, family: SANS, backgroundColor: 'transparent', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 } })

  // ── Stijl van de SMC-indicator: lijnen met tekst in het midden, vlakke boxen, losse labels ──
  // luxLine: punten [van, tot]; extendData { color, style solid|dashed|dotted, text, above, extend, size }
  registerOverlay({
    name: 'luxLine', totalStep: 3, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (!coordinates.length) return []
      const e = overlay.extendData || {}, c = e.color || '#089981'
      const a = coordinates[0], bx = e.extend || coordinates.length < 2 ? bounding.width : coordinates[1].x, by = coordinates[1]?.y ?? a.y
      const dash = e.style === 'dashed' ? [5, 4] : e.style === 'dotted' ? [1, 3] : undefined
      const out = [{ type: 'line', ignoreEvent: true, attrs: { coordinates: [a, { x: bx, y: by }] }, styles: { color: c, size: e.size || 1, style: dash ? 'dashed' : 'solid', ...(dash ? { dashedValue: dash } : {}) } }]
      if (e.text) {
        const x = e.textAt === 'right' ? Math.min(bx, bounding.width) - 4 : (a.x + Math.min(bx, bounding.width)) / 2
        out.push({ type: 'text', ignoreEvent: true, attrs: { x, y: (a.y + by) / 2 + (e.above === false ? 3 : -3), text: e.text, align: e.textAt === 'right' ? 'right' : 'center', baseline: e.above === false ? 'top' : 'bottom' },
          styles: { color: c, size: e.fontSize || 10, family: SANS, weight: e.bold ? 600 : 400, backgroundColor: 'transparent', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 } })
      }
      return out
    },
  })
  // luxBox: punten [linksboven, rechtsonder]; extendData { color, alpha, border, extend, mid, text, textAlign }
  registerOverlay({
    name: 'luxBox', totalStep: 3, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return []
      const e = overlay.extendData || {}, c = e.color || '#3179f5'
      const x1 = coordinates[0].x, x2 = e.extend ? bounding.width : Math.max(coordinates[1].x, x1 + 2)
      const y1 = Math.min(coordinates[0].y, coordinates[1].y), y2 = Math.max(coordinates[0].y, coordinates[1].y)
      const out = [{ type: 'rect', ignoreEvent: true, attrs: { x: x1, y: y1, width: x2 - x1, height: Math.max(1, y2 - y1) },
        styles: { style: e.border ? 'stroke_fill' : 'fill', color: alpha(c, e.alpha ?? 0.2), borderColor: alpha(c, e.border || 0), borderSize: 1 } }]
      if (e.mid) out.push({ type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: x1, y: (y1 + y2) / 2 }, { x: x2, y: (y1 + y2) / 2 }] }, styles: { color: alpha(c, (e.alpha ?? 0.2) + 0.15), size: 1 } })
      if (e.text) {
        const align = e.textAlign || 'center'
        out.push({ type: 'text', ignoreEvent: true, attrs: { x: align === 'right' ? Math.min(x2, bounding.width) - 4 : align === 'left' ? x1 + 4 : (x1 + Math.min(x2, bounding.width)) / 2, y: (y1 + y2) / 2, text: e.text, align, baseline: 'middle' },
          styles: { color: e.textColor || c, size: 10, family: SANS, backgroundColor: 'transparent', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 } })
      }
      return out
    },
  })
  // luxLabel: tekst boven (above) of onder een candle
  registerOverlay({
    name: 'luxLabel', totalStep: 2, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      const e = overlay.extendData || {}, { x, y } = coordinates[0]
      return [{ type: 'text', ignoreEvent: true, attrs: { x, y: y + (e.above ? -4 : 4), text: e.text || '', align: 'center', baseline: e.above ? 'bottom' : 'top' },
        styles: { color: e.color || '#089981', size: 10, family: SANS, weight: 600, backgroundColor: 'transparent', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 } }]
    },
  })

  // Zone (FVG / order block): tot `end` of door naar rechts; `filled` 0–1 = deel al gevuld (lichter)
  registerOverlay({
    name: 'smcZone', totalStep: 3, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return []
      const e = overlay.extendData || {}, c = e.color || '#22d3ee'
      const x1 = coordinates[0].x, x2 = e.extend ? bounding.width : coordinates[1].x
      const y1 = Math.min(coordinates[0].y, coordinates[1].y), y2 = Math.max(coordinates[0].y, coordinates[1].y)
      const out = [{ type: 'rect', ignoreEvent: true, attrs: { x: x1, y: y1, width: Math.max(2, x2 - x1), height: Math.max(1, y2 - y1) },
        styles: { style: 'stroke_fill', color: alpha(c, e.faded ? 0.07 : 0.16), borderColor: alpha(c, e.faded ? 0.25 : 0.5), borderSize: 1, borderStyle: e.dashed ? 'dashed' : 'solid' } }]
      if (e.text) out.push(small(Math.max(x1, Math.min(x2, bounding.width) - 4), (y1 + y2) / 2, e.text, alpha(c, 0.9), 'right'))
      return out
    },
  })

  // Liquiditeitslevel (EQH/EQL, PDH/PDL, swing): stippellijn met label links; `extend` = door naar rechts
  registerOverlay({
    name: 'smcLevel', totalStep: 3, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const e = overlay.extendData || {}, c = e.color || '#a1a1aa'
      const y = coordinates[0].y, x1 = coordinates[0].x, x2 = e.extend || coordinates.length < 2 ? bounding.width : coordinates[1].x
      return [
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: x1, y }, { x: x2, y }] }, styles: { color: alpha(c, e.taken ? 0.35 : 0.8), size: 1, style: 'dashed', dashedValue: e.taken ? [2, 3] : [4, 3] } },
        small(e.extend ? Math.min(bounding.width - 4, Math.max(x1 + 4, bounding.width - 60)) : x2 + 3, y - 7, e.text || '', alpha(c, e.taken ? 0.5 : 0.95), e.extend ? 'right' : 'left'),
      ]
    },
  })

  // Markering bij een candle: tekst boven (side 'high') of onder ('low') de candle; `badge` = gevuld rondje met cijfer
  registerOverlay({
    name: 'smcMark', totalStep: 2, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      const e = overlay.extendData || {}, c = e.color || '#facc15'
      const { x } = coordinates[0], up = e.side !== 'low', y = coordinates[0].y + (up ? -10 : 10) + (up ? -1 : 1) * (e.row || 0) * 16
      if (e.badge) {
        return [
          { type: 'circle', ignoreEvent: true, attrs: { x, y, r: 7 }, styles: { style: 'fill', color: c } },
          { type: 'text', ignoreEvent: true, attrs: { x, y, text: String(e.badge), align: 'center', baseline: 'middle' }, styles: { color: '#0b0b0f', size: 10, weight: 700, family: SANS, backgroundColor: 'transparent' } },
          ...(e.text ? [small(x + 10, y, e.text, c)] : []),
        ]
      }
      return [small(x, y, e.text || '', c, 'center', up ? 'bottom' : 'top')]
    },
  })
}

/** Tools in de tekenbalk; `overlay` = naam bij KLineChart, `kind` = opgeslagen soort. */
export const TOOLS = [
  { kind: 'trend', overlay: 'segment', label: 'Trendlijn', key: 'T' },
  { kind: 'hline', overlay: 'hxHline', label: 'Horizontale lijn', key: 'H' },
  { kind: 'hray', overlay: 'hxHray', label: 'Horizontale ray', key: 'R' },
  { kind: 'channel', overlay: 'parallelStraightLine', label: 'Parallel kanaal', key: 'P' },
  { kind: 'rect', overlay: 'hxZone', label: 'Zone (FVG / OB)', key: 'Z' },
  { kind: 'position', overlay: 'hxPosition', label: 'Long / short', key: 'L' },
  { kind: 'measure', overlay: 'hxMeasure', label: 'Meten', key: 'M', temp: true },
  { kind: 'text', overlay: 'hxText', label: 'Tekst', key: 'X' },
]
export const TOOL_BY_KIND = Object.fromEntries(TOOLS.map(t => [t.kind, t]))
export const KIND_BY_OVERLAY = Object.fromEntries(TOOLS.map(t => [t.overlay, t.kind]))
