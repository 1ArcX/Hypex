// Hypex Voeding (fase 4): Atlas logt eten pratend, kent je doelen en weet wat je nog nodig hebt.
// Zelfde formules als de app (src/nutrition/lib/targets.js).

const { helpers: H } = require('./planner')

const ACTIVITY = { laag: 1.3, licht: 1.45, gemiddeld: 1.6, hoog: 1.8 }
const GOAL_DELTA = { bulk: 400, lean_bulk: 200, houden: 0, cut: -400 }
const SLOTS = ['ontbijt', 'lunch', 'diner', 'snack']
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10
const r0 = (n) => Math.round(Number(n) || 0)

function computeTargets(p, year = new Date().getFullYear()) {
  if (!p?.weight_kg || !p?.height_cm || !p?.birth_year) return null
  const w = Number(p.weight_kg), h = Number(p.height_cm), age = year - Number(p.birth_year)
  const bmr = 10 * w + 6.25 * h - 5 * age + (p.sex === 'v' ? -161 : 5)
  const maintenance = bmr * (ACTIVITY[p.activity] || ACTIVITY.gemiddeld)
  const kcal = maintenance + (GOAL_DELTA[p.goal] ?? 0)
  const protein = w * (p.goal === 'cut' ? 2.2 : 2.0)
  const fat = Math.max(w * 0.9, (kcal * 0.25) / 9)
  const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4)
  return { kcal: Math.round(kcal / 10) * 10, protein_g: r0(protein), carbs_g: r0(carbs), fat_g: r0(fat), maintenance: Math.round(maintenance / 10) * 10 }
}
const targetsOf = (p) => (!p ? null : p.custom && p.kcal ? { kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g } : computeTargets(p) || (p.kcal ? { kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g } : null))
const expectedShare = (hm) => { const [h, m] = String(hm).split(':').map(Number); return Math.max(0, Math.min(1, (h * 60 + (m || 0) - 480) / 870)) }
const macrosOf = (per100, g) => { const f = (Number(g) || 0) / 100; return { kcal: (per100?.kcal || 0) * f, protein: (per100?.protein || 0) * f, carbs: (per100?.carbs || 0) * f, fat: (per100?.fat || 0) * f } }
function sumMacros(list) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  for (const x of list || []) { const m = x.per100 ? macrosOf(x.per100, x.grams) : x; for (const k of Object.keys(t)) t[k] += Number(m[k]) || 0 }
  return t
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

/** Dagstand voor Atlas en get_context. */
function statusLine(totals, targets, isToday, hm) {
  if (!targets) return { totaal: { kcal: r0(totals.kcal), eiwit: r0(totals.protein) }, let_op: 'Nog geen doelen: vraag lengte, gewicht en geboortejaar en zet ze met set_nutrition_profile.' }
  const share = isToday ? expectedShare(hm) : 1
  const kp = totals.kcal / targets.kcal, pp = totals.protein / targets.protein_g
  const behind = isToday && share > 0.15 && (kp < share - 0.15 || pp < share - 0.15)
  return {
    kcal: `${r0(totals.kcal)}/${targets.kcal}`, eiwit: `${r0(totals.protein)}/${targets.protein_g} g`, koolhydraten: `${r0(totals.carbs)}/${targets.carbs_g} g`, vet: `${r0(totals.fat)}/${targets.fat_g} g`,
    nog: { kcal: Math.max(0, r0(targets.kcal - totals.kcal)), eiwit_g: Math.max(0, r0(targets.protein_g - totals.protein)) },
    stand: kp >= 0.9 && pp >= 0.9 ? 'doel gehaald' : behind ? 'achter op schema' : isToday ? 'op schema' : 'niet gehaald',
  }
}

const S = (props, required) => ({ type: 'object', properties: props, ...(required ? { required } : {}) })
const ITEM = { type: 'object', properties: {
  name: { type: 'string' }, grams: { type: 'number', description: 'Gram (of ml)' }, portion: { type: 'number', description: 'Aantal porties (bv. 2 boterhammen) als het product een portie heeft' },
  kcal: { type: 'number', description: 'Alleen als je zelf schat: totaal kcal van dit item' }, protein: { type: 'number' }, carbs: { type: 'number' }, fat: { type: 'number' },
} }

