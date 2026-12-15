import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, RotateCcw, X } from 'lucide-react'
import { useLiveStore } from './liveStore'
import { LiveOrb } from './LiveOrb'
import JarvisHud from './JarvisHud'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useNavLayout } from '../hooks/useNavLayout'
import './live.css'
import './atlas.css'

export { LiveOrb }

// Atlas Halo Island (Hypex Live, dec 2026; ontwerp: docs/atlas-halo-island-spec.md):
// Liquid Glass "Dynamic Island" bovenaan in het midden + ambient halo rond het scherm, puur gevoed door wat Claude
// via de connector stuurt (useLiveStore: status, topic, subs, log, toasts, pulse). Geen bel-/mic-/kosten-UI.
// Niveaus: compacte pill (stand-by) → whisper (ondertitel + actie-chips onder de pill, ~8 s) → uitgeklapt paneel (klik).
// De oude Jarvis-HUD (Gemini-spraak) blijft bestaan maar is verborgen: localStorage 'hypex_jarvis_hud' = '1'.

const WHISPER_MS = 8000
const ACTION_MS = 2600
const LEAD_MS = 300   // Claude begint te praten zodra het tool-resultaat binnen is
const MIN_WPS = 3.2   // nooit trager dan dit tonen (liever iets voor dan achter de stem)
const TAIL_WORDS = 24 // zoveel woorden blijven als ondertitel in beeld
const SENT_PAUSE_MS = 650 // pauze die de stem tussen twee zinnen neemt
const JARVIS_KEY = 'hypex_jarvis_hud'
const hhmm = (ts) => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Accentkleur (CSS --accent) als "r, g, b" voor het canvas. */
function accentRgb() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1]
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ')
  }
  const rgb = v.match(/rgba?\(([^)]+)\)/)
  return rgb ? rgb[1].split(',').slice(0, 3).map(s => s.trim()).join(', ') : '217, 119, 87'
}

/** Atlas Core: canvas-orb (twee tegengesteld draaiende ringen + ademende kern) + activiteitsbalkjes. */
function AtlasCore({ mode, barsRef }) {
  const ref = useRef(null)
  const modeRef = useRef(mode)
  modeRef.current = mode
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const rgb = accentRgb()
    const still = reducedMotion()
    let t = 0, raf = 0
    const frame = () => {
      const m = modeRef.current, standby = m === 'standby', action = m === 'action', active = !standby
      t += still ? 0 : 0.032
      const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2
      ctx.clearRect(0, 0, w, h)
      const energy = action ? 0.55 : active ? 0.42 + Math.sin(t * 3.2) * 0.18 : 0.14
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 24)
      g.addColorStop(0, `rgba(${rgb},${standby ? 0.42 : 0.85})`)
      g.addColorStop(0.55, `rgba(${rgb},${standby ? 0.12 : 0.24})`)
      g.addColorStop(1, `rgba(${rgb},0)`)
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.fill()
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * (action ? 1.9 : standby ? 0.18 : 0.55))
      ctx.strokeStyle = `rgba(${rgb},${standby ? 0.45 : 0.85})`; ctx.lineWidth = 1.6; ctx.setLineDash([11, 6, 4, 6])
      ctx.beginPath(); ctx.arc(0, 0, 19.5, 0, Math.PI * 2); ctx.stroke(); ctx.restore()
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-t * (action ? 2.4 : 0.75))
      ctx.strokeStyle = `rgba(255,248,238,${standby ? 0.28 : 0.65})`; ctx.lineWidth = 1.2; ctx.setLineDash([14, 12])
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.stroke(); ctx.restore()
      const r = 5.6 + energy * 3.4
      ctx.fillStyle = `rgba(${rgb},0.95)`; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = `rgba(255,250,242,${standby ? 0.5 : 0.9})`; ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2); ctx.fill()
      ;(barsRef.current || []).forEach((bar, i) => {
        if (!bar) return
        let bh = 4
        if (action) bh = 4 + ((Math.sin(t * 4.4 - i * 0.8) + 1) * 0.5) * 8
        else if (active) bh = 4 + Math.abs(Math.sin(t * 3.4 + i * 1.1)) * 9
        bar.style.height = `${bh.toFixed(1)}px`
      })
      if (!still && !document.hidden) raf = requestAnimationFrame(frame)
    }
    frame()
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && !still) raf = requestAnimationFrame(frame) }
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis) }
  }, [barsRef])
  return <canvas ref={ref} className="ah-core" width="52" height="52" aria-hidden="true" />
}

export default function LiveHud(props) {
  let jarvis = false
  try { jarvis = localStorage.getItem(JARVIS_KEY) === '1' } catch { /* */ }
  return jarvis ? <JarvisHud {...props} /> : <AtlasIsland {...props} />
}

