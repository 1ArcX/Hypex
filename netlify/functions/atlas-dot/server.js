const { createHash, randomBytes } = require('node:crypto')
const { connectLambda, getStore } = require('@netlify/blobs')
const { createClient } = require('@supabase/supabase-js')
const { rpc, scope, atlasApi } = require('./mcp')

const client = 'https://chatgpt.com/oauth/client.json'
const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
const resourcePath = '/mcp/atlas'
const metadataPath = '/.well-known/oauth-protected-resource' + resourcePath
const hash = value => createHash('sha256').update(value).digest('base64url')
const random = () => randomBytes(32).toString('base64url')
const ttl = 30 * 24 * 3600
function reply(statusCode, body, headers = {}) {
  return { statusCode, headers: { 'cache-control': 'no-store', 'content-type': 'application/json', ...headers },
    body: body == null ? '' : JSON.stringify(body) }
}

async function route(event, deps) {
  const { pathname, origin } = new URL(event.rawUrl)
  const resource = origin + resourcePath
  const headers = event.headers || {}
  const method = event.httpMethod
  const invalid = () => reply(400, { error: 'invalid_request' })
  if (method === 'GET' && pathname === metadataPath)
    return reply(200, { resource, authorization_servers: [origin], scopes_supported: [scope], bearer_methods_supported: ['header'] })
  if (method === 'GET' && pathname === '/.well-known/oauth-authorization-server')
    return reply(200, {
      issuer: origin, authorization_endpoint: origin + '/atlas/connect', token_endpoint: origin + '/atlas/oauth/token',
      response_types_supported: ['code'], grant_types_supported: ['authorization_code'], scopes_supported: [scope],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: true,
    })
  const challenge = 'Bearer resource_metadata="' + origin + metadataPath + '", scope="' + scope + '"'
  const unauthorized = () => reply(401, { error: 'unauthorized' }, { 'www-authenticate': challenge })
  const bearer = /^Bearer (.+)$/i.exec(headers.authorization || '')?.[1]
  const body = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body || ''
  // Grants issued to the limited day preview cannot authorize the full catalog.
  const key = hash(resource + '#' + scope)
  if (pathname === '/atlas/oauth/consent' && method === 'POST') {
    if (headers.origin !== origin || !bearer) return reply(403, { error: 'access_denied' })
    const uid = await deps.owner(bearer)
    if (!uid) return reply(403, { error: 'access_denied' })
    const p = new URLSearchParams(body)
    if (p.get('action') === 'revoke') {
      await deps.store().delete(key)
      return reply(200, { revoked: true })
    }
    if (p.get('client_id') !== client || p.get('redirect_uri') !== redirect || p.get('response_type') !== 'code' ||
        p.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(p.get('code_challenge') || '') ||
        !p.get('state') || (p.has('scope') && p.get('scope') !== scope) || (p.has('resource') && p.get('resource') !== resource))
      return invalid()
    const callback = new URL(redirect)
    callback.searchParams.set('iss', origin)
    callback.searchParams.set('state', p.get('state'))
    if (p.get('action') === 'approve') {
      // Only accept the pinned public ChatGPT client and its stable callback.
      const doc = await deps.clientMetadata()
      if (doc.client_id !== client || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.includes(redirect)) return invalid()
      const code = random()
      await deps.store().setJSON(key, { uid, code: hash(code), pkce: p.get('code_challenge'), expires: Date.now() + 120000 })
      callback.searchParams.set('code', code)
    } else if (p.get('action') === 'deny') callback.searchParams.set('error', 'access_denied')
    else return invalid()
    return reply(200, { url: callback.href })
  }
  if (pathname === '/atlas/oauth/token' && method === 'POST') {
    const p = new URLSearchParams(body)
    const verifier = p.get('code_verifier') || ''
    if (p.get('grant_type') !== 'authorization_code' || p.get('client_id') !== client || p.get('redirect_uri') !== redirect ||
        !/^[\w.~\-]{43,128}$/.test(verifier) || (p.has('resource') && p.get('resource') !== resource)) return invalid()
    const store = deps.store()
    const record = await store.getWithMetadata(key, { type: 'json' })
    const grant = record?.data
    const rejected = () => reply(400, { error: 'invalid_grant' })
    if (!record?.etag || !grant || grant.expires <= Date.now() || grant.code !== hash(p.get('code') || '') || grant.pkce !== hash(verifier)) return rejected()
    const token = random()
    // Atomic exchange. A grant is single-use, and reconnecting replaces the old token.
    const saved = await store.setJSON(key, { uid: grant.uid, token: hash(token), expires: Date.now() + ttl * 1000 }, { onlyIfMatch: record.etag })
    if (!saved.modified) return rejected()
    return reply(200, { access_token: token, token_type: 'Bearer', expires_in: ttl, scope })
  }
  if (pathname !== resourcePath) return reply(404)
  if (method !== 'POST') return reply(405, null, { allow: 'POST' })
  if (!bearer) return unauthorized()
  const store = deps.store()
  const record = await store.getWithMetadata(key, { type: 'json' })
  const grant = record?.data
  if (!record?.etag || !grant || grant.token !== hash(bearer) || grant.expires <= Date.now()) return unauthorized()
  // Lambda reads can be cached. Confirm the current version atomically before
  // each use so a stale read cannot restore a revoked or replaced grant.
  const current = await store.setJSON(key, grant, { onlyIfMatch: record.etag })
  if (!current.modified) return unauthorized()
  let msg
  try { msg = JSON.parse(body) } catch { return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) }
  const response = await rpc(msg, deps.api(grant.uid))
  return reply(response ? 200 : 202, response)
}

