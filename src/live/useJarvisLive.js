import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useLiveStore } from './liveStore'

// Echte Gemini Live API (BidiGenerateContentConstrained WebSocket) direct vanuit Hypex:
//  - Haalt een eenmalig ephemeral token + Hypex snapshot op via /.netlify/functions/jarvis (mode: 'live_session')
//  - Streamt microfoon-audio live als 16kHz Int16 PCM over WebSocket
//  - Speelt binnenkomende 24kHz Int16 PCM direct gapless af (geen losse TTS-wachttijd, <1s reactie!)
//  - Direct onderbreken (barge-in) zodra je door Jarvis heen praat
//  - Voert Hypex-tools + hypex_show uit via /.netlify/functions/jarvis (mode: 'tool') → pc-monitor springt live mee
//  - Live gesprekstimer + exacte realtime kostenmeter (met veilige stop bij $8,50/maand)

const SPEND_PREFIX = 'hypex_jarvis_spend_'
const MONTHLY_CAP_USD = 8.50
const IDLE_HANGUP_MS = 4 * 60 * 1000 // na 4 min zonder activiteit automatisch ophangen
// Taalhint voor de transcriptie (anders gokt Gemini de taal: "ga is naar taken" → "krasnotur'insk").
// Kent het model het veld niet, dan faalt de setup: dan één keer opnieuw zonder en dat onthouden.
const LANG_HINT_KEY = 'jarvis_lang_hints_off'
const langHintsOn = () => { try { return localStorage.getItem(LANG_HINT_KEY) !== '1' } catch { return true } }

const monthKey = () => SPEND_PREFIX + new Date().toISOString().slice(0, 7)
const readSpend = () => { try { return Number(localStorage.getItem(monthKey()) || 0) || 0 } catch { return 0 } }
const writeSpend = (usd) => {
  const clean = Math.round(Math.max(0, Number(usd) || 0) * 1e6) / 1e6
  try { localStorage.setItem(monthKey(), String(clean)) } catch {}
  return clean
}
const addSpend = (usd) => writeSpend(readSpend() + (Number(usd) || 0))

function downsampleToInt16(float32, inputRate, targetRate = 16000) {
  if (inputRate === targetRate) {
    const out = new Int16Array(float32.length)
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]))
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    return out
  }
  // Middelen over elk venster = simpel laagdoorlaatfilter, zodat hoge tonen niet als vervorming
  // terugvouwen (lineair interpoleren zonder filter maakte je stem slecht verstaanbaar voor Gemini)
  const ratio = inputRate / targetRate
  const len = Math.max(1, Math.floor(float32.length / ratio))
  const out = new Int16Array(len)
  for (let i = 0; i < len; i++) {
    const from = Math.floor(i * ratio)
    const to = Math.min(float32.length, Math.max(from + 1, Math.floor((i + 1) * ratio)))
    let acc = 0
    for (let j = from; j < to; j++) acc += float32[j]
    const s = Math.max(-1, Math.min(1, acc / (to - from)))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

function int16ToBase64(int16) {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength)
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

function base64ToInt16(b64) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Int16Array(bytes.buffer)
}

