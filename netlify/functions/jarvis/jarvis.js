// Hypex Jarvis — spraak- en chat-assistent direct in Hypex Live (Ctrl + J).
// Gebruikt dezelfde GEMINI_API_KEY (Google AI Pro / Cloud credits) én hergebruikt rechtstreeks alle 52 echte
// tools + instructies uit ../geld-mcp/geld-mcp.js (agenda, taken, geld, bank, studie, notities, recap, hypex_show).
// Broadcast ook de live Jarvis-status + antwoord naar alle verbonden apparaten (bv. telefoon → pc-monitor).

const { createClient } = require('@supabase/supabase-js')
const { connectLambda, getStore } = require('@netlify/blobs')
const mcp = require('../geld-mcp/geld-mcp')._internal
const live = require('../geld-mcp/live')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)
const KEY = process.env.GEMINI_API_KEY
const ADMIN = (process.env.WIDGET_USER_EMAIL || 'zhafirfachri@gmail.com').toLowerCase()
const TZ = 'Europe/Amsterdam'

const MODELS = {
  fast: process.env.JARVIS_FAST_MODEL || 'gemini-2.5-flash',
  flash: process.env.JARVIS_FLASH_MODEL || 'gemini-3-flash-preview',
  pro: process.env.JARVIS_PRO_MODEL || 'gemini-3.1-pro-preview',
}
const TTS_MODELS = [
  process.env.JARVIS_TTS_MODEL,
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
  'gemini-2.5-flash-preview-tts',
].filter((v, i, a) => v && a.indexOf(v) === i)

// Geschatte prijzen per 1M tokens (USD) voor het verbruiksoverzicht in de HUD
const PRICES = {
  fast: { in: 0.30, out: 2.50 },
  flash: { in: 0.50, out: 3.00 },
  pro: { in: 2.00, out: 12.00 },
  tts: { in: 0.50, out: 6.00 },
}

const HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const resp = (code, body) => ({ statusCode: code, headers: HEADERS, body: JSON.stringify(body) })

// ── JSON Schema (MCP) → Gemini OpenAPI Schema ───────────────────────────────
const TYPE_MAP = { object: 'OBJECT', string: 'STRING', number: 'NUMBER', integer: 'INTEGER', boolean: 'BOOLEAN', array: 'ARRAY' }

