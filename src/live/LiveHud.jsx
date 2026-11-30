import React, { useEffect, useState } from 'react'
import { X, ChevronRight, Mic, MicOff, Square, Volume2, VolumeX, RotateCcw, Send, Radio } from 'lucide-react'
import { useLiveStore } from './liveStore'
import { useJarvisVoice } from './useJarvisVoice'
import './live.css'

// HUD-laag van Hypex Live ("Jarvis"): hoekbeugels, statuslabel, audio-reactieve orb, spraakbediening
// (Gemini 3 Flash / 3.1 Pro + alle Hypex-tools + Gemini TTS), onderwerp-paneel en meldingen.
// Aan/uit met Ctrl + J of de knop in de navigatie; Alt + J start/stopt praten.
const COLLAPSE_KEY = 'hypex_live_collapsed'

export function LiveOrb({ size = 44, pulse = 0, status, phase = 'idle', level = 0 }) {
  const [hit, setHit] = useState(false)
  useEffect(() => {
    if (!pulse) return
    setHit(true)
    const t = setTimeout(() => setHit(false), 900)
    return () => clearTimeout(t)
  }, [pulse])
  const coreScale = phase === 'listening' || phase === 'speaking' ? (1 + level * 0.55).toFixed(3) : undefined
  return (
    <span
      className={`hl-orb${hit ? ' is-hit' : ''}${status === 'connected' || phase !== 'idle' ? '' : ' is-idle'} is-p-${phase}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100">
        <circle className="hl-orb-r1" cx="50" cy="50" r="46" />
        <circle className="hl-orb-r2" cx="50" cy="50" r="36" />
        <circle className="hl-orb-r3" cx="50" cy="50" r="27" />
        <circle
          className="hl-orb-core"
          cx="50"
          cy="50"
          r="15"
          style={coreScale ? { transform: `scale(${coreScale})` } : undefined}
        />
      </svg>
    </span>
  )
}

const STATUS = {
  connected: 'gereed',
  connecting: 'verbinden…',
  error: 'geen live-kanaal',
  off: 'offline',
}
const PHASE_LABEL = {
  listening: 'luistert…',
  thinking: 'denkt na…',
  speaking: 'spreekt…',
}

const hhmm = (ts) => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })

export default function LiveHud({ onClose, isMobile, activePage }) {
  const { status, topic, log, toasts, pulse, jarvis: remoteJarvis } = useLiveStore()
  const jarvis = useJarvisVoice({ activePage })
  const [draft, setDraft] = useState('')
  const [collapsed, setCollapsed] = useState(() => {
    try { const v = localStorage.getItem(COLLAPSE_KEY); return v === '1' } catch { return false }
  })
  const setCol = (v) => { setCollapsed(v); try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0') } catch {} }
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!pulse) return
    setFlash(true)
    const t = setTimeout(() => setFlash(false), 700)
    return () => clearTimeout(t)
  }, [pulse])

  // Remote status (als je op je telefoon praat) na max 12s netjes terugzetten naar idle
  useEffect(() => {
    if (remoteJarvis.phase === 'idle' || jarvis.phase !== 'idle') return
    const ms = remoteJarvis.phase === 'thinking' ? 20000 : 10000
    const t = setTimeout(() => useLiveStore.getState().setJarvis({ phase: 'idle' }), ms)
    return () => clearTimeout(t)
  }, [remoteJarvis.phase, remoteJarvis.at, jarvis.phase])

  // Alt + J: direct praten of Jarvis onderbreken (zolang Live open is)
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        jarvis.toggleMic()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [jarvis.toggleMic])

  const localReply = [...jarvis.messages].reverse().find(m => m.role === 'model')
  const lastReply = (remoteJarvis.reply && (!localReply || remoteJarvis.at >= localReply.at))
    ? { text: remoteJarvis.reply, tools: remoteJarvis.tools || [], at: remoteJarvis.at }
    : localReply
  const activePhase = jarvis.phase !== 'idle' ? jarvis.phase : (remoteJarvis.phase || 'idle')
  const empty = !topic.title && !topic.points.length && !log.length && !lastReply
  const statusText = PHASE_LABEL[activePhase] || STATUS[status] || status
  const dotClass = activePhase !== 'idle' ? `is-${activePhase}` : `is-${status}`

  const submitDraft = (e) => {
    e.preventDefault()
    if (!draft.trim()) return
    jarvis.sendText(draft)
    setDraft('')
  }

  return (
    <div className={`hl-root${isMobile ? ' is-mobile' : ''}`} role="region" aria-label="Hypex Live">
      <span className="hl-corner tl" /><span className="hl-corner tr" /><span className="hl-corner bl" /><span className="hl-corner br" />
      <div className={`hl-edge${flash || jarvis.phase === 'listening' ? ' is-flash' : ''}`} />

      {!isMobile && (
        <div className="hl-status">
          <span className={`hl-dot ${dotClass}`} />
          <span className="hl-mono">JARVIS // LIVE</span>
          <span className="hl-mono hl-status-text">{statusText}</span>
        </div>
      )}

      {collapsed ? (
        <div className="hl-collapsed-stack">
          <button type="button" className="hl-orb-btn" onClick={() => setCol(false)} aria-label="Jarvis-paneel openen" title="Hypex Jarvis openen">
            <LiveOrb size={isMobile ? 46 : 54} pulse={pulse} status={status} phase={activePhase} level={jarvis.level} />
          </button>
          <button
            type="button"
            className={`hl-mini-mic is-${jarvis.phase}`}
            onClick={jarvis.toggleMic}
            aria-label="Praat met Jarvis"
            title="Praat met Jarvis (Alt + J)"
          >
            {jarvis.phase === 'listening' ? <Square size={14} /> : <Mic size={16} />}
          </button>
        </div>
      ) : (
        <aside className="hl-panel" aria-live="polite">
          <div className="hl-panel-head">
            <LiveOrb size={46} pulse={pulse} status={status} phase={activePhase} level={jarvis.level} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="hl-name">Jarvis</div>
              <div className="hl-mono hl-sub"><span className={`hl-dot ${dotClass}`} /> {statusText}</div>
            </div>
            <button
              type="button"
              className={`hl-icon${jarvis.muted ? ' is-active' : ''}`}
              onClick={() => jarvis.setMuted(!jarvis.muted)}
              aria-label={jarvis.muted ? 'Stem aan' : 'Stem dempen'}
              title={jarvis.muted ? 'Stem staat uit' : 'Stem dempen'}
            >
              {jarvis.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button
              type="button"
              className="hl-icon"
              onClick={jarvis.resetChat}
              aria-label="Nieuw gesprek"
              title="Nieuw gesprek (geschiedenis wissen)"
            >
              <RotateCcw size={13} />
            </button>
            <button type="button" className="hl-icon" onClick={() => setCol(true)} aria-label="Paneel inklappen" title="Inklappen"><ChevronRight size={15} /></button>
            <button type="button" className="hl-icon" onClick={() => { jarvis.stopAll(); onClose() }} aria-label="Live-modus uit" title="Live-modus uit (Ctrl + J)"><X size={15} /></button>
          </div>

          {/* Modelkeuze (Snel / 3-Flash / Pro) + Handsfree + maandteller */}
          <div className="hl-controls">
            <div className="hl-seg" role="group" aria-label="Model">
              <button type="button" className={jarvis.model === 'fast' ? 'is-on' : ''} onClick={() => jarvis.setModel('fast')} title="Gemini 2.5 Flash (razendsnel, 0 thinking)">Snel</button>
              <button type="button" className={jarvis.model === 'flash' ? 'is-on' : ''} onClick={() => jarvis.setModel('flash')} title="Gemini 3 Flash (slimmer)">3-Flash</button>
              <button type="button" className={jarvis.model === 'pro' ? 'is-on' : ''} onClick={() => jarvis.setModel('pro')} title="Gemini 3.1 Pro (slimst)">Pro</button>
            </div>
            <button
              type="button"
              className={`hl-pill${jarvis.handsfree ? ' is-on' : ''}`}
              onClick={() => jarvis.setHandsfree(!jarvis.handsfree)}
              title="Automatisch weer luisteren zodra Jarvis is uitgesproken"
            >
              <Radio size={11} /> Handsfree
            </button>
            <span className="hl-mono hl-spend" title="Geschat verbruik deze maand (veilige stop bij $8,50 binnen je gratis $10-credits)">
              ${jarvis.monthSpend.toFixed(2)}
            </span>
          </div>

          {/* Spraakbalk */}
          <div className="hl-voice-row">
            <button
              type="button"
              className={`hl-mic-btn is-${jarvis.phase}`}
              onClick={jarvis.toggleMic}
              title="Klik of druk Alt + J"
            >
              <span className="hl-mic-meter" style={{ transform: `scaleX(${Math.max(0, Math.min(1, jarvis.level))})` }} />
              <span className="hl-mic-content">
                {jarvis.phase === 'listening' ? <Square size={14} /> : jarvis.phase === 'speaking' ? <MicOff size={15} /> : <Mic size={15} />}
                <span>
                  {jarvis.phase === 'listening'
                    ? 'Luistert… (klik om te sturen)'
                    : jarvis.phase === 'thinking'
                      ? 'Denkt na…'
                      : jarvis.phase === 'speaking'
                        ? 'Spreekt… (onderbreken)'
                        : 'Praat met Jarvis'}
                </span>
              </span>
            </button>
            {jarvis.phase !== 'idle' && (
              <button type="button" className="hl-stop-btn" onClick={jarvis.stopAll} title="Stoppen" aria-label="Stoppen">
                <X size={14} />
              </button>
            )}
          </div>

          {jarvis.error && (
            <div className="hl-warn">
              {jarvis.error}
              {jarvis.monthSpend >= jarvis.monthlyCap && !jarvis.capBypassed && (
                <button type="button" className="hl-warn-btn" onClick={() => jarvis.setCapBypassed(true)}>Toch doorgaan</button>
              )}
            </div>
          )}

          {status === 'error' && (
            <p className="hl-warn">Geen verbinding met het live-kanaal. Draai eenmalig de migratie <code>add_hypex_live.sql</code> in Supabase.</p>
          )}

          {lastReply && (
            <section className="hl-sec">
              <div className="hl-mono" style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span>JARVIS</span>
                {jarvis.lastTiming && (
                  <span style={{ opacity: 0.72, letterSpacing: '0.03em' }} title={jarvis.lastTiming.cloudErr || jarvis.lastTiming.ttsModel || ''}>
                    {(jarvis.lastTiming.brainMs / 1000).toFixed(1)}s + {(jarvis.lastTiming.ttsMs / 1000).toFixed(1)}s · {jarvis.lastTiming.rounds}r · {/Chirp3/i.test(jarvis.lastTiming.ttsModel || '') ? 'Chirp3' : (jarvis.lastTiming.cloudErr ? `TTS ${jarvis.lastTiming.cloudErr.split(':')[0]}` : 'GemTTS')}
                  </span>
                )}
              </div>
              <div className="hl-reply">{lastReply.text}</div>
              {lastReply.tools?.length > 0 && (
                <div className="hl-tools">
                  {[...new Set(lastReply.tools)].slice(0, 5).map(t => <span key={t}>{t}</span>)}
                </div>
              )}
            </section>
          )}

          {empty ? (
            <div className="hl-empty">
              <div className="hl-mono">STAND-BY · ALT + J</div>
              <p>Tik op <strong>Praat met Jarvis</strong> om direct te praten — of gebruik Claude. Hypex springt live mee naar je agenda, taken, geld of notities.</p>
            </div>
          ) : (
            <>
              {topic.title && (
                <section className="hl-sec">
                  <div className="hl-mono">ONDERWERP</div>
                  <div className="hl-topic">{topic.title}</div>
                </section>
              )}
              {topic.points.length > 0 && (
                <section className="hl-sec">
                  <div className="hl-mono">PUNTEN</div>
                  <ul className="hl-points">{topic.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
                </section>
              )}
              {log.length > 0 && (
                <section className="hl-sec">
                  <div className="hl-mono">LOG</div>
                  <ol className="hl-log">{log.slice(0, 6).map((l, i) => <li key={l.at + '-' + i}><span>{hhmm(l.at)}</span>{l.text}</li>)}</ol>
                </section>
              )}
            </>
          )}

          <form className="hl-input-row" onSubmit={submitDraft}>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Of typ iets naar Jarvis…"
              disabled={jarvis.phase === 'thinking'}
            />
            <button type="submit" disabled={!draft.trim() || jarvis.phase === 'thinking'} aria-label="Versturen">
              <Send size={13} />
            </button>
          </form>

          <div className="hl-scanline" />
        </aside>
      )}

      <div className="hl-toasts">
        {toasts.map(t => (
          <div key={t.id} className="hl-toast">
            <span className="hl-toast-mark" />
            <span className="hl-toast-text">{t.text}</span>
            {t.sub && <span className="hl-mono hl-toast-sub">{t.sub}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}
