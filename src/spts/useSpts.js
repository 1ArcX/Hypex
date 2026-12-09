import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'

// Live data voor het SPTS-dashboard: accounts (live status), details (quests), kalibratie en de API-sleutel.
// Realtime (postgres_changes) alleen zolang het tabblad zichtbaar is; bij terugkomen alles één keer opnieuw laden.
// Supabase-egress is krap (5 GB/maand): accounts-rijen zijn klein, details/kalibratie veranderen zelden.

const keyOf = (r) => String(r.roblox_user_id)

export function useSpts(userId) {
  const [state, setState] = useState({ loaded: false, missing: false, accounts: {}, details: {}, calibration: {}, apiKey: null, keyUsed: null, commands: [], alerts: [], alertCfg: null, controlMissing: false })
  const [now, setNow] = useState(Date.now())
  const chan = useRef(null)

  const load = useCallback(async () => {
    if (!userId) return
    const [a, d, c, k, cm, al] = await Promise.all([
      supabase.from('spts_accounts').select('*').eq('owner', userId),
      supabase.from('spts_details').select('*').eq('owner', userId),
      supabase.from('spts_calibration').select('*').eq('owner', userId),
      supabase.from('spts_keys').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('spts_commands').select('*').eq('owner', userId).order('id', { ascending: false }).limit(40),
      supabase.from('spts_alerts').select('*').eq('owner', userId).order('id', { ascending: false }).limit(30),
    ])
    if (a.error && /relation|does not exist|schema cache/i.test(a.error.message)) { setState(s => ({ ...s, loaded: true, missing: true })); return }
    const calibration = {}
    for (const r of c.data || []) (calibration[keyOf(r)] ||= {})[r.stat] = r
    setState({
      loaded: true, missing: false,
      accounts: Object.fromEntries((a.data || []).map(r => [keyOf(r), r])),
      details: Object.fromEntries((d.data || []).map(r => [keyOf(r), r])),
      calibration,
      apiKey: k.data?.api_key || null,
      keyUsed: k.data?.last_used_at || null,
      // add_spts_control.sql nog niet gedraaid → bediening/meldingen verbergen
      controlMissing: !!cm.error,
      commands: cm.data || [],
      alerts: al.data || [],
      alertCfg: k.data?.alerts || null,
    })
  }, [userId])

  const subscribe = useCallback(() => {
    if (!userId || chan.current) return
    const filter = `owner=eq.${userId}`
    const apply = (table) => (msg) => setState(s => {
      const row = msg.eventType === 'DELETE' ? msg.old : msg.new
      if (!row || row.roblox_user_id == null) return s
      const id = keyOf(row)
      if (table === 'spts_commands' || table === 'spts_alerts') {
        const field = table === 'spts_commands' ? 'commands' : 'alerts'
        const rest = s[field].filter(x => x.id !== row.id)
        return { ...s, [field]: msg.eventType === 'DELETE' ? rest : [row, ...rest].sort((x, y) => y.id - x.id).slice(0, 40) }
      }
      if (table === 'spts_calibration') {
        const cal = { ...s.calibration, [id]: { ...(s.calibration[id] || {}) } }
        if (msg.eventType === 'DELETE') delete cal[id][row.stat]; else cal[id][row.stat] = row
        return { ...s, calibration: cal }
      }
      const field = table === 'spts_accounts' ? 'accounts' : 'details'
      const next = { ...s[field] }
      if (msg.eventType === 'DELETE') delete next[id]; else next[id] = row
      return { ...s, [field]: next }
    })
    chan.current = supabase.channel(`spts:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'spts_accounts', filter }, apply('spts_accounts'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'spts_details', filter }, apply('spts_details'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'spts_calibration', filter }, apply('spts_calibration'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'spts_commands', filter }, apply('spts_commands'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'spts_alerts', filter }, apply('spts_alerts'))
      .subscribe()
  }, [userId])

  const unsubscribe = useCallback(() => {
    if (chan.current) { supabase.removeChannel(chan.current); chan.current = null }
  }, [])

  useEffect(() => {
    load()
    if (!document.hidden) subscribe()
    const onVis = () => {
      if (document.hidden) unsubscribe()
      else { load(); subscribe() }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); unsubscribe() }
  }, [load, subscribe, unsubscribe])

  // Klok voor Online/Offline en "x s geleden"
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) setNow(Date.now()) }, 1000)
    return () => clearInterval(t)
  }, [])

  const rotateKey = useCallback(async () => {
    const { data, error } = await supabase.rpc('spts_rotate_key')
    if (error) throw error
    setState(s => ({ ...s, apiKey: data, keyUsed: null }))
    return data
  }, [])

  const removeAccount = useCallback(async (robloxUserId) => {
    await Promise.all(['spts_accounts', 'spts_details', 'spts_calibration'].map(t =>
      supabase.from(t).delete().eq('owner', userId).eq('roblox_user_id', robloxUserId)))
    setState(s => {
      const id = String(robloxUserId)
      const accounts = { ...s.accounts }; delete accounts[id]
      const details = { ...s.details }; delete details[id]
      const calibration = { ...s.calibration }; delete calibration[id]
      return { ...s, accounts, details, calibration }
    })
  }, [userId])

  const resetCalibration = useCallback(async (robloxUserId, stat) => {
    const { error } = await supabase.from('spts_calibration').delete().eq('owner', userId).eq('roblox_user_id', robloxUserId).eq('stat', stat)
    if (error) throw error
    setState(s => {
      const id = String(robloxUserId)
      const cal = { ...s.calibration, [id]: { ...(s.calibration[id] || {}) } }
      delete cal[id][stat]
      return { ...s, calibration: cal }
    })
  }, [userId])

  // Opdracht naar een account (komt mee met zijn volgende heartbeat, ±4 s)
  const sendCommand = useCallback(async (robloxUserId, cmd, args = {}) => {
    const { data, error } = await supabase.from('spts_commands')
      .insert({ owner: userId, roblox_user_id: robloxUserId, cmd, args }).select().single()
    if (error) throw error
    setState(s => ({ ...s, commands: [data, ...s.commands.filter(x => x.id !== data.id)] }))
    return data
  }, [userId])

  // next = de volledige instellingen (component voegt de wijziging zelf samen)
  const setAlertCfg = useCallback(async (next) => {
    setState(s => ({ ...s, alertCfg: next }))
    const { error } = await supabase.from('spts_keys').update({ alerts: next }).eq('user_id', userId)
    if (error) { load(); throw error }
  }, [userId, load])

  const setMuted = useCallback(async (robloxUserId, muted) => {
    const id = String(robloxUserId)
    setState(s => s.accounts[id] ? { ...s, accounts: { ...s.accounts, [id]: { ...s.accounts[id], alerts_muted: muted } } } : s)
    const { error } = await supabase.from('spts_accounts').update({ alerts_muted: muted }).eq('owner', userId).eq('roblox_user_id', robloxUserId)
    if (error) { load(); throw error }
  }, [userId, load])

  return { ...state, now, userId, reload: load, rotateKey, removeAccount, resetCalibration, sendCommand, setAlertCfg, setMuted }
}
