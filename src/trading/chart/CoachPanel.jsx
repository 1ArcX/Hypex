import React, { useEffect, useState } from 'react'
import { MessageSquarePlus, X } from 'lucide-react'

// Alleen lokaal (npm run dev): feedback van de trading-coach op de SMC-markeringen.
// Elke opmerking gaat met context (instrument, timeframe, instellingen, gekozen candle, markeringen in beeld)
// naar scratch/coach-feedback.jsonl via de dev-server.

const KINDS = ['Klopt niet', 'Mist iets', 'Anders dan de indicator', 'Past niet bij de cursus', 'Klopt / goed', 'Idee']
const fmt = (ts) => (ts ? new Date(ts).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

export default function CoachPanel({ getContext, pinned, onClearPin }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState(KINDS[0])
  const [text, setText] = useState('')
  const [list, setList] = useState([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  const load = () => fetch('/__coach/feedback').then(r => r.json()).then(setList).catch(() => {})
  useEffect(() => { if (open) load() }, [open])

  const send = async () => {
    if (!text.trim()) return
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/__coach/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, text: text.trim(), context: getContext() }) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      setText(''); onClearPin?.(); setMsg('Opgeslagen.'); load()
    } catch (e) { setMsg(`Opslaan lukte niet: ${e.message}`) }
    setBusy(false)
  }

  if (!open) {
    return <button type="button" className="coach-fab" onClick={() => setOpen(true)} aria-label="Coach-feedback geven"><MessageSquarePlus size={15} /> Coach-feedback</button>
  }
  return (
    <section className="coach-panel" aria-label="Coach-feedback">
      <header>
        <strong>Coach-feedback</strong>
        <button type="button" onClick={() => setOpen(false)} aria-label="Sluiten"><X size={14} /></button>
      </header>
      <p className="t-meta">Klik op een candle om je opmerking eraan te koppelen. Instrument, timeframe, SMC-instellingen en de markeringen in beeld gaan automatisch mee.</p>
      <div className="coach-pin">
        Candle: <b>{pinned ? fmt(pinned.timestamp) : 'geen (hele beeld)'}</b>
        {pinned && <button type="button" onClick={onClearPin}>loslaten</button>}
      </div>
      <div className="coach-kinds" role="radiogroup" aria-label="Soort feedback">
        {KINDS.map(k => <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>{k}</button>)}
      </div>
      <label className="coach-text">
        <span>Opmerking</span>
        <textarea rows={5} value={text} onChange={e => setText(e.target.value)} placeholder="Bijv.: deze CHoCH hoort hier niet, in de cursus is dit pas een MSS als … / de FVG mist bij … / de indicator tekent hier een OB op …" />
      </label>
      <button type="button" className="btn-primary coach-send" onClick={send} disabled={busy || !text.trim()}>{busy ? 'Opslaan…' : 'Feedback opslaan'}</button>
      {msg && <p className="t-meta" role="status">{msg}</p>}
      {list.length > 0 && (
        <div className="coach-list">
          <h4>Eerder gegeven ({list.length})</h4>
          {[...list].reverse().slice(0, 30).map(f => (
            <article key={f.id}>
              <div className="coach-meta">{f.kind} · {f.context?.symbol} {f.context?.tf} · {f.context?.candle ? fmt(f.context.candle) : 'beeld'} · <i>{f.status}</i></div>
              <p>{f.text}</p>
              {f.reply && <p className="coach-reply">↳ {f.reply}</p>}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
