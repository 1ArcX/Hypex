import React, { useEffect, useState } from 'react'
import { Bot, Pin, PinOff, Plus, Trash2, X } from 'lucide-react'
import { supabase } from '../supabaseClient'

// Atlas (Claude als persoonlijke assistent): doelen + wat hij onthoudt (tabel atlas_memory, migratie add_atlas.sql).
// Claude leest dit via get_context aan het begin van elk gesprek.

const AREAS = ['leven', 'school', 'sport', 'trading', 'werk', 'geld']
const btn = { border: '1px solid var(--c-border-strong)', borderRadius: 9, padding: '6px 8px', background: 'var(--c-surface-2)', color: 'var(--c-text-2)', cursor: 'pointer', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }
const input = { flex: 1, minWidth: 0, boxSizing: 'border-box', padding: 8, borderRadius: 8, border: '1px solid var(--c-border-strong)', background: 'var(--c-surface-2)', color: 'var(--c-text)', fontSize: 13 }
const label = { fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--c-text-3)', margin: '16px 0 8px' }

export default function AtlasSettings({ onClose }) {
  const [rows, setRows] = useState([])
  const [uid, setUid] = useState(null)
  const [missing, setMissing] = useState(false)
  const [draft, setDraft] = useState({ text: '', area: 'leven' })
  const [fact, setFact] = useState('')

  const [rhythm, setRhythm] = useState(null) // atlas_settings (ochtendbriefing/avondafsluiting)

  const load = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUid(user?.id || null)
    const r = await supabase.from('atlas_settings').select('briefing_on, briefing_time, evening_on, evening_time').maybeSingle()
    setRhythm(r.error ? false : (r.data || { briefing_on: true, briefing_time: '07:30', evening_on: true, evening_time: '21:00' }))
    const { data, error } = await supabase.from('atlas_memory').select('id, kind, area, text, pinned, created_at').order('created_at')
    if (error) { setMissing(true); return }
    setRows(data || [])
  }
  useEffect(() => { load() }, [])

  const add = async (kind, text, area = null) => {
    if (!text.trim() || !uid) return
    const { error } = await supabase.from('atlas_memory').insert({ user_id: uid, kind, text: text.trim(), area })
    if (error) window.alert(`Opslaan lukte niet: ${error.message}`)
    load()
  }
  const update = async (id, patch) => { await supabase.from('atlas_memory').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id); load() }
  const remove = async (id) => { await supabase.from('atlas_memory').delete().eq('id', id); load() }
  const saveRhythm = async (patch) => {
    const next = { ...rhythm, ...patch }
    setRhythm(next)
    const now = new Date().toTimeString().slice(0, 5)
    const extra = {}
    // Nieuwe tijd die vandaag nog komt → vandaag alsnog sturen
    if (patch.briefing_time && patch.briefing_time >= now) extra.last_briefing = null
    if (patch.evening_time && patch.evening_time >= now) extra.last_evening = null
    const { error } = await supabase.from('atlas_settings').upsert({ user_id: uid, ...next, ...extra, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) window.alert(`Opslaan lukte niet: ${error.message}`)
  }

  const goals = rows.filter(r => r.kind === 'goal')
  const facts = rows.filter(r => r.kind === 'fact' || r.kind === 'pattern').sort((a, b) => b.pinned - a.pinned)
  const last = rows.filter(r => r.kind === 'session').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]

  const Row = ({ r, showArea }) => (
    <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', padding: '6px 0', borderBottom: '1px solid var(--c-border)' }}>
      {showArea && (
        <select value={r.area || 'leven'} onChange={e => update(r.id, { area: e.target.value })} aria-label="Gebied"
          style={{ ...input, flex: '0 0 84px', padding: '6px 4px', fontSize: 12 }}>
          {AREAS.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
      )}
      <textarea defaultValue={r.text} rows={Math.min(4, Math.ceil(r.text.length / 48))} aria-label="Tekst"
        onBlur={e => { if (e.target.value.trim() && e.target.value.trim() !== r.text) update(r.id, { text: e.target.value.trim() }) }}
        style={{ ...input, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.4 }} />
      {!showArea && (
        <button onClick={() => update(r.id, { pinned: !r.pinned })} style={{ ...btn, color: r.pinned ? 'var(--accent)' : btn.color }} title={r.pinned ? 'Losmaken' : 'Vastzetten'} aria-label={r.pinned ? 'Losmaken' : 'Vastzetten'}>
          {r.pinned ? <Pin size={13} /> : <PinOff size={13} />}
        </button>
      )}
      <button onClick={() => remove(r.id)} style={{ ...btn, color: 'var(--c-danger)' }} title="Verwijderen" aria-label="Verwijderen"><Trash2 size={13} /></button>
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 110, padding: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.65)', backdropFilter: 'blur(8px)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="glass-card" style={{ width: '100%', maxWidth: 520, padding: 20, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h2 style={{ margin: 0, color: 'var(--c-text)', fontSize: 17, display: 'flex', alignItems: 'center', gap: 7 }}><Bot size={17} style={{ color: 'var(--accent)' }} />Atlas</h2>
          <button aria-label="Sluiten" onClick={onClose} style={{ ...btn, padding: 5 }}><X size={16} /></button>
        </div>
        <p style={{ margin: 0, color: 'var(--c-text-2)', fontSize: 12, lineHeight: 1.5 }}>
          Atlas is Claude als je persoonlijke assistent. Aan het begin van elk gesprek leest hij je doelen, wat hij over je weet en het vorige gesprek. Hier kun je dat zelf bekijken en aanpassen.
        </p>

        {missing ? (
          <p style={{ marginTop: 14, fontSize: 12, color: 'var(--c-warning)' }}>Draai eerst de migratie <code>add_atlas.sql</code> in Supabase.</p>
        ) : (
          <>
            <p style={label}>Doelen</p>
            {goals.map(r => <Row key={r.id} r={r} showArea />)}
            <form onSubmit={e => { e.preventDefault(); add('goal', draft.text, draft.area); setDraft({ ...draft, text: '' }) }} style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <select value={draft.area} onChange={e => setDraft({ ...draft, area: e.target.value })} aria-label="Gebied" style={{ ...input, flex: '0 0 84px', padding: '6px 4px', fontSize: 12 }}>
                {AREAS.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
              <input value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value })} placeholder="Nieuw doel…" style={input} />
              <button type="submit" style={{ ...btn, color: 'var(--accent)' }} aria-label="Doel toevoegen"><Plus size={14} /></button>
            </form>

            <p style={label}>Wat Atlas onthoudt</p>
            {facts.length ? facts.map(r => <Row key={r.id} r={r} />) : <p style={{ fontSize: 12, color: 'var(--c-text-3)', margin: 0 }}>Nog niets. Atlas onthoudt dingen zelf tijdens gesprekken.</p>}
            <form onSubmit={e => { e.preventDefault(); add('fact', fact); setFact('') }} style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <input value={fact} onChange={e => setFact(e.target.value)} placeholder="Iets wat Atlas moet weten…" style={input} />
              <button type="submit" style={{ ...btn, color: 'var(--accent)' }} aria-label="Toevoegen"><Plus size={14} /></button>
            </form>

            <p style={label}>Dagritme · pushmeldingen</p>
            {rhythm === false ? (
              <p style={{ fontSize: 12, color: 'var(--c-warning)', margin: 0 }}>Draai eerst de migratie <code>add_atlas_rhythm.sql</code> in Supabase.</p>
            ) : rhythm && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[['briefing', 'Ochtendbriefing', 'Agenda, taken, waar je op moet letten en een motiverende zin'], ['evening', 'Avondafsluiting', 'Herinnering voor je dagrecap (alleen als die nog open is)']].map(([k, title, sub]) => (
                  <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--c-text)' }}>
                    <input type="checkbox" checked={!!rhythm[`${k}_on`]} onChange={e => saveRhythm({ [`${k}_on`]: e.target.checked })} />
                    <span style={{ flex: 1 }}>{title}<span style={{ display: 'block', fontSize: 11, color: 'var(--c-text-3)' }}>{sub}</span></span>
                    <input type="time" value={String(rhythm[`${k}_time`] || '').slice(0, 5)} disabled={!rhythm[`${k}_on`]} aria-label={`Tijd ${title}`}
                      onChange={e => e.target.value && saveRhythm({ [`${k}_time`]: e.target.value })} style={{ ...input, flex: '0 0 96px' }} />
                  </label>
                ))}
              </div>
            )}

            {last && (
              <>
                <p style={label}>Vorig gesprek · {new Date(last.created_at).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--c-text-2)', lineHeight: 1.5 }}>{last.text}</p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