function shortDesc(s, max = 95) {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

const OBVIOUS_PARAM = new Set(['id', 'date', 'from', 'to', 'title', 'name', 'start', 'end', 'time', 'amount', 'category', 'description', 'search', 'limit', 'done', 'clear'])

function toGeminiSchema(node, isRoot = false, maxDesc = 70, stripObvious = false, propName = '') {
  if (!node || typeof node !== 'object') return { type: 'STRING' }
  let rawType = node.type
  if (Array.isArray(rawType)) {
    rawType = rawType.includes('string') ? 'string' : rawType.includes('number') ? 'number' : rawType[0]
  }
  const type = TYPE_MAP[String(rawType || '').toLowerCase()] || (node.properties ? 'OBJECT' : node.items ? 'ARRAY' : 'STRING')
  const out = { type }
  if (node.description && !isRoot && !(stripObvious && OBVIOUS_PARAM.has(propName))) {
    out.description = shortDesc(node.description, maxDesc)
  }
  if (Array.isArray(node.enum) && node.enum.length) out.enum = node.enum.map(String)
  if (type === 'ARRAY') out.items = toGeminiSchema(node.items || { type: 'string' }, false, maxDesc, stripObvious)
  if (type === 'OBJECT' && node.properties && typeof node.properties === 'object') {
    const props = {}
    for (const [k, v] of Object.entries(node.properties)) props[k] = toGeminiSchema(v, false, maxDesc, stripObvious, k)
    if (Object.keys(props).length) {
      out.properties = props
      if (Array.isArray(node.required)) {
        const req = node.required.filter(k => k in props)
        if (req.length) out.required = req
      }
    }
  }
  return out
}

const FUNCTION_DECLARATIONS = mcp.TOOLS.map(t => {
  const decl = { name: t.name, description: shortDesc(t.description || t.name, t.name === 'hypex_show' ? 220 : 105) }
  const params = t.inputSchema ? toGeminiSchema(t.inputSchema, true) : null
  if (params && params.properties && Object.keys(params.properties).length) {
    // Snelheidstruc voor Jarvis: geef het gesproken antwoord direct mee in hypex_show.say (bespaart een hele extra Gemini-ronde!)
    if (t.name === 'hypex_show') {
      params.properties.say = { type: 'STRING', description: 'Kort Nederlands gesproken antwoord aan Fachri (1-2 zinnen, geen markdown). Vul in als je klaar bent!' }
    }
    decl.parameters = params
  }
  return decl
})

// ── System prompt voor Jarvis ───────────────────────────────────────────────
function nowNL() {
  const d = new Date()
  const date = d.toLocaleDateString('en-CA', { timeZone: TZ })
  const weekday = d.toLocaleDateString('nl-NL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const time = d.toLocaleTimeString('nl-NL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
  return { date, weekday, time }
}

function buildSystemPrompt(activeTab) {
  const { date, weekday, time } = nowNL()
  const tabLine = activeTab ? `Huidig open scherm in Hypex: ${activeTab}.` : ''
  return [
    `Je bent Jarvis, de persoonlijke spraakassistent van Fachri direct in zijn app Hypex.`,
    `Het is nu ${weekday} (${date}), ${time} (Europe/Amsterdam). ${tabLine}`,
    `Spraakregels:`,
    `- Antwoord altijd in natuurlijk, kort, scherp Nederlands — alsof je het hardop uitspreekt (liefst 1 tot 2 vlotte zinnen).`,
    `- Gebruik GEEN markdown (geen sterretjes, hashtags, opsommingstekens, backticks of emoji's): je tekst wordt direct voorgelezen.`,
    `- Snelheid is cruciaal: roep data-tools parallel aan, en zodra je de info hebt roep je hypex_show aan MET het veld "say" (jouw korte gesproken antwoord van 1-2 zinnen) zodat je in één keer klaar bent zonder extra ronde.`,
    `- Gebruik hypex_show actief om de juiste dag/week, taak, notitie, kaart, tab of een voorstel-tijdvak op het scherm te laten oplichten, en zet kernpunten in points zodat je gesproken antwoord lekker kort blijft.`,
    `- Bevestig snelle aanpassingen kort en zelfverzekerd. Vraag voor destructieve acties (verwijderen, budgetten wijzigen, banktransacties verwerken) eerst kort bevestiging.`,
    ``,
    mcp.INSTRUCTIONS,
  ].join('\n')
}

// ── Gemini REST call helper ─────────────────────────────────────────────────
async function callGemini(modelId, payload, timeoutMs = 20000) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(KEY)}`
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const err = new Error(data?.error?.message || `Gemini fout (${r.status})`)
    err.status = r.status
    throw err
  }
  return data
}

function addUsage(acc, meta) {
  if (!meta) return
  acc.inputTokens += Number(meta.promptTokenCount || 0)
  acc.outputTokens += Number(meta.candidatesTokenCount || 0) + Number(meta.thoughtsTokenCount || 0)
}

function calcCost(usage, tier) {
  const p = PRICES[tier] || PRICES.flash
  return Math.round(((usage.inputTokens / 1e6) * p.in + (usage.outputTokens / 1e6) * p.out) * 1e6) / 1e6
}

function cleanSpeechText(s) {
  return String(s || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*•#]+\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// ── PCM (24kHz 16-bit mono LE) → WAV (direct afspeelbaar in elke browser) ───
function pcmToWav(pcmBuf, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8)
  const blockAlign = channels * (bitsPerSample / 8)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcmBuf.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(byteRate, 28)
  header.writeUInt16LE(blockAlign, 32)
  header.writeUInt16LE(bitsPerSample, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcmBuf.length, 40)
  return Buffer.concat([header, pcmBuf])
}

// ── Tekst → Jarvis-stem: Gemini Native TTS (geen onnodige Cloud 401-poging meer) ──
let cachedTtsModel = null

async function synthesizeTts(text, voice = 'Charon') {
  const clean = cleanSpeechText(text).slice(0, 600)
  if (!clean) return null

  const payload = {
    contents: [{ parts: [{ text: clean }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: String(voice || 'Charon') },
        },
      },
    },
  }

  const order = cachedTtsModel ? [cachedTtsModel, ...TTS_MODELS.filter(m => m !== cachedTtsModel)] : TTS_MODELS
  let data = null, usedModel = null, lastErr = null
  for (const m of order) {
    try {
      data = await callGemini(m, payload, 12000)
      usedModel = m
      cachedTtsModel = m
      break
    } catch (e) {
      lastErr = e
      if (e.status !== 404 && e.status !== 400) break
    }
  }
  if (!data) throw lastErr || new Error('TTS niet beschikbaar')

  const parts = data?.candidates?.[0]?.content?.parts || []
  const audioPart = parts.find(p => p?.inlineData?.data)
  if (!audioPart) throw new Error('Geen audio ontvangen van Gemini TTS')

  const usage = { inputTokens: 0, outputTokens: 0 }
  addUsage(usage, data.usageMetadata)
  const rawMime = String(audioPart.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000')
  let outMime = rawMime
  let outBase64 = audioPart.inlineData.data

  if (/pcm|L16/i.test(rawMime)) {
    const rateMatch = rawMime.match(/rate=(\d+)/i)
    const rate = rateMatch ? Number(rateMatch[1]) : 24000
    const wav = pcmToWav(Buffer.from(outBase64, 'base64'), rate)
    outBase64 = wav.toString('base64')
    outMime = 'audio/wav'
  }

  return {
    audioBase64: outBase64,
    mimeType: outMime,
    model: usedModel,
    cloudErr: null,
    usage: { ...usage, costUsd: calcCost(usage, 'tts') },
  }
}

// ── Mode 1: Gespreksbeurt (audio of tekst + Hypex tool-loop + optionele TTS) ─
async function handleTurn(uid, body) {
  const t0 = Date.now()
  const tier = body.model === 'pro' ? 'pro' : body.model === 'flash' ? 'flash' : 'fast'
  const modelId = MODELS[tier]
  const wantTts = body.wantTts !== false
  const history = Array.isArray(body.history) ? body.history.slice(-8) : []

  // Laat verbonden apparaten (bv. pc-monitor) direct weten dat Jarvis nadenkt
  live.broadcast(uid, { kind: 'jarvis', phase: 'thinking' }).catch(() => {})

  const contents = []
  for (const m of history) {
    if (!m || (m.role !== 'user' && m.role !== 'model') || typeof m.text !== 'string' || !m.text.trim()) continue
    contents.push({ role: m.role, parts: [{ text: m.text.trim() }] })
  }
  while (contents.length && contents[0].role !== 'user') contents.shift()

  const userParts = []
  if (body.audio && typeof body.audio.data === 'string' && body.audio.data.length > 20) {
    const mimeType = String(body.audio.mimeType || 'audio/webm').split(';')[0]
    userParts.push({ inlineData: { mimeType, data: body.audio.data } })
    const defaultPrompt = body.fromHandsfree
      ? 'Luister naar dit spraakbericht van Fachri en help hem als Jarvis. Alleen als de hele opname uitsluitend stilte of achtergrondruis zonder enige spraak is, antwoord exact met [STILTE].'
      : 'Luister goed naar dit Nederlandse spraakbericht van Fachri en antwoord als Jarvis.'
    userParts.push({
      text: (typeof body.text === 'string' && body.text.trim()) ? body.text.trim() : defaultPrompt,
    })
  } else if (typeof body.text === 'string' && body.text.trim()) {
    userParts.push({ text: body.text.trim() })
  } else {
    live.broadcast(uid, { kind: 'jarvis', phase: 'idle' }).catch(() => {})
    throw Object.assign(new Error('Geen audio of tekst ontvangen'), { status: 400 })
  }
  contents.push({ role: 'user', parts: userParts })

  const systemInstruction = { parts: [{ text: buildSystemPrompt(body.activeTab) }] }
  const tools = [{ functionDeclarations: FUNCTION_DECLARATIONS }]
  const usage = { inputTokens: 0, outputTokens: 0 }
  const toolsUsed = []
  let useThinkingConfig = /^gemini-(2\.5|3)/i.test(modelId)
  const thinkingCfg = /^gemini-3/i.test(modelId)
    ? { thinkingLevel: tier === 'pro' ? 'low' : 'minimal' }
    : { thinkingBudget: 0 }

  let reply = ''
  let silent = true
  let rounds = 0

  for (let round = 0; round < 5; round++) {
    rounds = round + 1
    const generationConfig = { maxOutputTokens: 700 }
    if (useThinkingConfig) generationConfig.thinkingConfig = thinkingCfg

    let data
    try {
      data = await callGemini(modelId, { systemInstruction, contents, tools, generationConfig }, 16000)
    } catch (e) {
      if (useThinkingConfig && e.status === 400 && /thinking/i.test(e.message)) {
        useThinkingConfig = false
        data = await callGemini(modelId, { systemInstruction, contents, tools, generationConfig: { maxOutputTokens: 700 } }, 16000)
      } else {
        live.broadcast(uid, { kind: 'jarvis', phase: 'idle' }).catch(() => {})
        throw e
      }
    }
    addUsage(usage, data.usageMetadata)

    const cand = data?.candidates?.[0]
    const content = cand?.content
    const parts = Array.isArray(content?.parts) ? content.parts : []
    const calls = parts.filter(p => p && p.functionCall)

    if (!calls.length) {
      const rawText = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim()
      silent = rawText === '[STILTE]' || !rawText
      reply = silent ? '' : cleanSpeechText(rawText)
      break
    }

    // Bewaar exacte ruwe model-content (incl. thoughtSignature bij Gemini 3!)
    contents.push(content)

    let earlySay = ''
    const onlyLiveCalls = calls.every(p => p.functionCall.name === 'hypex_show' || p.functionCall.name === 'hypex_topic')
    const inlineText = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim()

    const responses = await Promise.all(calls.map(async (part) => {
      const { name, args } = part.functionCall
      const cleanArgs = { ...(args || {}) }
      if (name === 'hypex_show' && typeof cleanArgs.say === 'string' && cleanArgs.say.trim()) {
        earlySay = cleanArgs.say.trim()
        delete cleanArgs.say
      }
      toolsUsed.push(name)
      try {
        const res = await mcp.callTool(name, cleanArgs)
        const compact = mcp.compactOut(res, name) ?? { ok: true }
        const responseObj = (compact && typeof compact === 'object' && !Array.isArray(compact)) ? compact : { result: compact }
        return { functionResponse: { name, response: responseObj } }
      } catch (e) {
        return { functionResponse: { name, response: { error: e.message || 'Tool-fout' } } }
      }
    }))

    // Als deze ronde alleen hypex_show/hypex_topic deed én er is al een gesproken antwoord (say of tekst): direct klaar!
    const fastReply = earlySay || (onlyLiveCalls ? inlineText : '')
    if (onlyLiveCalls && fastReply) {
      silent = fastReply === '[STILTE]'
      reply = silent ? '' : cleanSpeechText(fastReply)
      break
    }

    contents.push({ role: 'user', parts: responses })
  }

  if (silent) {
    await live.broadcast(uid, { kind: 'jarvis', phase: 'idle' }).catch(() => {})
    return { reply: '', silent: true, toolsUsed, model: modelId, tier, rounds, usage: { ...usage, costUsd: calcCost(usage, tier) } }
  }

  const brainMs = Date.now() - t0
  // Broadcast antwoord + tools direct naar alle schermen (pc-monitor werkt meteen bij, nog vóór TTS klaar is!)
  const brainCost = calcCost(usage, tier)
  await live.broadcast(uid, { kind: 'jarvis', phase: wantTts ? 'speaking' : 'idle', reply, tools: toolsUsed }).catch(() => {})

  const tTts = Date.now()
  let audioBase64 = null, mimeType = null, ttsModel = null, ttsError = null, cloudErr = null, ttsCost = 0
  if (wantTts) {
    try {
      const tts = await synthesizeTts(reply, body.voice || 'Charon')
      if (tts) {
        audioBase64 = tts.audioBase64
        mimeType = tts.mimeType
        ttsModel = tts.model
        cloudErr = tts.cloudErr || null
        ttsCost = tts.usage?.costUsd || 0
      }
    } catch (e) {
      console.warn('[jarvis] TTS mislukt:', e.message)
      ttsError = e.message
    }
  }
  const ttsMs = wantTts ? Date.now() - tTts : 0

  const totalCost = Math.round((brainCost + ttsCost) * 1e6) / 1e6
  return {
    reply, silent: false, toolsUsed, model: modelId, tier,
    audioBase64, mimeType, ttsModel, ttsError,
    timing: { brainMs, ttsMs, rounds, ttsModel, cloudErr },
    usage: { ...usage, costUsd: totalCost },
  }
}

// 20 kern-tools voor spraak (hypex_topic zit al in hypex_show; scheelt ~1.400 tokens op élke beurt)
const LIVE_TOOL_NAMES = new Set([
  'hypex_show',
  'get_today', 'list_agenda', 'get_work_hours', 'find_free_time',
  'create_event', 'update_event',
  'list_tasks', 'create_task', 'update_task', 'complete_task', 'close_day',
  'list_notes', 'get_note', 'create_note', 'update_note',
  'get_overview', 'add_expense', 'get_bank_balances', 'get_recap', 'get_focus_overview',
])

// Ultracompacte tool-schema's voor Live (scheelt ~2.500 tokens op elke gespreksbeurt!)
const LIVE_FUNCTION_DECLARATIONS = mcp.TOOLS
  .filter(t => LIVE_TOOL_NAMES.has(t.name))
  .map(t => {
    const desc = t.name === 'hypex_show'
      ? 'Toon op het scherm (springt ook mee op pc). Geef bij agenda altijd date (YYYY-MM-DD, bv. maandag van gevraagde week) + optioneel type ("Werk","School","Sport"), scroll_to ("HH:MM", bv. "18:00" om naar beneden/avond te scrollen), ids, slot/proposal, section, tab, folder, title, points.'
      : shortDesc(t.description || t.name, 64)
    const decl = { name: t.name, description: desc }
    const params = t.inputSchema ? toGeminiSchema(t.inputSchema, true, t.name === 'hypex_show' ? 50 : 28, t.name !== 'hypex_show') : null
    if (params && params.properties && Object.keys(params.properties).length) decl.parameters = params
    return decl
  })

// ── Cross-device maandverbruik in Netlify Blobs (nul SQL-migraties nodig) ──
const SPEND_STORE = 'jarvis-spend'
const currentMonthKey = () => nowNL().date.slice(0, 7)

function spendKey(uid, month = currentMonthKey()) { return `${uid}:${month}` }

async function getSyncedSpend(uid) {
  const month = currentMonthKey()
  try {
    const store = getStore(SPEND_STORE)
    const val = await store.get(spendKey(uid, month), { type: 'json' })
    return { month, usd: Math.round((Number(val?.usd) || 0) * 1e6) / 1e6 }
  } catch {
    return { month, usd: 0 }
  }
}

async function addSyncedSpend(uid, deltaUsd) {
  const delta = Math.max(0, Number(deltaUsd) || 0)
  const cur = await getSyncedSpend(uid)
  if (!delta) return cur
  const next = Math.round((cur.usd + delta) * 1e6) / 1e6
  try {
    const store = getStore(SPEND_STORE)
    await store.setJSON(spendKey(uid, cur.month), { usd: next, updatedAt: Date.now() })
  } catch {}
  live.broadcast(uid, { kind: 'jarvis', monthSpend: next }).catch(() => {})
  return { month: cur.month, usd: next }
}

// ── Datum-ankers voor deze week & volgende week (zodat "volgende week" altijd klopt) ──
function shiftDate(iso, days) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
function weekAnchors(todayIso) {
  const d = new Date(todayIso + 'T12:00:00Z')
  const dow = (d.getUTCDay() + 6) % 7 // ma=0 .. zo=6
  const thisMon = shiftDate(todayIso, -dow)
  const thisSun = shiftDate(thisMon, 6)
  const nextMon = shiftDate(thisMon, 7)
  const nextSun = shiftDate(thisMon, 13)
  return { today: todayIso, tomorrow: shiftDate(todayIso, 1), thisMon, thisSun, nextMon, nextSun }
}

// ── Live API: model auto-detectie + ephemeral token + compacte Hypex snapshot ──
let cachedLiveModel = null
let cachedLiveModelAt = 0

async function resolveLiveModel() {
  if (process.env.JARVIS_LIVE_MODEL) return process.env.JARVIS_LIVE_MODEL.replace(/^models\//, '')
  if (cachedLiveModel && Date.now() - cachedLiveModelAt < 600000) return cachedLiveModel
  const preferred = [
    'gemini-3.8-live',
    'gemini-3.1-flash-live-preview',
    'gemini-2.5-flash-native-audio-preview-12-2025',
    'gemini-2.5-flash-native-audio-latest',
  ]
  for (const ver of ['v1beta', 'v1alpha']) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/${ver}/models?key=${encodeURIComponent(KEY)}&pageSize=100`, {
        signal: AbortSignal.timeout(5000),
      })
      if (!r.ok) continue
      const data = await r.json().catch(() => ({}))
      const liveModels = (data.models || [])
        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('bidiGenerateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
      if (!liveModels.length) continue
      const pick = preferred.find(p => liveModels.includes(p))
        || liveModels.find(n => /live|native-audio/i.test(n))
        || liveModels[0]
      cachedLiveModel = pick
      cachedLiveModelAt = Date.now()
      return pick
    } catch {}
  }
  return 'gemini-2.5-flash-native-audio-preview-12-2025'
}

