import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { computeTargets, sumMacros, targetsOf } from './lib/targets'

// Voedingsdata voor één dag: profiel + doelen, eetlog van die dag, vaste maaltijden, eigen producten.
// Ververst bij 'refreshNutrition' (Atlas logt via de connector → Hypex Live).

const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10

export function useNutrition(userId, day) {
  const [s, setS] = useState({ loaded: false, missing: false, profile: null, logs: [], templates: [], foods: [] })

  const load = useCallback(async () => {
    if (!userId) return
    const [pr, lg, tp, fd] = await Promise.all([
      supabase.from('nutrition_profile').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('food_logs').select('*').eq('user_id', userId).eq('day', day).order('created_at'),
      supabase.from('meal_templates').select('*').eq('user_id', userId).order('sort_order').order('created_at'),
      supabase.from('foods').select('id, name, brand, kcal, protein, carbs, fat, serving_g, serving_label, source').eq('user_id', userId).order('name').limit(300),
    ])
    if (pr.error && /does not exist|relation/i.test(pr.error.message)) { setS(x => ({ ...x, loaded: true, missing: true })); return }
    setS({ loaded: true, missing: false, profile: pr.data || null, logs: lg.data || [], templates: tp.data || [], foods: fd.data || [] })
  }, [userId, day])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const on = () => load()
    window.addEventListener('refreshNutrition', on)
    return () => window.removeEventListener('refreshNutrition', on)
  }, [load])

  const changed = () => { window.dispatchEvent(new Event('refreshNutrition')) }
  const fail = (e) => { if (e) window.alert(`Opslaan lukte niet: ${e.message}`); return !e }

  /** Log toevoegen: items [{ name, grams, per100, food_id? }] of losse macro's. */
  const addLog = async ({ name, slot, items, kcal, protein, carbs, fat, template_id, food_id, grams, estimated = false, source = 'app', time }) => {
    const t = items?.length ? sumMacros(items) : { kcal, protein, carbs, fat }
    const now = new Date()
    const row = {
      user_id: userId, day, slot: slot || null, name, template_id: template_id || null, food_id: food_id || null, grams: grams ?? null,
      items: items?.length ? items : null, kcal: r1(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat), estimated, source,
      time: time || `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    }
    const { error } = await supabase.from('food_logs').insert(row)
    if (fail(error)) changed()
  }
  const updateLog = async (id, patch) => {
    const p = { ...patch }
    if (p.items) { const t = sumMacros(p.items); Object.assign(p, { kcal: r1(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat) }) }
    const { error } = await supabase.from('food_logs').update(p).eq('id', id)
    if (fail(error)) changed()
  }
  const deleteLog = async (id) => { const { error } = await supabase.from('food_logs').delete().eq('id', id); if (fail(error)) changed() }

  const saveTemplate = async (tpl) => {
    const row = { user_id: userId, name: tpl.name, slot: tpl.slot || null, items: tpl.items || [], updated_at: new Date().toISOString() }
    const { error } = tpl.id ? await supabase.from('meal_templates').update(row).eq('id', tpl.id) : await supabase.from('meal_templates').insert(row)
    if (fail(error)) changed()
  }
  const deleteTemplate = async (id) => { const { error } = await supabase.from('meal_templates').delete().eq('id', id); if (fail(error)) changed() }

  const saveFood = async (f) => {
    const row = { user_id: userId, source: 'eigen', name: f.name, brand: f.brand || null, kcal: Number(f.kcal) || 0, protein: Number(f.protein) || 0, carbs: Number(f.carbs) || 0, fat: Number(f.fat) || 0, serving_g: f.serving_g ? Number(f.serving_g) : null, serving_label: f.serving_label || null }
    const { data, error } = f.id ? await supabase.from('foods').update(row).eq('id', f.id).select().single() : await supabase.from('foods').insert(row).select().single()
    if (fail(error)) changed()
    return data
  }

  /** Profiel opslaan; zonder handmatige doelen worden ze herberekend. */
  const saveProfile = async (patch) => {
    const next = { ...(s.profile || {}), ...patch }
    const calc = computeTargets(next)
    const row = { ...patch, user_id: userId, updated_at: new Date().toISOString(), ...(!next.custom && calc ? { kcal: calc.kcal, protein_g: calc.protein_g, carbs_g: calc.carbs_g, fat_g: calc.fat_g } : {}) }
    const { error } = await supabase.from('nutrition_profile').upsert(row, { onConflict: 'user_id' })
    if (fail(error)) changed()
  }

  const totals = sumMacros(s.logs)
  return { ...s, totals, targets: targetsOf(s.profile), reload: load, addLog, updateLog, deleteLog, saveTemplate, deleteTemplate, saveFood, saveProfile }
}
