const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
process.env.SUPABASE_URL = 'https://test.example'
process.env.SUPABASE_SERVICE_KEY = 'test'
const { atlasApi, rpc } = require('../netlify/functions/atlas-dot/mcp')
const connector = require('../netlify/functions/geld-mcp/geld-mcp')._internal
const { route } = require('../netlify/functions/atlas-dot/server')
const atlas = require('../netlify/functions/geld-mcp/atlas')

const { _t: dotInternals } = require('../netlify/functions/atlas-dot/mcp')
// Geheugen voor herhaalde boekingen, zoals Netlify Blobs in server.js
function memoryStore() {
  const map = new Map()
  return { map, get: async k => map.get(k) ?? null, set: async (k, v) => { map.set(k, v) }, delete: async k => { map.delete(k) } }
}
function dotSession(callTool, { recent = memoryStore(), dot = { plan: async () => ({}), situation: async () => null } } = {}) {
  dotInternals.contexts.clear()
  const api = atlasApi('fixture', { ...connector, userId: async () => 'fixture', callTool, dot }, { recent })
  return (method, name, args = {}) => rpc({ jsonrpc: '2.0', id: 1, method, params: { name, arguments: args } }, api)
}
const output = response => JSON.parse(response.result.content[0].text)

test('Dot initialiseert met alle zes regels, de persona en de zes vakgebieden', async () => {
  const { result: { instructions } } = await dotSession()('initialize')
  assert.deepEqual(instructions.match(/REGEL \d/g), [1, 2, 3, 4, 5, 6].map(n => 'REGEL ' + n))
  for (const phrase of ['get_context', 'topassistent', 'set_situation', 'motivatie_vandaag', 'nu.tijd', 'end_session',
    'update_feed_event', 'hypex_show', 'get_focus_overview', 'get_recap', 'calc_lots', 'log_food', 'fill_recurring_income',
    'geen ontvangst', 'Geen betalingen', 'trades voor hem kiezen']) assert.ok(instructions.includes(phrase), phrase)
  assert.doesNotMatch(instructions, /Oké\.|hypex_show als eerste|altijd eerst bevestiging voordat je iets aanmaakt/i)
})

test('Een briefing behoudt de bronpersona, het tijdstip, de situatie en het geheugen', async () => {
  const briefing = { atlas: atlas.PERSONA + ' Uniek testkenmerk.', nu: { tijd: 'dinsdag 2026-12-15 09:00' },
    situatie: { nu: 'fiets', afgewezen: ['scherm'] }, onthouden: [{ text: 'testvoorkeur' }], komende_dagen: [] }
  const send = dotSession(async () => briefing)
  const { result } = await send('tools/call', 'get_context')
  const { atlas: text, ...facts } = JSON.parse(result.content[0].text)
  const { atlas: source, ...original } = briefing
  assert.deepEqual(facts, original)
  assert.match(source, /Oké\./)
  assert.match(text, /Uniek testkenmerk/)
  assert.match(text, /Praat als een vriend/)
  assert.match(text, /set_situation/)
  assert.match(text, /geen ontvangst/)
  assert.doesNotMatch(text, /Oké\./)
})

