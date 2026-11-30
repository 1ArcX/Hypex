// Hypex Live ("Jarvis"): de connector stuurt seintjes naar de geopende app via Supabase Realtime Broadcast
// (REST, privékanaal `hypex-live:<user_id>`; de app luistert in src/live/useHypexLive.js). Kost geen
// databaseverkeer en geen extra Netlify-aanroepen: het gaat mee in de tool-aanroep die toch al gebeurt.
//  - Na elke schrijf-tool: { kind: 'changed', area, action, item } → app ververst dat deel meteen en licht het op.
//  - hypex_show: { kind: 'show', view, date, range, id } → in Live-modus springt Hypex daarheen.
//  - hypex_topic: { kind: 'topic', title, points, log, clear } → onderwerp-paneel.

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY

const topic = (uid) => `hypex-live:${uid}`

async function broadcast(uid, payload) {
  if (!SUPABASE_URL || !SERVICE_KEY || !uid) return false
  try {
    const r = await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}` },
      body: JSON.stringify({ messages: [{ topic: topic(uid), event: 'live', payload: { ...payload, at: Date.now() }, private: true }] }),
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
  save_recap: 'recap',
  add_expense: 'geld', update_expense: 'geld', delete_expense: 'geld', process_bank_transaction: 'geld',
  update_budget_config: 'geld', fill_recurring_income: 'geld', manage_category: 'geld', update_savings_account: 'geld',
}
const ACTIONS = ['created', 'updated', 'completed', 'reopened', 'deleted']

// Korte beschrijving van wat er veranderd is, uit de tool-uitkomst
function changeOf(name, args, result) {
  const area = AREA[name]
  if (!area) return null
  if (name === 'close_day' && !args.apply) return null // alleen bekijken
  const action = ACTIONS.find(a => result && result[a]) || (name.startsWith('delete') ? 'deleted' : name.startsWith('create') || name.startsWith('add') ? 'created' : 'updated')
  const raw = (result && result[action]) || {}
  const it = Array.isArray(raw) ? {} : raw
  const date = it.date || (typeof it.start === 'string' ? it.start.slice(0, 10) : null) || args.date || (typeof args.start === 'string' ? args.start.slice(0, 10) : null) || null
  const id = it.id || args.id || null
  const title = it.title || it.name || args.title || args.description || null
  return {
    kind: 'changed', area, action, tool: name,
    item: { id: id ? String(id).replace(/^feed:/, '') : null, feed: String(args.id || '').startsWith('feed:') || area === 'feeds', title, date },
  }
}

const TOOLS = [
  {
    name: 'hypex_show',
    description: 'Laat in de geopende Hypex-app zien waar je het over hebt (Hypex Live). Gebruik dit uit jezelf tijdens het gesprek: '
      + 'praat je over een dag of week, toon die in de agenda; over een taak, notitie, je geld, focus of recap, open die. '
      + 'Alleen tonen, verandert niets (geen bevestiging nodig). Werkt alleen als Live-modus in Hypex aan staat; anders gebeurt er niets.',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['agenda', 'task', 'note', 'dashboard', 'taken', 'geld', 'focus', 'recap', 'notities'], description: 'Wat tonen' },
        date: { type: 'string', description: 'YYYY-MM-DD (agenda: welke dag/week)' },
        range: { type: 'string', enum: ['day', 'week'], description: 'agenda: dag of week (standaard dag)' },
        id: { type: 'string', description: 'task/note: id; agenda: optioneel id van een eigen event (of feed:<id>) of taak om op te lichten' },
        item_type: { type: 'string', enum: ['event', 'task'], description: 'agenda + id: soort item' },
      },
      required: ['view'],
    },
  },
  {
    name: 'hypex_topic',
    description: 'Werk het onderwerp-paneel in Hypex Live bij: waar het gesprek over gaat en de belangrijkste punten (kort, max. ~6). '
      + 'Gebruik aan het begin van een onderwerp en als er een belangrijk punt of besluit bijkomt. `log` voegt één regel toe aan het logboek. '
      + 'Geen bevestiging nodig.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Onderwerp (kort)' },
        points: { type: 'array', items: { type: 'string' }, description: 'Belangrijkste punten (vervangt de lijst)' },
        log: { type: 'string', description: 'Eén regel voor het logboek' },
        clear: { type: 'boolean', description: 'Paneel leegmaken (gesprek klaar)' },
      },
    },
  },
]
const NAMES = new Set(TOOLS.map(t => t.name))

async function callTool(uid, name, args = {}) {
  if (name === 'hypex_show') {
    if (args.date && !/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error('date moet YYYY-MM-DD zijn')
    if ((args.view === 'task' || args.view === 'note') && !args.id) throw new Error('id is nodig om een taak of notitie te openen')
    const sent = await broadcast(uid, { kind: 'show', view: args.view, date: args.date || null, range: args.range || 'day', id: args.id || null, item_type: args.item_type || null })
    return { shown: sent, note: sent ? 'Verstuurd naar Hypex (zichtbaar als Live-modus aan staat).' : 'Kon Hypex niet bereiken.' }
  }
  if (name === 'hypex_topic') {
    const points = Array.isArray(args.points) ? args.points.map(String).slice(0, 8) : undefined
    const sent = await broadcast(uid, { kind: 'topic', title: args.title ?? undefined, points, log: args.log || undefined, clear: !!args.clear })
    return { updated: sent }
  }
  throw new Error(`Onbekende tool: ${name}`)
}

// Na een geslaagde schrijf-tool aanroepen (fouten worden genegeerd)
async function afterTool(uid, name, args, result) {
  const change = changeOf(name, args || {}, result)
  if (change) await broadcast(uid, change)
}

const INSTRUCTIONS = 'Hypex Live: Fachri heeft Hypex vaak open op een scherm terwijl hij met je praat (vaak met spraak). '
  + 'Laat zien waar het gesprek over gaat: gebruik hypex_show zodra je het over een specifieke dag/week, taak, notitie of je geld/focus/recap hebt, '
  + 'en hypex_topic om het onderwerp en de belangrijkste punten bij te houden (bij een nieuw onderwerp en bij belangrijke besluiten; log korte acties). '
  + 'Deze twee tools veranderen niets en hebben geen bevestiging nodig. Wijzigingen die je met andere tools doet verschijnen vanzelf live in Hypex.'

module.exports = { TOOLS, NAMES, callTool, afterTool, changeOf, broadcast, INSTRUCTIONS, topic }
