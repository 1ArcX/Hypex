import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useLiveStore } from './liveStore'

// Hypex Jarvis spraakmotor:
//  - Ontgrendelt AudioContext direct bij je klik/tik (zodat iOS Safari / PWA altijd geluid afspeelt!)
//  - Microfoonopname (MediaRecorder) + vlotte Web Audio RMS stiltedetectie (0,85 s) voor handsfree doorpraten
//  - Stuurt audio (of tekst) + wantTts in één aanroep naar /.netlify/functions/jarvis
//  - Speelt Gemini Native TTS (WAV) af via AudioContext.decodeAudioData + AnalyserNode (pulserende orb)
//  - Houdt geschat maandverbruik bij in localStorage met een harde stop bij $8,50

const MODEL_KEY = 'hypex_jarvis_model'
const HF_KEY = 'hypex_jarvis_handsfree'
const MUTE_KEY = 'hypex_jarvis_muted'
const SPEND_PREFIX = 'hypex_jarvis_spend_'
const MONTHLY_CAP_USD = 8.50

const SPEECH_THRESHOLD = 0.022   // RMS waarboven we spraak herkennen
const SILENCE_THRESHOLD = 0.014  // RMS waaronder we stilte tellen
const TAP_IGNORE_MS = 380        // negeer vinger-tik op het scherm bij het starten
const SPEECH_MIN_MS = 220        // minimale spraakduur voordat stilte mag stoppen
const SILENCE_STOP_MS = 1150     // natuurlijke pauzeruimte → daarna automatisch versturen
const IDLE_TIMEOUT_MS = 16000    // in handsfree: na 16 s stilte microfoon netjes uit
const MAX_RECORD_MS = 45000      // maximale opnamelengte per beurt

const monthKey = () => SPEND_PREFIX + new Date().toISOString().slice(0, 7)
const readSpend = () => { try { return Number(localStorage.getItem(monthKey()) || 0) || 0 } catch { return 0 } }
const addSpend = (usd) => {
  const next = Math.round((readSpend() + (Number(usd) || 0)) * 1e6) / 1e6
  try { localStorage.setItem(monthKey(), String(next)) } catch {}
  return next
}

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported(m)) return m
  }
  return ''
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onloadend = () => {
      const s = String(r.result || '')
      resolve(s.includes(',') ? s.split(',')[1] : s)
    }
    r.onerror = reject
    r.readAsDataURL(blob)
  })
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