const TOOLS = [
  { name: 'log_food', description: 'Eten loggen in de Voeding-pagina, in ÉÉN aanroep per maaltijd en zonder bevestiging. Vaste maaltijd: template (bv. "Shake") + overrides met afwijkende grammen ({"kwark": 150}) of extra items. Losse items: name + grams; staat het product in de database dan rekent Hypex de macro\'s uit, anders geef je zelf een eerlijke schatting (kcal/protein/carbs/fat, gemarkeerd als geschat). Geeft het dagtotaal tegenover zijn doel terug; noem kort wat er nog nodig is.',
    inputSchema: S({ template: { type: 'string', description: 'Naam van een vaste maaltijd' }, overrides: { type: 'object', description: 'Ingrediënt → gram voor deze keer (0 = weglaten)' }, items: { type: 'array', items: ITEM },
      name: { type: 'string', description: 'Naam van de maaltijd (standaard de template of de items)' }, slot: { type: 'string', enum: SLOTS }, date: { type: 'string' }, time: { type: 'string', description: 'HH:MM' } }) },
  { name: 'get_nutrition', description: 'Voeding van een dag: totaal tegenover doelen (kcal, eiwit, koolhydraten, vet), nog te gaan, op schema of niet, maaltijden met ids, laatste gewicht, vaste maaltijden.',
    inputSchema: S({ date: { type: 'string' } }), annotations: { readOnlyHint: true } },
  { name: 'update_food_log', description: 'Gelogd eten aanpassen: overrides (ingrediënt → gram), of macro\'s/naam/slot.',
    inputSchema: S({ id: { type: 'string' }, overrides: { type: 'object' }, name: { type: 'string' }, slot: { type: 'string', enum: SLOTS }, kcal: { type: 'number' }, protein: { type: 'number' }, carbs: { type: 'number' }, fat: { type: 'number' } }, ['id']) },
  { name: 'delete_food_log', description: 'Gelogd eten verwijderen (bv. dubbel).', inputSchema: S({ id: { type: 'string' } }, ['id']), annotations: { destructiveHint: true } },
  { name: 'save_meal_template', description: 'Vaste maaltijd maken of aanpassen (bv. zijn shake). Items met gram en waarden per 100 g (kcal_100, protein_100, carbs_100, fat_100); zonder waarden zoekt Hypex het product op.',
    inputSchema: S({ id: { type: 'string' }, name: { type: 'string' }, slot: { type: 'string', enum: SLOTS },
      items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, grams: { type: 'number' }, kcal_100: { type: 'number' }, protein_100: { type: 'number' }, carbs_100: { type: 'number' }, fat_100: { type: 'number' } } } } }, ['name']) },
  { name: 'set_nutrition_profile', description: 'Profiel voor de voedingsdoelen (geslacht m/v, geboortejaar, lengte, gewicht, activiteit, doel). Hypex rekent kcal en macro\'s uit (bulk = onderhoud + 400 kcal, eiwit 2 g/kg). Eigen doelen: kcal/protein_g/carbs_g/fat_g.',
    inputSchema: S({ sex: { type: 'string', enum: ['m', 'v'] }, birth_year: { type: 'number' }, height_cm: { type: 'number' }, weight_kg: { type: 'number' }, activity: { type: 'string', enum: Object.keys(ACTIVITY) }, goal: { type: 'string', enum: Object.keys(GOAL_DELTA) },
      kcal: { type: 'number' }, protein_g: { type: 'number' }, carbs_g: { type: 'number' }, fat_g: { type: 'number' } }) },
  { name: 'log_weight', description: 'Gewicht noteren (kg; werkt ook het profiel en de doelen bij).', inputSchema: S({ kg: { type: 'number' }, date: { type: 'string' } }, ['kg']) },
]
const NAMES = new Set(TOOLS.map(t => t.name))

const INSTRUCTIONS = 'Voeding: Fachri bulkt (aankomen). Zegt hij wat hij at of dronk, log het meteen met log_food (één aanroep, zonder te vragen; vaste maaltijd + overrides, anders items met een eerlijke schatting). '
  + 'Noem daarna kort hoeveel kcal en eiwit er nog nodig zijn vandaag. Ligt hij achter op schema (get_context voeding), stel zelf iets voor uit zijn voorraad of vaste maaltijden.'

const missingErr = (e) => new Error(/does not exist|relation/i.test(e.message) ? 'Voeding nog niet beschikbaar: draai de migratie add_nutrition.sql' : e.message)

async function profileOf(sb, uid) {
  const { data, error } = await sb.from('nutrition_profile').select('*').eq('user_id', uid).maybeSingle()
  if (error) throw missingErr(error)
  return data
}