test('De toolkeuze blijft begrijpelijk zonder initialize en alle invoervelden blijven gelijk', async () => {
  const { result: { tools } } = await dotSession()('tools/list')
  const byName = new Map(tools.map(t => [t.name, t]))
  const rules = {
    get_context: /get_context.*hoi.*pauze.*nu.tijd.*signalen.*veld.*concrete vraag.*meteen.*niet opnieuw/,
    atlas_plan: /twee uur.*reistijd.*pauze.*alternatief.*Boekt niets/,
    remember: /blijvende.*set_situation/,
    get_today: /Controleer.*vrij.*now.*find_free_time/,
    hypex_show: /één hypex_show.*ids van alle.*geen ontvangst/,
    find_free_time: /reistijd.*atlas_plan.*duration_minutes/,
    set_situation: /voorbij.*nieuwe situatie/,
    log_food: /shake.*ÉÉN aanroep.*zonder bevestiging/,
    add_expense: /direct.*amount.*category.*bevestiging/,
    complete_task: /direct.*id.*succes/,
    update_task: /Verplaats.*direct.*find_free_time/,
    get_recap: /voorzet.*bevestigen/,
    get_trading: /Geen handelsadvies/,
    delete_task: /eerst expliciete bevestiging/,
  }
  for (const [name, rule] of Object.entries(rules)) assert.match(byName.get(name).description, rule)
  const shape = schema => JSON.parse(JSON.stringify(schema, (k, v) => k === 'description' && typeof v === 'string' ? undefined : v))
  for (const t of connector.TOOLS) assert.deepEqual(shape(byName.get(t.name).inputSchema), shape(t.inputSchema))
  assert.deepEqual(byName.get('atlas_plan').inputSchema.required, ['duration_minutes'])
  assert.doesNotMatch(JSON.stringify(byName.get('hypex_show')), /in plaats van ids|woord voor woord/)
})

test('Simulatie van een shake en een Live-signaal zonder uitspraak over ontvangst', async () => {
  const calls = []
  const send = dotSession(async (name, args) => {
    calls.push([name, args])
    return name === 'log_food' ? { kcal: 400 } : { ok: true, nu: 'Spreek nu je say-tekst één keer uit.' }
  })
  const shake = await send('tools/call', 'log_food', { template: 'Shake' })
  assert.equal(toolOutput(shake).kcal, 400)
  const live = await send('tools/call', 'hypex_show', { view: 'voeding' })
  assert.equal(toolOutput(live).ok, true)
  assert.match(toolOutput(live).ontvangst, /Niet bevestigd/)
  assert.equal(toolOutput(live).nu, undefined)
  assert.equal((await send('tools/call', 'log_food', { meal: 'shake' })).error.code, -32602)
  assert.deepEqual(calls, [['log_food', { template: 'Shake' }], ['hypex_show', { view: 'voeding' }]])
  function toolOutput(response) { return JSON.parse(response.result.content[0].text) }
})

