import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { toISO } from '../utils/recurrence'

// Data voor de Trading-tab: account, journal, outlooks en het nieuws (Forex Factory-cache).
// Dezelfde regels als de connector (netlify/functions/geld-mcp/trading.js).

export const DEFAULT_RULES = { target_pct: 8, phase2_target_pct: 5, daily_loss_pct: 5, max_loss_pct: 10, min_days: 3, inactivity_days: 30, risk_pct: 1, max_trades_day: 1, window: '14:30-17:30' }
const NEWS_TTL = 6 * 3600 * 1000
const CURRENCIES = ['USD', 'EUR', 'GBP']
const TZ = 'Europe/Amsterdam'
export const r2 = (n) => Math.round(n * 100) / 100
export const net = (t) => (t && t.status === 'closed' ? Number(t.pnl || 0) - Number(t.commission || 0) : 0)
export const mondayOf = (ds) => { const d = new Date(ds + 'T12:00'); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return toISO(d) }
export const addDays = (ds, n) => { const d = new Date(ds + 'T12:00'); d.setDate(d.getDate() + n); return toISO(d) }
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 86400000)

const localParts = (d) => {
  const f = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

/** Fachri's nieuwsfilter: high voor USD/EUR/GBP, medium alleen in het venster. */
export function filterNews(list, win = DEFAULT_RULES.window) {
  const [ws, we] = String(win).split('-')
  const out = []
  for (const e of list || []) {
    if (!CURRENCIES.includes(e.country)) continue
    const at = new Date(e.date)
    if (isNaN(+at)) continue
    const { day, time } = localParts(at)
    const inWin = time >= ws && time <= we
    if (e.impact !== 'High' && !(e.impact === 'Medium' && inWin)) continue
    out.push({ day, time, at: +at, cur: e.country, title: e.title, red: e.impact === 'High', inWin, forecast: e.forecast, previous: e.previous, actual: e.actual })
  }
  return out.sort((a, b) => a.at - b.at)
}

// Belangrijkste eerst: NFP > CPI > FOMC-rentebesluit > PPI > Retail Sales > de rest
const NEWS_PRIO = [[/non-farm/i, 'NFP'], [/CPI/i], [/federal funds rate|fomc/i], [/PPI/i], [/retail sales/i]]
export const newsPrio = (title) => { const i = NEWS_PRIO.findIndex(([re]) => re.test(title || '')); return i < 0 ? NEWS_PRIO.length : i }
export const newsShort = (title) => (/non-farm employment change/i.test(title || '') ? 'NFP' : title)
/** Nieuws op hetzelfde moment samen, belangrijkste titel voorop. */
export function groupNews(list) {
  const g = new Map()
  for (const n of list) { const k = `${n.at}|${n.cur}`; if (!g.has(k)) g.set(k, []); g.get(k).push(n) }
  return [...g.values()].map(items => {
    const sorted = [...items].sort((a, b) => newsPrio(a.title) - newsPrio(b.title) || b.red - a.red)
    return { ...sorted[0], items: sorted, red: sorted.some(x => x.red), inWin: sorted.some(x => x.inWin), label: sorted.map(x => newsShort(x.title)).join(' + ') }
  }).sort((a, b) => a.at - b.at || newsPrio(a.title) - newsPrio(b.title))
}

export function accountStatus(a, trades, today) {
  if (!a) return null
  const rules = { ...DEFAULT_RULES, ...(a.rules || {}) }
  const start = Number(a.start_balance), balance = Number(a.balance)
  const closed = trades.filter(t => t.status === 'closed' && t.account_id === a.id)
  const closeDay = (t) => t.close_date || t.date
  const phaseTrades = closed.filter(t => !a.phase_started || closeDay(t) >= a.phase_started)
  const targetPct = String(a.phase) === '2' ? rules.phase2_target_pct : rules.target_pct
  const target = a.kind === 'challenge' ? r2(start * targetPct / 100) : null
  const profit = r2(balance - start)
  const todayNet = r2(closed.filter(t => closeDay(t) === today).reduce((s, t) => s + net(t), 0))
  const dailyLimit = r2((balance - todayNet) * rules.daily_loss_pct / 100)
  const floor = r2(start * (1 - rules.max_loss_pct / 100))
  // Laatste gesloten trade uit de journal (niet de balansdatum); Funding Pips: elke 30 dagen een trade volledig sluiten
  const last = closed.reduce((m, t) => (closeDay(t) > m ? closeDay(t) : m), '') || null
  const deadline = last ? addDays(last, rules.inactivity_days) : null
  const daysLeft = deadline ? daysBetween(today, deadline) : null
  return {
    rules, start, balance, target, targetPct, profit, floor, todayNet, dailyLimit, dayStart: r2(balance - todayNet), phaseTrades,
    dailyRoom: r2(dailyLimit + Math.min(0, todayNet)), maxRoom: r2(balance - floor),
    days: new Set(phaseTrades.map(closeDay)).size, last, sinceLast: last ? daysBetween(last, today) : null, deadline, daysLeft,
  }
}

export function useTrading(userId) {
  const [state, setState] = useState({ loaded: false, missing: false, account: null, trades: [], outlooks: [], news: [] })

  const load = useCallback(async () => {
    if (!userId) return
    const since = addDays(toISO(new Date()), -180)
    const [acc, tr, ol, cache] = await Promise.all([
      supabase.from('trading_accounts').select('*').eq('active', true).order('created_at').limit(1),
      supabase.from('trades').select('*').gte('date', since).order('date').order('created_at'),
      supabase.from('trading_outlooks').select('*').order('week', { ascending: false }).limit(16),
      supabase.from('app_cache').select('data, fetched_at').eq('key', 'ff_week').maybeSingle(),
    ])
    if (acc.error) { setState(s => ({ ...s, loaded: true, missing: true })); return }
    setState({ loaded: true, missing: false, account: acc.data?.[0] || null, trades: tr.data || [], outlooks: ol.data || [], news: cache.data?.data || [] })
    // Nieuws verouderd → één keer laten verversen (de functie haalt alleen op als het echt oud is)
    if (!cache.data || Date.now() - new Date(cache.data.fetched_at).getTime() > NEWS_TTL) {
      try {
        await fetch('/.netlify/functions/market-news')
        const { data } = await supabase.from('app_cache').select('data').eq('key', 'ff_week').maybeSingle()
        if (data?.data) setState(s => ({ ...s, news: data.data }))
      } catch { /* geen nieuws is geen ramp */ }
    }
  }, [userId])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const on = () => load()
    window.addEventListener('refreshTrading', on)
    return () => window.removeEventListener('refreshTrading', on)
  }, [load])

  /** Trade bijwerken vanuit de journal; balans schuift mee met het verschil in netto resultaat (zoals de connector). */
  const updateTrade = useCallback(async (orig, patch) => {
    const { data, error } = await supabase.from('trades').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', orig.id).select('*').single()
    if (error) { window.alert(`Opslaan lukte niet: ${error.message}`); return }
    const delta = r2(net(data) - net(orig))
    if (delta && state.account) await supabase.from('trading_accounts').update({ balance: r2(Number(state.account.balance) + delta), balance_date: data.date }).eq('id', state.account.id)
    load()
  }, [state.account, load])

  const updateOutlook = useCallback(async (o, patch) => {
    const { error } = await supabase.from('trading_outlooks').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', o.id)
    if (error) window.alert(`Opslaan lukte niet: ${error.message}`)
    load()
  }, [load])

  return { ...state, reload: load, updateTrade, updateOutlook }
}