exports.route = route
exports.handler = async event => {
  let stage = 'request'
  try {
    const { origin } = new URL(event.rawUrl)
    const env = process.env
    // CLI drafts don't always expose DEPLOY_URL at function runtime.
    const draft = /^https:\/\/(?:[a-f0-9]{24}|atlas-dot)--hypexdash\.netlify\.app$/.test(origin)
    if (!origin.startsWith('https://') || (!draft && ![env.URL, env.DEPLOY_URL, env.DEPLOY_PRIME_URL].includes(origin)))
      return reply(404, { error: 'unknown_origin' })
    const db = () => createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })
    return await route(event, {
      store() {
        stage = 'context'
        if (event.blobs) connectLambda(event)
        stage = 'store'
        const store = getStore({ name: 'atlas-dot' })
        stage = 'storage'
        return store
      },
      async owner(jwt) {
        const { data: { user } } = await db().auth.getUser(jwt)
        const email = env.WIDGET_USER_EMAIL || 'zhafirfachri@gmail.com'
        return user?.email_confirmed_at && user.email.toLowerCase() === email.toLowerCase() ? user.id : null
      },
      async clientMetadata() {
        const response = await fetch(client, { redirect: 'error', signal: AbortSignal.timeout(6000) })
        if (!response.ok) throw new Error('Client unavailable')
        return response.json()
      },
      // Korte herinnering aan boekingen (10 min), zodat een herhaalde aanroep na een time-out niet dubbel boekt
      recent() {
        if (event.blobs) connectLambda(event)
        let store
        try { store = getStore({ name: 'atlas-dot-recent', consistency: 'strong' }) } catch { store = getStore({ name: 'atlas-dot-recent' }) }
        return { get: k => store.get(k, { type: 'json' }), set: (k, v) => store.setJSON(k, v), delete: k => store.delete(k) }
      },
      api(uid) {
        let recent = null
        try { recent = this.recent() } catch { /* zonder opslag werkt alles, alleen zonder herhalingscontrole */ }
        return atlasApi(uid, require('../geld-mcp/geld-mcp')._internal, { recent })
      },
    })
  } catch (e) {
    return reply(503, { error: 'temporarily_unavailable', stage, status: Number(e.statusCode) || undefined })
  }
}