// Vastgelegd vóór de Dot-aanpassing. Hash de exacte JSON-bytes, inclusief volgorde.
for (const [voice, instructions, tools] of [
  [false, 'b61bf40c83eda19e2bf3feea761f279398ef3ac16fbed6dd95d170bdf58b8abb', '8c13792e3a2987393a3af7d2f6482f6758fcf931a194f42c164969e113a40531'],
  [true, '86a31dddc2eccb86134798d0a60f95c5d8ffcdcd50fb1812ac66fa254668f2bf', 'b1764916d4e69c46cf92c43a6e20639d7b46bdd9618abce16b31ce3f655ee405'],
]) {
  test('Claude /mcp/hypex' + (voice ? '-voice' : '') + ' behoudt instructies en tools byte voor byte', async () => {
    const api = atlasApi('test', connector)
    for (const [method, key, digest] of [['initialize', 'instructions', instructions], ['tools/list', 'tools', tools]]) {
      const request = { jsonrpc: '2.0', id: 1, method }
      await rpc(request, api)
      const { result } = await connector.handleMessage(request, { voice })
      let value = result[key]
      // De leestool voor de iPhone-widget staat er los achteraan bij; de rest blijft byte voor byte gelijk
      if (key === 'tools' && value.at(-1)?.name === 'hypex_widget') {
        assert.deepEqual(value.at(-1).annotations, { readOnlyHint: true })
        value = value.slice(0, -1)
      }
      assert.equal(createHash('sha256').update(JSON.stringify(value)).digest('hex'), digest)
    }
  })
}
const origin = 'https://demo.example'
const client_id = 'https://chatgpt.com/oauth/client.json'
const redirect_uri = 'https://chatgpt.com/connector_platform_oauth_redirect'
const verifier = 'z'.repeat(48)
const consent = '/atlas/oauth/consent', token = '/atlas/oauth/token', mcp = '/mcp/atlas'
const request = {
  action: 'approve', response_type: 'code', state: 'test123', client_id, redirect_uri,
  resource: origin + mcp, scope: 'atlas.full', code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
}
function fixture() {
  let data, etag = 0
  const store = {
    getWithMetadata: async () => ({ data, etag }),
    setJSON: async (_, value, options) => {
      if (options && options.onlyIfMatch !== etag) return { modified: false }
      data = value
      etag++
      return { modified: true }
    },
    delete: async () => { data = null; etag++ },
  }
  const shown = []
  const deps = {
    owner: async jwt => jwt === 'owner' ? 'u1' : null,
    store: () => store,
    clientMetadata: async () => ({ client_id, redirect_uris: [redirect_uri] }),
    api(uid) {
      assert.equal(uid, 'u1')
      return {
        today: async () => ({
          date: '2026-12-15', agenda: [{ title: 'College', start: '10:00', note: 'privé', location: 'privé' }],
          tasks: { by_daypart: { ochtend: [{ title: 'Studeren', description: 'privé' }] }, routines: [], overdue: [] },
        }),
        show: async view => { shown.push(view); return true },
      }
    },
  }
  const send = async (path, body, auth, from = origin) => {
    const res = await route({
      httpMethod: body ? 'POST' : 'GET', rawUrl: origin + path,
      headers: { origin: from, authorization: auth && 'Bearer ' + auth },
      body: path === mcp ? JSON.stringify(body) : new URLSearchParams(body).toString(),
    }, deps)
    return { status: res.statusCode, headers: res.headers, value: res.body && JSON.parse(res.body) }
  }
  async function approve() {
    const url = new URL((await send(consent, request, 'owner')).value.url)
    assert.equal(url.searchParams.get('iss'), origin)
    assert.equal(url.searchParams.get('state'), request.state)
    return { grant_type: 'authorization_code', client_id, redirect_uri, code: url.searchParams.get('code'), code_verifier: verifier }
  }
  return { send, approve, shown, expire: () => { data.expires = 0 },
    cacheRead() {
      const cached = { data, etag }
      store.getWithMetadata = async () => cached
    },
  }
}

test('Alle Claude-tools zijn beschikbaar met de nieuwe toestemming en de juiste gebruiker', async () => {
  const calls = []
  const backend = { ...connector, userId: async () => 'owner', dot: { plan: async () => ({}), situation: async () => null }, callTool: async (name, args) => {
    calls.push(name)
    return { ok: true, args }
  } }
  const api = atlasApi('owner', backend)
  const msg = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  const { result } = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, api)
  assert.equal(result.tools.length, connector.TOOLS.length + 3)
  assert.equal(new Set(result.tools.map(t => t.name)).size, result.tools.length)
  for (const tool of result.tools) assert.deepEqual(tool.securitySchemes[0].scopes, ['atlas.full'])
  for (const name of ['get_context', 'get_today', 'list_reminders', 'get_overview', 'get_trading', 'get_nutrition', 'list_notes']) {
    assert.equal((await rpc(msg(name, {}), api)).result.isError, false)
  }
  assert.equal((await rpc(msg('delete_task', {}), api)).error.code, -32602)
  assert.equal((await rpc(msg('get_context', { user_id: 'other' }), api)).error.code, -32602)
  assert.equal((await rpc(msg('get_context', {}), atlasApi('other', backend))).result.isError, true)
  assert.equal(calls.length, 7)
  assert.equal(result.tools.find(t => t.name === 'delete_task').annotations.destructiveHint, true)
})

test('Dagtoestemming geeft geen volledige toegang en de nieuwe toegang duurt 30 dagen', async () => {
  const { send, approve } = fixture()
  assert.equal((await send(consent, { ...request, scope: 'atlas.day' }, 'owner')).status, 400)
  const res = await send(token, await approve())
  assert.equal(res.value.scope, 'atlas.full')
  assert.equal(res.value.expires_in, 2592000)
})