/** Product zoeken: eerst exact (eigen, dan gedeeld), dan "bevat". */
async function findFood(sb, uid, name) {
  const q = String(name || '').trim()
  if (!q) return null
  const sel = 'id, name, kcal, protein, carbs, fat, serving_g, serving_label, user_id'
  const { data: exact } = await sb.from('foods').select(sel).or(`user_id.eq.${uid},user_id.is.null`).ilike('name', q).limit(5)
  if (exact?.length) return exact.find(f => f.user_id === uid) || exact[0]
  const { data: like } = await sb.from('foods').select(sel).or(`user_id.eq.${uid},user_id.is.null`).ilike('name', `%${q.replace(/[%_]/g, '')}%`).limit(8)
  if (!like?.length) return null
  return like.sort((a, b) => (a.user_id === uid ? -1 : 0) - (b.user_id === uid ? -1 : 0) || a.name.length - b.name.length)[0]
}

async function findTemplate(sb, uid, name) {
  const { data } = await sb.from('meal_templates').select('*').eq('user_id', uid)
  const n = norm(name)
  return (data || []).find(t => norm(t.name) === n) || (data || []).find(t => norm(t.name).includes(n) || n.includes(norm(t.name))) || null
}

/** Losse items → items met per100 (product gevonden) of met eigen schatting. */
async function resolveItems(sb, uid, items) {
  const out = []; let estimated = false
  for (const it of items || []) {
    const name = String(it.name || '').trim()
    if (!name) continue
    if (it.kcal != null || it.protein != null) {
      out.push({ name, ...(it.grams ? { grams: it.grams } : {}), kcal: r1(it.kcal), protein: r1(it.protein), carbs: r1(it.carbs), fat: r1(it.fat), estimated: true })
      estimated = true; continue
    }
    const f = await findFood(sb, uid, name)
    if (f) {
      const grams = it.grams || (it.portion && f.serving_g ? it.portion * f.serving_g : f.serving_g) || 100
      out.push({ name: f.name, grams: r1(grams), food_id: f.id, per100: { kcal: Number(f.kcal), protein: Number(f.protein), carbs: Number(f.carbs), fat: Number(f.fat) } })
    } else throw new Error(`"${name}" staat niet in de database: geef een schatting mee (kcal, protein, carbs, fat) voor dit item`)
  }
  return { items: out, estimated }
}

/** Overrides (ingrediënt → gram) toepassen op template-items; onbekende namen worden gemeld. */
function applyOverrides(items, overrides) {
  const unknown = []
  let next = items.map(x => ({ ...x }))
  for (const [k, g] of Object.entries(overrides || {})) {
    const n = norm(k)
    const i = next.findIndex(x => norm(x.name) === n || norm(x.name).includes(n) || n.includes(norm(x.name)))
    if (i < 0) { unknown.push(k); continue }
    if (Number(g) <= 0) next = next.filter((_, j) => j !== i)
    else next[i].grams = Number(g)
  }
  return { items: next, unknown }
}

async function dayData(sb, uid, day) {
  const [prof, logs, w] = await Promise.all([
    profileOf(sb, uid),
    sb.from('food_logs').select('id, time, slot, name, kcal, protein, carbs, fat, estimated, items').eq('user_id', uid).eq('day', day).order('created_at'),
    sb.from('weight_logs').select('day, kg').eq('user_id', uid).order('day', { ascending: false }).limit(8),
  ])
  if (logs.error) throw missingErr(logs.error)
  const list = logs.data || []
  const totals = sumMacros(list)
  const today = H.todayLocal()
  return { profile: prof, targets: targetsOf(prof), list, totals, status: statusLine(totals, targetsOf(prof), day === today, H.localHM(Date.now())), weights: w.data || [] }
}