async function createEphemeralToken() {
  const now = Date.now()
  const body = {
    uses: 1,
    expireTime: new Date(now + 20 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 2 * 60 * 1000).toISOString(),
  }
  let lastErr = null
  for (const ver of ['v1alpha', 'v1beta']) {
    const r = await fetch(`https://generativelanguage.googleapis.com/${ver}/auth_tokens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    })
    const data = await r.json().catch(() => ({}))
    if (r.ok && (data.name || data.token)) {
      const token = data.name || data.token
      return {
        token,
        wsUrl: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${ver}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
      }
    }
    lastErr = new Error(data?.error?.message || `Ephemeral token fout (${r.status})`)
    if (r.status !== 404) break
  }
  throw lastErr || new Error('Kon geen Live sessietoken aanmaken')
}

// ── Snapshot: per dag één tijdlijn met agenda (lessen/werk), taken én routines ──
// Eerder stond hier alleen de agenda (titels afgekapt op 28 tekens) en geen taken/routines,
// waardoor Jarvis bij "wat heb ik daarna?" ging verzinnen.
const WD = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za']
const PART_AT = { ochtend: '08:00', middag: '12:00', avond: '17:00' }
const hmOf = (stamp) => (typeof stamp === 'string' && stamp.length >= 16 ? stamp.slice(11, 16) : '')

function dayLabel(iso, anchors) {
  const d = new Date(iso + 'T12:00:00Z')
  const base = `${WD[d.getUTCDay()]} ${d.getUTCDate()}-${d.getUTCMonth() + 1}`
  if (iso === anchors.today) return `VANDAAG (${base})`
  if (iso === anchors.tomorrow) return `MORGEN (${base})`
  return base
}

// MyX-lessen heten "EMBSYP04-CO-TUT"; de beschrijving bevat de vaknaam ("… ESE S1b Embedded Systems Project").
// Zelfde regel als src/utils/eventTitle.js. Code blijft erachter staan, Jarvis mag hem niet "vertalen".
function readableTitle(e) {
  const title = String(e.title || '').trim()
  const desc = String(e.description || '').trim()
  if (!title || !desc.startsWith(title)) return title
  const name = desc.slice(title.length).trim().replace(/^[A-Z]{2,6}\s+S\d+[a-z]?\s+/, '').trim()
  return name && name !== title ? `${name} [${title}]` : title
}

// Eén dag uit get_today → regels in tijdvolgorde
function dayTimeline(day) {
  const rows = []
  for (const e of day.agenda || []) {
    if (e.hidden) continue
    const when = e.all_day ? 'hele dag' : `${hmOf(e.start)}-${hmOf(e.end)}`
    const extra = [e.type, e.location ? `@ ${shortDesc(e.location, 30)}` : '', e.leave_at ? `vertrek ${e.leave_at}` : ''].filter(Boolean).join(', ')
    rows.push({ at: e.all_day ? '00:00' : hmOf(e.start), text: `${when} ${shortDesc(readableTitle(e), 70)} (afspraak${extra ? ', ' + extra : ''})` })
  }
  const tasks = Object.values(day.tasks?.by_daypart || {}).flat()
  for (const t of tasks) {
    const when = t.time ? `${t.time}-${t.end_time}` : (t.daypart || 'geen tijd')
    rows.push({ at: t.time || PART_AT[t.daypart] || '23:00', text: `${when} ${shortDesc(t.title, 60)} (taak${t.priority === 'urgent' ? ', urgent' : ''})` })
  }
  for (const r of day.tasks?.routines || []) {
    const when = r.time ? `${r.time}-${r.end_time}` : (r.daypart || 'geen tijd')
    rows.push({ at: r.time || PART_AT[r.daypart] || '23:00', text: `${when} ${shortDesc(r.title, 60)} (routine${r.done ? ', al gedaan' : ''})` })
  }
  rows.sort((a, b) => a.at.localeCompare(b.at))
  return rows.map(r => `  - ${r.text}`)
}

async function fetchLiveSnapshotText(anchors) {
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => shiftDate(anchors.today, i))
  const [dayData, workNext, money] = await Promise.all([
    Promise.all(days.map(d => mcp.callTool('get_today', { date: d }).catch(() => null))),
    mcp.callTool('get_work_hours', { period: 'week', date: anchors.nextMon }).catch(() => null),
    mcp.callTool('get_overview', {}).catch(() => null),
  ])

  const lines = []
  const today = dayData[0]
  if (today) {
    const lateN = today.tasks?.overdue?.length || 0
    const n = today.next
    const startHM = n && Number.isFinite(n.starts_in_min)
      ? new Date(Date.now() + n.starts_in_min * 60000).toLocaleTimeString('nl-NL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
      : ''
    const nextIt = n ? `${n.title || ''}${startHM ? ` om ${startHM}` : ''}${n.leave_at ? `, vertrek ${n.leave_at}` : ''}` : 'geen'
    lines.push(`Nu ${today.now || ''}. Volgende afspraak: ${nextIt}. Te laat: ${lateN ? today.tasks.overdue.map(t => shortDesc(t.title, 40)).join(', ') : 'niets'}. Zonder datum: ${today.tasks?.unplanned_count || 0} taken.`)
  }
  lines.push('PLANNING PER DAG (afspraken, taken en routines in tijdvolgorde):')
  dayData.forEach((d, i) => {
    if (!d) { lines.push(`${dayLabel(days[i], anchors)}: (kon niet laden, gebruik get_today)`); return }
    const tl = dayTimeline(d)
    lines.push(`${dayLabel(days[i], anchors)}:${tl.length ? '\n' + tl.join('\n') : ' niets gepland'}`)
  })
  if (workNext) {
    const prevH = workNext.previous?.total_hours ?? 0
    lines.push(`Werkuren: deze week ${prevH}u; volgende week (${anchors.nextMon} t/m ${anchors.nextSun}) ${workNext.total_hours ?? 0}u in ${workNext.shifts || 0} diensten.`)
  }
  if (money) {
    const rem = money.remaining ?? money.left ?? money.budget_remaining
    const spent = money.spent ?? money.total_spent
    const bud = money.effective_budget ?? money.monthly_budget
    const parts = []
    if (rem !== undefined) parts.push(`nog over €${rem}`)
    if (spent !== undefined && bud !== undefined) parts.push(`uitgegeven €${spent}/€${bud}`)
    if (parts.length) lines.push(`Geld deze maand: ${parts.join(', ')}.`)
  }
  return lines.join('\n').slice(0, 6000)
}

async function handleLiveSession(uid, body) {
  const { date, weekday, time } = nowNL()
  const anchors = weekAnchors(date)
  const [model, auth, snapText, spend] = await Promise.all([
    resolveLiveModel(),
    createEphemeralToken(),
    fetchLiveSnapshotText(anchors),
    getSyncedSpend(uid),
  ])
  const tabLine = body.activeTab ? `Open scherm: ${body.activeTab}.` : ''

  // Native-audio modellen kiezen zelf een taal op basis van de audio (bv. Spaans bij korte/ruisige fragmenten).
  // Google raadt deze vaste Engelse zin aan om de taal vast te zetten; staat bovenaan én onderaan.
  const LANG_LOCK = 'RESPOND IN DUTCH. YOU MUST RESPOND UNMISTAKABLY IN DUTCH (nl-NL), even if the audio is short, unclear or sounds like another language.'
  const systemPrompt = [
    LANG_LOCK,
    `Je bent Jarvis, Fachri's snelle spraakassistent in Hypex. Spreek altijd natuurlijk, kort en scherp Nederlands (1-2 zinnen, geen opsommingen). Fachri spreekt Nederlands; versta je hem niet goed, vraag het dan kort in het Nederlands.`,
    `Nu: ${weekday} (${date}), ${time}. ${tabLine}`,
    `Kalender-ankers: vandaag=${anchors.today}, morgen=${anchors.tomorrow}, deze week=${anchors.thisMon} t/m ${anchors.thisSun}, volgende week=${anchors.nextMon} t/m ${anchors.nextSun}.`,
    `Regels:`,
    `- De snapshot hieronder bevat per dag (vandaag t/m 6 dagen verder) ALLE afspraken, taken en routines in tijdvolgorde. Beantwoord vragen als "wat heb ik morgen" of "wat heb ik daarna" daaruit: noem alles van die dag, niet alleen de lessen, en bij "daarna" wat ná het laatst genoemde item komt.`,
    `- Noem titels zoals ze in de snapshot of in een tool-resultaat staan. Verzin NOOIT items, tijden of omschrijvingen. Staat iets er niet in, of gaat het over een dag verder weg, roep dan get_today met date aan.`,
    `- Lessen staan als "Vaknaam [CODE]". Noem de vaknaam; leg codes als TUT/LTC/PRJ/WC nooit uit en vertaal ze niet.`,
    `- Na een wijziging (taak aangemaakt/verplaatst) is de snapshot verouderd: gebruik dan get_today voor die dag.`,
    `- Roep altijd hypex_show aan zodat het scherm (ook de pc-monitor) live meespringt!`,
    `- BELANGRIJK bij agenda/volgende week: geef ALTIJD date mee in hypex_show (bv. voor volgende week date="${anchors.nextMon}") zodat de agenda echt naar die week springt! Voor werkdagen/werkuren geef je ook type="Werk" mee.`,
    `- Uitspraak: Fachri = "FAG-ri" (de ch als de g in "lachen", niet als k of sj).`,
    `- Vraag bij verwijderen of budgetwijzigingen eerst kort bevestiging.`,
    `- Volgorde: eerst je tools (ook hypex_show), daarna EENMAAL je antwoord. Herhaal jezelf nooit, ook niet na een tool-resultaat.`,
    `- Reageer alleen op wat Fachri echt zegt. Hoor je alleen ruis, een half woord of je eigen stem terug, zeg dan niets. Is zijn vraag onduidelijk, vraag dan kort wat hij bedoelt in plaats van te gokken.`,
    ``,
    `SNAPSHOT:`,
    snapText,
    ``,
    LANG_LOCK,
  ].join('\n')

  live.broadcast(uid, { kind: 'jarvis', phase: 'listening', monthSpend: spend.usd }).catch(() => {})

  return {
    token: auth.token,
    wsUrl: auth.wsUrl,
    model: `models/${model}`,
    modelName: model,
    voice: 'Charon',
    monthSpend: spend.usd,
    systemPrompt,
    tools: LIVE_FUNCTION_DECLARATIONS,
  }
}

async function handleToolCalls(uid, body) {
  const calls = Array.isArray(body.calls) ? body.calls : []
  if (!calls.length) return { responses: [] }
  live.broadcast(uid, { kind: 'jarvis', phase: 'thinking' }).catch(() => {})
  const responses = await Promise.all(calls.map(async (c) => {
    const name = String(c.name || '')
    // Alleen de tools die het Live-model te zien krijgt mogen uitgevoerd worden
    if (!LIVE_TOOL_NAMES.has(name)) return { id: c.id, name, response: { error: `Tool ${name} is niet beschikbaar in Jarvis Live` } }
    try {
      const res = await mcp.callTool(name, c.args || {})
      // Na hypex_show begon het model zijn antwoord vaak opnieuw uit te spreken → expliciet zeggen dat dat niet hoeft
      if (name === 'hypex_show' || name === 'hypex_topic') {
        return { id: c.id, name, response: { ok: true, note: 'Staat op het scherm. Herhaal niets wat je al hebt gezegd.' } }
      }
      const compact = mcp.compactOut(res, name) ?? { ok: true }
      const response = (compact && typeof compact === 'object' && !Array.isArray(compact)) ? compact : { result: compact }
      return { id: c.id, name, response }
    } catch (e) {
      return { id: c.id, name, response: { error: e.message || 'Tool-fout' } }
    }
  }))
  return { responses }
}

// ── HTTP Handler ────────────────────────────────────────────────────────────
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: HEADERS, body: '' }
  if (event.httpMethod !== 'POST') return resp(405, { error: 'method not allowed' })
  if (!KEY) return resp(500, { error: 'GEMINI_API_KEY ontbreekt in Netlify' })

  const auth = event.headers.authorization || event.headers.Authorization || ''
  const token = auth.replace(/^Bearer\s+/i, '').trim()
  if (!token) return resp(401, { error: 'unauthorized' })
  let uid = null
  try {
    const { data, error } = await supabase.auth.getUser(token)
    if (error || !data?.user || (data.user.email || '').toLowerCase() !== ADMIN) return resp(403, { error: 'forbidden' })
    uid = data.user.id
  } catch {
    return resp(401, { error: 'unauthorized' })
  }

  try { connectLambda(event) } catch {}

  let body
  try { body = JSON.parse(event.body || '{}') } catch { return resp(400, { error: 'ongeldige json' }) }

  try {
    if (body.mode === 'spend') {
      const res = body.addUsd > 0 ? await addSyncedSpend(uid, body.addUsd) : await getSyncedSpend(uid)
      return resp(200, res)
    }
    if (body.mode === 'live_session') return resp(200, await handleLiveSession(uid, body))
    if (body.mode === 'tool') return resp(200, await handleToolCalls(uid, body))
    if (body.mode === 'live_status') {
      await live.broadcast(uid, {
        kind: 'jarvis',
        phase: body.phase || 'idle',
        ...(body.reply !== undefined ? { reply: body.reply } : {}),
        ...(typeof body.heard === 'string' ? { heard: body.heard.slice(0, 500) } : {}),
        ...(Array.isArray(body.tools) ? { tools: body.tools } : {}),
      }).catch(() => {})
      return resp(200, { ok: true })
    }
    if (body.mode === 'tts') return resp(200, await synthesizeTts(body.text, body.voice))
    const out = await handleTurn(uid, body)
    if (out?.usage?.costUsd > 0) {
      const s = await addSyncedSpend(uid, out.usage.costUsd)
      out.monthSpend = s.usd
    }
    return resp(200, out)
  } catch (e) {
    console.error('[jarvis]', e.status || 500, e.message)
    return resp(e.status && e.status >= 400 && e.status < 600 ? e.status : 500, { error: e.message || 'Jarvis-fout' })
  }
}

exports._internal = { dayTimeline, dayLabel, toGeminiSchema, FUNCTION_DECLARATIONS, LIVE_FUNCTION_DECLARATIONS, pcmToWav, cleanSpeechText, weekAnchors }
