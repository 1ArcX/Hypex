import { useEffect, useRef } from 'react'
import { supabase } from '../supabaseClient'
import { useLiveStore, AREA_LABEL, ACTION_LABEL } from './liveStore'

/**
 * Luistert naar het privé Realtime-kanaal `hypex-live:<userId>` waar de Hypex-connector (Claude) naartoe zendt
 * (netlify/functions/geld-mcp/live.js). Altijd actief na inloggen, zodat wijzigingen van Claude meteen zichtbaar
 * zijn; rondspringen (onShow) alleen in Live-modus.
 * handlers: { refresh(area), onShow(show), onChangeShow(change), onTimer(cmd) }
 */
export function useHypexLive(userId, handlers) {
  const ref = useRef(handlers)
  ref.current = handlers

  useEffect(() => {
    if (!userId) return
    const st = useLiveStore.getState()
    st.setStatus('connecting')
    let channel = null, cancelled = false

    const handle = (p) => {
      const s = useLiveStore.getState()
      if (!p || typeof p !== 'object') return
      s.bump()
      if (p.kind === 'changed') {
        ref.current?.refresh?.(p.area)
        const what = `${AREA_LABEL[p.area] || 'Item'} ${ACTION_LABEL[p.action] || 'aangepast'}`
        const title = p.item?.title ? `: ${p.item.title}` : ''
        s.addLog(`${what}${title}`)
        if (s.on) {
          s.toast(`${what}${title}`, p.item?.date ? new Date(p.item.date + 'T12:00').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }) : '')
          ref.current?.onChangeShow?.(p)
        }
      } else if (p.kind === 'topic') {
        s.setTopic(p)
        if (p.log) s.addLog(p.log)
        if (p.say || p.heard) s.addSub(p.say, p.heard, p.speak_s)
      } else if (p.kind === 'timer') {
        // Focus via Atlas (start_focus/stop_focus): altijd uitvoeren, ook buiten Live-modus
        s.setTimerCmd(p)
        if (p.action === 'start') ref.current?.onTimer?.(p)
        // Stoppen moet overal meteen werken, ook als de Focus-pagina niet open is (anders telt de balk bovenin door)
        if (p.action === 'stop') import('../components/dashboard/pomodoroState').then(m => m.stopPomodoro()).catch(() => {})
      } else if (p.kind === 'jarvis') {
        s.setJarvis({
          ...(p.phase !== undefined ? { phase: p.phase } : {}),
          ...(p.reply !== undefined ? { reply: p.reply } : {}),
          ...(p.heard !== undefined ? { heard: p.heard } : {}),
          ...(Array.isArray(p.tools) ? { tools: p.tools } : {}),
          ...(typeof p.monthSpend === 'number' ? { monthSpend: p.monthSpend } : {}),
        })
        if (p.heard) s.addLog(`Jij: ${p.heard.length > 72 ? p.heard.slice(0, 69) + '…' : p.heard}`)
        if (p.reply) s.addLog(`Jarvis: ${p.reply.length > 72 ? p.reply.slice(0, 69) + '…' : p.reply}`)
      } else if (p.kind === 'show') {
        if (!s.on) return
        ref.current?.onShow?.(p) // App.showLive zet zelf liveStore.show (met omgerekende sleutels)
      }
    }

    ;(async () => {
      try { await supabase.realtime.setAuth() } catch {}
      if (cancelled) return
      channel = supabase.channel(`hypex-live:${userId}`, { config: { private: true } })
      channel
        .on('broadcast', { event: 'live' }, ({ payload }) => handle(payload))
        .subscribe((status, err) => {
          if (status === 'SUBSCRIBED') useLiveStore.getState().setStatus('connected')
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (err) console.warn('[live]', status, err.message)
            useLiveStore.getState().setStatus('error')
          } else if (status === 'CLOSED') useLiveStore.getState().setStatus('off')
        })
    })()

    return () => { cancelled = true; if (channel) supabase.removeChannel(channel); useLiveStore.getState().setStatus('off') }
  }, [userId])
}