async function callTool(sb, uid, name, args = {}) {
  const today = H.todayLocal()

  if (name === 'log_food') {
    const day = H.optDate(args.date, 'date') || today
    let items = [], estimated = false, template = null, unknown = []
    if (args.template) {
      template = await findTemplate(sb, uid, args.template)
      H.need(template, `Vaste maaltijd "${args.template}" niet gevonden (maak hem met save_meal_template)`)
      const o = applyOverrides(template.items || [], args.overrides); items = o.items; unknown = o.unknown
    }
    if (args.items?.length) { const r = await resolveItems(sb, uid, args.items); items = [...items, ...r.items]; estimated = r.estimated }
    H.need(items.length, 'Geef een template of items')
    const t = sumMacros(items)
    const hm = args.time ? H.optHM(args.time, 'time') : H.localHM(Date.now())
    const h = Number(hm.slice(0, 2))
    const slot = SLOTS.includes(args.slot) ? args.slot : template?.slot || (h < 11 ? 'ontbijt' : h < 15 ? 'lunch' : h < 20 ? 'diner' : 'snack')
    const label = args.name || template?.name || items.map(x => x.name).slice(0, 3).join(', ')
    const { data, error } = await sb.from('food_logs').insert({
      user_id: uid, day, time: hm, slot, name: label, template_id: template?.id || null, items, estimated,
      kcal: r1(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat), source: 'atlas',
    }).select('id, name, kcal, protein, carbs, fat').single()
    if (error) throw missingErr(error)
    const d = await dayData(sb, uid, day)
    return { logged: { id: data.id, name: data.name, kcal: r0(data.kcal), eiwit: r0(data.protein), koolhydraten: r0(data.carbs), vet: r0(data.fat), ...(estimated ? { geschat: true } : {}) },
      ...(unknown.length ? { let_op: `Niet in de vaste maaltijd gevonden: ${unknown.join(', ')}` } : {}), dag: d.status }
  }

  if (name === 'get_nutrition') {
    const day = H.optDate(args.date, 'date') || today
    const d = await dayData(sb, uid, day)
    const { data: tpls } = await sb.from('meal_templates').select('name, items').eq('user_id', uid)
    const trend = d.weights.length >= 2 ? r1((Number(d.weights[0].kg) - Number(d.weights[d.weights.length - 1].kg)) / Math.max(1, H.daysBetween(d.weights[d.weights.length - 1].day, d.weights[0].day) / 7)) : null
    return {
      dag: day, ...d.status, doelen: d.targets,
      maaltijden: d.list.map(l => ({ id: l.id, time: l.time, slot: l.slot, name: l.name, kcal: r0(l.kcal), eiwit: r0(l.protein), ...(l.estimated ? { geschat: true } : {}) })),
      ...(d.weights[0] ? { gewicht: { laatst: `${d.weights[0].kg} kg (${d.weights[0].day})`, ...(trend != null ? { per_week: `${trend > 0 ? '+' : ''}${trend} kg` } : {}) } } : {}),
      vaste_maaltijden: (tpls || []).map(t => { const m = sumMacros(t.items); return `${t.name} (${r0(m.kcal)} kcal, ${r0(m.protein)} g eiwit)` }),
    }
  }

  if (name === 'update_food_log') {
    const { data: cur, error } = await sb.from('food_logs').select('*').eq('id', args.id).eq('user_id', uid).maybeSingle()
    if (error) throw missingErr(error)
    H.need(cur, 'Niet gevonden')
    const patch = {}
    if (args.name) patch.name = String(args.name)
    if (SLOTS.includes(args.slot)) patch.slot = args.slot
    if (args.overrides && cur.items?.length) {
      const o = applyOverrides(cur.items, args.overrides); patch.items = o.items
      const t = sumMacros(o.items); Object.assign(patch, { kcal: r1(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat) })
    }
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) if (args[k] != null) patch[k] = r1(args[k])
    H.need(Object.keys(patch).length, 'Niets om bij te werken')
    const { data, error: e2 } = await sb.from('food_logs').update(patch).eq('id', cur.id).select('id, name, kcal, protein, day').single()
    if (e2) throw new Error(e2.message)
    return { updated: { id: data.id, name: data.name, kcal: r0(data.kcal), eiwit: r0(data.protein) }, dag: (await dayData(sb, uid, data.day)).status }
  }

  if (name === 'delete_food_log') {
    const { data, error } = await sb.from('food_logs').delete().eq('id', args.id).eq('user_id', uid).select('id, name, day').maybeSingle()
    if (error) throw missingErr(error)
    H.need(data, 'Niet gevonden')
    return { deleted: { id: data.id, name: data.name }, dag: (await dayData(sb, uid, data.day)).status }
  }

  if (name === 'save_meal_template') {
    const items = []
    for (const it of args.items || []) {
      if (it.kcal_100 != null || it.protein_100 != null) items.push({ name: it.name, grams: Number(it.grams) || 0, per100: { kcal: Number(it.kcal_100) || 0, protein: Number(it.protein_100) || 0, carbs: Number(it.carbs_100) || 0, fat: Number(it.fat_100) || 0 } })
      else {
        const f = await findFood(sb, uid, it.name)
        H.need(f, `"${it.name}" niet in de database: geef kcal_100/protein_100/carbs_100/fat_100 mee`)
        items.push({ name: f.name, grams: Number(it.grams) || f.serving_g || 100, food_id: f.id, per100: { kcal: Number(f.kcal), protein: Number(f.protein), carbs: Number(f.carbs), fat: Number(f.fat) } })
      }
    }
    const row = { user_id: uid, name: String(args.name).trim(), ...(SLOTS.includes(args.slot) ? { slot: args.slot } : {}), ...(items.length ? { items } : {}), updated_at: new Date().toISOString() }
    const existing = args.id ? { id: args.id } : await findTemplate(sb, uid, args.name)
    const res = existing?.id ? await sb.from('meal_templates').update(row).eq('id', existing.id).eq('user_id', uid).select('id, name, items').single() : await sb.from('meal_templates').insert({ items: [], ...row }).select('id, name, items').single()
    if (res.error) throw missingErr(res.error)
    const m = sumMacros(res.data.items)
    return { template: { id: res.data.id, name: res.data.name, items: res.data.items.map(x => `${x.name} ${x.grams} g`), kcal: r0(m.kcal), eiwit: r0(m.protein) } }
  }

  if (name === 'set_nutrition_profile' || name === 'log_weight') {
    const cur = await profileOf(sb, uid) || {}
    const patch = {}
    if (name === 'log_weight') {
      H.need(Number(args.kg) > 20, 'kg is verplicht')
      const day = H.optDate(args.date, 'date') || today
      const { error } = await sb.from('weight_logs').upsert({ user_id: uid, day, kg: r1(args.kg) }, { onConflict: 'user_id,day' })
      if (error) throw missingErr(error)
      patch.weight_kg = r1(args.kg)
    } else {
      for (const k of ['sex', 'birth_year', 'height_cm', 'weight_kg', 'activity', 'goal']) if (args[k] !== undefined) patch[k] = args[k]
      if (['kcal', 'protein_g', 'carbs_g', 'fat_g'].some(k => args[k] != null)) { patch.custom = true; for (const k of ['kcal', 'protein_g', 'carbs_g', 'fat_g']) if (args[k] != null) patch[k] = r0(args[k]) }
    }
    const next = { ...cur, ...patch }
    const calc = computeTargets(next)
    if (!next.custom && calc) Object.assign(patch, { kcal: calc.kcal, protein_g: calc.protein_g, carbs_g: calc.carbs_g, fat_g: calc.fat_g })
    const { error } = await sb.from('nutrition_profile').upsert({ user_id: uid, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) throw missingErr(error)
    return { ...(name === 'log_weight' ? { gewicht: `${patch.weight_kg} kg` } : {}), doelen: targetsOf(next), ...(calc ? { onderhoud: calc.maintenance } : { let_op: 'Nog niet alles bekend voor een berekening (geboortejaar, lengte, gewicht)' }) }
  }

  throw new Error(`Onbekende tool: ${name}`)
}

