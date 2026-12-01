import React, { useEffect, useState } from 'react'
import { X, ChevronRight, Phone, PhoneOff, Mic, MicOff, Volume2, VolumeX, RotateCcw, Send } from 'lucide-react'
import { useLiveStore } from './liveStore'
import { useJarvisLive } from './useJarvisLive'
import './live.css'

// HUD-laag van Hypex Live ("Jarvis"): hoekbeugels, statuslabel, audio-reactieve orb,
// realtime spraakgesprek via Gemini Live API WebSocket (+ alle Hypex-tools + week/budget-snapshot),
// onderwerp-paneel en meldingen. Aan/uit met Ctrl + J; Alt + J start/stopt bellen.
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
  connecting: 'verbinden…',
  listening: 'luistert live…',
  thinking: 'voert uit…',
  speaking: 'spreekt…',
}

const hhmm = (ts) => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
const fmtDur = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

export default function LiveHud({ onClose, isMobile, activePage }) {
  const { status, topic, log, toasts, pulse, subs, jarvis: remoteJarvis } = useLiveStore()
  const jarvis = useJarvisLive({ activePage })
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

  // Remote status op pc-monitor netjes terugzetten naar idle na timeout
  useEffect(() => {
    if (remoteJarvis.phase === 'idle' || jarvis.phase !== 'idle') return
    const ms = remoteJarvis.phase === 'thinking' ? 20000 : 12000
    const t = setTimeout(() => useLiveStore.getState().setJarvis({ phase: 'idle' }), ms)
    return () => clearTimeout(t)
  }, [remoteJarvis.phase, remoteJarvis.at, jarvis.phase])

  // Alt + J: start of stop realtime gesprek
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        jarvis.toggleCall()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [jarvis.toggleCall])

  const lastReply = jarvis.liveReply
    ? { text: jarvis.liveReply, tools: jarvis.liveTools }
    : (remoteJarvis.reply ? { text: remoteJarvis.reply, tools: remoteJarvis.tools || [] } : null)
  const heardText = jarvis.heard || (!jarvis.liveReply ? remoteJarvis.heard : '') || ''
  const activePhase = jarvis.phase !== 'idle' ? jarvis.phase : (remoteJarvis.phase || 'idle')
  const empty = !topic.title && !topic.points.length && !log.length && !lastReply && !heardText && !subs.length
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
      <div className={`hl-edge${flash || jarvis.connected ? ' is-flash' : ''}`} />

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
            onClick={jarvis.toggleCall}
            aria-label={jarvis.connected ? 'Ophangen' : 'Bel Jarvis'}
            title={jarvis.connected ? 'Ophangen (Alt + J)' : 'Bel Jarvis (Alt + J)'}
          >
            {jarvis.connected ? <PhoneOff size={15} /> : <Phone size={15} />}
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
              className={`hl-icon${jarvis.speakerMuted ? ' is-active' : ''}`}
              onClick={() => jarvis.setSpeakerMuted(!jarvis.speakerMuted)}
              aria-label={jarvis.speakerMuted ? 'Geluid aan' : 'Geluid dempen'}
              title={jarvis.speakerMuted ? 'Geluid staat uit' : 'Geluid dempen'}
            >
              {jarvis.speakerMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button
              type="button"
              className="hl-icon"
              onClick={jarvis.resetChat}
              aria-label="Reset"
              title="Reset paneel"
            >
              <RotateCcw size={13} />
            </button>
            <button type="button" className="hl-icon" onClick={() => setCol(true)} aria-label="Paneel inklappen" title="Inklappen"><ChevronRight size={15} /></button>
            <button type="button" className="hl-icon" onClick={() => { jarvis.hangUp(); onClose() }} aria-label="Live-modus uit" title="Live-modus uit (Ctrl + J)"><X size={15} /></button>
          </div>

          {/* Live status + realtime kostenmeter */}
          <div className="hl-controls">
            <span className={`hl-pill${jarvis.connected ? ' is-on' : ''}`} title={jarvis.modelName || 'Gemini Live API (realtime audio)'}>
              {jarvis.connected ? `LIVE · ${fmtDur(jarvis.callSeconds)}` : 'REALTIME AUDIO'}
            </span>
            {jarvis.connected && (
              <span className="hl-mono" style={{ opacity: 0.85, fontSize: 10 }}>
                +${jarvis.sessionSpend.toFixed(3)}
              </span>
            )}
            <span className="hl-mono hl-spend" title="Geschat maandverbruik (veilige stop bij $8,50 binnen je gratis $10-credits)">
              ${jarvis.monthSpend.toFixed(2)} / ${jarvis.monthlyCap.toFixed(2)}
            </span>
          </div>

          {/* Bel Jarvis / Ophangen + Mic mute */}
          <div className="hl-voice-row">
            <button
              type="button"
              className={`hl-mic-btn is-${jarvis.phase}`}
              onClick={jarvis.toggleCall}
              title="Klik of druk Alt + J"
            >
              <span className="hl-mic-meter" style={{ transform: `scaleX(${Math.max(0, Math.min(1, jarvis.level))})` }} />
              <span className="hl-mic-content">
                {jarvis.connected ? <PhoneOff size={15} /> : <Phone size={15} />}
                <span>
                  {jarvis.phase === 'connecting'
                    ? 'Verbinden met Jarvis…'
                    : jarvis.connected
                      ? (jarvis.phase === 'speaking' ? 'Spreekt… (praat er gerust doorheen)' : jarvis.phase === 'thinking' ? 'Voert uit in Hypex…' : 'Verbonden · spreek maar')
                      : 'Bel Jarvis'}
                </span>
              </span>
            </button>
            {jarvis.connected && (
              <button
                type="button"
                className={`hl-stop-btn${jarvis.micMuted ? ' is-muted' : ''}`}
                onClick={() => jarvis.setMicMuted(!jarvis.micMuted)}
                title={jarvis.micMuted ? 'Microfoon aan' : 'Microfoon dempen'}
                aria-label={jarvis.micMuted ? 'Microfoon aan' : 'Microfoon dempen'}
              >
                {jarvis.micMuted ? <MicOff size={15} /> : <Mic size={15} />}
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

          {/* Ondertitels van Atlas (Claude, bv. via de telefoon): laatste antwoord groot, eerdere regels klein */}
          {subs.length > 0 && (
            <section className="hl-sec hl-subs" aria-live="polite">
              <div className="hl-mono">ATLAS · {hhmm(subs[0].at)}</div>
              {subs[0].heard && <div className="hl-sub-heard">Jij: {subs[0].heard}</div>}
              {subs[0].say && <div className="hl-sub-now">{subs[0].say}</div>}
              {subs.length > 1 && (
                <ol className="hl-sub-prev">
                  {subs.slice(1, 5).map((x, i) => <li key={x.at + '-' + i}>{x.heard && <span className="hl-sub-heard">Jij: {x.heard} · </span>}{x.say}</li>)}
                </ol>
              )}
            </section>
          )}

          {heardText && (
            <section className="hl-sec">
              <div className="hl-mono">JIJ · VERSTAAN</div>
              <div className="hl-heard">“{heardText}”</div>
            </section>
          )}

          {lastReply && (
            <section className="hl-sec">
              <div className="hl-mono">JARVIS</div>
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
              <p>Tik op <strong>Bel Jarvis</strong> voor een direct spraakgesprek (&lt;1s reactie, je kunt hem onderbreken). Je week, taken en budget worden direct ingeladen en je pc-monitor springt live mee.</p>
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
              disabled={jarvis.phase === 'connecting'}
            />
            <button type="submit" disabled={!draft.trim() || jarvis.phase === 'connecting'} aria-label="Versturen">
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
