import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Lock, X } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { fmtPrice, symbolLabel } from './useTradingLive'
import { CONFIDENCE_Q, NO_ANSWER_MIN, choiceLabel, dayNL, decisionState, dirLabel, fmtDelay, timeNL, zoneLabel } from './decisions'
import './trading.css'

// /beslissing/<alert_event_id>: na een prijsalert in twee tikken vastleggen of je de setup neemt en hoe zeker je bent.
// Tik 1 (Neem/Pass) wordt meteen opgeslagen en vergrendeld (trading_decide_choice, choice_at); tik 2 (zekerheid 1–5)
// los, met een eigen tijdstempel (trading_decide_confidence). Elk veld kan één keer. Geen advies, geen orders.
export default function DecisionPage({ eventId, onClose }) {
  const [d, setD] = useState(undefined) // undefined = laden, null = niet gevonden
  const [price, setPrice] = useState(null)
  const [saving, setSaving] = useState(false)
  const [tooLate, setTooLate] = useState(false) // keuze kwam na de 60 minuten: server legde no_answer vast
  const [error, setError] = useState(null)
  const [note, setNote] = useState('')
  const [noteSaving, setNoteSaving] = useState(false)
  const tries = useRef(0)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('decisions').select('*').eq('alert_event_id', eventId).maybeSingle()
    if (e) { setError(/does not exist|schema cache/i.test(e.message) ? 'De beslissingen-log is nog niet ingericht (migratie add_trading_decisions.sql).' : e.message); setD(null); return }
    // Net gevuurd: de rij kan een tel later staan
    if (!data && tries.current < 3) { tries.current++; setTimeout(load, 1200); return }
    setD(data || null)
  }, [eventId])
  useEffect(() => { load() }, [load])

  // Prijs nu (en of de 60 minuten om zijn) zolang de pagina zichtbaar is
  const instrument = d?.instrument
  const open = decisionState(d) === 'open'
  useEffect(() => {
    if (!instrument) return
    let stop = false
    const tick = async () => {
      if (document.hidden) return
      const { data } = await supabase.from('trading_prices').select('data').maybeSingle()
      if (!stop) setPrice(data?.data?.[instrument] || null)
    }
    tick()
    const a = setInterval(tick, 5000)
    const b = open ? setInterval(load, 30000) : null
    return () => { stop = true; clearInterval(a); if (b) clearInterval(b) }
  }, [instrument, open, load])

  const rpc = async (fn, args) => {
    if (saving) return
    setSaving(true); setError(null)
    const { data, error: e } = await supabase.rpc(fn, { p_event: Number(eventId), ...args })
    setSaving(false)
    if (e) { setError(`Opslaan lukte niet: ${e.message}`); load(); return }
    setD(data)
    return data
  }
  const saveChoice = async (choice) => {
    const r = await rpc('trading_decide_choice', { p_choice: choice })
    if (r?.choice === 'no_answer') setTooLate(true)
  }
  const saveConfidence = (n) => rpc('trading_decide_confidence', { p_confidence: n })

  // Neem/Pass-knop in de melding (Android) = de eerste tik: meteen opslaan zodra de beslissing geladen is
  const fromAction = useRef(new URLSearchParams(window.location.search).get('keuze'))
  useEffect(() => {
    const k = fromAction.current
    if (decisionState(d) !== 'open' || (k !== 'take' && k !== 'pass')) return
    fromAction.current = null
    window.history.replaceState(null, '', window.location.pathname)
    saveChoice(k)
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveNote = async () => {
    if (!note.trim() || noteSaving) return
    setNoteSaving(true)
    const { data, error: e } = await supabase.rpc('trading_decision_note', { p_event: Number(eventId), p_note: note })
    setNoteSaving(false)
    if (e) { setError(`Notitie opslaan lukte niet: ${e.message}`); return }
    setD(data)
  }

  const state = decisionState(d)
  const mid = price?.b != null && price?.a != null ? (Number(price.b) + Number(price.a)) / 2 : price?.b
  const ageMin = d ? Math.floor((Date.now() - new Date(d.fired_at)) / 60000) : 0

  return (
    <div className="dc-page">
      <div className="dc-shell">
        <header className="dc-head">
          <span className="t-overline">Beslissing{d?.is_test ? ' · test' : ''}</span>
          <button type="button" className="dc-close" onClick={onClose} aria-label="Sluiten, naar Trading"><X size={18} /></button>
        </header>

        {d === undefined && <p className="t-meta">Laden…</p>}
        {d === null && (
          <div className="dc-card">
            <p className="dc-big">Niet gevonden</p>
            <p className="t-meta">{error || 'Deze melding heeft geen beslissing (of hoort bij een ander account).'}</p>
            <button type="button" className="btn-ghost dc-wide" onClick={onClose}>Naar Trading</button>
          </div>
        )}

        {d && (
          <>
            <div className="dc-card dc-info">
              <div className="dc-inst">
                <strong>{symbolLabel(d.instrument)}</strong>
                {d.direction && <span className={`dc-dir is-${d.direction}`}>{dirLabel(d.direction)}</span>}
              </div>
              {zoneLabel(d) && <div className="dc-zone tnum">{zoneLabel(d)}</div>}
              <dl className="dc-facts">
                <div><dt>Alert</dt><dd className="tnum">{dayNL(d.fired_at)} {timeNL(d.fired_at)}{state === 'open' ? ` · ${ageMin} min geleden` : ''}</dd></div>
                <div><dt>Prijs nu</dt><dd className="tnum">{mid != null ? fmtPrice(d.instrument, mid) : '—'}</dd></div>
              </dl>
            </div>

            {state === 'duplicate' && (
              <div className="dc-card">
                <p className="dc-big">Zelfde idee als eerder vandaag</p>
                <p className="t-meta">Deze zone gaf vandaag al een alert. Je beslissing hoort bij die eerste melding.</p>
                <a className="btn-ghost dc-wide" href={`/beslissing/${d.duplicate_of}`}>Naar de eerste melding</a>
              </div>
            )}

            {state === 'no_answer' && (
              <div className="dc-card dc-locked">
                <p className="dc-big"><Lock size={16} /> {tooLate ? 'Te laat' : 'Geen antwoord'}</p>
                <p className="t-meta">{tooLate
                  ? "Te laat — dit idee is als 'geen antwoord' vastgelegd."
                  : `Niet vastgelegd binnen ${NO_ANSWER_MIN} minuten na de alert. Dit blijft zo staan.`}</p>
              </div>
            )}

            {(state === 'chosen' || state === 'done') && (
              <div className="dc-card dc-locked">
                <p className="dc-big"><Lock size={16} /> {choiceLabel(d.choice)}{d.confidence != null ? ` · zekerheid ${d.confidence}/5` : ''}</p>
                <p className="t-meta">
                  {state === 'done' ? 'Al vastgelegd' : 'Vastgelegd'} om {timeNL(d.choice_at)} ({fmtDelay(d.response_delay_s)} na de alert)
                  {d.confidence_at ? ` · zekerheid om ${timeNL(d.confidence_at)}` : ''}. Dit kan niet meer veranderen.
                </p>
              </div>
            )}

            {state === 'open' && (
              <div className="dc-card">
                <p className="dc-q">Neem je dit idee?</p>
                <div className="dc-two">
                  <button type="button" className="dc-btn is-take" onClick={() => saveChoice('take')} disabled={saving}>Neem</button>
                  <button type="button" className="dc-btn is-pass" onClick={() => saveChoice('pass')} disabled={saving}>Pass</button>
                </div>
                <p className="t-meta dc-scale"><span>Je keuze wordt meteen vastgelegd.</span></p>
              </div>
            )}

            {state === 'chosen' && (
              <div className="dc-card">
                <p className="dc-q">{CONFIDENCE_Q}</p>
                <div className="dc-five">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button key={n} type="button" className="dc-btn dc-num" onClick={() => saveConfidence(n)} disabled={saving}>{n}</button>
                  ))}
                </div>
                <p className="t-meta dc-scale"><span>1 = twijfel</span><span>5 = heel zeker</span></p>
              </div>
            )}

            {state === 'done' && (
              <div className="dc-card">
                {d.note ? (
                  <><p className="t-meta">Notitie</p><p className="dc-note">{d.note}</p></>
                ) : (
                  <>
                    <label className="t-meta" htmlFor="dc-note">Notitie (optioneel, verandert je antwoord niet)</label>
                    <textarea id="dc-note" className="dc-textarea" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Wat zag je?" />
                    <button type="button" className="btn-ghost dc-wide" onClick={saveNote} disabled={!note.trim() || noteSaving}>{noteSaving ? 'Opslaan…' : 'Notitie opslaan'}</button>
                  </>
                )}
              </div>
            )}

            {(state === 'chosen' || state === 'done') && <p className="dc-ok"><Check size={14} /> Vastgelegd om {timeNL(d.choice_at)}</p>}
            {error && <p className="tr-warn">{error}</p>}
            <button type="button" className="btn-ghost dc-wide" onClick={onClose}>Naar Trading</button>
          </>
        )}
      </div>
    </div>
  )
}
