const { createHash } = require('node:crypto')
const guidance = require('./guidance')
const scope = 'atlas.full'
const securitySchemes = [{ type: 'oauth2', scopes: [scope] }]
const views = ['agenda', 'taken']
const tools = [
  {
    name: 'atlas_today', description: 'Alleen een compacte daglijst zonder ids. Begin met get_context. Gebruik get_today voor planning met ids en atlas_plan of find_free_time voor vrije tijd.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }, securitySchemes,
  },
  {
    name: 'atlas_show', description: 'Snelkoppeling voor alleen agenda of taken van vandaag. Gebruik bij voorkeur hypex_show met ids. Combineer beide nooit. Ontvangst is niet bevestigd.',
    inputSchema: { type: 'object', properties: { view: { type: 'string', enum: views } }, required: ['view'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }, securitySchemes,
  },
]
// Dot-only: één gecontroleerd voorstel voor een tijdsblok (planner.planBlock), boekt niets
const planTool = {
  name: 'atlas_plan', description: guidance.plan,
  inputSchema: { type: 'object', properties: {
    duration_minutes: { type: 'number', description: 'Benodigde minuten, bv. 120 voor twee uur' },
    date: { type: 'string', description: 'Eerste gewenste dag YYYY-MM-DD (standaard vandaag)' },
    to: { type: 'string', description: 'Laatste gewenste dag YYYY-MM-DD (standaard gelijk aan date, max. 14 dagen)' },
    daypart: { type: 'string', enum: ['ochtend', 'middag', 'avond'], description: 'Alleen binnen dit dagdeel' },
    not_before: { type: 'string', description: 'Niet eerder dan HH:MM (standaard 08:00)' },
    not_after: { type: 'string', description: 'Klaar vóór HH:MM (standaard 22:00)' },
    buffer_minutes: { type: 'number', description: 'Pauze vóór en na andere items, standaard 15' },
  }, required: ['duration_minutes'], additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false }, securitySchemes,
}

// Boekingen die bij een herhaalde aanroep (time-out, dubbel verzoek) niet twee keer mogen landen
const BOOKINGS = new Set(['add_expense', 'log_food', 'log_weight', 'log_life', 'log_focus_session', 'create_task', 'create_event',
  'create_note', 'set_reminder', 'log_money_stream', 'log_trade', 'save_course_date'])
const REPEAT_MS = 10 * 60 * 1000 // identieke boeking binnen 10 minuten = herhaling
const RUNNING_MS = 30 * 1000 // langer dan de functie-timeout (26 s) bezig = afgebroken
const CONTEXT_MS = 90 * 1000 // briefing binnen anderhalve minuut opnieuw = dezelfde beurt
// Tijdelijke situaties horen in set_situation, niet in het blijvende geheugen
const TEMPORARY = /\b(nu|vandaag|vanavond|vannacht|vanmiddag|vanochtend|morgen|straks|zo meteen|op dit moment|momenteel|deze week)\b|\bonderweg\b|\bzit (nu )?(op|in) de (fiets|trein|bus|auto|tram)\b/i

const contexts = new Map() // uid → { at, data } (alleen binnen een warme functie-instantie)

function summary({ date, weekday, now, agenda, tasks }) {
  const task = ({ title, time, priority, done }) => ({ title, time, priority, done })
  return {
    date, weekday, now, timezone: 'Europe/Amsterdam',
    agenda: agenda.map(({ title, start, end, all_day, leave_at }) => ({ title, start, end, all_day, leave_at })),
    tasks: Object.fromEntries(Object.entries(tasks.by_daypart).map(([part, items]) => [part, items.map(task)])),
    routines: tasks.routines.map(task), overdue_count: tasks.overdue.length,
  }
}

const stable = v => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v
const clock = (t = Date.now()) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(t)
const hm = t => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' }).format(t)

function atlasApi(uid, backend, { recent } = {}) {
  const catalog = backend.TOOLS.map(tool => {
    const { name } = tool
    const readOnlyHint = !!tool.annotations?.readOnlyHint && !['get_context', 'get_bank_balances', 'list_bank_transactions'].includes(name)
    const destructiveHint = !readOnlyHint && !/^(hypex_|create_|add_|remember$|set_reminder$|log_food$|log_life$)/.test(name)
    return { name, description: guidance.describe(tool), inputSchema: guidance.schema(tool), securitySchemes,
      annotations: { readOnlyHint, destructiveHint, openWorldHint: /bank|news|chart|reminder|rhythm|context/.test(name) } }
  })
  if (backend.dot?.plan) catalog.unshift(planTool)
  const writes = new Set(catalog.filter(t => !t.annotations.readOnlyHint).map(t => t.name))
  async function invoke(name, args) {
    if (!uid || await backend.userId() !== uid) throw new Error('Andere gebruiker')
    return backend.callTool(name, args)
  }
  // Fouten in de opslag mogen een boeking niet tegenhouden
  const store = {
    get: async k => { try { return recent ? await recent.get(k) : null } catch { return null } },
    set: async (k, v) => { try { if (recent) await recent.set(k, v) } catch { /* zonder opslag geen herhalingscontrole */ } },
    del: async k => { try { if (recent) await recent.delete(k) } catch { /* idem */ } },
  }
  async function booking(name, args) {
    const key = 'repeat/' + createHash('sha256').update(uid + '|' + name + '|' + JSON.stringify(stable(args))).digest('hex')
    const prev = await store.get(key)
    const age = prev ? Date.now() - prev.at : Infinity
    if (prev?.state === 'klaar' && age < REPEAT_MS) return {
      al_uitgevoerd: true, om: hm(prev.at), eerdere_uitkomst: prev.out,
      zo: 'Deze identieke opdracht is al uitgevoerd en is niet opnieuw geboekt. Meld de eerdere uitkomst. Wil Fachri echt een tweede keer hetzelfde, vraag het en geef dan een onderscheid mee (bijv. time of een andere omschrijving).',
    }
    if (prev?.state === 'bezig' && age < RUNNING_MS) return {
      onzeker: true,
      zo: 'Dezelfde opdracht is net gestart en loopt mogelijk nog. Niet opnieuw boeken. Controleer over een halve minuut met een leestool (bv. get_nutrition, list_expenses of list_tasks) of hij is gelukt.',
    }
    await store.set(key, { state: 'bezig', at: Date.now() })
    try {
      const data = await invoke(name, args)
      const out = backend.compactOut(data, name) ?? {}
      await store.set(key, { state: 'klaar', at: Date.now(), out: JSON.stringify(out).length > 1500 ? { ok: true } : out })
      return out
    } catch (e) {
      await store.del(key)
      throw e
    }
  }
  async function result(name, args) {
    if (name === 'get_context') {
      const hit = contexts.get(uid)
      if (hit && Date.now() - hit.at < CONTEXT_MS)
        return { ...hit.data, herhaald: `Deze briefing is om ${hm(hit.at)} al opgehaald. Gebruik hem; haal hem niet opnieuw op in dezelfde beurt.` }
      const data = await invoke(name, args)
      const out = { ...data, atlas: guidance.persona(data.atlas) }
      contexts.set(uid, { at: Date.now(), data: out })
      return out
    }
    if (writes.has(name)) contexts.delete(uid)
    if (name === 'atlas_plan') return backend.dot.plan(args)
    if (name === 'remember' && !['pattern', 'goal'].includes(args.kind) && TEMPORARY.test(String(args.text || ''))) return {
      niet_onthouden: true,
      zo: 'Dit klinkt als een tijdelijke situatie, dus het is niet in het blijvende geheugen gezet. Gebruik set_situation (vervalt na 4 uur). Is het toch een blijvende voorkeur, formuleer hem dan zonder tijdsaanduiding.',
    }
    if (name === 'hypex_show' || name === 'hypex_topic') {
      const { nu, ...data } = await invoke(name, args)
      if (data.let_op) data.let_op = data.let_op.replace(' geopend.', ' aangevraagd.')
      return { ...data, ontvangst: 'Niet bevestigd. Meld alleen of het signaal is verzonden.' }
    }
    if (BOOKINGS.has(name)) return booking(name, args)
    return backend.compactOut(await invoke(name, args), name) ?? {}
  }
  return {
    instructions: guidance.instructions(backend.INSTRUCTIONS),
    catalog, writes, today: () => invoke('get_today', {}),
    show: async view => (await invoke('hypex_show', { view, date: require('../geld-mcp/planner').helpers.todayLocal() })).ok,
    async run(name, args) {
      // Situatie en tijd bij elke uitkomst: zo blijft "op de fiets" de rest van het gesprek gelden
      const [data, situatie] = await Promise.all([result(name, args),
        name !== 'get_context' && backend.dot?.situation ? backend.dot.situation().catch(() => null) : null])
      if (name === 'get_context' || !data || typeof data !== 'object' || Array.isArray(data)) return data
      return { ...data, tijd_nu: clock(), ...(situatie ? { situatie } : {}) }
    },
  }
}

// Veilige, korte foutmelding voor het model (geen stacktrace of adres)
const reason = e => String(e?.message || 'onbekende fout').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)

