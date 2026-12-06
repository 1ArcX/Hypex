// Voedingsdoelen en "op schema" (zelfde formule als de connector: netlify/functions/geld-mcp/nutrition.js).

export const ACTIVITY = { laag: 1.3, licht: 1.45, gemiddeld: 1.6, hoog: 1.8 }
export const ACTIVITY_LABEL = { laag: 'Laag (zittend)', licht: 'Licht (1–2× sport)', gemiddeld: 'Gemiddeld (3–4× sport of actief werk)', hoog: 'Hoog (5+× sport, zwaar werk)' }
export const GOAL_DELTA = { bulk: 400, lean_bulk: 200, houden: 0, cut: -400 }
export const GOAL_LABEL = { bulk: 'Aankomen (bulk)', lean_bulk: 'Lean bulk', houden: 'Gewicht houden', cut: 'Afvallen (cut)' }
export const SLOTS = ['ontbijt', 'lunch', 'diner', 'snack']
export const SLOT_LABEL = { ontbijt: 'Ontbijt', lunch: 'Lunch', diner: 'Diner', snack: 'Tussendoor' }

const r = (n) => Math.round(n)

/** Doelen uit het profiel: Mifflin-St Jeor × activiteit + doel; eiwit 2 g/kg, vet 0,9 g/kg (≥ 25% kcal), rest koolhydraten. */
export function computeTargets(p, now = new Date()) {
  if (!p?.weight_kg || !p?.height_cm || !p?.birth_year) return null
  const age = now.getFullYear() - Number(p.birth_year)
  const w = Number(p.weight_kg), h = Number(p.height_cm)
  const bmr = 10 * w + 6.25 * h - 5 * age + (p.sex === 'v' ? -161 : 5)
  const maintenance = bmr * (ACTIVITY[p.activity] || ACTIVITY.gemiddeld)
  const kcal = maintenance + (GOAL_DELTA[p.goal] ?? 0)
  const protein = w * (p.goal === 'cut' ? 2.2 : 2.0)
  const fat = Math.max(w * 0.9, (kcal * 0.25) / 9)
  const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4)
  return { kcal: r(kcal / 10) * 10, protein_g: r(protein), carbs_g: r(carbs), fat_g: r(fat), maintenance: r(maintenance / 10) * 10, bmr: r(bmr) }
}

/** Doelen zoals ze gelden: handmatig (custom) of berekend. */
export function targetsOf(p) {
  if (!p) return null
  if (p.custom && p.kcal) return { kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g }
  return computeTargets(p) || (p.kcal ? { kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g } : null)
}

/** Welk deel van de dagdoelen je om deze tijd ongeveer op hebt (08:00 → 0, 22:30 → 1). */
export function expectedShare(hm) {
  const [h, m] = String(hm).split(':').map(Number)
  const min = h * 60 + (m || 0)
  return Math.max(0, Math.min(1, (min - 8 * 60) / (14.5 * 60)))
}

/** Macro's van een hoeveelheid van een product (waarden per 100 g). */
export function macrosOf(per100, grams) {
  const f = (Number(grams) || 0) / 100
  return { kcal: (per100?.kcal || 0) * f, protein: (per100?.protein || 0) * f, carbs: (per100?.carbs || 0) * f, fat: (per100?.fat || 0) * f }
}

/** Som van items [{ grams, per100 }] of logs [{ kcal, protein, carbs, fat }]. */
export function sumMacros(list) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  for (const x of list || []) {
    const m = x.per100 ? macrosOf(x.per100, x.grams) : x
    t.kcal += Number(m.kcal) || 0; t.protein += Number(m.protein) || 0; t.carbs += Number(m.carbs) || 0; t.fat += Number(m.fat) || 0
  }
  return t
}

/** Stand van de dag: gegeten, doel, nog te gaan, op schema. */
export function dayStatus(totals, targets, hm, isToday = true) {
  if (!targets) return null
  const share = isToday ? expectedShare(hm) : 1
  const kcalPct = targets.kcal ? totals.kcal / targets.kcal : 0
  const protPct = targets.protein_g ? totals.protein / targets.protein_g : 0
  const behind = isToday && share > 0.15 && (kcalPct < share - 0.15 || protPct < share - 0.15)
  return {
    share, kcalPct, protPct, behind,
    leftKcal: Math.max(0, targets.kcal - totals.kcal), leftProtein: Math.max(0, targets.protein_g - totals.protein),
    done: kcalPct >= 0.9 && protPct >= 0.9,
  }
}