test('Een verouderde cache geeft na intrekken geen toegang', async () => {
  const { send, approve, cacheRead } = fixture()
  const access = (await send(token, await approve())).value.access_token
  cacheRead()
  await send(consent, { action: 'revoke' }, 'owner')
  const result = await send(mcp, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, access)
  assert.equal(result.status, 401)
})

test('Discovery, toestemming en weigering', async () => {
  const { send } = fixture()
  const res = await send(mcp, {})
  assert.equal(res.status, 401)
  const metadata = res.headers['www-authenticate'].split('"')[1]
  assert.equal((await send(new URL(metadata).pathname)).value.resource, origin + mcp)
  assert.equal((await send('/.well-known/oauth-authorization-server')).value.issuer, origin)
  assert.equal((await send(consent, request, 'other')).status, 403)
  assert.equal((await send(consent, request, 'owner', 'https://other.example')).status, 403)
  for (const field of ['client_id', 'redirect_uri', 'scope', 'resource', 'code_challenge_method']) {
    assert.equal((await send(consent, { ...request, [field]: 'other' }, 'owner')).status, 400)
  }
  const deny = await send(consent, { ...request, action: 'deny' }, 'owner')
  assert.equal(new URL(deny.value.url).searchParams.get('error'), 'access_denied')
})

test('Eenmalige code, PKCE, vervaldatum en intrekken', async () => {
  const { send, approve, expire } = fixture()
  const grant = await approve()
  assert.equal((await send(token, { ...grant, code_verifier: 'x'.repeat(48) })).status, 400)
  const exchange = await Promise.all([send(token, grant), send(token, grant)])
  assert.deepEqual(exchange.map(r => r.status).sort(), [200, 400])
  const access = exchange.find(r => r.status === 200).value.access_token
  expire()
  assert.equal((await send(mcp, {}, access)).status, 401)
  const second = (await send(token, await approve())).value.access_token
  assert.equal((await send(consent, { action: 'revoke' }, 'owner')).status, 200)
  assert.equal((await send(mcp, {}, second)).status, 401)
})

test('MCP-handshake, dagplanning, Live en afscherming van andere functies', async () => {
  const { send, approve, shown } = fixture()
  const access = (await send(token, await approve())).value.access_token
  const call = async (method, name, args) => (await send(mcp, { jsonrpc: '2.0', id: 1, method, params: { name, arguments: args } }, access)).value
  assert.equal((await call('initialize')).result.serverInfo.name, 'hypex-atlas')
  assert.equal((await send(mcp, { jsonrpc: '2.0', method: 'notifications/initialized' }, access)).status, 202)
  assert.deepEqual((await call('tools/list')).result.tools.map(t => t.name), ['atlas_today', 'atlas_show'])
  const day = (await call('tools/call', 'atlas_today')).result.content[0].text
  assert.match(day, /College/)
  assert.match(day, /Studeren/)
  assert.doesNotMatch(day, /privé/)
  for (const [name, args] of [['delete_task', {}], ['atlas_today', { date: '2026-01-01' }], ['atlas_show', { view: 'geld' }], ['atlas_show', { view: 'taken', id: '1' }]]) {
    assert.equal((await call('tools/call', name, args)).error.code, -32602)
  }
  await call('tools/call', 'atlas_show', { view: 'agenda' })
  assert.deepEqual(shown, ['agenda'])
})

test('De bestaande Hypex-planner verwerkt kalender en taken voor de juiste gebruiker', async () => {
  const { rpc } = require('../netlify/functions/atlas-dot/mcp')
  const planner = require('../netlify/functions/geld-mcp/planner')
  const day = planner.helpers.todayLocal()
  const rows = {
    calendar_events: [{ id: 'a', title: 'Les', start_time: planner.helpers.toUTC(day, '10:00').toISOString(),
      end_time: planner.helpers.toUTC(day, '11:00').toISOString(), description: 'privé' }],
    tasks: [{ id: 'b', title: 'Huiswerk', date: day, daypart: 'middag' }],
  }
  const db = { from(table) {
    const query = { data: rows[table] || [], eq(field, value) {
      if (field === 'user_id') assert.equal(value, 'u1')
      return this
    } }
    for (const op of ['select', 'order', 'lt', 'or', 'limit']) query[op] = () => query
    return query
  } }
  const response = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'atlas_today' } },
    { today: () => planner.callTool(db, 'u1', 'get_today') })
  const text = response.result.content[0].text
  assert.match(text, /Les/)
  assert.match(text, /Huiswerk/)
  assert.doesNotMatch(text, /privé/)
})

