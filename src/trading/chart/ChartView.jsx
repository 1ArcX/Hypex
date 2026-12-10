import React, { useCallback, useEffect, useRef, useState } from 'react'
import { init, dispose } from 'klinecharts'
import { Bell, BellOff, MousePointer2, Trash2, X } from 'lucide-react'
import { WATCH, digits, fmtPrice, symbolLabel } from '../useTradingLive'
import { COLORS, KIND_BY_OVERLAY, TOOLS, TOOL_BY_KIND, registerHypexOverlays } from './overlays'
import { chartApi } from './api'

// Hypex-grafiek (fase 5b): candles van de prijs-agent (MT5-demo, DXY berekend), live bijgewerkt via Realtime,
// eigen tekentools, tekeningen per instrument bewaard (op elke timeframe zichtbaar), een lijn met één tik een alert.

const TFS = {
  M15: { type: 'minute', span: 15 }, M30: { type: 'minute', span: 30 }, H1: { type: 'hour', span: 1 }, H4: { type: 'hour', span: 4 },
  D: { type: 'day', span: 1 }, W: { type: 'week', span: 1 }, M: { type: 'month', span: 1 },
}
const tfOf = (p) => Object.keys(TFS).find(k => TFS[k].type === p.type && TFS[k].span === p.span)
const INTRADAY = ['M15', 'M30', 'H1']
const BUILTIN = new Set(['segment', 'parallelStraightLine'])
const LINES = new Set(['hxHline', 'hxHray'])
const SYM_KEY = 'trading_chart_symbol', TF_KEY = 'trading_chart_tf', COLOR_KEY = 'trading_chart_color'
const read = (k, d) => { try { return localStorage.getItem(k) || d } catch { return d } }
const write = (k, v) => { try { localStorage.setItem(k, v) } catch { /* */ } }
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)

const AXIS = { axisLine: { color: 'rgba(255,255,255,0.12)' }, tickLine: { color: 'rgba(255,255,255,0.12)' }, tickText: { color: '#8b8b93' } }
const CROSS_TEXT = { backgroundColor: '#3a3a44', borderColor: '#3a3a44', color: '#e5e7eb' }
const STYLES = {
  grid: { horizontal: { color: 'rgba(255,255,255,0.05)' }, vertical: { color: 'rgba(255,255,255,0.035)' } },
  candle: {
    bar: { upColor: '#26a69a', downColor: '#ef5350', noChangeColor: '#8b8b93', upBorderColor: '#26a69a', downBorderColor: '#ef5350', noChangeBorderColor: '#8b8b93',
      upWickColor: '#26a69a', downWickColor: '#ef5350', noChangeWickColor: '#8b8b93' },
    priceMark: { high: { color: '#8b8b93' }, low: { color: '#8b8b93' }, last: { upColor: '#26a69a', downColor: '#ef5350', noChangeColor: '#8b8b93' } },
    tooltip: {
      title: { color: '#e5e7eb', size: 13, weight: 600 },
      legend: { color: '#b4b4bb', template: [{ title: 'Tijd: ', value: '{time}' }, { title: '  O: ', value: '{open}' }, { title: '  H: ', value: '{high}' }, { title: '  L: ', value: '{low}' }, { title: '  C: ', value: '{close}' }] },
    },
  },
  xAxis: AXIS, yAxis: AXIS,
  separator: { color: 'rgba(255,255,255,0.12)' },
  crosshair: { horizontal: { line: { color: 'rgba(255,255,255,0.3)' }, text: CROSS_TEXT }, vertical: { line: { color: 'rgba(255,255,255,0.3)' }, text: CROSS_TEXT } },
  overlay: { point: { color: '#e5e7eb', borderColor: 'rgba(229,231,235,0.35)', activeColor: '#fff', activeBorderColor: 'rgba(255,255,255,0.4)' } },
}

/**
 * props: live (useTradingLive), riskBase ($), riskPct, window ['14:30','17:30'], news (gefilterd, met at/red/title),
 * api (standaard Supabase; voor tests te vervangen), onFallback (naar de TradingView-grafiek).
 */
