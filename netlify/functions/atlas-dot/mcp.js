const guidance = require('./guidance')
const scope = 'atlas.full'
const securitySchemes = [{ type: 'oauth2', scopes: [scope] }]
const views = ['agenda', 'taken']
const tools = [
  {
    name: 'atlas_today', description: 'Alleen een compacte daglijst zonder ids. Begin met get_context. Gebruik get_today voor planning met ids en find_free_time voor vrije tijd.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }, securitySchemes,
  },
  {
    name: 'atlas_show', description: 'Snelkoppeling voor alleen agenda of taken van vandaag. Gebruik bij voorkeur hypex_show met ids. Combineer beide nooit. Ontvangst is niet bevestigd.',
    inputSchema: { type: 'object', properties: { view: { type: 'string', enum: views } }, required: ['view'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }, securitySchemes,
  },
]

function summary({ date, weekday, now, agenda, tasks }) {
  const task = ({ title, time, priority, done }) => ({ title, time, priority, done })
  return {
    date, weekday, now, timezone: 'Europe/Amsterdam',
    agenda: agenda.map(({ title, start, end, all_day, leave_at }) => ({ title, start, end, all_day, leave_at })),
    tasks: Object.fromEntries(Object.entries(tasks.by_daypart).map(([part, items]) => [part, items.map(task)])),
    routines: tasks.routines.map(task), overdue_count: tasks.overdue.length,
  }
}

function atlasApi(uid, backend) {
  const catalog = backend.TOOLS.map(tool => {
    const { name } = tool
    const readOnlyHint = !!tool.annotations?.readOnlyHint && !['get_context', 'get_bank_balances', 'list_bank_transactions'].includes(name)
    const destructiveHint = !readOnlyHint && !/^(hypex_|create_|add_|remember$|set_reminder$|log_food$|log_life$)/.test(name)
    return { name, description: guidance.describe(tool), inputSchema: guidance.schema(tool), securitySchemes,
      annotations: { readOnlyHint, destructiveHint, openWorldHint: /bank|news|chart|reminder|rhythm|context/.test(name) } }
  })
  async function invoke(name, args) {
    if (!uid || await backend.userId() !== uid) throw new Error('Andere gebruiker')
    return backend.callTool(name, args)
  }
  return {
    instructions: guidance.instructions(backend.INSTRUCTIONS),
    catalog, today: () => invoke('get_today', {}),
    show: async view => (await invoke('hypex_show', { view, date: require('../geld-mcp/planner').helpers.todayLocal() })).ok,
    async run(name, args) {
      const data = await invoke(name, args)
      if (name === 'get_context') return { ...data, atlas: guidance.persona(data.atlas) }
      if (name === 'hypex_show' || name === 'hypex_topic') {
        const { nu, ...result } = data
        if (result.let_op) result.let_op = result.let_op.replace(' geopend.', ' aangevraagd.')
        return { ...result, ontvangst: 'Niet bevestigd. Meld alleen of het signaal is verzonden.' }
      }
      return backend.compactOut(data, name) ?? {}
    },
  }
}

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
    serverInfo: { name: 'hypex-atlas', version: '1.1.0' },
    instructions: api.instructions,
  })
  if (method === 'ping') return ok({})
  if (method === 'tools/list') return ok({ tools: [...tools, ...(api.catalog || [])] })
  if (method !== 'tools/call') return error(-32601, 'Method not found')
  const args = params?.arguments ?? {}
  if (typeof args !== 'object' || Array.isArray(args)) return error(-32602, 'Invalid arguments')
  const result = (text, isError = false) => ok({ content: [{ type: 'text', text }], isError })
  try {
    const tool = api.catalog?.find(t => t.name === params?.name)
    if (tool) {
      const schema = tool.inputSchema
      if (Object.keys(args).some(k => !Object.hasOwn(schema.properties || {}, k)) ||
          schema.required?.some(k => !Object.hasOwn(args, k) || args[k] == null))
        return error(-32602, 'Controleer de verplichte velden en de namen van de argumenten.')
      const data = await api.run(tool.name, args)
      if (data?.ok === false) return result('De opdracht is niet bevestigd door Hypex.', true)
      return result(JSON.stringify(data))
    }
    if (params?.name === 'atlas_today' && !Object.keys(args).length)
      return result(JSON.stringify(summary(await api.today())))
    if (params?.name === 'atlas_show' && Object.keys(args).length === 1 && views.includes(args.view)) {
      const sent = await api.show(args.view)
      return sent ? result('Signaal verzonden. Ontvangst in Hypex is niet bevestigd.') : result('Verzenden mislukt.', true)
    }
    return error(-32602, 'Onbekende tool of ongeldige invoer')
  } catch {
    return result('Hypex kon de opdracht niet uitvoeren. Probeer het later opnieuw.', true)
  }
}
module.exports = { rpc, scope, atlasApi }
