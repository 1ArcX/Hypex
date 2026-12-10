import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'

// Live prijzen + alerts (fase 5a). De prijs-agent op de pc stuurt prijzen via de RPC trading_tick;
// die zendt ze uit op het privékanaal trading-live:<uid>. Alleen luisteren zolang de pagina zichtbaar is.

export const WATCH = ['DXY', 'EURUSD', 'GBPUSD', 'EURGBP', 'XAUUSD', 'NAS100']
export const ALERT_TFS = ['M15', 'M30', 'H1', 'H4', 'D']
export const ONLINE_MS = 2 * 60 * 1000

export const digits = (s) => (s === 'DXY' || /JPY/.test(s) ? 3 : s === 'XAUUSD' || s === 'NAS100' ? 2 : 5)
export const fmtPrice = (s, v) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(digits(s)))
export const symbolLabel = (s) => (s === 'DXY' ? 'DXY (berekend)' : s)

export function alertLabel(a) {
  const lvl = fmtPrice(a.symbol, a.level)
  if (a.kind === 'close_beyond') return `${a.tf}-close ${a.direction === 'above' ? 'boven' : 'onder'} ${lvl}`
  return `${a.direction === 'above' ? 'Omhoog door' : a.direction === 'below' ? 'Omlaag door' : 'Kruist'} ${lvl}`
}

export function useTradingLive(userId) {
  const [s, setS] = useState({ loaded: false, missing: false, agent: null, prices: {}, alerts: [], events: [] })
  const [now, setNow] = useState(Date.now())
  const chan = useRef(null)
  const listeners = useRef(new Set()) // grafiek: live prijzen + candles

  const load = useCallback(async () => {
    if (!userId) return
    const [ag, pr, al, ev] = await Promise.all([
      supabase.from('trading_agent').select('user_id, api_key, last_seen, info, settings, offline_notified').maybeSingle(),
      supabase.from('trading_prices').select('data, updated_at').maybeSingle(),
      supabase.from('trading_alerts').select('*').order('active', { ascending: false }).order('created_at', { ascending: false }).limit(60),
      supabase.from('trading_alert_events').select('*').order('id', { ascending: false }).limit(15),
    ])
    if (ag.error && /does not exist|schema cache/i.test(ag.error.message)) { setS(x => ({ ...x, loaded: true, missing: true })); return }
    setS({ loaded: true, missing: false, agent: ag.data || null, prices: pr.data?.data || {}, alerts: al.data || [], events: ev.data || [] })
  }, [userId])

  useEffect(() => { load() }, [load])

  // Klok voor "online" (laatst gezien < 2 min)
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(id) }, [])

  // Live: prijzen (broadcast) + wijzigingen in agent/alerts/meldingen; alleen zolang de tab zichtbaar is
  useEffect(() => {
    if (!userId || s.missing) return
    let timer = null
    const start = async () => {
      if (chan.current) return
      chan.current = []
      try { await supabase.realtime.setAuth() } catch { /* */ }
      if (!chan.current) return // intussen gestopt
      const c = supabase.channel(`trading-live:${userId}`, { config: { private: true } })
        .on('broadcast', { event: 'candles' }, ({ payload }) => { listeners.current.forEach(fn => fn({ candles: payload?.candles || [] })) })
        .on('broadcast', { event: 'prices' }, ({ payload }) => {
          listeners.current.forEach(fn => fn({ prices: payload?.prices || {} }))
          setS(x => ({ ...x, prices: { ...x.prices, ...(payload?.prices || {}) }, agent: x.agent ? { ...x.agent, last_seen: new Date().toISOString() } : x.agent }))
        })
        .subscribe()
      const db = supabase.channel(`trading-db:${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'trading_alerts' }, () => { clearTimeout(timer); timer = setTimeout(load, 400) })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'trading_alert_events' }, () => { clearTimeout(timer); timer = setTimeout(load, 400) })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'trading_agent' }, ({ new: n }) => setS(x => ({ ...x, agent: x.agent ? { ...x.agent, ...n } : n })))
        .subscribe()
      chan.current = [c, db]
    }
    const stop = () => { (chan.current || []).forEach(c => supabase.removeChannel(c)); chan.current = null }
    const vis = () => { if (document.hidden) stop(); else { start(); load() } }
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', vis)
    return () => { document.removeEventListener('visibilitychange', vis); stop(); clearTimeout(timer) }
  }, [userId, s.missing, load])

  const online = !!s.agent?.last_seen && now - new Date(s.agent.last_seen).getTime() < ONLINE_MS

  const rotateKey = useCallback(async () => {
    const { error } = await supabase.rpc('trading_rotate_key')
    if (error) window.alert(`Sleutel maken lukte niet: ${error.message}`)
    load()
  }, [load])

  const saveSettings = useCallback(async (patch) => {
    if (!s.agent) return
    const settings = { ...(s.agent.settings || {}), ...patch }
    setS(x => ({ ...x, agent: { ...x.agent, settings } }))
    const { error } = await supabase.from('trading_agent').update({ settings }).eq('user_id', userId)
    if (error) window.alert(`Opslaan lukte niet: ${error.message}`)
  }, [s.agent, userId])

  const addAlert = useCallback(async (a) => {
    const { data, error } = await supabase.from('trading_alerts').insert({ ...a, user_id: userId }).select('*').single()
    if (error) { window.alert(`Alert opslaan lukte niet: ${error.message}`); return null }
    load()
    return data
  }, [userId, load])

  const updateAlert = useCallback(async (id, patch) => {
    const { error } = await supabase.from('trading_alerts').update(patch).eq('id', id)
    if (error) window.alert(`Opslaan lukte niet: ${error.message}`)
    load()
  }, [load])

  const deleteAlert = useCallback(async (id) => {
    const { error } = await supabase.from('trading_alerts').delete().eq('id', id)
    if (error) window.alert(`Verwijderen lukte niet: ${error.message}`)
    load()
  }, [load])

  const sendTest = useCallback(async () => {
    const { error } = await supabase.from('trading_alert_events').insert({ user_id: userId, kind: 'test', title: '🔔 Testmelding Hypex Trading', body: 'Trading-meldingen komen op dit apparaat binnen.' })
    if (error) window.alert(`Testmelding lukte niet: ${error.message}`)
    else setTimeout(load, 1500)
  }, [userId, load])

  const subscribe = useCallback((fn) => { listeners.current.add(fn); return () => listeners.current.delete(fn) }, [])

  return { ...s, online, subscribe, reload: load, rotateKey, saveSettings, addAlert, updateAlert, deleteAlert, sendTest }
}