export default function ChartView({ live, riskBase = 5000, riskPct = 1, window: win = ['14:30', '17:30'], news = [], api = chartApi, onFallback }) {
  const box = useRef(null)
  const chartRef = useRef(null)
  const unsubRef = useRef(null)
  const drawnFor = useRef(null) // symbool waarvan de tekeningen op de grafiek staan
  const rowsRef = useRef({}) // id → opgeslagen rij
  const [sym, setSym] = useState(() => (WATCH.includes(read(SYM_KEY, 'DXY')) ? read(SYM_KEY, 'DXY') : 'DXY'))
  const [tf, setTf] = useState(() => (TFS[read(TF_KEY, 'M15')] ? read(TF_KEY, 'M15') : 'M15'))
  const [color, setColor] = useState(() => read(COLOR_KEY, COLORS[0]))
  const [tool, setTool] = useState(null)
  const [sel, setSel] = useState(null) // { id, name }
  const [empty, setEmpty] = useState(false)
  const [error, setError] = useState(null)
  const symRef = useRef(sym); symRef.current = sym
  const liveRef = useRef(live); liveRef.current = live
  const opts = useRef({}); opts.current = { riskBase, riskPct, win, news, color }

  const alertFor = useCallback((drawingId) => liveRef.current.alerts.find(a => a.active && a.drawing_id === drawingId), [])

  // ── tekeningen ─────────────────────────────────────────────────────────────
  const ext = (row, extra = {}) => ({ color: row.color || COLORS[0], symbol: row.symbol, text: row.data?.text, risk: opts.current.riskPct, base: opts.current.riskBase, alert: !!alertFor(row.id), ...extra })

  const persist = useCallback((overlay, patch = {}) => {
    const prev = rowsRef.current[overlay.id] || {}
    const kind = KIND_BY_OVERLAY[overlay.name]
    if (!kind || TOOL_BY_KIND[kind]?.temp) return
    const row = {
      id: overlay.id, symbol: prev.symbol || symRef.current, kind, color: overlay.extendData?.color || prev.color || COLORS[0],
      data: { points: overlay.points.map(p => ({ timestamp: p.timestamp, value: p.value })), ...(overlay.extendData?.text ? { text: overlay.extendData.text } : {}) },
      alert_id: prev.alert_id ?? null, ...patch,
    }
    rowsRef.current[overlay.id] = row
    api.saveDrawing(row)
  }, [api])

  const handlers = useCallback(() => ({
    onDrawEnd: ({ overlay }) => { persist(overlay); setTool(null) },
    onPressedMoveEnd: ({ overlay }) => {
      persist(overlay)
      // Lijn met alert verschoven → alert verschuift mee
      const a = LINES.has(overlay.name) && alertFor(overlay.id)
      if (a && overlay.points[0]?.value != null) liveRef.current.updateAlert(a.id, { level: Number(overlay.points[0].value.toFixed(digits(symRef.current))) })
    },
    onSelected: ({ overlay }) => setSel({ id: overlay.id, name: overlay.name }),
    onDeselected: () => setSel(null),
    onRightClick: (e) => { e.preventDefault?.(); setSel({ id: e.overlay.id, name: e.overlay.name }) },
  }), [persist, alertFor])

  const drawRow = useCallback((chart, row, lastTs) => {
    const t = TOOL_BY_KIND[row.kind]
    if (!t) return
    const points = row.data?.points?.length ? row.data.points : row.data?.price != null ? [{ timestamp: lastTs, value: Number(row.data.price) }] : null
    if (!points) return
    rowsRef.current[row.id] = row
    chart.createOverlay({
      id: row.id, name: t.overlay, groupId: 'drawings', points, extendData: ext(row),
      ...(BUILTIN.has(t.overlay) ? { styles: { line: { color: row.color || COLORS[0] } } } : {}),
      ...handlers(),
    })
  }, [handlers]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadDrawings = useCallback(async (chart) => {
    const s = symRef.current
    chart.removeOverlay({ groupId: 'drawings' })
    rowsRef.current = {}
    drawnFor.current = s
    try {
      const rows = await api.drawings(s)
      if (symRef.current !== s) return
      const lastTs = chart.getDataList().at(-1)?.timestamp ?? Date.now()
      rows.forEach(r => drawRow(chart, r, lastTs))
    } catch (e) { setError(`Tekeningen laden lukte niet: ${e.message}`) }
  }, [api, drawRow])

  // Handelsvenster als band + rood nieuws als lijn (alleen M15/M30/H1)
  const drawSession = useCallback((chart, tfKey) => {
    chart.removeOverlay({ groupId: 'session' })
    if (!INTRADAY.includes(tfKey)) return
    const data = chart.getDataList()
    if (!data.length) return
    const [ws, we] = opts.current.win
    const first = new Date(data[0].timestamp), last = new Date(data.at(-1).timestamp)
    const d = new Date(Math.max(first.getTime(), last.getTime() - 20 * 86400000)); d.setHours(12, 0, 0, 0)
    for (; d <= last; d.setDate(d.getDate() + 1)) {
      if (d.getDay() === 0 || d.getDay() === 6) continue
      const day = new Date(d)
      const at = (hm) => { const [h, m] = hm.split(':').map(Number); const x = new Date(day); x.setHours(h, m, 0, 0); return x.getTime() }
      chart.createOverlay({ name: 'hxBand', groupId: 'session', lock: true, zLevel: -1, points: [{ timestamp: at(ws) }, { timestamp: Math.min(at(we), last.getTime()) }] })
    }
    // Nieuws op hetzelfde moment = één streep; dicht op elkaar (< 3 u) = label een regel lager
    const groups = new Map()
    for (const n of opts.current.news) {
      if (!n.red || n.at < data[0].timestamp || n.at > last.getTime()) continue
      if (!groups.has(n.at)) groups.set(n.at, { at: n.at, time: n.time, titles: [] })
      const g = groups.get(n.at)
      if (!g.titles.includes(n.title)) g.titles.push(n.title)
    }
    let prevAt = -Infinity, row = 0
    for (const g of [...groups.values()].sort((a, b) => a.at - b.at)) {
      row = g.at - prevAt < 3 * 3600000 ? row + 1 : 0
      prevAt = g.at
      const text = `${g.time} ${g.titles.slice(0, 2).join(' + ')}${g.titles.length > 2 ? ` +${g.titles.length - 2}` : ''}`
      chart.createOverlay({ name: 'hxNews', groupId: 'session', lock: true, points: [{ timestamp: g.at }], extendData: { text, row: row % 3 } })
    }
  }, [])

  // ── grafiek opzetten ───────────────────────────────────────────────────────
  useEffect(() => {
    registerHypexOverlays()
    const chart = init(box.current, { timezone: 'Europe/Amsterdam', styles: STYLES })
    chartRef.current = chart
    chart.setDataLoader({
      getBars: async ({ type, timestamp, symbol, period, callback }) => {
        const tfKey = tfOf(period)
        if (type === 'backward') { callback([], { backward: false }); return }
        try {
          const { bars, more } = await api.candles(symbol.ticker, tfKey, type === 'forward' ? timestamp : null)
          callback(bars, { forward: more, backward: false })
          if (type === 'init') {
            setEmpty(!bars.length)
            setError(null)
            setTimeout(() => {
              if (drawnFor.current !== symbol.ticker) loadDrawings(chart)
              drawSession(chart, tfKey)
            }, 0)
          }
        } catch (e) { callback([], false); setError(`Candles laden lukte niet: ${e.message}`) }
      },
      subscribeBar: ({ symbol, period, callback }) => {
        unsubRef.current?.()
        const tfKey = tfOf(period)
        unsubRef.current = liveRef.current.subscribe(({ candles, prices }) => {
          if (candles) {
            candles.filter(c => c.s === symbol.ticker && c.tf === tfKey).sort((a, b) => a.t - b.t)
              .forEach(c => callback({ timestamp: c.t * 1000, open: c.o, high: c.h, low: c.l, close: c.c }))
          }
          const p = prices?.[symbol.ticker]
          if (p?.b != null) {
            const last = chart.getDataList().at(-1)
            if (last) callback({ ...last, close: p.b, high: Math.max(last.high, p.b), low: Math.min(last.low, p.b) })
          }
        })
      },
      unsubscribeBar: () => { unsubRef.current?.(); unsubRef.current = null },
    })
    chart.setSymbol({ ticker: symRef.current, pricePrecision: digits(symRef.current), volumePrecision: 0 })
    chart.setPeriod(TFS[tf])
    const ro = new ResizeObserver(() => chart.resize())
    ro.observe(box.current)
    return () => { ro.disconnect(); unsubRef.current?.(); dispose(box.current) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Instrument / timeframe wisselen
  useEffect(() => {
    const c = chartRef.current
    if (!c) return
    if (c.getSymbol()?.ticker !== sym) { drawnFor.current = null; c.setSymbol({ ticker: sym, pricePrecision: digits(sym), volumePrecision: 0 }) }
  }, [sym])
  useEffect(() => {
    const c = chartRef.current
    if (c && tfOf(c.getPeriod() || {}) !== tf) c.setPeriod(TFS[tf])
  }, [tf])

  // Alert-status op de lijnen bijwerken (🔔 + gestippeld)
  useEffect(() => {
    const c = chartRef.current
    if (!c) return
    for (const o of c.getOverlays({ groupId: 'drawings' })) {
      if (!LINES.has(o.name)) continue
      const has = !!alertFor(o.id)
      if (!!o.extendData?.alert !== has) c.overrideOverlay({ id: o.id, extendData: { ...o.extendData, alert: has } })
    }
  }, [live.alerts, alertFor])

  // ── acties ────────────────────────────────────────────────────────────────
  const startTool = (t) => {
    const c = chartRef.current
    if (!c) return
    if (tool === t.kind) { setTool(null); return }
    c.removeOverlay({ groupId: 'temp' })
    let text
    if (t.kind === 'text') { text = window.prompt('Tekst'); if (!text) return }
    setTool(t.kind)
    c.createOverlay({
      id: uuid(), name: t.overlay, groupId: t.temp ? 'temp' : 'drawings',
      extendData: { color, symbol: sym, text, risk: riskPct, base: riskBase },
      ...(BUILTIN.has(t.overlay) ? { styles: { line: { color } } } : {}),
      ...handlers(),
    })
  }

  const selected = () => (sel ? chartRef.current?.getOverlays({ id: sel.id })?.[0] : null)

  const removeSelected = useCallback(() => {
    const c = chartRef.current, o = sel && c?.getOverlays({ id: sel.id })?.[0]
    if (!o) return
    const a = alertFor(o.id)
    c.removeOverlay({ id: o.id })
    if (rowsRef.current[o.id]) { api.deleteDrawing(o.id); delete rowsRef.current[o.id] }
    if (a) liveRef.current.deleteAlert(a.id)
    setSel(null)
  }, [sel, api, alertFor])

  const recolor = (col) => {
    setColor(col); write(COLOR_KEY, col)
    const o = selected()
    if (!o) return
    chartRef.current.overrideOverlay({ id: o.id, extendData: { ...o.extendData, color: col }, ...(BUILTIN.has(o.name) ? { styles: { line: { color: col } } } : {}) })
    persist({ ...o, extendData: { ...o.extendData, color: col } })
  }

  const makeAlert = async (kind, tfKey) => {
    const o = selected()
    if (!o) return
    const level = Number(o.points[0].value.toFixed(digits(sym)))
    const price = live.prices[sym]?.b
    const direction = price == null ? (kind === 'cross' ? null : 'above') : level > price ? 'above' : 'below'
    const old = alertFor(o.id)
    if (old) await live.deleteAlert(old.id)
    const a = await live.addAlert({ symbol: sym, kind, level, direction: kind === 'cross' ? null : direction, tf: kind === 'close_beyond' ? tfKey : null, drawing_id: o.id, note: 'van de grafiek' })
    if (a) persist(o, { alert_id: a.id })
  }
  const dropAlert = async () => { const o = selected(), a = o && alertFor(o.id); if (a) await live.deleteAlert(a.id) }

  // Toetsen: Delete = weg, Esc = stoppen met tekenen
  useEffect(() => {
    const on = (e) => {
      if (/input|textarea|select/i.test(e.target?.tagName) || e.target?.isContentEditable) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeSelected() }
      if (e.key === 'Escape') { setTool(null); chartRef.current?.removeOverlay({ groupId: 'temp' }) }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [sel, removeSelected])

  const selAlert = sel && alertFor(sel.id)
  return (
    <div className="hc">
      <div className="hc-top">
        <div className="tr-seg hc-syms" role="tablist" aria-label="Instrument">
          {WATCH.map(s => {
            const p = live.prices[s]
            const ch = p?.o ? ((p.b - p.o) / p.o) * 100 : null
            return (
              <button key={s} type="button" role="tab" aria-selected={sym === s} className={sym === s ? 'is-on' : ''} onClick={() => { setSym(s); write(SYM_KEY, s); setSel(null) }}>
                {s}
                {p?.b != null && <small className="tnum">{fmtPrice(s, p.b)}{ch != null && <i className={ch > 0 ? 'up' : ch < 0 ? 'down' : ''}> {ch > 0 ? '+' : ''}{ch.toFixed(2)}%</i>}</small>}
              </button>
            )
          })}
        </div>
        <div className="tr-seg" role="tablist" aria-label="Timeframe">
          {Object.keys(TFS).map(k => <button key={k} type="button" role="tab" aria-selected={tf === k} className={tf === k ? 'is-on' : ''} onClick={() => { setTf(k); write(TF_KEY, k) }}>{k}</button>)}
        </div>
      </div>

      <div className="hc-body">
        <div className="hc-tools" role="toolbar" aria-label="Tekentools">
          <button type="button" className={!tool ? 'is-on' : ''} onClick={() => { setTool(null); chartRef.current?.removeOverlay({ groupId: 'temp' }) }} title="Aanwijzen (Esc)" aria-label="Aanwijzen"><MousePointer2 size={16} /></button>
          {TOOLS.map(t => (
            <button key={t.kind} type="button" className={tool === t.kind ? 'is-on' : ''} onClick={() => startTool(t)} title={t.label} aria-label={t.label}><ToolIcon kind={t.kind} /></button>
          ))}
          <span className="hc-sep" />
          {COLORS.map(c => <button key={c} type="button" className={`hc-swatch${color === c ? ' is-on' : ''}`} style={{ '--sw': c }} onClick={() => recolor(c)} aria-label={`Kleur ${c}`} />)}
        </div>
        <div className="hc-main">
          {tool && <div className="hc-title"><span className="hc-hint">{tool === 'position' ? 'Klik instap, dan stop, dan target' : tool === 'measure' ? 'Klik begin en eind' : 'Klik op de grafiek om te tekenen'} · Esc = stoppen</span></div>}
          {sel && (
            <div className="hc-selbar" role="toolbar" aria-label="Geselecteerde tekening">
              {LINES.has(sel.name) && (selAlert ? (
                <>
                  <span className="hc-alerton"><Bell size={13} /> {selAlert.kind === 'close_beyond' ? `${selAlert.tf}-close` : 'Kruisen'}</span>
                  <button type="button" onClick={dropAlert}><BellOff size={13} /> Alert uit</button>
                </>
              ) : (
                <>
                  <span className="hc-sel-label"><Bell size={13} /> Alert:</span>
                  <button type="button" onClick={() => makeAlert('cross')}>Kruisen</button>
                  <button type="button" onClick={() => makeAlert('close_beyond', 'M15')}>M15-close</button>
                  <button type="button" onClick={() => makeAlert('close_beyond', 'H1')}>H1-close</button>
                  <button type="button" onClick={() => makeAlert('close_beyond', 'H4')}>H4-close</button>
                </>
              ))}
              <button type="button" className="danger" onClick={removeSelected}><Trash2 size={13} /> Verwijderen</button>
              <button type="button" onClick={() => setSel(null)} aria-label="Sluiten"><X size={13} /></button>
            </div>
          )}
          <div ref={box} className="hc-chart" />
          {empty && (
            <div className="hc-empty">
              <p>Nog geen candles voor {symbolLabel(sym)} op {tf}.</p>
              <p className="t-meta">Die komen van de prijs-agent op je pc (MT5-demo). Draait hij, dan verschijnen ze vanzelf.</p>
              {onFallback && <button type="button" className="btn-ghost tr-btn" onClick={onFallback}>TradingView-grafiek</button>}
            </div>
          )}
          {error && <p className="tr-warn hc-error">{error}</p>}
        </div>
      </div>
      <p className="t-meta" style={{ margin: 0 }}>
        {sym === 'DXY' ? 'DXY berekend uit de zes paren (MT5-demo); kan een paar punten afwijken van TVC:DXY. ' : ''}
        Tik een lijn aan voor een alert, kleur of verwijderen. Lichte band = je venster {win[0]}–{win[1]}, rode streep = rood nieuws. Tijden in NL-tijd.
      </p>
    </div>
  )
}

function ToolIcon({ kind }) {
  const p = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', 'aria-hidden': true }
  switch (kind) {
    case 'trend': return <svg {...p}><path d="M2 13 14 3" /><circle cx="2.5" cy="12.5" r="1.3" /><circle cx="13.5" cy="3.5" r="1.3" /></svg>
    case 'hline': return <svg {...p}><path d="M1 8h14" /></svg>
    case 'hray': return <svg {...p}><circle cx="3" cy="8" r="1.4" /><path d="M4.5 8H15" /></svg>
    case 'channel': return <svg {...p}><path d="M1 11 11 2M5 14 15 5" /></svg>
    case 'rect': return <svg {...p}><rect x="2" y="4" width="12" height="8" rx="1" fill="currentColor" fillOpacity=".2" /></svg>
    case 'position': return <svg {...p}><rect x="2" y="2" width="12" height="6" fill="#22c55e" fillOpacity=".35" stroke="none" /><rect x="2" y="8" width="12" height="5" fill="#f43f5e" fillOpacity=".35" stroke="none" /><path d="M2 8h12" /></svg>
    case 'measure': return <svg {...p}><path d="M2 14 14 2M3 9l4 4M6 6l1.5 1.5M9 3l4 4" /></svg>
    case 'text': return <svg {...p}><path d="M3 3h10M8 3v10" /></svg>
    default: return null
  }
}
