import React, { useCallback, useEffect, useRef, useState } from 'react'
import { init, dispose } from 'klinecharts'
import { Bell, BellOff, BellPlus, Check, Layers, MousePointer2, Pencil, Trash2, Undo2, X } from 'lucide-react'
import { WATCH, alertLabel, digits, fmtPrice, symbolLabel } from '../useTradingLive'
import { COLORS, KIND_BY_OVERLAY, TOOLS, TOOL_BY_KIND, registerHypexOverlays, registerSmcOverlays } from './overlays'
import { SMC_DEFAULT } from './lux'
import SmcSettings from './SmcSettings'
import { drawSmc, summarizeSmc } from './smcDraw'

// Alleen lokaal: feedbackpaneel voor de trading-coach (valt weg uit de productie-build)
const CoachPanel = import.meta.env.DEV ? React.lazy(() => import('./CoachPanel')) : null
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
const ALERTABLE = new Set([...LINES, 'hxZone']) // tekeningen die een alert kunnen worden (lijn = level, zone = rand)
const ZONE_TFS = ['M15', 'H1', 'H4', 'D1', 'W1']
const SMC_KEY = 'trading_chart_smc_v2'
const readSmc = () => { try { return { ...SMC_DEFAULT, ...JSON.parse(localStorage.getItem(SMC_KEY) || '{}') } } catch { return { ...SMC_DEFAULT } } }
const SYM_KEY = 'trading_chart_symbol', TF_KEY = 'trading_chart_tf', COLOR_KEY = 'trading_chart_color'
const read = (k, d) => { try { return localStorage.getItem(k) || d } catch { return d } }
const write = (k, v) => { try { localStorage.setItem(k, v) } catch { /* */ } }
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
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
  const moveFrom = useRef({}) // id → punten vóór het verslepen (voor ongedaan maken)
  const alertSig = useRef('')
  const undoRef = useRef([])
  const [undoN, setUndoN] = useState(0)
  const [sym, setSym] = useState(() => (WATCH.includes(read(SYM_KEY, 'DXY')) ? read(SYM_KEY, 'DXY') : 'DXY'))
  const [tf, setTf] = useState(() => (TFS[read(TF_KEY, 'M15')] ? read(TF_KEY, 'M15') : 'M15'))
  const [color, setColor] = useState(() => read(COLOR_KEY, COLORS[0]))
  const [tool, setTool] = useState(null)
  const [sel, setSel] = useState(null) // { id, name, alertId? }
  const [pending, setPending] = useState(null) // nieuwe alert: { id, level }
  const [ask, setAsk] = useState(null) // alert op een tekening: eerst richting + zone-timeframe { kind, tfKey, dir, ztf }
  useEffect(() => { setAsk(null) }, [sel?.id])
  const [edit, setEdit] = useState(!TOUCH) // telefoon: eerst "Bewerken", anders verschuif je zo iets per ongeluk
  const [tick, setTick] = useState(0) // grafiek/tekeningen geladen → alertlijnen opnieuw zetten
  const [empty, setEmpty] = useState(false)
  const [error, setError] = useState(null)
  const [smc, setSmc] = useState(readSmc)
  const [smcOpen, setSmcOpen] = useState(false)
  const smcRef = useRef(smc); smcRef.current = smc
  const smcSig = useRef('')
  const smcTimer = useRef(null)
  const smcRes = useRef(null)
  const [pinned, setPinned] = useState(null)
  const symRef = useRef(sym); symRef.current = sym
  const liveRef = useRef(live); liveRef.current = live
  const editRef = useRef(edit); editRef.current = edit
  const opts = useRef({}); opts.current = { riskBase, riskPct, win, news, color }

  const alertFor = useCallback((drawingId) => liveRef.current.alerts.find(a => a.active && a.drawing_id === drawingId), [])
  const lastTs = () => chartRef.current?.getDataList().at(-1)?.timestamp ?? Date.now()
  const round = (v) => Number(Number(v).toFixed(digits(symRef.current)))
  const dirFor = (level) => { const p = liveRef.current.prices[symRef.current]?.b; return p == null ? 'above' : level > p ? 'above' : 'below' }
  // Level + grenzen van een tekening: lijn = één prijs; zone = long → bovenrand (prijs komt van boven), short → onderrand
  const zoneLevel = (o, dir) => {
    const vals = o.points.map(p => p.value).filter(v => v != null)
    const up = round(Math.max(...vals)), lo = round(Math.min(...vals))
    if (o.name !== 'hxZone' || vals.length < 2) return { level: round(vals[0]), zone_upper: round(vals[0]), zone_lower: round(vals[0]) }
    return { level: dir === 'short' ? lo : up, zone_upper: up, zone_lower: lo }
  }

  // ── ongedaan maken ─────────────────────────────────────────────────────────
  const pushUndo = useCallback((fn) => {
    undoRef.current = [...undoRef.current.slice(-39), fn]
    setUndoN(undoRef.current.length)
  }, [])
  const undo = useCallback(async () => {
    const fn = undoRef.current.pop()
    setUndoN(undoRef.current.length)
    setSel(null)
    if (fn) { try { await fn() } catch (e) { setError(`Ongedaan maken lukte niet: ${e.message}`) } }
  }, [])
  const alertCopy = (a) => ({ symbol: a.symbol, kind: a.kind, level: a.level, direction: a.direction, tf: a.tf, drawing_id: a.drawing_id ?? null, note: a.note ?? null,
    ...(a.zone_dir ? { zone_dir: a.zone_dir, zone_tf: a.zone_tf, zone_upper: a.zone_upper, zone_lower: a.zone_lower } : {}) })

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
    onDrawEnd: ({ overlay }) => {
      setTool(null)
      if (!KIND_BY_OVERLAY[overlay.name] || TOOL_BY_KIND[KIND_BY_OVERLAY[overlay.name]]?.temp) return
      persist(overlay)
      if (!editRef.current) chartRef.current?.overrideOverlay({ id: overlay.id, lock: true })
      const id = overlay.id
      pushUndo(async () => {
        chartRef.current?.removeOverlay({ id })
        if (rowsRef.current[id]) { delete rowsRef.current[id]; await api.deleteDrawing(id) }
        const a = alertFor(id)
        if (a) await liveRef.current.deleteAlert(a.id)
      })
    },
    onPressedMoveStart: ({ overlay }) => { moveFrom.current[overlay.id] = overlay.points.map(p => ({ ...p })) },
    onPressedMoveEnd: ({ overlay }) => {
      persist(overlay)
      // Lijn of zone met alert verschoven → alert (en zonegrenzen) verschuift mee
      const a = ALERTABLE.has(overlay.name) && alertFor(overlay.id)
      if (a && overlay.points[0]?.value != null) liveRef.current.updateAlert(a.id, zoneLevel(overlay, a.zone_dir))
      const from = moveFrom.current[overlay.id]
      if (!from) return
      delete moveFrom.current[overlay.id]
      const id = overlay.id, oldLevel = a ? { level: a.level, zone_upper: a.zone_upper ?? null, zone_lower: a.zone_lower ?? null } : null
      pushUndo(async () => {
        const c = chartRef.current, o = c?.getOverlays({ id })?.[0]
        if (!o) return
        c.overrideOverlay({ id, points: from })
        persist({ ...o, points: from })
        if (a) await liveRef.current.updateAlert(a.id, oldLevel)
      })
    },
    onSelected: ({ overlay }) => { setSel({ id: overlay.id, name: overlay.name }); setPending(null) },
    onDeselected: () => setSel(null),
    onRightClick: (e) => { e.preventDefault?.(); setSel({ id: e.overlay.id, name: e.overlay.name }) },
  }), [persist, alertFor, pushUndo, api]) // eslint-disable-line react-hooks/exhaustive-deps

  const drawRow = useCallback((chart, row, ts) => {
    const t = TOOL_BY_KIND[row.kind]
    if (!t) return
    const points = row.data?.points?.length ? row.data.points : row.data?.price != null ? [{ timestamp: ts, value: Number(row.data.price) }] : null
    if (!points) return
    rowsRef.current[row.id] = row
    chart.createOverlay({
      id: row.id, name: t.overlay, groupId: 'drawings', points, extendData: ext(row), lock: !editRef.current,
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
      const ts = chart.getDataList().at(-1)?.timestamp ?? Date.now()
      rows.forEach(r => drawRow(chart, r, ts))
      alertSig.current = ''
      setTick(t => t + 1)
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

  // Context voor het model: eigen lijnen + alerts als levels, rood nieuws, H1 voor M15/M30, DXY voor de spiegel
  const smcExtra = useRef({ key: '', htf: null, dxy: null })
  const levelsOf = (rows, alerts, symbol) => {
    const out = []
    for (const r of rows) {
      if (r.symbol !== symbol || !['hline', 'hray'].includes(r.kind)) continue
      const p = Number(r.data?.points?.[0]?.value ?? r.data?.price)
      if (p > 0) out.push({ price: p, label: 'eigen lijn' })
    }
    for (const a of alerts || []) if (a.active && a.symbol === symbol && Number(a.level) > 0 && !out.some(l => Math.abs(l.price - Number(a.level)) < 1e-9)) out.push({ price: Number(a.level), label: 'alert' })
    return out
  }
  const smcCtx = () => {
    const x = smcExtra.current
    return {
      userLevels: levelsOf(Object.values(rowsRef.current), liveRef.current?.alerts, symRef.current),
      news: (opts.current.news || []).filter(n => n.red).map(n => n.at),
      htfBars: x.htf,
      dxy: x.dxy,
    }
  }

  // SMC-markeringen opnieuw berekenen als er een candle bij komt (niet bij elke tick)
  const redrawSmc = useCallback((force) => {
    const c = chartRef.current
    if (!c) return
    const data = c.getDataList()
    const ctx = smcCtx()
    const sig = `${data.length}|${data[0]?.timestamp}|${data.at(-1)?.timestamp}|${JSON.stringify(smcRef.current)}|${ctx.userLevels.map(l => l.price).join()}|${!!ctx.htfBars}|${!!ctx.dxy}`
    if (!force && sig === smcSig.current) return
    smcSig.current = sig
    try { smcRes.current = drawSmc(c, smcRef.current, tfOf(c.getPeriod() || {}), ctx) } catch (e) { console.warn('SMC', e) }
  }, [])
  const scheduleSmc = useCallback(() => {
    clearTimeout(smcTimer.current)
    smcTimer.current = setTimeout(() => redrawSmc(false), 400)
  }, [redrawSmc])

  // ── grafiek opzetten ───────────────────────────────────────────────────────
  useEffect(() => {
    registerHypexOverlays()
    registerSmcOverlays()
    const chart = init(box.current, { timezone: 'Europe/Amsterdam', styles: STYLES })
    chartRef.current = chart
    chart.setDataLoader({
      getBars: async ({ type, timestamp, symbol, period, callback }) => {
        const tfKey = tfOf(period)
        if (type === 'backward') { callback([], { backward: false }); return }
        try {
          const { bars, more } = await api.candles(symbol.ticker, tfKey, type === 'forward' ? timestamp : null)
          callback(bars, { forward: more, backward: false })
          if (type !== 'init') scheduleSmc()
          if (type === 'init') {
            setEmpty(!bars.length)
            setError(null)
            setTimeout(() => {
              if (drawnFor.current !== symbol.ticker) loadDrawings(chart)
              drawSession(chart, tfKey)
              redrawSmc(true)
              alertSig.current = ''
              setTick(t => t + 1)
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
            scheduleSmc()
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
    // Lokaal: klik (zonder slepen) op de grafiek = de candle onder de muis koppelen aan coach-feedback
    let down = null
    const onDown = (e) => { down = { x: e.clientX, y: e.clientY } }
    const onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return
      const rect = box.current.getBoundingClientRect()
      const p = chart.convertFromPixel([{ x: e.clientX - rect.left, y: e.clientY - rect.top }], { paneId: 'candle_pane' })?.[0]
      const k = p?.dataIndex != null ? chart.getDataList()[p.dataIndex] : null
      if (k) setPinned({ timestamp: k.timestamp, open: k.open, high: k.high, low: k.low, close: k.close })
    }
    if (CoachPanel) {
      box.current.addEventListener('pointerdown', onDown, true)
      box.current.addEventListener('pointerup', onUp, true)
    }
    const ro = new ResizeObserver(() => chart.resize())
    ro.observe(box.current)
    return () => { ro.disconnect(); unsubRef.current?.(); clearTimeout(smcTimer.current); dispose(box.current) }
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

  // SMC-instellingen gewijzigd → opslaan en opnieuw tekenen
  useEffect(() => {
    try { localStorage.setItem(SMC_KEY, JSON.stringify(smc)) } catch { /* */ }
    redrawSmc(true)
  }, [smc, redrawSmc])

  // H1 (voor M15/M30-swings) en DXY (spiegel bij EURUSD/GBPUSD) erbij laden; alleen als het model aan staat
  useEffect(() => {
    const needModel = smc.on && (smc.model || smc.sweeps)
    const key = `${sym}|${tf}|${needModel}`
    if (smcExtra.current.key === key) return
    smcExtra.current = { key, htf: null, dxy: null }
    if (!needModel) return
    let dead = false
    const low = tf === 'M15' || tf === 'M30'
    ;(async () => {
      try {
        const htf = low ? (await api.candles(sym, 'H1')).bars : null
        let dxy = null
        if (sym === 'EURUSD' || sym === 'GBPUSD') {
          const [bars, dHtf, rows] = await Promise.all([
            api.candles('DXY', tf).then(r => r.bars),
            low ? api.candles('DXY', 'H1').then(r => r.bars) : null,
            api.drawings('DXY').catch(() => []),
          ])
          dxy = { bars, htfBars: dHtf, userLevels: levelsOf(rows, liveRef.current?.alerts, 'DXY') }
        }
        if (dead || smcExtra.current.key !== key) return
        smcExtra.current = { key, htf, dxy }
        redrawSmc(true)
      } catch (e) { console.warn('SMC extra', e) }
    })()
    return () => { dead = true }
  }, [sym, tf, smc.on, smc.model, smc.sweeps, api, redrawSmc]) // eslint-disable-line react-hooks/exhaustive-deps

  // Eigen lijnen/alerts veranderd → model opnieuw (debounced)
  useEffect(() => { scheduleSmc() }, [live.alerts, tick, news, scheduleSmc])

  // Alert-status op de lijnen bijwerken (🔔 + gestippeld)
  useEffect(() => {
    const c = chartRef.current
    if (!c) return
    for (const o of c.getOverlays({ groupId: 'drawings' })) {
      if (!ALERTABLE.has(o.name)) continue
      const has = !!alertFor(o.id)
      if (!!o.extendData?.alert !== has) c.overrideOverlay({ id: o.id, extendData: { ...o.extendData, alert: has } })
    }
  }, [live.alerts, alertFor, tick])

  // Losse alerts (uit Alerts, van Atlas of hier gezet) als gestippelde amber lijn op de grafiek
  const alertHandlers = useCallback((a) => ({
    onSelected: ({ overlay }) => { setSel({ id: overlay.id, name: 'hxAlert', alertId: a.id }); setPending(null) },
    onDeselected: () => setSel(null),
    onRightClick: (e) => { e.preventDefault?.(); setSel({ id: e.overlay.id, name: 'hxAlert', alertId: a.id }) },
    onPressedMoveStart: ({ overlay }) => { moveFrom.current[overlay.id] = overlay.points.map(p => ({ ...p })) },
    onPressedMoveEnd: ({ overlay }) => {
      const v = overlay.points[0]?.value
      if (v == null) return
      const level = round(v)
      const patch = { level, ...(a.direction ? { direction: dirFor(level) } : {}) }
      const before = { level: a.level, direction: a.direction }
      delete moveFrom.current[overlay.id]
      liveRef.current.updateAlert(a.id, patch)
      pushUndo(() => liveRef.current.updateAlert(a.id, before))
    },
  }), [pushUndo]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = chartRef.current
    if (!c) return
    const list = live.alerts.filter(a => a.active && a.symbol === sym && !(a.drawing_id && c.getOverlays({ id: a.drawing_id })?.length))
    const sig = `${sym}|${list.map(a => `${a.id}:${a.level}:${a.kind}:${a.tf}:${a.direction}`).join(',')}`
    if (sig === alertSig.current) return
    alertSig.current = sig
    c.removeOverlay({ groupId: 'alerts' })
    const ts = lastTs()
    for (const a of list) {
      c.createOverlay({
        id: `alert:${a.id}`, name: 'hxAlert', groupId: 'alerts', lock: !editRef.current,
        points: [{ timestamp: ts, value: Number(a.level) }], extendData: { symbol: a.symbol, text: `🔔 ${alertLabel(a).replace(/\s[\d.,-]+$/, '')}` },
        ...alertHandlers(a),
      })
    }
    setSel(s => (s?.name === 'hxAlert' && !list.some(a => a.id === s.alertId) ? null : s))
  }, [live.alerts, sym, tick, alertHandlers]) // eslint-disable-line react-hooks/exhaustive-deps

  // Bewerken aan/uit: tekeningen en alertlijnen vergrendelen tegen per ongeluk verslepen
  useEffect(() => {
    const c = chartRef.current
    if (!c) return
    for (const g of ['drawings', 'alerts']) for (const o of c.getOverlays({ groupId: g })) if (o.lock === edit) c.overrideOverlay({ id: o.id, lock: !edit })
    if (!edit) { setTool(null); c.removeOverlay({ groupId: 'temp' }) }
  }, [edit])

  // ── acties ────────────────────────────────────────────────────────────────
  const cancelTool = () => { setTool(null); setPending(null); chartRef.current?.removeOverlay({ groupId: 'temp' }) }

  const startTool = (t) => {
    const c = chartRef.current
    if (!c) return
    if (tool === t.kind) { cancelTool(); return }
    c.removeOverlay({ groupId: 'temp' })
    setPending(null)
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

  // Alert-tool: tik op een prijs → kies het soort alert
  const startAlertPick = () => {
    const c = chartRef.current
    if (!c) return
    if (tool === 'alert') { cancelTool(); return }
    c.removeOverlay({ groupId: 'temp' })
    setSel(null); setPending(null); setTool('alert')
    c.createOverlay({
      id: uuid(), name: 'hxAlert', groupId: 'temp', extendData: { symbol: sym, text: '🔔 Nieuwe alert' },
      onDrawEnd: ({ overlay }) => { setTool(null); setPending({ id: overlay.id, level: round(overlay.points[0].value) }) },
    })
  }
  const confirmAlert = async (kind, tfKey) => {
    if (!pending) return
    const level = pending.level
    chartRef.current?.removeOverlay({ groupId: 'temp' })
    setPending(null)
    const a = await live.addAlert({ symbol: sym, kind, level, direction: kind === 'cross' ? null : dirFor(level), tf: kind === 'close_beyond' ? tfKey : null, note: 'van de grafiek' })
    if (a) pushUndo(() => liveRef.current.deleteAlert(a.id))
  }

  const selected = () => (sel ? chartRef.current?.getOverlays({ id: sel.id })?.[0] : null)
  const selAlertRow = sel?.alertId ? live.alerts.find(a => a.id === sel.alertId) : sel ? alertFor(sel.id) : null

  const removeAlert = async (a) => {
    if (!a) return
    const copy = alertCopy(a)
    await live.deleteAlert(a.id)
    pushUndo(async () => { await liveRef.current.addAlert(copy) })
  }

  const removeSelected = useCallback(async () => {
    const c = chartRef.current
    if (!sel || !c) return
    if (sel.name === 'hxAlert') { const a = liveRef.current.alerts.find(x => x.id === sel.alertId); setSel(null); await removeAlert(a); return }
    const o = c.getOverlays({ id: sel.id })?.[0]
    if (!o) return
    const a = alertFor(o.id)
    const row = rowsRef.current[o.id] ? { ...rowsRef.current[o.id] } : null
    c.removeOverlay({ id: o.id })
    if (row) { api.deleteDrawing(o.id); delete rowsRef.current[o.id] }
    if (a) liveRef.current.deleteAlert(a.id)
    setSel(null)
    if (row) {
      const copy = a ? alertCopy(a) : null
      pushUndo(async () => {
        await api.saveDrawing(row)
        if (chartRef.current && symRef.current === row.symbol) drawRow(chartRef.current, row, lastTs())
        if (copy) await liveRef.current.addAlert(copy)
      })
    }
  }, [sel, api, alertFor, drawRow, pushUndo]) // eslint-disable-line react-hooks/exhaustive-deps

  const applyColor = (o, col) => {
    chartRef.current.overrideOverlay({ id: o.id, extendData: { ...o.extendData, color: col }, ...(BUILTIN.has(o.name) ? { styles: { line: { color: col } } } : {}) })
    persist({ ...o, extendData: { ...o.extendData, color: col } })
  }
  const recolor = (col) => {
    setColor(col); write(COLOR_KEY, col)
    const o = selected()
    if (!o || sel?.name === 'hxAlert') return
    const old = o.extendData?.color || COLORS[0]
    if (old === col) return
    applyColor(o, col)
    const id = o.id
    pushUndo(() => { const x = chartRef.current?.getOverlays({ id })?.[0]; if (x) applyColor(x, old) })
  }

  // Alert op een tekening: eerst soort (Kruisen/close), dan één keer richting + timeframe van de zone (voor de beslissingen-log)
  const makeAlert = (kind, tfKey) => setAsk({ kind, tfKey, dir: null, ztf: null })
  const confirmZoneAlert = async () => {
    const o = selected()
    if (!o || !ask?.dir || !ask?.ztf) return
    const { kind, tfKey, dir, ztf } = ask
    setAsk(null)
    const z = zoneLevel(o, dir)
    const level = z.level
    const old = alertFor(o.id)
    if (old) await live.deleteAlert(old.id)
    const a = await live.addAlert({ symbol: sym, kind, level, direction: kind === 'cross' ? null : dirFor(level), tf: kind === 'close_beyond' ? tfKey : null, drawing_id: o.id, note: 'van de grafiek',
      zone_dir: dir, zone_tf: ztf, zone_upper: z.zone_upper, zone_lower: z.zone_lower })
    if (a) persist(o, { alert_id: a.id })
    const oldCopy = old ? alertCopy(old) : null
    if (a) pushUndo(async () => { await liveRef.current.deleteAlert(a.id); if (oldCopy) await liveRef.current.addAlert(oldCopy) })
  }
  // Losse alert van soort wisselen
  const changeAlert = async (a, kind, tfKey) => {
    const before = { kind: a.kind, tf: a.tf, direction: a.direction }
    await live.updateAlert(a.id, { kind, tf: kind === 'close_beyond' ? tfKey : null, direction: kind === 'cross' ? null : dirFor(Number(a.level)) })
    pushUndo(() => liveRef.current.updateAlert(a.id, before))
  }

  // Toetsen: Delete = weg, Esc = stoppen met tekenen, Ctrl+Z = ongedaan maken
  useEffect(() => {
    const on = (e) => {
      if (/input|textarea|select/i.test(e.target?.tagName) || e.target?.isContentEditable) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeSelected() }
      if (e.key === 'Escape') cancelTool()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [sel, removeSelected, undo]) // eslint-disable-line react-hooks/exhaustive-deps

  const coachContext = () => {
    const c = chartRef.current
    const data = c?.getDataList() || []
    const vr = c?.getVisibleRange?.() || { from: 0, to: data.length - 1 }
    const from = Math.max(0, vr.from), to = Math.min(data.length - 1, vr.to)
    return {
      symbol: sym, tf, smc_instellingen: smc,
      candle: pinned?.timestamp ?? null, candle_ohlc: pinned,
      beeld: { van: data[from] ? new Date(data[from].timestamp).toISOString() : null, tot: data[to] ? new Date(data[to].timestamp).toISOString() : null, candles: to - from + 1 },
      markeringen_in_beeld: summarizeSmc(smcRes.current, data, from, to),
    }
  }

  const showTools = !TOUCH || edit
  const isAlertSel = sel?.name === 'hxAlert'
  return (
    <div className="hc">
      <div className="hc-top">
        <div className="tr-seg hc-syms" role="tablist" aria-label="Instrument">
          {WATCH.map(s => {
            const p = live.prices[s]
            const ch = p?.o ? ((p.b - p.o) / p.o) * 100 : null
            return (
              <button key={s} type="button" role="tab" aria-selected={sym === s} className={sym === s ? 'is-on' : ''} onClick={() => { setSym(s); write(SYM_KEY, s); setSel(null); setPending(null) }}>
                {s}
                {p?.b != null && <small className="tnum">{fmtPrice(s, p.b)}{ch != null && <i className={ch > 0 ? 'up' : ch < 0 ? 'down' : ''}> {ch > 0 ? '+' : ''}{ch.toFixed(2)}%</i>}</small>}
              </button>
            )
          })}
        </div>
        <div className="tr-seg" role="tablist" aria-label="Timeframe">
          {Object.keys(TFS).map(k => <button key={k} type="button" role="tab" aria-selected={tf === k} className={tf === k ? 'is-on' : ''} onClick={() => { setTf(k); write(TF_KEY, k) }}>{k}</button>)}
        </div>
        <div className="hc-actions">
          <div className="hc-smc">
            <button type="button" className={`hc-act${smc.on ? ' is-on' : ''}`} onClick={() => setSmcOpen(o => !o)} aria-expanded={smcOpen} title="Smart Money Concepts: structuur, order blocks, FVG's, liquiditeit"><Layers size={14} /> SMC</button>
            {smcOpen && <SmcSettings s={smc} onChange={setSmc} />}
          </div>
          <button type="button" className="hc-act" onClick={undo} disabled={!undoN} title="Ongedaan maken (Ctrl+Z)"><Undo2 size={14} /> Ongedaan maken</button>
          {TOUCH && (
            <button type="button" className={`hc-act${edit ? ' is-on' : ''}`} onClick={() => setEdit(e => !e)} aria-pressed={edit}>
              {edit ? <><Check size={14} /> Klaar</> : <><Pencil size={14} /> Bewerken</>}
            </button>
          )}
        </div>
      </div>

      <div className="hc-body">
        {showTools && (
          <div className="hc-tools" role="toolbar" aria-label="Tekentools">
            <button type="button" className={!tool ? 'is-on' : ''} onClick={cancelTool} title="Aanwijzen (Esc)" aria-label="Aanwijzen"><MousePointer2 size={16} /></button>
            {TOOLS.map(t => (
              <button key={t.kind} type="button" className={tool === t.kind ? 'is-on' : ''} onClick={() => startTool(t)} title={t.label} aria-label={t.label}><ToolIcon kind={t.kind} /></button>
            ))}
            <button type="button" className={`hc-bell${tool === 'alert' ? ' is-on' : ''}`} onClick={startAlertPick} title="Alert op een prijs" aria-label="Alert op een prijs"><BellPlus size={16} /></button>
            <span className="hc-sep" />
            {COLORS.map(c => <button key={c} type="button" className={`hc-swatch${color === c ? ' is-on' : ''}`} style={{ '--sw': c }} onClick={() => recolor(c)} aria-label={`Kleur ${c}`} />)}
          </div>
        )}
        <div className="hc-main">
          {tool && <div className="hc-title"><span className="hc-hint">{tool === 'alert' ? 'Tik op de prijs voor je alert' : tool === 'position' ? 'Klik instap, dan stop, dan target' : tool === 'measure' ? 'Klik begin en eind' : 'Klik op de grafiek om te tekenen'} · Esc = stoppen</span></div>}
          {pending && (
            <div className="hc-selbar" role="toolbar" aria-label="Nieuwe alert">
              <span className="hc-sel-label"><BellPlus size={13} /> Alert op {fmtPrice(sym, pending.level)}:</span>
              <button type="button" onClick={() => confirmAlert('cross')}>Kruisen</button>
              <button type="button" onClick={() => confirmAlert('close_beyond', 'M15')}>M15-close</button>
              <button type="button" onClick={() => confirmAlert('close_beyond', 'H1')}>H1-close</button>
              <button type="button" onClick={() => confirmAlert('close_beyond', 'H4')}>H4-close</button>
              <button type="button" onClick={cancelTool} aria-label="Annuleren"><X size={13} /></button>
            </div>
          )}
          {sel && !pending && (
            <div className="hc-selbar" role="toolbar" aria-label={isAlertSel ? 'Geselecteerde alert' : 'Geselecteerde tekening'}>
              {isAlertSel && selAlertRow && (
                <>
                  <span className="hc-alerton"><Bell size={13} /> {alertLabel(selAlertRow)}</span>
                  {[['cross'], ['close_beyond', 'M15'], ['close_beyond', 'H1'], ['close_beyond', 'H4']].map(([k, t]) => {
                    const on = selAlertRow.kind === k && (k === 'cross' || selAlertRow.tf === t)
                    return on ? null : <button key={k + (t || '')} type="button" onClick={() => changeAlert(selAlertRow, k, t)}>{t ? `${t}-close` : 'Kruisen'}</button>
                  })}
                  <button type="button" className="danger" onClick={removeSelected}><BellOff size={13} /> Alert uit</button>
                </>
              )}
              {!isAlertSel && ALERTABLE.has(sel.name) && ask && (
                <>
                  <span className="hc-sel-label"><Bell size={13} /> {ask.kind === 'close_beyond' ? `${ask.tfKey}-close` : 'Kruisen'} · richting:</span>
                  {['long', 'short'].map(d => <button key={d} type="button" className={ask.dir === d ? 'is-on' : ''} aria-pressed={ask.dir === d} onClick={() => setAsk(x => ({ ...x, dir: d }))}>{d === 'long' ? 'Long' : 'Short'}</button>)}
                  <span className="hc-sel-label">zone:</span>
                  {ZONE_TFS.map(t => <button key={t} type="button" className={ask.ztf === t ? 'is-on' : ''} aria-pressed={ask.ztf === t} onClick={() => setAsk(x => ({ ...x, ztf: t }))}>{t}</button>)}
                  <button type="button" className="hc-confirm" disabled={!ask.dir || !ask.ztf} onClick={confirmZoneAlert}><Check size={13} /> Zet alert</button>
                  <button type="button" onClick={() => setAsk(null)} aria-label="Annuleren"><X size={13} /></button>
                </>
              )}
              {!isAlertSel && ALERTABLE.has(sel.name) && !ask && (selAlertRow ? (
                <>
                  <span className="hc-alerton"><Bell size={13} /> {selAlertRow.kind === 'close_beyond' ? `${selAlertRow.tf}-close` : 'Kruisen'}{selAlertRow.zone_dir ? ` · ${selAlertRow.zone_dir === 'long' ? 'Long' : 'Short'} ${selAlertRow.zone_tf}` : ''}</span>
                  <button type="button" onClick={() => removeAlert(selAlertRow)}><BellOff size={13} /> Alert uit</button>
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
              {!isAlertSel && !ask && <button type="button" className="danger" onClick={removeSelected}><Trash2 size={13} /> Verwijderen</button>}
              <button type="button" onClick={() => setSel(null)} aria-label="Sluiten"><X size={13} /></button>
            </div>
          )}
          <div ref={box} className="hc-chart" />
          {CoachPanel && <React.Suspense fallback={null}><CoachPanel getContext={coachContext} pinned={pinned} onClearPin={() => setPinned(null)} /></React.Suspense>}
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
        {TOUCH && !edit ? 'Tik op Bewerken om te tekenen of lijnen te verslepen. ' : ''}
        Tik een lijn aan voor een alert, kleur of verwijderen; 🔔-knop = alert op een prijs, gestippeld amber = alert. Lichte band = je venster {win[0]}–{win[1]}, rode streep = rood nieuws.{smc.on ? ' SMC: BOS/CHoCH (gestippeld = intern), blauw/roze vlak = order block, groen/rood vlak = FVG, ✕ = sweep, paarse cijfers = je model (1 sweep · 2 close terug · 3 displacement · 4 MSS · 5 FVG; grijs = buiten je venster of niet compleet), stippellijn = Asia/London-sessie, gestreept = maandag high/low.' : ''} Tijden in NL-tijd.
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
