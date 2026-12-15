const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
process.env.SUPABASE_URL = 'https://test.example'
process.env.SUPABASE_SERVICE_KEY = 'test'
const { atlasApi, rpc } = require('../netlify/functions/atlas-dot/mcp')
const connector = require('../netlify/functions/geld-mcp/geld-mcp')._internal
const { route } = require('../netlify/functions/atlas-dot/server')
const atlas = require('../netlify/functions/geld-mcp/atlas')

function dotSession(callTool) {
  const api = atlasApi('fixture', { ...connector, userId: async () => 'fixture', callTool })
  return (method, name, args = {}) => rpc({ jsonrpc: '2.0', id: 1, method, params: { name, arguments: args } }, api)
}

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
    get_context: /elk gesprek.*get_context.*pauze.*nu.tijd.*signalen/,
    get_today: /Controleer.*vrij.*now.*find_free_time/,
    hypex_show: /één hypex_show.*ids van alle.*geen ontvangst/,
    find_free_time: /reistijd.*duration_minutes/,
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
      assert.equal(createHash('sha256').update(JSON.stringify(result[key])).digest('hex'), digest)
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
  const backend = { ...connector, userId: async () => 'owner', callTool: async (name, args) => {
    calls.push(name)
    return { ok: true, args }
  } }
  const api = atlasApi('owner', backend)
  const msg = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  const { result } = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, api)
  assert.equal(result.tools.length, connector.TOOLS.length + 2)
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
