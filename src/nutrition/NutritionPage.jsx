import React, { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Database, Plus, Target, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { Card, CardHeader, EmptyState, FilterTabs, IconButton, Pill, ProgressBar } from '../components/ui'
import { todayISO, toISO } from '../utils/recurrence'
import { useNutrition } from './useNutrition'
import { ACTIVITY_LABEL, GOAL_LABEL, SLOTS, SLOT_LABEL, computeTargets, dayStatus, macrosOf, sumMacros } from './lib/targets'
import './nutrition.css'

// Hypex Voeding (fase 4): macro's per dag, vaste maaltijden (shake met aanpasbare hoeveelheden), doelen uit je profiel.
// Atlas logt pratend via de connector (log_food); hier zie en corrigeer je alles.

const TABS = [{ value: 'today', label: 'Vandaag' }, { value: 'meals', label: 'Maaltijden' }, { value: 'goals', label: 'Doelen' }]
const TAB_KEY = 'nutrition_tab'
const n0 = (v) => Math.round(Number(v) || 0)
const addDays = (ds, k) => { const d = new Date(ds + 'T12:00'); d.setDate(d.getDate() + k); return toISO(d) }
const dayTitle = (ds) => {
  const t = todayISO()
  if (ds === t) return 'Vandaag'
  if (ds === addDays(t, -1)) return 'Gisteren'
  return new Date(ds + 'T12:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' })
}
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const guessSlot = () => { const h = new Date().getHours(); return h < 11 ? 'ontbijt' : h < 15 ? 'lunch' : h < 20 ? 'diner' : 'snack' }

export default function NutritionPage({ userId }) {
  const [tab, setTabState] = useState(() => { try { return localStorage.getItem(TAB_KEY) || 'today' } catch { return 'today' } })
  const setTab = (v) => { setTabState(v); try { localStorage.setItem(TAB_KEY, v) } catch { /* */ } }
  const [day, setDay] = useState(todayISO())
  const n = useNutrition(userId, day)

  return (
    <div className="nu-page">
      <div className="nu-wrap">
        <div className="nu-head">
          <h1 className="t-page hide-mobile">Voeding</h1>
          <FilterTabs items={TABS} value={tab} onChange={setTab} label="Voeding-weergave" />
        </div>
        {!n.loaded ? <p className="t-meta">Laden…</p>
          : n.missing ? <Card><EmptyState icon={Database} title="Database nog niet klaar" text="Draai supabase/migrations/add_nutrition.sql in Supabase → SQL Editor en herlaad de pagina." /></Card>
          : tab === 'meals' ? <Meals n={n} />
          : tab === 'goals' ? <Goals n={n} />
          : <Today n={n} day={day} setDay={setDay} goGoals={() => setTab('goals')} />}
      </div>
    </div>
  )
}