async function rpc(msg, api) {
  const { method, params, id } = msg || {}
  const base = { jsonrpc: '2.0', id: id ?? null }
  const error = (code, message) => ({ ...base, error: { code, message } })
  const ok = result => ({ ...base, result })
  if (msg?.jsonrpc !== '2.0' || typeof method !== 'string') return error(-32600, 'Invalid Request')
  if (id == null) return null
  if (method === 'initialize') return ok({
    protocolVersion: ['2025-11-25', '2025-06-18', '2025-03-26'].includes(params?.protocolVersion)
      ? params.protocolVersion : '2025-11-25',
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: 'hypex-atlas', version: '1.2.0' },
    instructions: api.instructions,
  })
  if (method === 'ping') return ok({})
  if (method === 'tools/list') return ok({ tools: [...tools, ...(api.catalog || [])] })
  if (method !== 'tools/call') return error(-32601, 'Method not found')
  const args = params?.arguments ?? {}
  if (typeof args !== 'object' || Array.isArray(args)) return error(-32602, 'Invalid arguments')
  const result = (text, isError = false) => ok({ content: [{ type: 'text', text }], isError })
  const tool = api.catalog?.find(t => t.name === params?.name)
  try {
    if (tool) {
      const schema = tool.inputSchema
      if (Object.keys(args).some(k => !Object.hasOwn(schema.properties || {}, k)) ||
          schema.required?.some(k => !Object.hasOwn(args, k) || args[k] == null))
        return error(-32602, 'Controleer de verplichte velden en de namen van de argumenten.')
      const data = await api.run(tool.name, args)
      if (data?.ok === false) return result('De opdracht is niet bevestigd door Hypex.' + (typeof data.error === 'string' ? ' Reden: ' + reason({ message: data.error }) : ''), true)
      return result(JSON.stringify(data))
    }
    if (params?.name === 'atlas_today' && !Object.keys(args).length)
      return result(JSON.stringify(summary(await api.today())))
    if (params?.name === 'atlas_show' && Object.keys(args).length === 1 && views.includes(args.view)) {
      const sent = await api.show(args.view)
      return sent ? result('Signaal verzonden. Ontvangst in Hypex is niet bevestigd.') : result('Verzenden mislukt.', true)
    }
    return error(-32602, 'Onbekende tool of ongeldige invoer')
  } catch (e) {
    const write = tool && api.writes?.has(tool.name)
    return result('Hypex kon de opdracht niet uitvoeren: ' + reason(e) + '. ' + (write
      ? 'Het is niet zeker of er iets is opgeslagen. Controleer eerst met een leestool voordat je het opnieuw probeert, en meld geen succes.'
      : 'Noem geen gegevens die je niet hebt kunnen ophalen en verzin geen tijden.'), true)
  }
}
module.exports = { rpc, scope, atlasApi, _t: { contexts, TEMPORARY } }
