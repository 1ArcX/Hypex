import React, { useEffect, useState } from 'react'
import { X, ChevronRight } from 'lucide-react'
import { useLiveStore } from './liveStore'
import './live.css'

// HUD-laag van Hypex Live ("Jarvis"-stijl, eigen ontwerp): hoekbeugels, statuslabel, orb + onderwerp-paneel en
// meldingen. Ligt over de hele app (pointer-events alleen op het paneel). Aan/uit met Ctrl + J of de knop in de
// navigatie; de seintjes komen uit useHypexLive.
const COLLAPSE_KEY = 'hypex_live_collapsed'

export function LiveOrb({ size = 44, pulse = 0, status }) {
  const [hit, setHit] = useState(false)
  useEffect(() => {
    if (!pulse) return
    setHit(true)
    const t = setTimeout(() => setHit(false), 900)
    return () => clearTimeout(t)
  }, [pulse])
  return (
    <span className={`hl-orb${hit ? ' is-hit' : ''}${status === 'connected' ? '' : ' is-idle'}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <circle className="hl-orb-r1" cx="50" cy="50" r="46" />
        <circle className="hl-orb-r2" cx="50" cy="50" r="36" />
        <circle className="hl-orb-r3" cx="50" cy="50" r="27" />
        <circle className="hl-orb-core" cx="50" cy="50" r="15" />
      </svg>
    </span>
  )
}

const STATUS = {
  connected: 'verbonden met Claude',
  connecting: 'verbinden…',
  error: 'geen verbinding',
  off: 'offline',
}

const hhmm = (ts) => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })

export default function LiveHud({ onClose, isMobile }) {
  const { status, topic, log, toasts, pulse } = useLiveStore()
  const [collapsed, setCollapsed] = useState(() => {
    try { const v = localStorage.getItem(COLLAPSE_KEY); return v == null ? !!isMobile : v === '1' } catch { return !!isMobile }
  })
  const setCol = (v) => { setCollapsed(v); try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0') } catch {} }
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!pulse) return
    setFlash(true)
    const t = setTimeout(() => setFlash(false), 700)
    return () => clearTimeout(t)
  }, [pulse])

  const empty = !topic.title && !topic.points.length && !log.length

  return (
    <div className={`hl-root${isMobile ? ' is-mobile' : ''}`} role="region" aria-label="Hypex Live">
      <span className="hl-corner tl" /><span className="hl-corner tr" /><span className="hl-corner bl" /><span className="hl-corner br" />
      <div className={`hl-edge${flash ? ' is-flash' : ''}`} />

      {!isMobile && (
        <div className="hl-status">
          <span className={`hl-dot is-${status}`} />
          <span className="hl-mono">HYPEX // LIVE</span>
          <span className="hl-mono hl-status-text">{STATUS[status] || status}</span>
        </div>
      )}

      {collapsed ? (
        <button type="button" className="hl-orb-btn" onClick={() => setCol(false)} aria-label="Hypex Live-paneel openen" title="Hypex Live">
          <LiveOrb size={isMobile ? 46 : 54} pulse={pulse} status={status} />
        </button>
      ) : (
        <aside className="hl-panel" aria-live="polite">
          <div className="hl-panel-head">
            <LiveOrb size={46} pulse={pulse} status={status} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="hl-name">Hypex</div>
              <div className="hl-mono hl-sub"><span className={`hl-dot is-${status}`} /> {STATUS[status] || status}</div>
            </div>
            <button type="button" className="hl-icon" onClick={() => setCol(true)} aria-label="Paneel inklappen" title="Inklappen"><ChevronRight size={15} /></button>
            <button type="button" className="hl-icon" onClick={onClose} aria-label="Live-modus uit" title="Live-modus uit (Ctrl + J)"><X size={15} /></button>
          </div>

          {status === 'error' && (
            <p className="hl-warn">Geen verbinding met het live-kanaal. Draai eenmalig de migratie <code>add_hypex_live.sql</code> in Supabase.</p>
          )}

          {empty ? (
            <div className="hl-empty">
              <div className="hl-mono">STAND-BY</div>
              <p>Praat met Claude in de Claude-app. Waar jullie het over hebben verschijnt hier, en Hypex springt mee naar die dag of taak.</p>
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
                  <ol className="hl-log">{log.slice(0, 8).map((l, i) => <li key={l.at + '-' + i}><span>{hhmm(l.at)}</span>{l.text}</li>)}</ol>
                </section>
              )}
            </>
          )}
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