function cleanTranscript(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\((?:pause|silence|noise|inaudible|no speech)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Bereken kosten uit Gemini Live usageMetadata (audio vs tekst tokens)
function costFromLiveUsage(meta) {
  if (!meta) return 0
  let inAudio = 0, inText = 0, outAudio = 0, outText = 0
  const pDetails = meta.promptTokensDetails || []
  const rDetails = meta.responseTokensDetails || meta.candidatesTokensDetails || []
  if (pDetails.length) {
    for (const d of pDetails) {
      if (d.modality === 'AUDIO') inAudio += Number(d.tokenCount || 0)
      else inText += Number(d.tokenCount || 0)
    }
  } else {
    inAudio = Number(meta.promptTokenCount || 0)
  }
  if (rDetails.length) {
    for (const d of rDetails) {
      if (d.modality === 'AUDIO') outAudio += Number(d.tokenCount || 0)
      else outText += Number(d.tokenCount || 0)
    }
  } else {
    outAudio = Number(meta.responseTokenCount || meta.candidatesTokenCount || 0)
  }
  outText += Number(meta.thoughtsTokenCount || 0)
  return (inAudio / 1e6) * 3.0 + (inText / 1e6) * 0.5 + (outAudio / 1e6) * 12.0 + (outText / 1e6) * 3.0
}

export function useJarvisLive({ activePage } = {}) {
  const [phase, setPhase] = useState('idle') // idle | connecting | listening | thinking | speaking
  const [connected, setConnected] = useState(false)
  const [micMuted, setMicMuted] = useState(false)
  const [speakerMuted, setSpeakerMuted] = useState(false)
  const [level, setLevel] = useState(0)
  const [callSeconds, setCallSeconds] = useState(0)
  const [sessionSpend, setSessionSpend] = useState(0)
  const [monthSpend, setMonthSpend] = useState(readSpend)
  const [capBypassed, setCapBypassed] = useState(false)
  const [liveReply, setLiveReply] = useState('')
  const [heard, setHeard] = useState('') // wat Gemini van jouw spraak verstond (inputAudioTranscription)
  const [liveTools, setLiveTools] = useState([])
  const [modelName, setModelName] = useState('')
  const [error, setError] = useState('')

  const micMutedRef = useRef(micMuted); micMutedRef.current = micMuted
  const speakerMutedRef = useRef(speakerMuted); speakerMutedRef.current = speakerMuted
  const activePageRef = useRef(activePage); activePageRef.current = activePage
  const capBypassedRef = useRef(capBypassed); capBypassedRef.current = capBypassed

  const wsRef = useRef(null)
  const streamRef = useRef(null)
  const captureCtxRef = useRef(null)
  const processorRef = useRef(null)
  const playCtxRef = useRef(null)
  const nextPlayAtRef = useRef(0)
  const activeSourcesRef = useRef(new Set())
  const timerRef = useRef(null)
  const idleTimerRef = useRef(null)
  const turnTextRef = useRef('')
  const modelTurnRef = useRef(false) // Jarvis is aan het antwoorden (van eerste audio tot turnComplete)
  const lastModelAudioRef = useRef(0)
  const heardRef = useRef('')
  const heardFreshRef = useRef(true) // volgende inputTranscription begint een nieuwe zin
  const turnToolsRef = useRef([])
  const prevCostRef = useRef(0)
  const pendingSpendRef = useRef(0)
  const unmountedRef = useRef(false)
  const remoteSpend = useLiveStore(s => s.jarvis.monthSpend)

  // Live sync vanaf ander apparaat (via Supabase Realtime)
  useEffect(() => {
    if (typeof remoteSpend === 'number' && remoteSpend >= 0) {
      setMonthSpend(writeSpend(remoteSpend))
    }
  }, [remoteSpend])

  // Bij openen van de HUD het actuele centrale maandverbruik ophalen (Netlify Blobs)
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const token = data?.session?.access_token
        if (!token) return
        const r = await fetch('/.netlify/functions/jarvis', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ mode: 'spend' }),
        })
        const json = await r.json().catch(() => ({}))
        if (alive && r.ok && typeof json.usd === 'number') {
          setMonthSpend(writeSpend(json.usd))
          useLiveStore.getState().setJarvis({ monthSpend: json.usd })
        }
      } catch {}
    })()
    return () => { alive = false }
  }, [])

  const callBackend = async (payload) => {
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!token) throw new Error('Niet ingelogd')
    const r = await fetch('/.netlify/functions/jarvis', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    })
    const json = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(json.error || `Serverfout (${r.status})`)
    return json
  }

  const flushPlayback = useCallback(() => {
    for (const s of activeSourcesRef.current) {
      try { s.onended = null; s.stop(); s.disconnect() } catch {}
    }
    activeSourcesRef.current.clear()
    nextPlayAtRef.current = 0
  }, [])

  const flushSpendSync = useCallback(() => {
    const delta = pendingSpendRef.current
    if (!(delta > 0)) return
    pendingSpendRef.current = 0
    callBackend({ mode: 'spend', addUsd: delta })
      .then(res => { if (typeof res?.usd === 'number') setMonthSpend(writeSpend(res.usd)) })
      .catch(() => {})
  }, [])

  const hangUp = useCallback((silent = false) => {
    clearInterval(timerRef.current); timerRef.current = null
    clearTimeout(idleTimerRef.current); idleTimerRef.current = null
    flushSpendSync()
    if (processorRef.current) {
      try { processorRef.current.disconnect() } catch {}
      processorRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }
    if (captureCtxRef.current && captureCtxRef.current.state !== 'closed') {
      captureCtxRef.current.close().catch(() => {})
      captureCtxRef.current = null
    }
    flushPlayback()
    modelTurnRef.current = false
    if (wsRef.current) {
      try { wsRef.current.onclose = null; wsRef.current.onerror = null; wsRef.current.close() } catch {}
      wsRef.current = null
    }
    setConnected(false)
    setPhase('idle')
    setLevel(0)
    useLiveStore.getState().setJarvis({ phase: 'idle' })
    if (!silent) {
      callBackend({ mode: 'live_status', phase: 'idle' }).catch(() => {})
    }
  }, [flushPlayback, flushSpendSync])

  const resetIdleWatch = useCallback(() => {
    clearTimeout(idleTimerRef.current)
    idleTimerRef.current = setTimeout(() => {
      setError('Gesprek automatisch gepauzeerd na 4 min stilte (bespaart credits).')
      hangUp()
    }, IDLE_HANGUP_MS)
  }, [hangUp])

  // Speel een binnenkomend 24kHz Int16 PCM chunk direct gapless af
  const enqueuePcm24k = useCallback((b64) => {
    if (speakerMutedRef.current) return
    const ctx = playCtxRef.current
    if (!ctx || ctx.state === 'closed') return
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})

    const pcm = base64ToInt16(b64)
    if (!pcm.length) return
    const f32 = new Float32Array(pcm.length)
    let sum = 0
    for (let i = 0; i < pcm.length; i++) {
      const v = pcm[i] / 32768
      f32[i] = v
      sum += v * v
    }
    setLevel(Math.min(1, Math.sqrt(sum / pcm.length) * 4.5))

    const buf = ctx.createBuffer(1, f32.length, 24000)
    buf.getChannelData(0).set(f32)
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(ctx.destination)

    const now = ctx.currentTime
    const startAt = Math.max(now + 0.015, nextPlayAtRef.current)
    nextPlayAtRef.current = startAt + buf.duration
    activeSourcesRef.current.add(src)
    setPhase('speaking')

    src.onended = () => {
      activeSourcesRef.current.delete(src)
      if (activeSourcesRef.current.size === 0 && wsRef.current?.readyState === WebSocket.OPEN) {
        setLevel(0)
        setPhase(p => (p === 'speaking' ? 'listening' : p))
      }
    }
    src.start(startAt)
  }, [])

  // Start microfoon-streaming (16kHz Int16 PCM chunks elke ~100ms)
  const startMicStream = useCallback((stream) => {
    const Ctx = window.AudioContext || window.webkitAudioContext
    // Liefst direct op 16 kHz: dan resamplet de browser zelf met een goed filter.
    // Firefox weigert een mic-bron met een andere samplerate → terugval op de standaard.
    let ctx, source
    try {
      ctx = new Ctx({ sampleRate: 16000 })
      source = ctx.createMediaStreamSource(stream)
    } catch {
      try { ctx?.close() } catch {}
      ctx = new Ctx()
      source = ctx.createMediaStreamSource(stream)
    }
    captureCtxRef.current = ctx
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})

    const processor = ctx.createScriptProcessor(ctx.sampleRate <= 16000 ? 2048 : 4096, 1, 1)
    processorRef.current = processor

    // Demper op 0 zodat we onszelf niet terughoren via de speaker
    const zeroGain = ctx.createGain()
    zeroGain.gain.value = 0

    let pcmQueue = []
    let pcmSamples = 0
    const TARGET_CHUNK = 1600 // 100ms bij 16kHz
    const PRE_ROLL_CHUNKS = 2 // 200ms ringbuffer zodat de eerste lettergreep nooit wordt afgekapt
    const GATE_RMS = 0.013    // spraakdrempel voor de stilte-gate
    const HANG_MS = 2400      // 2,4s naloop na spreken zodat Gemini's VAD altijd strak triggert
    const preRoll = []
    let activeUntil = Date.now() + 3000 // eerste 3s na verbinden direct open
    let streamActive = true
    let echoBlockUntil = 0
    const ECHO_TAIL_MS = 700   // nagalm in de kamer + speaker-uitloop
    const POST_GATE_MS = 1200  // direct na Jarvis een strengere drempel tegen restecho
    const POST_GATE_RMS = 0.035

    // Tot wanneer (Date.now()) komt Jarvis echt nog uit de speaker? Ingeplande audio + output-latency
    // (Bluetooth/Windows-buffer loopt 100–300 ms achter op ctx.currentTime).
    const playbackEndsAt = () => {
      const pc = playCtxRef.current
      if (!pc || pc.state === 'closed') return 0
      const remain = Math.max(0, nextPlayAtRef.current - pc.currentTime)
      const lat = (pc.outputLatency || 0) + (pc.baseLatency || 0)
      return remain > 0 || activeSourcesRef.current.size > 0 ? Date.now() + (remain + lat) * 1000 : 0
    }

    const sendChunk = (ws, int16) => {
      try {
        ws.send(JSON.stringify({
          realtimeInput: {
            audio: { mimeType: 'audio/pcm;rate=16000', data: int16ToBase64(int16) },
          },
        }))
      } catch {}
    }

    processor.onaudioprocess = (ev) => {
      const ws = wsRef.current
      if (!ws || ws.readyState !== WebSocket.OPEN || micMutedRef.current) return

      const now = Date.now()
      // Blokkeer microfoon-upload zolang Jarvis praat: tijdens zijn hele beurt (ook in gaatjes tussen
      // binnenkomende audio), tot de speaker echt klaar is, plus nagalm. Anders hoort hij zichzelf.
      const playEnd = playbackEndsAt()
      const inTurn = modelTurnRef.current && now - lastModelAudioRef.current < 8000 // vangnet als turnComplete uitblijft
      if (inTurn || playEnd > now) {
        echoBlockUntil = Math.max(echoBlockUntil, Math.max(playEnd, now) + ECHO_TAIL_MS)
        activeUntil = 0
        pcmQueue = []
        pcmSamples = 0
        preRoll.length = 0
        if (streamActive) {
          streamActive = false
          try { ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })) } catch {}
        }
        return
      }
      if (now < echoBlockUntil) {
        pcmQueue = []
        pcmSamples = 0
        return
      }

      const input = ev.inputBuffer.getChannelData(0)

      let sum = 0
      for (let i = 0; i < input.length; i += 4) sum += input[i] * input[i]
      const rms = Math.sqrt(sum / (input.length / 4))

      setLevel(Math.min(1, rms * 6))
      if (rms > 0.022) resetIdleWatch()
      const gate = now < echoBlockUntil + POST_GATE_MS ? POST_GATE_RMS : GATE_RMS
      if (rms > gate) activeUntil = now + HANG_MS

      const down = downsampleToInt16(input, ctx.sampleRate, 16000)
      pcmQueue.push(down)
      pcmSamples += down.length

      if (pcmSamples >= TARGET_CHUNK) {
        const merged = new Int16Array(pcmSamples)
        let offset = 0
        for (const q of pcmQueue) { merged.set(q, offset); offset += q.length }
        pcmQueue = []
        pcmSamples = 0

        if (now <= activeUntil) {
          if (!streamActive) {
            // Net weer begonnen met praten: spoel 200ms pre-roll mee zodat niets wegvalt
            for (const pre of preRoll) sendChunk(ws, pre)
            preRoll.length = 0
            streamActive = true
          }
          sendChunk(ws, merged)
        } else {
          // Langere stilte: bespaar 25 audio-tokens/sec door lege kamerstilte niet te sturen
          if (streamActive) {
            streamActive = false
            try { ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })) } catch {}
          }
          preRoll.push(merged)
          if (preRoll.length > PRE_ROLL_CHUNKS) preRoll.shift()
        }
      }
    }

    source.connect(processor)
    processor.connect(zeroGain)
    zeroGain.connect(ctx.destination)
  }, [resetIdleWatch])

  const startCallRef = useRef(null)
  const startCall = useCallback(async () => {
    setError('')
    const spent = readSpend()
    if (spent >= MONTHLY_CAP_USD && !capBypassedRef.current) {
      setError(`Maandlimiet bereikt ($${spent.toFixed(2)} / $${MONTHLY_CAP_USD.toFixed(2)}) — zo blijf je binnen je gratis $10-credits.`)
      return
    }

    // 1. Ontgrendel speaker-AudioContext DIRECT synchroon binnen de gebruikers-tik (vereist op iOS Safari!)
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!playCtxRef.current || playCtxRef.current.state === 'closed') playCtxRef.current = new Ctx()
      if (playCtxRef.current.state === 'suspended') playCtxRef.current.resume().catch(() => {})
      const s = playCtxRef.current.createBufferSource()
      s.buffer = playCtxRef.current.createBuffer(1, 1, 24000)
      s.connect(playCtxRef.current.destination)
      s.start(0)
    } catch {}

    setPhase('connecting')
    setCallSeconds(0)
    setSessionSpend(0)
    prevCostRef.current = 0
    turnTextRef.current = ''
    turnToolsRef.current = []

    // 2. Microfoon + Live sessie (ephemeral token + Hypex snapshot) parallel ophalen
    let stream, session
    try {
      ;[stream, session] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        }),
        callBackend({ mode: 'live_session', activeTab: activePageRef.current }),
      ])
    } catch (e) {
      setError(e?.name === 'NotAllowedError' ? 'Geen microfoontoegang. Sta de microfoon toe in je browser.' : (e.message || 'Kon niet verbinden met Jarvis Live'))
      setPhase('idle')
      return
    }
    if (unmountedRef.current) { stream.getTracks().forEach(t => t.stop()); return }
    streamRef.current = stream
    setModelName(session.modelName || '')
    if (typeof session.monthSpend === 'number') setMonthSpend(writeSpend(session.monthSpend))

    // 3. Open directe WebSocket naar Gemini Live API (met tijdelijk ephemeral token)
    const ws = new WebSocket(session.wsUrl)
    wsRef.current = ws

    const useHints = langHintsOn()
    let setupDone = false
    ws.onopen = () => {
      ws.send(JSON.stringify({
        setup: {
          model: session.model,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: session.voice || 'Charon' },
              },
            },
          },
          contextWindowCompression: {
            triggerTokens: 12000,
            slidingWindow: { targetTokens: 5000 },
          },
          systemInstruction: { parts: [{ text: session.systemPrompt }] },
          tools: [{ functionDeclarations: session.tools }],
          outputAudioTranscription: useHints ? { languageCodes: ['nl-NL'] } : {},
          inputAudioTranscription: useHints ? { languageCodes: ['nl-NL'] } : {},
        },
      }))
    }

    ws.onmessage = async (event) => {
      let raw = event.data
      if (raw instanceof Blob) raw = await raw.text()
      let msg
      try { msg = JSON.parse(raw) } catch { return }

      if (msg.setupComplete) {
        setupDone = true
        setConnected(true)
        setPhase('listening')
        startMicStream(stream)
        resetIdleWatch()
        const startedAt = Date.now()
        timerRef.current = setInterval(() => setCallSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000)
        return
      }

      // Live kosten bijhouden: in Gemini Live wordt elke usageMetadata-beurt volledig gefactureerd
      if (msg.usageMetadata) {
        const delta = costFromLiveUsage(msg.usageMetadata)
        if (delta > 0) {
          pendingSpendRef.current += delta
          setSessionSpend(s => Math.round((s + delta) * 1e6) / 1e6)
          const nextMonth = addSpend(delta)
          setMonthSpend(nextMonth)
          if (nextMonth >= MONTHLY_CAP_USD && !capBypassedRef.current) {
            setError(`Maandlimiet bereikt ($${nextMonth.toFixed(2)} / $${MONTHLY_CAP_USD.toFixed(2)}).`)
            hangUp()
            return
          }
        }
      }

      // Tool-aanroepen uitvoeren via Netlify → Hypex MCP + Realtime broadcast naar pc-monitor
      if (msg.toolCall?.functionCalls?.length) {
        resetIdleWatch()
        setPhase('thinking')
        const calls = msg.toolCall.functionCalls
        turnToolsRef.current = [...new Set([...turnToolsRef.current, ...calls.map(c => c.name)])]
        setLiveTools(turnToolsRef.current)
        try {
          const res = await callBackend({ mode: 'tool', calls })
          if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              toolResponse: {
                functionResponses: (res.responses || []).map(r => ({
                  id: r.id,
                  name: r.name,
                  response: r.response,
                })),
              },
            }))
          }
        } catch (e) {
          if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              toolResponse: {
                functionResponses: calls.map(c => ({ id: c.id, name: c.name, response: { error: e.message || 'Tool-fout' } })),
              },
            }))
          }
        }
        return
      }

      const sc = msg.serverContent
      if (!sc) return

      // Direct stoppen met praten als jij door Jarvis heen praat!
      if (sc.interrupted) {
        modelTurnRef.current = false
        flushPlayback()
        turnTextRef.current = ''
        setPhase('listening')
        return
      }

      // Live transcriptie van wat Jarvis van jou verstond
      if (sc.inputTranscription?.text) {
        if (heardFreshRef.current) { heardRef.current = ''; heardFreshRef.current = false }
        heardRef.current += sc.inputTranscription.text
        const h = cleanTranscript(heardRef.current)
        if (h) setHeard(h)
      }

      // Live transcriptie van wat Jarvis zegt (strip interne tags zoals <no speech>(pause))
      if (sc.outputTranscription?.text) {
        turnTextRef.current += sc.outputTranscription.text
        const cleaned = cleanTranscript(turnTextRef.current)
        if (cleaned) setLiveReply(cleaned)
      }

      // Binnenkomende 24kHz PCM audio direct afspelen
      const parts = sc.modelTurn?.parts || []
      for (const p of parts) {
        if (p?.inlineData?.data && /audio\/pcm/i.test(p.inlineData.mimeType || 'audio/pcm')) {
          resetIdleWatch()
          modelTurnRef.current = true
          lastModelAudioRef.current = Date.now()
          enqueuePcm24k(p.inlineData.data)
        }
      }

      if (sc.turnComplete) {
        modelTurnRef.current = false
        const finalText = cleanTranscript(turnTextRef.current)
        const finalTools = [...turnToolsRef.current]
        const finalHeard = cleanTranscript(heardRef.current)
        heardFreshRef.current = true
        if (finalText) {
          useLiveStore.getState().bump()
          useLiveStore.getState().setJarvis({ phase: 'idle', reply: finalText, tools: finalTools, heard: finalHeard })
          callBackend({ mode: 'live_status', phase: 'idle', reply: finalText, tools: finalTools, heard: finalHeard }).catch(() => {})
        }
        flushSpendSync()
        turnTextRef.current = ''
        turnToolsRef.current = []
      }
    }

    ws.onerror = () => {
      if (!setupDone) return // onclose volgt en beslist (evt. opnieuw zonder taalhint)
      setError('WebSocket-verbinding met Gemini Live mislukt.')
      hangUp()
    }

    ws.onclose = (ev) => {
      if (wsRef.current !== ws) return
      // Setup geweigerd terwijl we de taalhint meestuurden → zonder hint opnieuw verbinden (eenmalig)
      if (!setupDone && useHints && (ev.code === 1007 || /language|unknown name|invalid/i.test(ev.reason || ''))) {
        try { localStorage.setItem(LANG_HINT_KEY, '1') } catch {}
        console.warn('[jarvis] setup zonder languageCodes opnieuw:', ev.code, ev.reason)
        hangUp(true)
        setTimeout(() => startCallRef.current?.(), 50)
        return
      }
      if (ev.code && ev.code !== 1000 && ev.code !== 1005) {
        setError(`Live-gesprek verbroken (${ev.code}${ev.reason ? `: ${ev.reason}` : ''})`)
      }
      hangUp(true)
    }
  }, [enqueuePcm24k, flushPlayback, flushSpendSync, hangUp, resetIdleWatch, startMicStream])
  startCallRef.current = startCall

  const toggleCall = useCallback(() => {
    if (connected || phase === 'connecting') hangUp()
    else startCall()
  }, [connected, hangUp, phase, startCall])

  // Stuur tekstbericht midden in een lopend Live-gesprek (of via snelle REST-beurt als gesprek uit staat)
  const sendText = useCallback(async (text) => {
    const clean = String(text || '').trim()
    if (!clean) return
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      resetIdleWatch()
      flushPlayback()
      turnTextRef.current = ''
      turnToolsRef.current = []
      heardRef.current = clean; heardFreshRef.current = false; setHeard(clean)
      setPhase('thinking')
      wsRef.current.send(JSON.stringify({
        clientContent: { turns: [{ role: 'user', parts: [{ text: clean }] }], turnComplete: true },
      }))
      return
    }
    // Niet aan het bellen → snelle enkele tekstbeurt zonder mic
    setError('')
    setHeard(clean)
    setPhase('thinking')
    try {
      const res = await callBackend({ mode: 'turn', text: clean, model: 'flash', activeTab: activePageRef.current, wantTts: false })
      if (typeof res?.monthSpend === 'number') setMonthSpend(writeSpend(res.monthSpend))
      else if (res?.usage?.costUsd) setMonthSpend(addSpend(res.usage.costUsd))
      if (res.reply) {
        setLiveReply(res.reply)
        setLiveTools(res.toolsUsed || [])
        useLiveStore.getState().bump()
        useLiveStore.getState().setJarvis({ phase: 'idle', reply: res.reply, tools: res.toolsUsed || [] })
      }
    } catch (e) {
      setError(e.message || 'Kon Jarvis niet bereiken')
    } finally {
      setPhase('idle')
    }
  }, [flushPlayback, resetIdleWatch])

  const resetChat = useCallback(() => {
    hangUp()
    setLiveReply('')
    setHeard('')
    setLiveTools([])
    setSessionSpend(0)
    setCallSeconds(0)
    setError('')
    useLiveStore.getState().setTopic({ clear: true })
  }, [hangUp])

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      hangUp(true)
      if (playCtxRef.current && playCtxRef.current.state !== 'closed') {
        playCtxRef.current.close().catch(() => {})
      }
    }
  }, [hangUp])

  return {
    phase, connected, micMuted, setMicMuted, speakerMuted, setSpeakerMuted,
    level, callSeconds, sessionSpend, monthSpend, monthlyCap: MONTHLY_CAP_USD, capBypassed, setCapBypassed,
    liveReply, heard, liveTools, modelName, error,
    toggleCall, hangUp, sendText, resetChat,
  }
}