function AtlasIsland({ onClose }) {
  const { status, topic, log, toasts, pulse, subs } = useLiveStore()
  const desktop = useIsDesktop()
  const [nav] = useNavLayout()
  const [expanded, setExpanded] = useState(false)
  const [now, setNow] = useState(Date.now())
  const lastPulse = useRef(0)
  const barsRef = useRef([])
  const islandRef = useRef(null)

  // Elk seintje (pulse) = MCP-actie; daarna even "voert uit"; ondertitels blijven staan zolang Claude naar schatting praat
  useEffect(() => { if (pulse) { lastPulse.current = Date.now(); setNow(Date.now()) } }, [pulse])
  const lastSubAt = subs[0]?.at || 0
  const subMs = subs[0]?.ms || WHISPER_MS
  useEffect(() => {
    const until = Math.max(lastPulse.current + ACTION_MS, lastSubAt + subMs)
    if (until <= Date.now()) return
    const id = setInterval(() => { setNow(Date.now()); if (Date.now() > until) clearInterval(id) }, 250)
    return () => clearInterval(id)
  }, [pulse, lastSubAt, subMs])

  const action = now - lastPulse.current < ACTION_MS
  // Blijft "spreken" zolang Claude naar schatting praat; elk nieuw seintje (tool-call) tijdens het praten verlengt het
  const speaking = !!lastSubAt && (now - lastSubAt < subMs || (lastPulse.current > lastSubAt && now - lastPulse.current < ACTION_MS + 3000))
  const mode = status === 'error' ? 'error' : action ? 'action' : speaking ? 'speaking' : topic.points.length ? 'topic' : 'standby'
  const whisper = !expanded && (speaking || toasts.length > 0)
  // Woorden verschijnen in Claude's spreektempo (duur − marge), zoals echte ondertitels: alleen het laatste stuk in beeld
  const words = useMemo(() => String(subs[0]?.say || '').trim().split(/\s+/).filter(Boolean), [subs[0]?.say])
  // Tijdlijn per woord: langere woorden duren langer en na elke zin pauzeert de stem even (SENT_PAUSE_MS),
  // zodat zin twee en verder pas verschijnen als Claude ze echt begint uit te spreken
  const timeline = useMemo(() => {
    const ends = words.map(w => /[.!?…]["')]*$/.test(w))
    const weights = words.map(w => 0.6 + Math.min(w.length, 14) / 8)
    const pauses = ends.slice(0, -1).filter(Boolean).length
    return { ends, weights, total: weights.reduce((a, x) => a + x, 0), pauses }
  }, [words])
  const pauseMs = timeline.pauses * SENT_PAUSE_MS
  const talkMs = Math.max(800, Math.min(Math.max(1000, subMs - 3000) - pauseMs, (words.length / MIN_WPS) * 1000))
  let shown = words.length
  if (speaking) {
    const t = now - lastSubAt - LEAD_MS
    let acc = 0, start = 0, i = 0
    shown = 0
    // Zinsstart bepalen: hele zin tonen zodra de stem eraan begint, nooit eerder
    while (i < words.length) {
      if (i === start && acc > t) break
      acc += timeline.weights[i] / timeline.total * talkMs
      if (timeline.ends[i] || i === words.length - 1) { shown = i + 1; if (i < words.length - 1) acc += SENT_PAUSE_MS; start = i + 1 }
      i++
    }
    shown = Math.max(1, shown || (words.findIndex((_, k) => timeline.ends[k]) + 1 || words.length))
  }
  // Oplichten synchroon met de spraak (hypex_show steps): welke woorden zijn naar schatting al uitgesproken
  const cue = useLiveStore(s => s.cue)
  useEffect(() => {
    if (!cue || cue.subAt !== lastSubAt) return
    let active
    if (!speaking) active = cue.steps.flatMap(st => st.keys)
    else {
      const t = now - lastSubAt - LEAD_MS
      let acc = 0, spoken = 0
      for (let i = 0; i < words.length; i++) {
        if (acc > t) break
        spoken = i + 1
        acc += timeline.weights[i] / timeline.total * talkMs + (timeline.ends[i] ? SENT_PAUSE_MS : 0)
      }
      active = cue.steps.filter(st => st.idx < spoken).flatMap(st => st.keys)
    }
    useLiveStore.getState().setCueActive(active)
  }, [now, cue, lastSubAt, speaking]) // eslint-disable-line react-hooks/exhaustive-deps
  const tail = words.slice(Math.max(0, shown - TAIL_WORDS), shown).join(' ')
  const size = expanded ? 'expanded' : whisper || mode !== 'standby' ? 'whisper' : 'pill'

  // Klik buiten de Island of Esc = inklappen
  useEffect(() => {
    if (!expanded) return
    const onDown = (e) => { if (islandRef.current && !islandRef.current.contains(e.target)) setExpanded(false) }
    const onKey = (e) => { if (e.key === 'Escape') setExpanded(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [expanded])

  const statusText = status === 'error' ? 'Geen live-kanaal' : status === 'connecting' ? 'Verbinden…' : status === 'off' ? 'Offline'
    : action ? 'Voert uit…' : speaking ? 'Atlas antwoordt' : topic.title || 'Verbonden'
  const place = !desktop ? 'mobile' : nav.autoHide ? 'free' : nav.position === 'top' ? 'top' : 'side'
  const empty = !topic.title && !topic.points.length && !subs.length && !log.length

  return (
    <div className={`ah-root is-${mode} at-${place}`} role="region" aria-label="Atlas live">
      <div className="ah-halo" aria-hidden="true">
        <div className="ah-halo-edge" />
        <div className="ah-halo-aurora" />
        <div className="ah-halo-scan" />
      </div>

      <div className="ah-anchor">
        <div ref={islandRef} className="ah-island" data-size={size}>
          <div className="ah-bar" role="button" tabIndex={0} aria-expanded={expanded} title="Atlas uit- of inklappen"
            onClick={() => setExpanded(e => !e)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(x => !x) } }}>
            <AtlasCore mode={mode === 'error' ? 'standby' : mode} barsRef={barsRef} />
            <div className="ah-meta">
              <span className="ah-name">Atlas</span>
              <span className="ah-dot" />
              <span className="ah-status">{statusText}</span>
            </div>
            <div className="ah-bars" aria-hidden="true">
              {[0, 1, 2, 3].map(i => <span key={i} ref={el => { barsRef.current[i] = el }} className="ah-wave" />)}
            </div>
            <span className="ah-btn" aria-hidden="true"><ChevronDown size={12} style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .28s ease' }} /></span>
          </div>

          <div className="ah-drawer">
            <div className="ah-drawer-inner">
              <div className="ah-body">
                <div className="ah-top-row">
                  <span className="ah-badge"><span className={`ah-badge-dot${status === 'connected' ? '' : ' is-off'}`} /> ATLAS MCP · {status === 'connected' ? 'LIVE' : status === 'error' ? 'GEEN KANAAL' : 'VERBINDEN'}</span>
                  <div className="ah-actions">
                    <button type="button" className="ah-btn" onClick={() => useLiveStore.getState().setTopic({ clear: true })} title="Wissen" aria-label="Paneel wissen"><RotateCcw size={11} /></button>
                    <button type="button" className="ah-btn" onClick={onClose} title="Live-modus uit (Ctrl + J)" aria-label="Live-modus uit"><X size={11} /></button>
                  </div>
                </div>

                {status === 'error' && <p className="ah-warn">Geen verbinding met het live-kanaal. Draai eenmalig de migratie <code>add_hypex_live.sql</code> in Supabase.</p>}

                {empty ? (
                  <p className="ah-standby">Praat of typ in <strong>ChatGPT Dot of Claude</strong>. Vraag Atlas om je agenda te openen of een taak uit te lichten.</p>
                ) : (
                  <>
                    {(topic.title || topic.points.length > 0) && (
                      <div className="ah-topic">
                        <div className="ah-kicker">Onderwerp</div>
                        {topic.title && <div className="ah-topic-title">{topic.title}</div>}
                        {topic.points.length > 0 && <ul className="ah-points">{topic.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
                      </div>
                    )}
                    {subs.length > 0 && (
                      <div className="ah-subs" aria-live="polite">
                        {subs[0].heard && <div className="ah-heard">Jij: “{subs[0].heard}”</div>}
                        {subs[0].say && <div className="ah-reply">{subs[0].say}</div>}
                        {subs.length > 1 && (
                          <div className="ah-subs-prev">
                            {subs.slice(1, 5).map((x, i) => <div key={x.at + '-' + i}><span>{hhmm(x.at)} ·</span> {x.say || x.heard}</div>)}
                          </div>
                        )}
                      </div>
                    )}
                    {log.length > 0 && (
                      <ul className="ah-log">{log.slice(0, 6).map((l, i) => <li key={l.at + '-' + i}><span className="ah-log-time">{hhmm(l.at)}</span><span>{l.text}</span></li>)}</ul>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Whisper: ondertitel + actie-chips onder de pill (vervangt de losse toasts) */}
        <div className={`ah-whisper${whisper ? ' is-on' : ''}`} aria-live="polite">
          {speaking && subs[0]?.say && (
            <div className="ah-whisper-bubble" onClick={() => setExpanded(true)}>
              {subs[0].heard && <div className="ah-whisper-heard">Jij: “{subs[0].heard}”</div>}
              <div className="ah-whisper-text">{shown > TAIL_WORDS ? '… ' : ''}{tail}</div>
            </div>
          )}
          {toasts.length > 0 && (
            <div className="ah-chips">
              {toasts.map(t => <span key={t.id} className="ah-chip">✦ {t.text}{t.sub ? ` · ${t.sub}` : ''}</span>)}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