/** Korte voedingsregel + signalen voor Atlas get_context (stil als de tabellen nog niet bestaan). */
async function contextOf(sb, uid) {
  try {
    const today = H.todayLocal(), yday = H.addDays(today, -1)
    const [d, y] = await Promise.all([dayData(sb, uid, today), sb.from('food_logs').select('kcal, protein').eq('user_id', uid).eq('day', yday)])
    const signals = []
    const yt = sumMacros(y.data || [])
    if (d.targets && (y.data || []).length && (yt.protein < d.targets.protein_g * 0.85 || yt.kcal < d.targets.kcal * 0.85)) signals.push({ s: `Gisteren niet genoeg gegeten: ${r0(yt.kcal)}/${d.targets.kcal} kcal, ${r0(yt.protein)}/${d.targets.protein_g} g eiwit — voor een bulk telt elke dag`, area: 'voeding' })
    if (d.status.stand === 'achter op schema') signals.push({ s: `Voeding achter op schema: nog ${d.status.nog.kcal} kcal en ${d.status.nog.eiwit_g} g eiwit vandaag — stel zelf iets voor`, area: 'voeding' })
    return { line: d.targets ? `${d.status.kcal} kcal, eiwit ${d.status.eiwit} — ${d.status.stand}` : 'nog geen voedingsdoelen ingesteld', status: d.status, signals, meals: d.list.length }
  } catch { return null }
}

module.exports = { TOOLS, NAMES, INSTRUCTIONS, callTool, contextOf, _t: { computeTargets, targetsOf, applyOverrides, sumMacros, statusLine } }