// ── Fictieve database: echte planner- en Atlas-code, geen echte gegevens ─────────
function fakeDb(tables = {}, fail = {}) {
  let seq = 0
  const db = { tables, fail, from: name => query(name) }
  function query(name) {
    const q = { filters: [], op: 'select', head: false, one: null, returning: false }
    const rows = () => (tables[name] ||= [])
    const chain = new Proxy(q, { get(target, key) {
      if (key === 'then') return (res, rej) => Promise.resolve(run()).then(res, rej)
      if (key === 'eq') return (k, v) => { q.filters.push(r => r[k] === v); return chain }
      if (key === 'in') return (k, vs) => { q.filters.push(r => vs.includes(r[k])); return chain }
      if (key === 'select') return (_, o) => { if (o?.head) q.head = true; q.returning = true; return chain }
      if (key === 'insert') return row => { q.op = 'insert'; q.payload = row; return chain }
      if (key === 'upsert') return (row, o) => { q.op = 'upsert'; q.payload = row; q.key = o?.onConflict || 'id'; return chain }
      if (key === 'update') return p => { q.op = 'update'; q.payload = p; return chain }
      if (key === 'delete') return () => { q.op = 'delete'; return chain }
      if (key === 'maybeSingle' || key === 'single') return () => { q.one = key; return chain }
      if (key === 'range') return (a, b) => { q.range = [a, b + 1]; return chain }
      return () => chain // order, limit, range, gte, lte, lt, or, ilike, is, not: filtert de code zelf
    } })
    function run() {
      if (fail[name]) return { data: null, error: { message: 'verbinding verbroken' } }
      const match = r => q.filters.every(f => f(r))
      const now = new Date().toISOString()
      let data
      if (q.op === 'insert') { data = [].concat(q.payload).map(r => ({ id: 'id' + ++seq, created_at: now, updated_at: now, ...r })); rows().push(...data) }
      else if (q.op === 'upsert') {
        data = [].concat(q.payload).map(r => {
          const old = rows().find(x => q.key.split(',').every(k => x[k.trim()] === r[k.trim()]))
          if (old) return Object.assign(old, r)
          const row = { id: 'id' + ++seq, created_at: now, ...r }
          rows().push(row)
          return row
        })
      } else if (q.op === 'update') data = rows().filter(match).map(r => Object.assign(r, q.payload))
      else if (q.op === 'delete') { data = rows().filter(match); tables[name] = rows().filter(r => !match(r)) }
      else data = rows().filter(match)
      if (q.range) data = data.slice(...q.range)
      if (q.head) return { data: null, count: data.length, error: null }
      if (q.one) data = data[0] ?? null
      return { data, error: null }
    }
    return chain
  }
  return db
}

const planner = require('../netlify/functions/geld-mcp/planner')
const H = planner.helpers
const D1 = H.addDays(H.todayLocal(), 1), D2 = H.addDays(D1, 1), D3 = H.addDays(D2, 1)
const event = (title, day, start, end, extra = {}, endDay = day) => ({ id: title, user_id: 'u1', title,
  start_time: H.toUTC(day, start).toISOString(), end_time: H.toUTC(endDay, end).toISOString(), ...extra })
