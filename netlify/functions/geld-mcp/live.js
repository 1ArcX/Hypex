// Hypex Live ("Jarvis"): de connector stuurt seintjes naar de geopende app via Supabase Realtime Broadcast
// (REST, privékanaal `hypex-live:<user_id>`; de app luistert in src/live/useHypexLive.js). Kost geen
// databaseverkeer en geen extra Netlify-aanroepen: het gaat mee in de tool-aanroep die toch al gebeurt.
//  - Na elke schrijf-tool: { kind: 'changed', area, action, item } → app ververst dat deel meteen en licht het op.
//  - hypex_show: { kind: 'show', view, date, ids, type, slot, proposal, scroll_to, section, tab, folder, id }
//    (+ optioneel onderwerp/punten in dezelfde aanroep) → in Live-modus springt Hypex daarheen.
//  - hypex_topic: { kind: 'topic', title, points, log, clear } → onderwerp-paneel.

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY

const topic = (uid) => `hypex-live:${uid}`

async function broadcast(uid, payload) {
  if (!SUPABASE_URL || !SERVICE_KEY || !uid) return false
  const list = (Array.isArray(payload) ? payload : [payload]).filter(Boolean)
  if (!list.length) return true
  try {
    const r = await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}` },
      body: JSON.stringify({ messages: list.map(p => ({ topic: topic(uid), event: 'live', payload: { ...p, at: Date.now() }, private: true })) }),
      signal: AbortSignal.timeout(3000),
    })
    if (!r.ok) console.warn('[live] broadcast', r.status, await r.text().catch(() => ''))
    return r.ok
  } catch (e) {
    console.warn('[live] broadcast mislukt:', e.message)
    return false
  }
}

// Welke schrijf-tools welk deel van de app raken
const AREA = {
  create_task: 'tasks', update_task: 'tasks', complete_task: 'tasks', delete_task: 'tasks', close_day: 'tasks',
  create_event: 'events', update_event: 'events', delete_event: 'events',
  update_feed_event: 'feeds', set_feed_travel_rule: 'feeds',
  create_note: 'notes', update_note: 'notes', delete_note: 'notes',
  log_focus_session: 'focus', update_focus_session: 'focus', save_focus_course: 'focus', save_course_date: 'focus',
  save_topic: 'focus', save_grade_part: 'focus', delete_focus_item: 'focus',
  save_recap: 'recap', log_life: 'life', update_life: 'life', delete_life: 'life',
  log_food: 'nutrition', update_food_log: 'nutrition', delete_food_log: 'nutrition', save_meal_template: 'nutrition', set_nutrition_profile: 'nutrition', log_weight: 'nutrition',
  add_expense: 'geld', update_expense: 'geld', delete_expense: 'geld', process_bank_transaction: 'geld', sync_bank: 'geld', set_bank_rule: 'geld',
  log_trade: 'trading', delete_trade: 'trading', set_price_alert: 'trading', delete_price_alert: 'trading', save_outlook: 'trading', update_trading_account: 'trading', log_money_stream: 'geld',
  update_budget_config: 'geld', fill_recurring_income: 'geld', manage_category: 'geld', update_savings_account: 'geld',
}
const ACTIONS = ['created', 'updated', 'completed', 'reopened', 'deleted']
const RECAP_FIELDS = ['energy', 'focus', 'mood', 'went_well', 'improve', 'highlight', 'note_next', 'goals']

// Korte beschrijving van wat er veranderd is, uit de tool-uitkomst
function changeOf(name, args, result) {
  const area = AREA[name]
  if (!area) return null
  if (name === 'close_day' && !args.apply) return null // alleen bekijken
  if (name === 'set_bank_rule' && args.category === undefined) return null // alleen regels bekijken
  if (name === 'sync_bank' && !(result && result.synced)) return null
  const action = ACTIONS.find(a => result && result[a]) || (name.startsWith('delete') ? 'deleted' : name.startsWith('create') || name.startsWith('add') ? 'created' : 'updated')
  const raw = (result && (result[action] || result.added || result.saved || result.logged)) || {} // add_expense geeft { added }, save_recap soms { saved }
  const it = Array.isArray(raw) ? {} : raw
  const date = it.date || (typeof it.start === 'string' ? it.start.slice(0, 10) : null) || args.date || (typeof args.start === 'string' ? args.start.slice(0, 10) : null) || null
  const id = it.id || args.id || null
  const title = it.title || it.name || it.description || args.title || args.description || null
  const item = { id: id ? String(id).replace(/^feed:/, '') : null, feed: String(args.id || '').startsWith('feed:') || area === 'feeds', title, date }
  // Recap: welke velden Claude invulde (app licht ze op en vult het formulier live)
  if (area === 'recap') {
    item.kind = args.kind === 'week' ? 'week' : 'day'
    item.date = it.day || args.date || null // slimRecap heeft day, geen date
    item.fields = Object.keys(args).filter(k => RECAP_FIELDS.includes(k) && args[k] !== undefined)
    if (args.tick_goals) item.fields.push('goals_ticked')
  }
  // Notitie: de regels die veranderden (tekst; regelnummers als getal)
  if (area === 'notes') {
    const lines = []
    for (const x of [...(args.check || []), ...(args.uncheck || [])]) lines.push(x)
    for (const r of args.replace || []) if (r && r.with) lines.push(String(r.with).split('\n')[0])
    if (args.append) lines.push(...String(args.append).split('\n').map(l => l.replace(/^\s*(- \[[ xX]\]|- |\d+\. |# )\s*/, '').trim()).filter(Boolean))
    if (lines.length) item.lines = lines.slice(0, 12).map(x => (typeof x === 'number' ? x : String(x)))
  }
  if (area === 'geld' && args.category) item.category = String(args.category)
  // Focus: welk vak (id/naam/code) en wat er veranderde → app opent het vak en licht het onderdeel op
  if (area === 'focus') {
    const FT = { log_focus_session: 'session', update_focus_session: 'session', save_focus_course: 'course', save_course_date: 'date', save_topic: 'topic', save_grade_part: 'grade_part' }
    item.type = FT[name] || args.type || null
    item.course = item.type === 'course' ? (it.id || args.id || null)
      : (it.course_id || (typeof it.course === 'string' ? it.course : null) || (result?.course?.name) || args.course || null)
    item.name = it.name || it.title || args.name || args.title || null
  }
  return { kind: 'changed', area, action, tool: name, item }
}

const HM = { type: 'string', description: 'HH:MM' }
const SAY = { type: 'string', description: 'Ondertitel op Dash: je VOLLEDIGE gesproken antwoord van deze beurt, woord voor woord zoals je het zegt (geen samenvatting)' }
const HEARD = { type: 'string', description: 'Optioneel: wat Fachri zei, kort' }
const SPEAK = { type: 'number', description: 'Hoe lang je gesproken antwoord ongeveer duurt in seconden (≈ 3 woorden per seconde), zodat de ondertitel gelijk loopt' }
const TOOLS = [
  {
    name: 'hypex_show',
    description: 'Hypex Live: laat in de app zien waar het gesprek over gaat. Roep dit aan vóór je antwoord, als eerste van je tools: zeg ervoor ALLEEN "Oké." (geen zin, niet "Oké, ik open…"), en praat niet tussen tools door. Verandert niets, geen bevestiging nodig. '
      + 'Combineer alles in één aanroep (ook onderwerp/punten). Agenda op pc = weekweergave met de dag opgelicht. '
      + 'section = zichtbare kaarttitel(s) om op te lichten, bv. dashboard: Vandaag, Volgende, Geld, Werkuren, Deadlines, Nog in te plannen, Komende dagen; '
      + 'recap: De dag in uren, Gepland tegenover gedaan, Studeren, Doelen voor vandaag; geld: Nog over deze maand, Vandaag, Deze week, Inkomsten, Prognose, Spaarstreak, Rekeningen. '
      + 'tab = tab om aan te klikken, bv. geld: Enveloppen, Jaar, Home; recap: Vandaag, Week, Geschiedenis. '
      + 'Geld: category opent een envelop, date (+ to voor een periode, + ids) opent de uitgaven van die dag/periode met die uitgaven opgelicht. Werkuren: view dashboard + work week|month. Taken: view taken + ids. Notitie: view note + id + lines. Agenda-item openen (detailvenster, bv. "open de rijles"): view event + id (event:<id> of feed:<id>) + date. '
      + 'Focus: view focus + id (vak: naam, code of id) opent dat vak; ids = onderwerpen/datums/sessies (naam of id) om op te lichten; tab Overzicht, Vakken, Kalender, Inzichten. Geld-tab Analyse opent de analyse.',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['agenda', 'event', 'task', 'note', 'voeding', 'dashboard', 'taken', 'geld', 'focus', 'recap', 'notities'] },
        date: { type: 'string', description: 'YYYY-MM-DD (agenda: dag/week; geld: dag of begin van een periode)' },
        work: { type: 'string', enum: ['week', 'month'], description: 'dashboard: werkuren-kaart op week of maand (periode) zetten en oplichten (+ date = welke week/maand)' },
        to: { type: 'string', description: 'geld: einde van de periode (YYYY-MM-DD), bv. vorige week = date maandag + to zondag' },
        steps: { type: 'array', description: 'agenda: items één voor één laten oplichten terwijl je praat, op volgorde van je say-tekst. Per stap de ids en het woord uit say waarbij ze oplichten, bv. [{ids:["feed:…"], word:"Digitaal"}, {ids:["task:…"], word:"VHDL"}]. Gebruik dit bij "wat heb ik vandaag/morgen" in plaats van ids; het woord moet letterlijk in say staan.',
          items: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, word: { type: 'string' } } } },
        ids: { type: 'array', items: { type: 'string' }, description: 'Items oplichten. agenda: feed:<id>, event:<id> of task:<id> (een kale taak-id uit get_today mag ook); alle besproken items, niet alleen de eerste; taken: task:<id> (takenlijst); geld: uitgave-ids; focus: onderwerp/datum/sessie (naam of id)' },
        type: { type: 'string', description: 'agenda: alle items van dit type in beeld oplichten (Werk, School, Sport…)' },
        slot: { type: 'object', properties: { start: HM, end: HM }, description: 'agenda: tijdvak op date oplichten' },
        proposal: { type: 'object', properties: { title: { type: 'string' }, type: { type: 'string' } }, description: 'agenda + slot: voorstel als spook-blok; de gebruiker accepteert (wordt een taak) of weigert' },
        scroll_to: HM,
        id: { type: 'string', description: 'task/note: id; event: event:<id> of feed:<id> (opent het agenda-item); focus: vak (naam, code of id)' },
        section: { type: 'array', items: { type: 'string' }, description: 'Kaarttitel(s) om op te lichten' },
        tab: { type: 'string', description: 'Tab om aan te klikken (geld: Home, Enveloppen, Jaar, Analyse; focus: Overzicht, Vakken, Kalender, Inzichten)' },
        folder: { type: 'string', description: 'notities: map openen' },
        category: { type: 'string', description: 'geld: envelop/categorie openen (naam of id, bv. "Eten & drinken" of "eten")' },
        lines: { type: 'array', items: { type: 'string' }, description: 'note (+ id): regels/checklistpunten om op te lichten (tekst)' },
        title: { type: 'string', description: 'Onderwerp voor het paneel' },
        points: { type: 'array', items: { type: 'string' }, description: 'Kernpunten (vervangt de lijst, max ~6)' },
        log: { type: 'string', description: 'Eén logregel' },
        say: SAY, heard: HEARD, speak_s: SPEAK,
      },
    },
  },
  {
    name: 'hypex_topic',
    description: 'Hypex Live: alleen het onderwerp-paneel of de ondertitel bijwerken (title, points, log, clear, say). Liever via hypex_show als je toch iets toont.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, points: { type: 'array', items: { type: 'string' } }, log: { type: 'string' }, clear: { type: 'boolean' }, say: SAY, heard: HEARD, speak_s: SPEAK },
    },
  },
]
const NAMES = new Set(TOOLS.map(t => t.name))

const topicOf = (args) => {
  const points = Array.isArray(args.points) ? args.points.map(String).slice(0, 8) : undefined
  const say = args.say ? String(args.say).slice(0, 2500) : undefined, heard = args.heard ? String(args.heard).slice(0, 200) : undefined
  if (args.title === undefined && points === undefined && !args.log && !args.clear && !say && !heard) return null
  const speak = Number(args.speak_s) > 0 ? Math.min(120, Math.round(Number(args.speak_s))) : undefined
  return { kind: 'topic', title: args.title ?? undefined, points, log: args.log || undefined, clear: !!args.clear, say, heard, speak_s: speak }
}
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '')
const isHm = (t) => /^\d{1,2}:\d{2}$/.test(t || '')

async function callTool(uid, name, args = {}) {
  if (name === 'hypex_show') {
    if (args.date && !isDay(args.date)) throw new Error('date moet YYYY-MM-DD zijn')
    if (args.to && !isDay(args.to)) throw new Error('to moet YYYY-MM-DD zijn')
    // Notitie/taak zonder id: niet falen maar de notities/takenlijst tonen (en Claude laten weten dat het id nodig is)
    let fallback = null
    if (args.view === 'event' && !args.id) args = { ...args, view: 'agenda' }
    if ((args.view === 'task' || args.view === 'note') && !args.id) { fallback = args.view === 'note' ? 'notities' : 'taken'; args = { ...args, view: fallback } }
    if (args.slot && (!isHm(args.slot.start) || !isHm(args.slot.end))) throw new Error('slot moet { start: HH:MM, end: HH:MM } zijn')
    if (args.proposal && !args.slot) throw new Error('proposal heeft een slot nodig')
    if ((args.slot || args.proposal) && !args.date) throw new Error('slot/proposal heeft een date nodig')
    const section = args.section == null ? undefined : (Array.isArray(args.section) ? args.section : [args.section]).map(String).slice(0, 6)
    const show = args.view ? {
      kind: 'show', view: args.view, date: args.date || null, id: args.id || null,
      ids: Array.isArray(args.ids) ? args.ids.map(String).slice(0, 30) : undefined, type: args.type || undefined,
      slot: args.slot || undefined, proposal: args.proposal?.title ? { title: String(args.proposal.title), type: args.proposal.type || undefined } : undefined,
      scroll_to: isHm(args.scroll_to) ? args.scroll_to : undefined, section, tab: args.tab || undefined, folder: args.folder || undefined,
      category: args.category ? String(args.category) : undefined, to: args.to || undefined,
      work: ['week', 'month'].includes(args.work) ? args.work : undefined,
      lines: Array.isArray(args.lines) ? args.lines.map(String).slice(0, 12) : undefined,
      steps: Array.isArray(args.steps) ? args.steps.filter(st => st && Array.isArray(st.ids) && st.ids.length).slice(0, 20).map(st => ({ ids: st.ids.map(String).slice(0, 6), word: String(st.word || '').slice(0, 40) })) : undefined,
    } : null
    const ok = await broadcast(uid, [show, topicOf(args)])
    if (fallback) return { ok, let_op: `Geen id meegegeven: ${fallback} geopend. Geef de volgende keer het id van de ${fallback === 'notities' ? 'notitie' : 'taak'} mee.`, ...(args.say ? { nu: 'Spreek nu je say-tekst één keer uit.' } : {}) }
    return args.say ? { ok, nu: 'Spreek nu je say-tekst één keer uit. Heb je al iets gezegd, herhaal het dan niet.' } : { ok }
  }
  if (name === 'hypex_topic') {
    const ok = await broadcast(uid, topicOf(args) || { kind: 'topic' })
    return args.say ? { ok, nu: 'Spreek nu je say-tekst één keer uit. Heb je al iets gezegd, herhaal het dan niet.' } : { ok }
  }
  throw new Error(`Onbekende tool: ${name}`)
}

// Na een geslaagde schrijf-tool aanroepen (fouten worden genegeerd)
async function afterTool(uid, name, args, result) {
  const change = changeOf(name, args || {}, result)
  if (change) await broadcast(uid, change)
}

const INSTRUCTIONS = 'Hypex Live: Fachri heeft Hypex vaak open terwijl hij met je praat (vaak spraak). Toon waar het over gaat met hypex_show '
  + '(dag/week, items via ids of type, tijdvak + voorstel, kaarten via section, tab, notitiemap) en zet onderwerp/punten in dezelfde aanroep. '
  + 'Noem je meerdere items (bv. de hele dag), geef dan de ids van ALLE genoemde items mee, niet alleen de eerste. Hooguit één hypex_show per antwoord; geen bevestiging nodig. Wijzigingen via andere tools verschijnen vanzelf live. '
  + 'Bespaar tokens: haal alleen op wat nodig is (korte periodes), en vraag niet opnieuw op wat je al weet.'

module.exports = { TOOLS, NAMES, callTool, afterTool, changeOf, broadcast, INSTRUCTIONS, topic }
