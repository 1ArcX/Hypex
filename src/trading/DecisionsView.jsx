import { useCallback, useEffect, useState } from 'react'
import { Database, Download, FlaskConical } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { Card, CardHeader, EmptyState } from '../components/ui'
import { symbolLabel } from './useTradingLive'
import { choiceLabel, dayNL, dirLabel, fmtDelay, isoWeek, timeNL, toCsv, weekCounts, zoneLabel } from './decisions'

// Trading → Beslissingen: alle vastgelegde beslissingen bij alerts, tellingen per week en CSV-export.
// Bewust geen scores, winrates of uitkomsten: die komen later uit een apart script.
export default function DecisionsView() {
  const [rows, setRows] = useState(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const all = []
    for (let from = 0; from < 10000; from += 1000) {
      const { data, error } = await supabase.from('decisions').select('*').order('fired_at', { ascending: false }).range(from, from + 999)
      if (error) { if (/does not exist|schema cache/i.test(error.message)) setMissing(true); setRows([]); return }
      all.push(...data)
      if (data.length < 1000) break
    }
    setRows(all)
  }, [])

  useEffect(() => {
    load()
    const vis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [load])

  const exportCsv = () => {
    const blob = new Blob([toCsv(rows || [])], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `beslissingen-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const test = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('trading_decision_test', { p_symbol: 'EURUSD' })
    setBusy(false)
    if (error) { window.alert(`Test lukte niet: ${error.message}`); return }
    load()
    if (window.confirm('Test-alert verstuurd (je krijgt ook een melding). Nu de beslissingspagina openen?')) window.location.assign(`/beslissing/${data}`)
  }

  if (missing) return <Card><EmptyState icon={Database} title="Beslissingen nog niet klaar" text="Draai supabase/migrations/add_trading_decisions.sql in Supabase → SQL Editor en herlaad de pagina." /></Card>
  if (!rows) return <p className="t-meta">Laden…</p>

  const weeks = weekCounts(rows)
  return (
    <div className="dc-view">
      <Card>
        <CardHeader title="Beslissingen" />
        <p className="t-meta" style={{ margin: '0 0 10px' }}>
          Elke alert op een getekende zone of lijn vraagt: Neem of Pass, en hoe zeker je bent. Neem/Pass wordt bij de eerste tik vastgelegd en vergrendeld; zekerheid apart. Geen keuze binnen 60 minuten = "geen antwoord". Scores komen hier bewust niet.
        </p>
        <div className="dc-actions">
          <button type="button" className="btn-ghost tr-btn" onClick={exportCsv} disabled={!rows.length}><Download size={14} /> Exporteer CSV</button>
          <button type="button" className="btn-ghost tr-btn" onClick={test} disabled={busy}><FlaskConical size={14} /> Test-alert</button>
        </div>
      </Card>

      {weeks.length > 0 && (
        <Card>
          <CardHeader title="Per week" />
          <table className="dc-table">
            <thead><tr><th>Week</th><th>Beantwoord</th><th>Geen antwoord</th><th>Te laat</th><th>Open</th></tr></thead>
            <tbody>
              {weeks.map(w => (
                <tr key={w.week}><td>Week {isoWeek(w.week)}</td><td className="tnum">{w.answered}</td><td className="tnum">{w.no_answer}</td><td className="tnum">{w.late}</td><td className="tnum">{w.open}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card>
        <CardHeader title="Alle beslissingen" />
        {!rows.length ? (
          <p className="t-meta">Nog geen beslissingen. Zet een alert op een getekende zone of lijn; als hij vuurt, vraagt de melding om je keuze.</p>
        ) : (
          <div className="dc-scroll">
            <table className="dc-table">
              <thead><tr><th>Alert</th><th>Instrument</th><th>Zone</th><th>Keuze</th><th>Zeker</th><th>Reactie</th><th /></tr></thead>
              <tbody>
                {rows.map(d => {
                  return (
                    <tr key={d.id} className={d.duplicate_of != null || d.is_test ? 'is-dim' : ''}>
                      <td className="tnum"><a href={`/beslissing/${d.alert_event_id}`}>{dayNL(d.fired_at)} {timeNL(d.fired_at)}</a></td>
                      <td>{symbolLabel(d.instrument)}{d.direction ? ` · ${dirLabel(d.direction)}` : ''}</td>
                      <td className="tnum">{zoneLabel(d) || '—'}</td>
                      <td>{d.duplicate_of != null ? 'Dubbel' : choiceLabel(d.choice)}</td>
                      <td className="tnum">{d.confidence ?? '—'}</td>
                      <td className="tnum">{fmtDelay(d.response_delay_s)}</td>
                      <td>{[d.late && 'te laat', d.is_test && 'test', d.note && 'notitie'].filter(Boolean).join(' · ')}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