// Fictieve week: volle dag met reistijd en korte lunchpauze (D1), losse afspraak + nachtdienst over middernacht (D2)
function plannerDb(fail) {
  return fakeDb({
    calendar_events: [
      event('College A', D1, '09:00', '12:00', { travel_before: 30 }),
      event('College B', D1, '12:45', '15:00'),
      event('Werk', D1, '16:30', '22:30', { travel_before: 20 }),
      event('Tandarts', D2, '10:00', '11:00'),
      event('Nachtdienst', D2, '20:00', '02:00', { travel_before: 30 }, D3),
    ],
    tasks: [{ id: 't1', user_id: 'u1', title: 'Shake en douchen', date: D1, time: '08:00', duration_minutes: 30, completed: false }],
  }, fail)
}

test('Planning: volle dag met reistijd en korte lunch geeft geen verzonnen blok maar een gecontroleerd alternatief', async () => {
  const r = await planner.planBlock(plannerDb(), 'u1', { duration_minutes: 120, date: D1 })
  assert.equal(r.voorstel, undefined)
  assert.match(r.past_niet, /120 min/)
  const d1 = r.gecontroleerd.find(d => d.date === D1)
  assert.equal(d1.past, false)
  assert.ok(d1.bezet.some(b => b.startsWith('08:30–12:00 College A') && b.includes('reistijd')), d1.bezet.join(' | '))
  assert.ok(d1.bezet.some(b => b.startsWith('16:10–22:30 Werk')))
  assert.ok(d1.te_kort.some(g => g.startsWith('12:00–12:45 (45 min')), d1.te_kort.join(' | '))
  // Alternatief op een andere, ook gecontroleerde dag: na de tandarts plus pauze, ruim voor het vertrek naar de nachtdienst
  assert.deepEqual([r.alternatief.date, r.alternatief.from, r.alternatief.to], [D2, '11:15', '13:15'])
  assert.match(r.alternatief.na, /Tandarts \(tot 11:00\)/)
  assert.equal(r.gecontroleerd.find(d => d.date === D2).past, true)
  assert.ok(r.gecontroleerd.find(d => d.date === D2).te_kort.some(g => g.startsWith('08:00–10:00')))
})

test('Planning: voorstel en alternatief liggen op verschillende dagen, ook rond middernacht', async () => {
  const r = await planner.planBlock(plannerDb(), 'u1', { duration_minutes: 120, date: D1, to: D2 })
  assert.deepEqual([r.voorstel.date, r.voorstel.from], [D2, '11:15'])
  assert.equal(r.alternatief.date, D3)
  assert.equal(r.alternatief.from, '08:00')
  // Avond vóór de nachtdienst: vertrek 19:30 telt mee
  const evening = await planner.planBlock(plannerDb(), 'u1', { duration_minutes: 120, date: D2, daypart: 'avond' })
  assert.deepEqual([evening.voorstel.from, evening.voorstel.to], ['17:00', '19:00'])
  assert.match(evening.voorstel.voor, /Nachtdienst \(vanaf 19:30, incl\. reistijd\)/)
  // De staart van de nachtdienst na middernacht blokkeert de volgende ochtend
  const night = await planner.planBlock(plannerDb(), 'u1', { duration_minutes: 60, date: D3, not_before: '00:00', not_after: '06:00' })
  assert.deepEqual([night.voorstel.from, night.voorstel.to], ['02:15', '03:15'])
  assert.match(night.voorstel.na, /Nachtdienst \(tot 02:00\)/)
})

test('Planning: ontbrekende agenda geeft een fout en nooit een vrije dag', async () => {
  await assert.rejects(planner.planBlock(plannerDb({ calendar_events: true }), 'u1', { duration_minutes: 60, date: D1 }), /Agenda niet geladen/)
  await assert.rejects(planner.callTool(plannerDb({ calendar_events: true }), 'u1', 'find_free_time', { from: D1, to: D1 }), /Agenda niet geladen/)
  const send = dotSession(null, { dot: { plan: args => planner.planBlock(plannerDb({ calendar_events: true }), 'u1', args), situation: async () => null } })
  const res = await send('tools/call', 'atlas_plan', { duration_minutes: 120, date: D1 })
  assert.equal(res.result.isError, true)
  assert.match(res.result.content[0].text, /Agenda niet geladen.*verzin geen tijden/)
  const ok = await dotSession(null, { dot: { plan: args => planner.planBlock(plannerDb(), 'u1', args), situation: async () => null } })('tools/call', 'atlas_plan', { duration_minutes: 120, date: D1 })
  assert.equal(output(ok).alternatief.from, '11:15')
  assert.match(output(ok).tijd_nu, /\d{2}:\d{2}/)
})

