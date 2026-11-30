// Hypex Jarvis — spraak- en chat-assistent direct in Hypex Live (Ctrl + J).
// Gebruikt dezelfde GEMINI_API_KEY (Google AI Pro / Cloud credits) én hergebruikt rechtstreeks alle 52 echte
// tools + instructies uit ../geld-mcp/geld-mcp.js (agenda, taken, geld, bank, studie, notities, recap, hypex_show).
// Broadcast ook de live Jarvis-status + antwoord naar alle verbonden apparaten (bv. telefoon → pc-monitor).

const { createClient } = require('@supabase/supabase-js')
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

function toGeminiSchema(node, isRoot = false) {
  if (!node || typeof node !== 'object') return { type: 'STRING' }
  let rawType = node.type
  if (Array.isArray(rawType)) {
    rawType = rawType.includes('string') ? 'string' : rawType.includes('number') ? 'number' : rawType[0]
  }
  const type = TYPE_MAP[String(rawType || '').toLowerCase()] || (node.properties ? 'OBJECT' : node.items ? 'ARRAY' : 'STRING')
  const out = { type }
  if (node.description && !isRoot) out.description = shortDesc(node.description, 70)
  if (Array.isArray(node.enum) && node.enum.length) out.enum = node.enum.map(String)
  if (type === 'ARRAY') out.items = toGeminiSchema(node.items || { type: 'string' })
  if (type === 'OBJECT' && node.properties && typeof node.properties === 'object') {
    const props = {}
    for (const [k, v] of Object.entries(node.properties)) props[k] = toGeminiSchema(v)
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
    `- Als een spraakopname alleen stilte, ruis of een los klikje bevat zonder verstaanbare vraag of opdracht, roep dan geen tools aan en antwoord exact met [STILTE].`,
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

// ── Tekst → Jarvis-stem: eerst snelle Cloud Chirp 3 HD (~0,4s, MP3, 1M/mnd gratis), fallback Gemini TTS ──
let cachedTtsModel = null
let cloudTtsRetryAt = 0

async function synthesizeCloudTts(clean, voice = 'Charon') {
  const voiceName = /^nl-NL-/i.test(voice) ? voice : `nl-NL-Chirp3-HD-${voice || 'Charon'}`
  const url = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(KEY)}`
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      input: { text: clean },
      voice: { languageCode: 'nl-NL', name: voiceName },
      audioConfig: { audioEncoding: 'MP3', speakingRate: 1.05 },
    }),
    signal: AbortSignal.timeout(8000),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const err = new Error(data?.error?.message || `Cloud TTS fout (${r.status})`)
    err.status = r.status
    throw err
  }
  if (!data.audioContent) throw new Error('Geen audio van Cloud TTS')
  return {
    audioBase64: data.audioContent,
    mimeType: 'audio/mpeg',
    model: voiceName,
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, // 1M tekens/mnd gratis in Google Cloud TTS
  }
}

async function synthesizeTts(text, voice = 'Charon') {
  const clean = cleanSpeechText(text).slice(0, 600)
  if (!clean) return null

  // 1. Probeer eerst razendsnelle Cloud Chirp 3 HD TTS (~0,4s, MP3)
  let cloudErr = null
  if (Date.now() >= cloudTtsRetryAt) {
    try {
      return await synthesizeCloudTts(clean, voice)
    } catch (e) {
      cloudErr = `${e.status || 'err'}: ${String(e.message || '').slice(0, 60)}`
      if (e.status === 403 || e.status === 401) cloudTtsRetryAt = Date.now() + 60000
      console.warn('[jarvis] Cloud TTS overgeslagen, val terug op Gemini TTS:', e.status, e.message)
    }
  } else {
    cloudErr = '403 (cooldown)'
  }

  // 2. Fallback: Gemini Native TTS (WAV)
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
    cloudErr,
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
    userParts.push({
      text: (typeof body.text === 'string' && body.text.trim())
        ? body.text.trim()
        : 'Luister naar dit spraakbericht van Fachri en help hem als Jarvis. Als er niets verstaanbaars gezegd is, antwoord dan exact met [STILTE].',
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
    return { reply: '', silent: true, toolsUsed, model: modelId, tier, usage: { ...usage, costUsd: calcCost(usage, tier) } }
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

  let body
  try { body = JSON.parse(event.body || '{}') } catch { return resp(400, { error: 'ongeldige json' }) }

  try {
    if (body.mode === 'tts') return resp(200, await synthesizeTts(body.text, body.voice))
    return resp(200, await handleTurn(uid, body))
  } catch (e) {
    console.error('[jarvis]', e.status || 500, e.message)
    return resp(e.status && e.status >= 400 && e.status < 600 ? e.status : 500, { error: e.message || 'Jarvis-fout' })
  }
}

exports._internal = { toGeminiSchema, FUNCTION_DECLARATIONS, pcmToWav, cleanSpeechText }