export function useJarvisVoice({ activePage } = {}) {
  const [phase, setPhase] = useState('idle') // idle | listening | thinking | speaking
  const [heardVoice, setHeardVoice] = useState(false) // true zodra stem echt is opgepikt tijdens luisteren
  const [level, setLevel] = useState(0)      // 0..1 voor de pulserende orb
  const [model, setModelState] = useState(() => {
    try { const v = localStorage.getItem(MODEL_KEY); return v === 'pro' || v === 'flash' ? v : 'fast' } catch { return 'fast' }
  })
  const [handsfree, setHandsfreeState] = useState(() => { try { const v = localStorage.getItem(HF_KEY); return v == null ? true : v === '1' } catch { return true } })
  const [muted, setMutedState] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })
  const [messages, setMessages] = useState([]) // [{ role: 'user'|'model', text, tools?, at }]
  const [error, setError] = useState('')
  const [lastTiming, setLastTiming] = useState(null)
  const [monthSpend, setMonthSpend] = useState(readSpend)
  const [capBypassed, setCapBypassed] = useState(false)

  const phaseRef = useRef(phase); phaseRef.current = phase
  const modelRef = useRef(model); modelRef.current = model
  const handsfreeRef = useRef(handsfree); handsfreeRef.current = handsfree
  const mutedRef = useRef(muted); mutedRef.current = muted
  const messagesRef = useRef(messages); messagesRef.current = messages
  const activePageRef = useRef(activePage); activePageRef.current = activePage
  const capBypassedRef = useRef(capBypassed); capBypassedRef.current = capBypassed

  const streamRef = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const audioCtxRef = useRef(null)
  const srcNodeRef = useRef(null)
  const rafRef = useRef(0)
  const abortRef = useRef(null)
  const silentStreakRef = useRef(0)
  const unmountedRef = useRef(false)
  const wantCancelRef = useRef(false)

  const setModel = (m) => { const v = m === 'pro' || m === 'flash' ? m : 'fast'; setModelState(v); try { localStorage.setItem(MODEL_KEY, v) } catch {} }
  const setHandsfree = (v) => { const b = !!v; setHandsfreeState(b); try { localStorage.setItem(HF_KEY, b ? '1' : '0') } catch {} }
  const setMuted = (v) => { const b = !!v; setMutedState(b); try { localStorage.setItem(MUTE_KEY, b ? '1' : '0') } catch {} }

  const stopMeter = useCallback(() => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0 }
    setLevel(0)
  }, [])

  const releaseMic = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }
  }, [])

  // Direct aanroepen binnen een gebruikers-tik zodat iOS Safari audio voor de hele sessie vrijgeeft
  const unlockAudio = useCallback(() => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return null
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') audioCtxRef.current = new Ctx()
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      const silentBuf = ctx.createBuffer(1, 1, 22050)
      const s = ctx.createBufferSource()
      s.buffer = silentBuf
      s.connect(ctx.destination)
      s.start(0)
      return ctx
    } catch {
      return null
    }
  }, [])

  const stopPlayback = useCallback(() => {
    if (srcNodeRef.current) {
      try { srcNodeRef.current.onended = null; srcNodeRef.current.stop(); srcNodeRef.current.disconnect() } catch {}
      srcNodeRef.current = null
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel() } catch {}
    }
    stopMeter()
  }, [stopMeter])

  const callJarvisApi = async (payload, signal) => {
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!token) throw new Error('Niet ingelogd')
    const r = await fetch('/.netlify/functions/jarvis', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal,
    })
    const json = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(json.error || `Serverfout (${r.status})`)
    return json
  }

  // Fallback als Gemini TTS niet lukte (op desktop werkt dit altijd; op iOS alleen bij gebruikersinteractie)
  const speakFallback = (text) => new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return resolve()
    try {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'nl-NL'
      u.rate = 1.04
      const voices = window.speechSynthesis.getVoices() || []
      const nl = voices.find(v => /^nl/i.test(v.lang) && /neural|natural|online|google|maarten|frank/i.test(v.name))
        || voices.find(v => /^nl/i.test(v.lang))
      if (nl) u.voice = nl
      u.onend = () => resolve()
      u.onerror = () => resolve()
      window.speechSynthesis.speak(u)
    } catch {
      resolve()
    }
  })

  // Speel WAV af via de al ontgrendelde AudioContext (werkt ook op iPhone Safari / PWA!)
  const playAudioBase64 = useCallback(async (audioBase64, fallbackText) => {
    if (!audioBase64) {
      if (fallbackText) await speakFallback(fallbackText)
      return
    }
    setPhase('speaking')
    try {
      const ctx = unlockAudio()
      if (!ctx) throw new Error('Geen AudioContext')
      if (ctx.state === 'suspended') await ctx.resume()
      const arrayBuf = base64ToArrayBuffer(audioBase64)
      const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0))

      const source = ctx.createBufferSource()
      source.buffer = audioBuf
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      analyser.connect(ctx.destination)
      srcNodeRef.current = source

      const buf = new Uint8Array(analyser.frequencyBinCount)
      const tick = () => {
        if (srcNodeRef.current !== source) { setLevel(0); return }
        analyser.getByteTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v }
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4.5))
        rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)

      await new Promise((resolve) => {
        source.onended = resolve
        source.start(0)
      })
    } catch (e) {
      console.warn('[jarvis] AudioContext playback fallback:', e.message)
      if (fallbackText) await speakFallback(fallbackText)
    } finally {
      stopPlayback()
    }
  }, [stopPlayback, unlockAudio])

  const startListeningRef = useRef(null)

  const sendTurn = useCallback(async ({ audio, text, fromHandsfree, meta }) => {
    const spent = readSpend()
    if (spent >= MONTHLY_CAP_USD && !capBypassedRef.current) {
      setError(`Maandlimiet bereikt ($${spent.toFixed(2)} / $${MONTHLY_CAP_USD.toFixed(2)}) — zo blijf je veilig binnen je gratis $10-credits.`)
      setPhase('idle')
      releaseMic()
      return
    }

    setError('')
    setHeardVoice(false)
    setPhase('thinking')
    // Geef op iOS de microfoon direct vrij vóórdat audio straks gaat afspelen (voorkomt gedempte stream op beurt 2!)
    releaseMic()
    const ac = new AbortController()
    abortRef.current = ac

    const history = messagesRef.current.slice(-8).map(m => ({ role: m.role, text: m.text }))

    try {
      const res = await callJarvisApi({
        mode: 'turn',
        audio,
        text,
        history,
        model: modelRef.current,
        activeTab: activePageRef.current,
        wantTts: !mutedRef.current,
        fromHandsfree: !!fromHandsfree,
        voice: 'Charon',
      }, ac.signal)

      if (ac.signal.aborted || unmountedRef.current) return
      if (res?.usage?.costUsd) setMonthSpend(addSpend(res.usage.costUsd))

      if (res.silent || !res.reply) {
        silentStreakRef.current += 1
        if (fromHandsfree && handsfreeRef.current && silentStreakRef.current < 2) {
          startListeningRef.current?.(true)
        } else {
          if (!fromHandsfree) {
            const info = meta ? ` (${meta.durSec}s · ${meta.kb}KB · ${meta.mime})` : ''
            setError(`Niets verstaan${info} — tik opnieuw en spreek iets rustiger in.`)
          }
          setPhase('idle')
          releaseMic()
        }
        return
      }

      silentStreakRef.current = 0
      const now = Date.now()
      const userLabel = text ? text.trim() : 'Spraakbericht'
      setMessages(prev => [...prev.slice(-12), { role: 'user', text: userLabel, at: now - 1 }, { role: 'model', text: res.reply, tools: res.toolsUsed || [], at: now }])
      useLiveStore.getState().bump()
      useLiveStore.getState().setJarvis({ phase: !mutedRef.current ? 'speaking' : 'idle', reply: res.reply, tools: res.toolsUsed || [] })

      if (res.timing) setLastTiming(res.timing)
      if (res.ttsError) setError(`Stem-fout: ${res.ttsError}`)

      if (!mutedRef.current) {
        await playAudioBase64(res.audioBase64, res.reply)
      }
      if (ac.signal.aborted || unmountedRef.current) return
      useLiveStore.getState().setJarvis({ phase: 'idle' })

      if (handsfreeRef.current && !wantCancelRef.current) {
        setTimeout(() => {
          if (!unmountedRef.current && !wantCancelRef.current && phaseRef.current !== 'listening') {
            startListeningRef.current?.(true)
          }
        }, 250)
      } else {
        setPhase('idle')
        releaseMic()
      }
    } catch (e) {
      if (e?.name === 'AbortError' || ac.signal.aborted) return
      setError(e.message || 'Kon Jarvis niet bereiken')
      setPhase('idle')
      releaseMic()
    }
  }, [playAudioBase64, releaseMic])

  const startListening = useCallback(async (fromHandsfree = false) => {
    setError('')
    wantCancelRef.current = false
    stopPlayback()
    if (abortRef.current) { try { abortRef.current.abort() } catch {} abortRef.current = null }

    const spent = readSpend()
    if (spent >= MONTHLY_CAP_USD && !capBypassedRef.current) {
      setError(`Maandlimiet bereikt ($${spent.toFixed(2)} / $${MONTHLY_CAP_USD.toFixed(2)}).`)
      return
    }

    // Altijd eerst oude mic loslaten en een verse stream openen (cruciaal op iOS Safari na audio-playback!)
    releaseMic()
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      streamRef.current = stream
    } catch {
      setError('Geen microfoontoegang. Sta de microfoon toe in je browser.')
      setPhase('idle')
      return
    }
    if (unmountedRef.current) { releaseMic(); return }

    const mimeType = pickMime()
    let rec
    try {
      rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
    } catch {
      rec = new MediaRecorder(stream)
    }
    recorderRef.current = rec
    chunksRef.current = []

    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data) }

    let heardSpeech = false
    let speechStartAt = 0
    let silenceStartAt = 0
    const startedAt = Date.now()
    let autoStoppedByIdle = false

    rec.onstop = async () => {
      stopMeter()
      setHeardVoice(false)
      const chunks = chunksRef.current
      chunksRef.current = []
      recorderRef.current = null
      if (wantCancelRef.current || unmountedRef.current || autoStoppedByIdle) {
        setPhase('idle')
        releaseMic()
        return
      }
      const type = rec.mimeType || mimeType || 'audio/webm'
      const blob = new Blob(chunks, { type })
      const durSec = ((Date.now() - startedAt) / 1000).toFixed(1)
      const kb = Math.round(blob.size / 1024)
      if (blob.size < 400) {
        if (!fromHandsfree) setError(`Opname was leeg (${durSec}s · ${blob.size}B) — spreek iets langer in.`)
        setPhase('idle')
        releaseMic()
        return
      }
      const data = await blobToBase64(blob)
      sendTurn({ audio: { mimeType: type, data }, fromHandsfree, meta: { durSec, kb, mime: type.split(';')[0] } })
    }

    // Web Audio meter + stiltedetectie (eerste 380ms negeren voor de vinger-tik)
    try {
      const ctx = unlockAudio()
      if (ctx) {
        const src = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        src.connect(analyser)
        const buf = new Uint8Array(analyser.frequencyBinCount)

        const tick = () => {
          if (recorderRef.current !== rec || rec.state !== 'recording') {
            try { src.disconnect() } catch {}
            return
          }
          analyser.getByteTimeDomainData(buf)
          let sum = 0
          for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v }
          const rms = Math.sqrt(sum / buf.length)
          setLevel(Math.min(1, rms * 6))

          const now = Date.now()
          const elapsed = now - startedAt
          if (elapsed >= TAP_IGNORE_MS) {
            if (rms > SPEECH_THRESHOLD) {
              if (!speechStartAt) speechStartAt = now
              if (!heardSpeech && now - speechStartAt >= SPEECH_MIN_MS) {
                heardSpeech = true
                setHeardVoice(true)
              }
              silenceStartAt = 0
            } else if (rms < SILENCE_THRESHOLD) {
              speechStartAt = 0
              if (heardSpeech) {
                if (!silenceStartAt) silenceStartAt = now
                if (handsfreeRef.current && now - silenceStartAt >= SILENCE_STOP_MS) {
                  try { rec.stop() } catch {}
                  return
                }
              } else if (fromHandsfree && elapsed >= IDLE_TIMEOUT_MS) {
                autoStoppedByIdle = true
                try { rec.stop() } catch {}
                return
              }
            }
          }

          if (elapsed >= MAX_RECORD_MS) {
            try { rec.stop() } catch {}
            return
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      }
    } catch {}

    setHeardVoice(false)
    setPhase('listening')
    rec.start(250)
  }, [releaseMic, sendTurn, stopMeter, stopPlayback, unlockAudio])

  startListeningRef.current = startListening

  const stopAll = useCallback(() => {
    wantCancelRef.current = true
    if (abortRef.current) { try { abortRef.current.abort() } catch {} abortRef.current = null }
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      try { recorderRef.current.stop() } catch {}
    }
    stopPlayback()
    releaseMic()
    setPhase('idle')
    useLiveStore.getState().setJarvis({ phase: 'idle' })
  }, [releaseMic, stopPlayback])

  // Hoofdknop: ontgrendel audio ALTIJD synchroon binnen de tik (vereist op iOS Safari!)
  const toggleMic = useCallback(() => {
    unlockAudio()
    const p = phaseRef.current
    if (p === 'idle') {
      silentStreakRef.current = 0
      startListening(false)
    } else if (p === 'listening') {
      wantCancelRef.current = false
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        try { recorderRef.current.stop() } catch {}
      }
    } else if (p === 'speaking') {
      silentStreakRef.current = 0
      startListening(false)
    } else if (p === 'thinking') {
      stopAll()
    }
  }, [startListening, stopAll, unlockAudio])

  const sendText = useCallback((text) => {
    const clean = String(text || '').trim()
    if (!clean || phaseRef.current === 'thinking') return
    unlockAudio()
    stopPlayback()
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      wantCancelRef.current = true
      try { recorderRef.current.stop() } catch {}
    }
    wantCancelRef.current = false
    silentStreakRef.current = 0
    sendTurn({ text: clean, fromHandsfree: false })
  }, [sendTurn, stopPlayback, unlockAudio])

  const resetChat = useCallback(() => {
    stopAll()
    setMessages([])
    setError('')
    useLiveStore.getState().setTopic({ clear: true })
  }, [stopAll])

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      stopAll()
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {})
      }
    }
  }, [stopAll])

  return {
    phase, heardVoice, level, model, setModel, handsfree, setHandsfree, muted, setMuted,
    messages, error, lastTiming, monthSpend, monthlyCap: MONTHLY_CAP_USD, capBypassed, setCapBypassed,
    toggleMic, stopAll, sendText, resetChat,
  }
}