test('Briefing: een mislukte agenda wordt gemeld in plaats van als lege week', async () => {
  const atlasMod = require('../netlify/functions/geld-mcp/atlas')
  const good = await atlasMod.getContext(plannerDb(), 'u1', { light: true })
  assert.ok(good.komende_dagen[1].agenda.some(x => x.includes('College A')))
  assert.equal(good.agenda_fout, undefined)
  const bad = await atlasMod.getContext(plannerDb({ calendar_events: true }), 'u1', { light: true })
  assert.match(bad.agenda_fout, /niet worden opgehaald/)
  assert.ok(bad.komende_dagen.every(d => d.agenda[0] === 'agenda niet opgehaald (onbekend)'))
})

test('Continuïteit: fiets, thuis, afwijzing en afscheid via de echte Atlas-code', async () => {
  const atlasMod = require('../netlify/functions/geld-mcp/atlas')
  const db = fakeDb()
  const call = (name, args) => atlasMod.callTool(db, 'u1', name, args)
  await call('set_situation', { situatie: 'op de fiets, geen scherm' })
  assert.match(await atlasMod.situationLine(db, 'u1'), /op de fiets, geen scherm/)
  await call('set_situation', { afgewezen: ['Focus school'] })
  assert.match(await atlasMod.situationLine(db, 'u1'), /fiets.*NIET opnieuw voorstellen: Focus school/)
  await call('set_situation', { situatie: 'thuis, scherm beschikbaar' })
  const home = await atlasMod.situationLine(db, 'u1')
  assert.doesNotMatch(home, /fiets/)
  assert.match(home, /thuis.*Focus school/)
  await call('remember', { text: 'Studeert het liefst in de ochtend', kind: 'fact', area: 'school' })
  await call('remember', { text: 'Studeert het liefst in de ochtend', kind: 'fact', area: 'school' })
  await call('end_session', { summary: 'Studieplan besproken. Volgende keer: toets inplannen.' })
  assert.equal(await atlasMod.situationLine(db, 'u1'), null)
  const next = await atlasMod.getContext(db, 'u1', { light: true })
  assert.equal(next.situatie, undefined)
  assert.deepEqual(next.onthouden.map(m => m.text), ['Studeert het liefst in de ochtend'])
  assert.match(next.vorig_gesprek.samenvatting, /toets inplannen/)
})

test('Dot zet een tijdelijke situatie niet in het blijvende geheugen', async () => {
  const calls = []
  const send = dotSession(async (name, args) => { calls.push(args.text); return { remembered: { text: args.text } } })
  for (const text of ['Zit nu op de fiets', 'Is vandaag moe', 'Onderweg naar huis']) assert.equal(output(await send('tools/call', 'remember', { text })).niet_onthouden, true)
  await send('tools/call', 'remember', { text: 'Studeert graag in de ochtend' })
  await send('tools/call', 'remember', { text: 'Na een avonddienst vaak moe', kind: 'pattern' })
  assert.deepEqual(calls, ['Studeert graag in de ochtend', 'Na een avonddienst vaak moe'])
})