/* ── Vandaag ─────────────────────────────────────────────────────────── */
function Today({ n, day, setDay, goGoals }) {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const isToday = day === todayISO()
  const st = dayStatus(n.totals, n.targets, nowHM(), isToday)
  const bySlot = useMemo(() => {
    const g = Object.fromEntries(SLOTS.map(s => [s, []])); const loose = []
    for (const l of n.logs) (g[l.slot] || loose).push(l)
    return { g, loose }
  }, [n.logs])

  return (
    <>
      <div className="nu-daynav">
        <IconButton icon={ChevronLeft} label="Vorige dag" onClick={() => setDay(addDays(day, -1))} />
        <button type="button" className="nu-daytitle" onClick={() => setDay(todayISO())}>{dayTitle(day)}</button>
        <IconButton icon={ChevronRight} label="Volgende dag" onClick={() => setDay(addDays(day, 1))} disabled={isToday} />
      </div>

      <Card glow="accent">
        {n.targets ? (
          <div className="nu-summary">
            <Ring value={n.totals.kcal} max={n.targets.kcal} />
            <div className="nu-macros">
              <MacroBar label="Eiwit" value={n.totals.protein} max={n.targets.protein_g} tone="success" />
              <MacroBar label="Koolhydraten" value={n.totals.carbs} max={n.targets.carbs_g} tone="accent" />
              <MacroBar label="Vet" value={n.totals.fat} max={n.targets.fat_g} tone="warning" />
              {st && (
                <p className={`nu-status ${st.done ? 'ok' : st.behind ? 'behind' : ''}`}>
                  {st.done ? 'Doel gehaald, lekker bezig.'
                    : isToday ? (st.behind ? `Achter op schema: nog ${n0(st.leftKcal)} kcal en ${n0(st.leftProtein)} g eiwit te gaan.` : `Op schema · nog ${n0(st.leftKcal)} kcal, ${n0(st.leftProtein)} g eiwit.`)
                      : `Niet gehaald: ${n0(st.leftKcal)} kcal en ${n0(st.leftProtein)} g eiwit tekort.`}
                </p>
              )}
            </div>
          </div>
        ) : (
          <EmptyState icon={Target} title="Nog geen doelen" text="Vul je lengte, gewicht en leeftijd in; Hypex rekent je kcal en macro's voor een bulk uit."
            action={<button type="button" className="btn-primary" onClick={goGoals}>Doelen instellen</button>} />
        )}
      </Card>

      {[...SLOTS, ...(bySlot.loose.length ? ['_'] : [])].map(slot => {
        const list = slot === '_' ? bySlot.loose : bySlot.g[slot]
        const t = sumMacros(list)
        return (
          <Card key={slot}>
            <CardHeader title={slot === '_' ? 'Overig' : SLOT_LABEL[slot]} action={list.length ? <span className="t-meta tnum">{n0(t.kcal)} kcal · {n0(t.protein)} g eiwit</span> : null} />
            {list.length ? (
              <div className="nu-list">
                {list.map(l => (
                  <button key={l.id} type="button" className="nu-row" onClick={() => setEditing(l)}>
                    <span className="nu-row-name">{l.name}{l.estimated && <small> · geschat</small>}<small>{[l.time, l.grams ? `${n0(l.grams)} g` : null, l.items?.length ? `${l.items.length} ingrediënten` : null].filter(Boolean).join(' · ')}</small></span>
                    <span className="nu-row-macros tnum"><b>{n0(l.kcal)}</b> kcal<small>E {n0(l.protein)} · K {n0(l.carbs)} · V {n0(l.fat)}</small></span>
                  </button>
                ))}
              </div>
            ) : <p className="t-meta" style={{ margin: 0 }}>Nog niets.</p>}
          </Card>
        )
      })}

      <button type="button" className="btn-primary nu-fab" onClick={() => setAdding(true)}><Plus size={16} /> Eten</button>
      {adding && <AddFoodSheet n={n} onClose={() => setAdding(false)} />}
      {editing && <EditLogSheet n={n} log={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function Ring({ value, max }) {
  const pct = max ? Math.min(1, value / max) : 0
  const R = 52, C = 2 * Math.PI * R
  return (
    <div className="nu-ring" role="img" aria-label={`${n0(value)} van ${max} kcal`}>
      <svg viewBox="0 0 120 120" width="132" height="132">
        <circle cx="60" cy="60" r={R} fill="none" stroke="var(--c-surface-3)" strokeWidth="10" />
        <circle cx="60" cy="60" r={R} fill="none" stroke="var(--accent)" strokeWidth="10" strokeLinecap="round"
          strokeDasharray={`${C * pct} ${C}`} transform="rotate(-90 60 60)" style={{ transition: 'stroke-dasharray .5s var(--ease)' }} />
      </svg>
      <div className="nu-ring-text"><b className="tnum">{n0(value)}</b><small className="tnum">van {max} kcal</small></div>
    </div>
  )
}

function MacroBar({ label, value, max, tone }) {
  return (
    <div className="nu-macro">
      <div className="nu-macro-top"><span>{label}</span><span className="tnum">{n0(value)} / {max || '–'} g</span></div>
      <ProgressBar value={value} max={max || 1} tone={tone} label={label} />
    </div>
  )
}

/* ── Sheet (portal: page-transition houdt een transform vast) ─────────── */
function Sheet({ title, onClose, children }) {
  return createPortal(
    <div className="nu-sheet-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="nu-sheet" role="dialog" aria-label={title}>
        <div className="nu-sheet-head"><b>{title}</b><IconButton icon={X} label="Sluiten" onClick={onClose} /></div>
        <div className="nu-sheet-body">{children}</div>
      </div>
    </div>, document.body)
}

/** Ingrediënten met grammen (+ / −); per regel macro's, totaal live. */
function ItemEditor({ items, setItems }) {
  const t = sumMacros(items)
  const set = (i, grams) => setItems(items.map((x, j) => (j === i ? { ...x, grams: Math.max(0, grams) } : x)))
  return (
    <div className="nu-items">
      {items.map((x, i) => {
        const m = x.per100 ? macrosOf(x.per100, x.grams) : x
        return (
          <div key={i} className="nu-item">
            <span className="nu-item-name">{x.name}<small className="tnum">{n0(m.kcal)} kcal · E {n0(m.protein)}{x.per100 ? '' : ' · geschat'}</small></span>
            {x.per100 && <div className="nu-step">
              <button type="button" aria-label={`Minder ${x.name}`} onClick={() => set(i, (Number(x.grams) || 0) - (x.grams > 20 ? 10 : 1))}>−</button>
              <input type="number" inputMode="decimal" value={x.grams} onChange={e => set(i, Number(e.target.value))} aria-label={`Gram ${x.name}`} />
              <span>g</span>
              <button type="button" aria-label={`Meer ${x.name}`} onClick={() => set(i, (Number(x.grams) || 0) + (x.grams >= 20 ? 10 : 1))}>+</button>
            </div>}
          </div>
        )
      })}
      <div className="nu-total tnum"><b>{n0(t.kcal)} kcal</b> · eiwit {n0(t.protein)} g · koolh. {n0(t.carbs)} g · vet {n0(t.fat)} g</div>
    </div>
  )
}

function SlotPicker({ value, onChange }) {
  return <FilterTabs variant="segmented" label="Maaltijdmoment" value={value} onChange={onChange} items={SLOTS.map(s => ({ value: s, label: SLOT_LABEL[s] }))} wrap />
}

function AddFoodSheet({ n, onClose }) {
  const [mode, setMode] = useState(n.templates.length ? 'vast' : 'snel')
  const [slot, setSlot] = useState(guessSlot())
  const [tpl, setTpl] = useState(null)
  const [items, setItems] = useState([])
  const [food, setFood] = useState(null)
  const [grams, setGrams] = useState(100)
  const [q, setQ] = useState('')
  const [quick, setQuick] = useState({ name: '', kcal: '', protein: '', carbs: '', fat: '' })
  const pick = (t) => { setTpl(t); setItems((t.items || []).map(x => ({ ...x }))); if (t.slot) setSlot(t.slot) }
  const foods = n.foods.filter(f => !q || f.name.toLowerCase().includes(q.toLowerCase()))

  const save = async () => {
    if (mode === 'vast' && tpl) await n.addLog({ name: tpl.name, slot, items, template_id: tpl.id })
    else if (mode === 'product' && food) {
      const per100 = { kcal: food.kcal, protein: food.protein, carbs: food.carbs, fat: food.fat }
      await n.addLog({ name: food.name, slot, food_id: food.id, grams, items: [{ name: food.name, grams, per100, food_id: food.id }] })
    } else if (mode === 'snel' && quick.name.trim()) await n.addLog({ name: quick.name.trim(), slot, kcal: Number(quick.kcal) || 0, protein: Number(quick.protein) || 0, carbs: Number(quick.carbs) || 0, fat: Number(quick.fat) || 0, estimated: true })
    else return
    onClose()
  }

  return (
    <Sheet title="Eten toevoegen" onClose={onClose}>
      <FilterTabs label="Hoe" value={mode} onChange={setMode} items={[{ value: 'vast', label: 'Vaste maaltijd' }, { value: 'product', label: 'Product' }, { value: 'snel', label: 'Snel' }]} />
      <SlotPicker value={slot} onChange={setSlot} />
      {mode === 'vast' && (!n.templates.length
        ? <p className="t-meta">Nog geen vaste maaltijden. Maak er een bij Maaltijden.</p>
        : !tpl ? (
          <div className="nu-list">
            {n.templates.map(t => { const m = sumMacros(t.items); return (
              <button key={t.id} type="button" className="nu-row" onClick={() => pick(t)}>
                <span className="nu-row-name">{t.name}<small>{(t.items || []).length} ingrediënten</small></span>
                <span className="nu-row-macros tnum"><b>{n0(m.kcal)}</b> kcal<small>E {n0(m.protein)} g</small></span>
              </button>) })}
          </div>
        ) : (
          <>
            <p className="nu-picked">{tpl.name} <button type="button" className="btn-ghost" onClick={() => setTpl(null)}>andere</button></p>
            <ItemEditor items={items} setItems={setItems} />
          </>
        ))}
      {mode === 'product' && (!food ? (
        <>
          <input className="nu-input" placeholder="Zoek in je producten…" value={q} onChange={e => setQ(e.target.value)} />
          <div className="nu-list">
            {foods.map(f => (
              <button key={f.id} type="button" className="nu-row" onClick={() => { setFood(f); setGrams(f.serving_g || 100) }}>
                <span className="nu-row-name">{f.name}{f.brand && <small>{f.brand}</small>}</span>
                <span className="nu-row-macros tnum"><b>{n0(f.kcal)}</b> /100 g<small>E {n0(f.protein)}</small></span>
              </button>
            ))}
            {!foods.length && <p className="t-meta">Geen producten gevonden. Zoeken in de grote database (NEVO, barcodes) komt hierna; voeg nu een eigen product toe bij Maaltijden.</p>}
          </div>
        </>
      ) : (
        <>
          <p className="nu-picked">{food.name} <button type="button" className="btn-ghost" onClick={() => setFood(null)}>ander</button></p>
          <ItemEditor items={[{ name: food.name, grams, per100: food }]} setItems={(it) => setGrams(it[0].grams)} />
          {food.serving_g && <button type="button" className="btn-ghost" onClick={() => setGrams(food.serving_g)}>1 {food.serving_label || 'portie'} ({food.serving_g} g)</button>}
        </>
      ))}
      {mode === 'snel' && (
        <div className="nu-form">
          <label className="wide">Wat<input value={quick.name} onChange={e => setQuick({ ...quick, name: e.target.value })} placeholder="bv. Döner van de kebabzaak" /></label>
          {['kcal', 'protein', 'carbs', 'fat'].map(k => (
            <label key={k}>{{ kcal: 'kcal', protein: 'Eiwit (g)', carbs: 'Koolh. (g)', fat: 'Vet (g)' }[k]}<input type="number" inputMode="decimal" value={quick[k]} onChange={e => setQuick({ ...quick, [k]: e.target.value })} /></label>
          ))}
          <p className="t-meta wide">Tip: vertel het aan Atlas, die schat de macro's voor je.</p>
        </div>
      )}
      <div className="nu-actions"><button type="button" className="btn-primary" onClick={save}>Toevoegen</button></div>
    </Sheet>
  )
}

function EditLogSheet({ n, log, onClose }) {
  const [items, setItems] = useState((log.items || []).map(x => ({ ...x })))
  const [slot, setSlot] = useState(log.slot || guessSlot())
  const [m, setM] = useState({ kcal: n0(log.kcal), protein: n0(log.protein), carbs: n0(log.carbs), fat: n0(log.fat) })
  const save = async () => {
    await n.updateLog(log.id, items.length ? { items, slot } : { slot, kcal: Number(m.kcal) || 0, protein: Number(m.protein) || 0, carbs: Number(m.carbs) || 0, fat: Number(m.fat) || 0 })
    onClose()
  }
  return (
    <Sheet title={log.name} onClose={onClose}>
      <SlotPicker value={slot} onChange={setSlot} />
      {items.length ? <ItemEditor items={items} setItems={setItems} /> : (
        <div className="nu-form">
          {['kcal', 'protein', 'carbs', 'fat'].map(k => (
            <label key={k}>{{ kcal: 'kcal', protein: 'Eiwit (g)', carbs: 'Koolh. (g)', fat: 'Vet (g)' }[k]}<input type="number" inputMode="decimal" value={m[k]} onChange={e => setM({ ...m, [k]: e.target.value })} /></label>
          ))}
        </div>
      )}
      <div className="nu-actions">
        <button type="button" className="btn-ghost nu-danger" onClick={async () => { await n.deleteLog(log.id); onClose() }}><Trash2 size={14} /> Verwijderen</button>
        <button type="button" className="btn-primary" onClick={save}>Opslaan</button>
      </div>
    </Sheet>
  )
}

/* ── Maaltijden (vaste maaltijden + eigen producten) ─────────────────── */
function Meals({ n }) {
  const [edit, setEdit] = useState(null)
  const [food, setFood] = useState(null)
  return (
    <>
      <Card>
        <CardHeader icon={UtensilsCrossed} title="Vaste maaltijden" action={<button type="button" className="btn-ghost" onClick={() => setEdit({ name: '', slot: 'ontbijt', items: [] })}><Plus size={14} /> Nieuw</button>} />
        {n.templates.length ? (
          <div className="nu-list">
            {n.templates.map(t => { const m = sumMacros(t.items); return (
              <button key={t.id} type="button" className="nu-row" onClick={() => setEdit({ ...t, items: (t.items || []).map(x => ({ ...x })) })}>
                <span className="nu-row-name">{t.name}<small>{(t.items || []).map(x => x.name).join(', ')}</small></span>
                <span className="nu-row-macros tnum"><b>{n0(m.kcal)}</b> kcal<small>E {n0(m.protein)} · K {n0(m.carbs)} · V {n0(m.fat)}</small></span>
              </button>) })}
          </div>
        ) : <p className="t-meta" style={{ margin: 0 }}>Nog geen vaste maaltijden.</p>}
      </Card>
      <Card>
        <CardHeader title="Eigen producten" action={<button type="button" className="btn-ghost" onClick={() => setFood({ name: '', kcal: '', protein: '', carbs: '', fat: '' })}><Plus size={14} /> Nieuw</button>} />
        {n.foods.length ? (
          <div className="nu-list">
            {n.foods.map(f => (
              <button key={f.id} type="button" className="nu-row" onClick={() => setFood(f)}>
                <span className="nu-row-name">{f.name}{f.brand && <small>{f.brand}</small>}</span>
                <span className="nu-row-macros tnum"><b>{n0(f.kcal)}</b> /100 g<small>E {n0(f.protein)} · K {n0(f.carbs)} · V {n0(f.fat)}</small></span>
              </button>
            ))}
          </div>
        ) : <p className="t-meta" style={{ margin: 0 }}>Nog geen eigen producten.</p>}
      </Card>
      {edit && <TemplateSheet n={n} tpl={edit} onClose={() => setEdit(null)} />}
      {food && <FoodSheet n={n} food={food} onClose={() => setFood(null)} />}
    </>
  )
}

function TemplateSheet({ n, tpl, onClose }) {
  const [t, setT] = useState(tpl)
  const [add, setAdd] = useState({ name: '', grams: 100, kcal: '', protein: '', carbs: '', fat: '' })
  const addItem = () => {
    if (!add.name.trim()) return
    const fromFood = n.foods.find(f => f.name.toLowerCase() === add.name.trim().toLowerCase())
    const per100 = fromFood ? { kcal: fromFood.kcal, protein: fromFood.protein, carbs: fromFood.carbs, fat: fromFood.fat }
      : { kcal: Number(add.kcal) || 0, protein: Number(add.protein) || 0, carbs: Number(add.carbs) || 0, fat: Number(add.fat) || 0 }
    setT({ ...t, items: [...t.items, { name: add.name.trim(), grams: Number(add.grams) || 0, per100, ...(fromFood ? { food_id: fromFood.id } : {}) }] })
    setAdd({ name: '', grams: 100, kcal: '', protein: '', carbs: '', fat: '' })
  }
  return (
    <Sheet title={t.id ? 'Vaste maaltijd' : 'Nieuwe vaste maaltijd'} onClose={onClose}>
      <input className="nu-input" placeholder="Naam (bv. Shake)" value={t.name} onChange={e => setT({ ...t, name: e.target.value })} />
      <SlotPicker value={t.slot || 'ontbijt'} onChange={slot => setT({ ...t, slot })} />
      {t.items.length > 0 && <ItemEditor items={t.items} setItems={items => setT({ ...t, items })} />}
      {t.items.length > 0 && (
        <div className="nu-chips">{t.items.map((x, i) => <button key={i} type="button" className="nu-chip" onClick={() => setT({ ...t, items: t.items.filter((_, j) => j !== i) })}>{x.name} ✕</button>)}</div>
      )}
      <p className="nu-sub">Ingrediënt toevoegen <span className="t-meta">(waarden per 100 g; een eigen product met dezelfde naam vult ze zelf in)</span></p>
      <div className="nu-form">
        <label className="wide">Naam<input list="nu-foods" value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} /></label>
        <datalist id="nu-foods">{n.foods.map(f => <option key={f.id} value={f.name} />)}</datalist>
        <label>Gram<input type="number" value={add.grams} onChange={e => setAdd({ ...add, grams: e.target.value })} /></label>
        {['kcal', 'protein', 'carbs', 'fat'].map(k => (
          <label key={k}>{{ kcal: 'kcal/100', protein: 'Eiwit/100', carbs: 'Koolh./100', fat: 'Vet/100' }[k]}<input type="number" inputMode="decimal" value={add[k]} onChange={e => setAdd({ ...add, [k]: e.target.value })} /></label>
        ))}
        <button type="button" className="btn-ghost wide" onClick={addItem}><Plus size={14} /> Toevoegen</button>
      </div>
      <div className="nu-actions">
        {t.id && <button type="button" className="btn-ghost nu-danger" onClick={async () => { await n.deleteTemplate(t.id); onClose() }}><Trash2 size={14} /> Verwijderen</button>}
        <button type="button" className="btn-primary" disabled={!t.name.trim() || !t.items.length} onClick={async () => { await n.saveTemplate(t); onClose() }}>Opslaan</button>
      </div>
    </Sheet>
  )
}

function FoodSheet({ n, food, onClose }) {
  const [f, setF] = useState({ ...food })
  return (
    <Sheet title={f.id ? 'Product' : 'Nieuw product'} onClose={onClose}>
      <div className="nu-form">
        <label className="wide">Naam<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="wide">Merk<input value={f.brand || ''} onChange={e => setF({ ...f, brand: e.target.value })} /></label>
        {['kcal', 'protein', 'carbs', 'fat'].map(k => (
          <label key={k}>{{ kcal: 'kcal/100 g', protein: 'Eiwit/100 g', carbs: 'Koolh./100 g', fat: 'Vet/100 g' }[k]}<input type="number" inputMode="decimal" value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
        ))}
        <label>Portie (g)<input type="number" value={f.serving_g || ''} onChange={e => setF({ ...f, serving_g: e.target.value })} /></label>
        <label>Portie-naam<input value={f.serving_label || ''} placeholder="bv. banaan" onChange={e => setF({ ...f, serving_label: e.target.value })} /></label>
      </div>
      <div className="nu-actions"><button type="button" className="btn-primary" disabled={!f.name?.trim()} onClick={async () => { await n.saveFood(f); onClose() }}>Opslaan</button></div>
    </Sheet>
  )
}

/* ── Doelen ──────────────────────────────────────────────────────────── */
function Goals({ n }) {
  const p = n.profile || {}
  const [f, setF] = useState({ sex: p.sex || 'm', birth_year: p.birth_year || '', height_cm: p.height_cm || '', weight_kg: p.weight_kg || '', activity: p.activity || 'gemiddeld', goal: p.goal || 'bulk' })
  const [custom, setCustom] = useState({ on: !!p.custom, kcal: p.kcal || '', protein_g: p.protein_g || '', carbs_g: p.carbs_g || '', fat_g: p.fat_g || '' })
  const calc = computeTargets({ ...f, birth_year: Number(f.birth_year), height_cm: Number(f.height_cm), weight_kg: Number(f.weight_kg) })
  const save = () => n.saveProfile({
    sex: f.sex, birth_year: Number(f.birth_year) || null, height_cm: Number(f.height_cm) || null, weight_kg: Number(f.weight_kg) || null, activity: f.activity, goal: f.goal,
    custom: custom.on, ...(custom.on ? { kcal: Number(custom.kcal) || null, protein_g: Number(custom.protein_g) || null, carbs_g: Number(custom.carbs_g) || null, fat_g: Number(custom.fat_g) || null } : {}),
  })
  return (
    <>
      <Card>
        <CardHeader icon={Target} title="Jij" />
        <div className="nu-form">
          <label>Geslacht<select value={f.sex} onChange={e => setF({ ...f, sex: e.target.value })}><option value="m">man</option><option value="v">vrouw</option></select></label>
          <label>Geboortejaar<input type="number" value={f.birth_year} onChange={e => setF({ ...f, birth_year: e.target.value })} /></label>
          <label>Lengte (cm)<input type="number" value={f.height_cm} onChange={e => setF({ ...f, height_cm: e.target.value })} /></label>
          <label>Gewicht (kg)<input type="number" inputMode="decimal" value={f.weight_kg} onChange={e => setF({ ...f, weight_kg: e.target.value })} /></label>
          <label className="wide">Hoe actief<select value={f.activity} onChange={e => setF({ ...f, activity: e.target.value })}>{Object.entries(ACTIVITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="wide">Doel<select value={f.goal} onChange={e => setF({ ...f, goal: e.target.value })}>{Object.entries(GOAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
      </Card>
      <Card glow="accent">
        <CardHeader title="Je dagdoelen" action={calc ? <Pill tone="neutral">onderhoud ~{calc.maintenance} kcal</Pill> : null} />
        {calc ? (
          <div className="nu-goalgrid tnum">
            <div><b>{calc.kcal}</b><span>kcal</span></div><div><b>{calc.protein_g} g</b><span>eiwit</span></div>
            <div><b>{calc.carbs_g} g</b><span>koolhydraten</span></div><div><b>{calc.fat_g} g</b><span>vet</span></div>
          </div>
        ) : <p className="t-meta" style={{ margin: 0 }}>Vul geboortejaar, lengte en gewicht in.</p>}
        <p className="t-meta" style={{ margin: '10px 0 0' }}>Berekend met Mifflin-St Jeor × activiteit{f.goal === 'bulk' ? ' + 400 kcal (bulk)' : f.goal === 'lean_bulk' ? ' + 200 kcal' : f.goal === 'cut' ? ' − 400 kcal' : ''}; eiwit 2 g per kg, vet 0,9 g per kg, de rest koolhydraten. Weeg je elke week: komt er minder dan ~0,25 kg per week bij, dan gaat er wat bij.</p>
        <label className="nu-check"><input type="checkbox" checked={custom.on} onChange={e => setCustom({ ...custom, on: e.target.checked })} /> Zelf doelen invullen</label>
        {custom.on && (
          <div className="nu-form">
            {['kcal', 'protein_g', 'carbs_g', 'fat_g'].map(k => (
              <label key={k}>{{ kcal: 'kcal', protein_g: 'Eiwit (g)', carbs_g: 'Koolh. (g)', fat_g: 'Vet (g)' }[k]}<input type="number" value={custom[k]} onChange={e => setCustom({ ...custom, [k]: e.target.value })} /></label>
            ))}
          </div>
        )}
        <div className="nu-actions"><button type="button" className="btn-primary" onClick={save}>Opslaan</button></div>
      </Card>
    </>
  )
}