test('Herhaling na een time-out boekt een shake of uitgave niet dubbel', async () => {
  const calls = []
  let fail = false
  const recent = memoryStore()
  const send = dotSession(async (name, args) => {
    calls.push(name)
    if (fail) throw new Error('Netwerkfout')
    return name === 'log_food' ? { logged: { id: 'f1', name: 'Shake', kcal: 400 } } : { added: { id: 'e1', amount: 12.5 } }
  }, { recent })
  const expense = { amount: 12.5, category: 'boodschappen', description: 'Jumbo' }
  assert.equal(output(await send('tools/call', 'add_expense', expense)).added.id, 'e1')
  const again = output(await send('tools/call', 'add_expense', { description: 'Jumbo', category: 'boodschappen', amount: 12.5 }))
  assert.equal(again.al_uitgevoerd, true)
  assert.equal(again.eerdere_uitkomst.added.id, 'e1')
  await send('tools/call', 'log_food', { template: 'Shake' })
  assert.equal(output(await send('tools/call', 'log_food', { template: 'Shake' })).al_uitgevoerd, true)
  // Een bewuste tweede shake met een onderscheid gaat wel door
  await send('tools/call', 'log_food', { template: 'Shake', time: '21:00' })
  assert.deepEqual(calls, ['add_expense', 'log_food', 'log_food'])
  // Een lopende boeking (nog bezig) geeft "onzeker" en wordt niet herhaald
  const busyKey = [...recent.map.keys()][0]
  recent.map.set(busyKey, { state: 'bezig', at: Date.now() })
  assert.equal(output(await send('tools/call', 'add_expense', expense)).onzeker, true)
  // Mislukt de boeking, dan geen succes en mag een nieuwe poging na controle wel
  fail = true
  const failed = await send('tools/call', 'add_expense', { ...expense, amount: 3 })
  assert.equal(failed.result.isError, true)
  assert.match(failed.result.content[0].text, /Netwerkfout.*niet zeker of er iets is opgeslagen.*meld geen succes/)
  fail = false
  assert.equal(output(await send('tools/call', 'add_expense', { ...expense, amount: 3 })).added.id, 'e1')
  // Zonder werkende opslag gaat de boeking gewoon door
  const broken = dotSession(async () => ({ added: { id: 'e2' } }), { recent: { get: async () => { throw new Error('x') }, set: async () => { throw new Error('x') }, delete: async () => {} } })
  assert.equal(output(await broken('tools/call', 'add_expense', expense)).added.id, 'e2')
})

test('Briefing één keer per beurt, opnieuw na een wijziging, en situatie bij elke uitkomst', async () => {
  let n = 0, situatie = null
  const send = dotSession(async name => name === 'get_context' ? { atlas: atlas.PERSONA, nu: { tijd: 'x' }, n: ++n } : { done: true },
    { dot: { plan: async () => ({}), situation: async () => situatie } })
  assert.equal(output(await send('tools/call', 'get_context')).n, 1)
  const twice = output(await send('tools/call', 'get_context'))
  assert.equal(twice.n, 1)
  assert.match(twice.herhaald, /al opgehaald/)
  await send('tools/call', 'complete_task', { id: 'x' })
  assert.equal(output(await send('tools/call', 'get_context')).n, 2)
  situatie = 'Situatie (geldt de rest van het gesprek): op de fiets'
  const after = output(await send('tools/call', 'get_today'))
  assert.match(after.situatie, /op de fiets/)
  assert.match(after.tijd_nu, /\d{2}:\d{2}/)
  // Een leesfout zegt eerlijk dat er niets is opgehaald
  const failing = dotSession(async () => { throw new Error('time-out') })
  assert.match((await failing('tools/call', 'get_today')).result.content[0].text, /time-out.*verzin geen tijden/)
})

test('Claude en Dot zien dezelfde fictieve dag in de briefing', async () => {
  const atlasMod = require('../netlify/functions/geld-mcp/atlas')
  const claude = await atlasMod.getContext(plannerDb(), 'u1', { light: true })
  const send = dotSession(async () => claude)
  const { atlas: dotPersona, ...dotFacts } = output(await send('tools/call', 'get_context'))
  const { atlas: claudePersona, ...claudeFacts } = claude
  assert.deepEqual(dotFacts, claudeFacts)
  assert.match(claudePersona, /zeg vóór een tool ALLEEN het woord "Oké\."/)
  assert.doesNotMatch(dotPersona, /Oké\./)
  assert.match(dotPersona, /concrete vraag beantwoord je meteen/)
  assert.match(dotPersona, /atlas_plan/)
})
