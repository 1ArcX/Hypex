import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useLiveStore } from './liveStore'

// Hypex Jarvis spraakmotor:
//  - Microfoonopname (MediaRecorder) + Web Audio RMS stiltedetectie (VAD) voor handsfree doorpraten
//  - Stuurt audio (of tekst) naar /.netlify/functions/jarvis (Gemini 3 Flash / 3.1 Pro + alle 52 Hypex-tools)
//  - Speelt Gemini Native TTS (WAV, stem Charon) af via Web Audio Analyser zodat de orb meepulseert
//  - Valt bij een TTS-fout netjes terug op browser speechSynthesis (Nederlands)
//  - Houdt geschat maandverbruik bij in localStorage met een harde stop bij $8,50 (zodat je gratis $10-credits nooit overlopen)

const MODEL_KEY = 'hypex_jarvis_model'
const HF_KEY = 'hypex_jarvis_handsfree'
const MUTE_KEY = 'hypex_jarvis_muted'
const SPEND_PREFIX = 'hypex_jarvis_spend_'
const MONTHLY_CAP_USD = 8.50

const SPEECH_THRESHOLD = 0.022   // RMS waarboven we spraak herkennen
const SILENCE_THRESHOLD = 0.015  // RMS waaronder we stilte tellen
const SPEECH_MIN_MS = 140        // minimale spraakduur voordat stilte mag stoppen
const SILENCE_STOP_MS = 1350     // stilteduur na spreken → automatisch versturen
const IDLE_TIMEOUT_MS = 18000    // in handsfree: na 18 s stilte microfoon netjes uit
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

export function useJarvisVoice({ activePage } = {}) {
  const [phase, setPhase] = useState('idle') // idle | listening | thinking | speaking
  const [level, setLevel] = useState(0)      // 0..1 voor de pulserende orb
  const [model, setModelState] = useState(() => { try { return localStorage.getItem(MODEL_KEY) === 'pro' ? 'pro' : 'flash' } catch { return 'flash' } })
  const [handsfree, setHandsfreeState] = useState(() => { try { const v = localStorage.getItem(HF_KEY); return v == null ? true : v === '1' } catch { return true } })
  const [muted, setMutedState] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })
  const [messages, setMessages] = useState([]) // [{ role: 'user'|'model', text, tools?, at }]
  const [error, setError] = useState('')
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
  const rafRef = useRef(0)
  const audioElRef = useRef(null)
  const audioUrlRef = useRef(null)
  const abortRef = useRef(null)
  const silentStreakRef = useRef(0)
  const unmountedRef = useRef(false)
  const wantCancelRef = useRef(false)

  const setModel = (m) => { const v = m === 'pro' ? 'pro' : 'flash'; setModelState(v); try { localStorage.setItem(MODEL_KEY, v) } catch {} }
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

  const stopPlayback = useCallback(() => {
    if (audioElRef.current) {
      try { audioElRef.current.pause(); audioElRef.current.src = '' } catch {}
      audioElRef.current = null
    }
    if (audioUrlRef.current) {
      try { URL.revokeObjectURL(audioUrlRef.current) } catch {}
      audioUrlRef.current = null
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel() } catch {}
    }
    stopMeter()
  }, [stopMeter])

  const getAudioCtx = () => {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return null
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') audioCtxRef.current = new Ctx()
    if (audioCtxRef.current.state === 'suspended') audioCtxRef.current.resume().catch(() => {})
    return audioCtxRef.current
  }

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

  // Browser TTS fallback als Gemini TTS een keer faalt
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

  // Gemini Native TTS (WAV) afspelen + orb laten pulseren op de stem
  const speakReply = useCallback(async (text, signal) => {
    if (!text || mutedRef.current) return
    setPhase('speaking')
    try {
      const tts = await callJarvisApi({ mode: 'tts', text, voice: 'Charon' }, signal)
      if (tts?.usage?.costUsd) setMonthSpend(addSpend(tts.usage.costUsd))
      if (signal?.aborted || unmountedRef.current) return

      const bin = atob(tts.audioBase64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const blob = new Blob([bytes], { type: tts.mimeType || 'audio/wav' })
      const url = URL.createObjectURL(blob)
      audioUrlRef.current = url

      const el = new Audio(url)
      el.crossOrigin = 'anonymous'
      audioElRef.current = el

      // Koppel aan Web Audio Analyser voor levendige orb-puls
      let srcNode = null
      try {
        const ctx = getAudioCtx()
        if (ctx) {
          srcNode = ctx.createMediaElementSource(el)
          const analyser = ctx.createAnalyser()
          analyser.fftSize = 256
          srcNode.connect(analyser)
          analyser.connect(ctx.destination)
          const buf = new Uint8Array(analyser.frequencyBinCount)
          const tick = () => {
            if (!audioElRef.current || audioElRef.current.paused) { setLevel(0); return }
            analyser.getByteTimeDomainData(buf)
            let sum = 0
            for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v }
            const rms = Math.sqrt(sum / buf.length)
            setLevel(Math.min(1, rms * 4.5))
            rafRef.current = requestAnimationFrame(tick)
          }
          rafRef.current = requestAnimationFrame(tick)
        }
      } catch {}

      await new Promise((resolve) => {
        el.onended = resolve
        el.onerror = resolve
        el.play().catch(resolve)
      })
      stopMeter()
      if (srcNode) try { srcNode.disconnect() } catch {}
    } catch (e) {
      if (e?.name === 'AbortError' || signal?.aborted) return
      console.warn('[jarvis] Gemini TTS fallback:', e.message)
      await speakFallback(text)
    } finally {
      stopPlayback()
    }
  }, [stopMeter, stopPlayback])

  // Forward ref voor handsfree doorluisteren
  const startListeningRef = useRef(null)

  const sendTurn = useCallback(async ({ audio, text, fromHandsfree }) => {
    const spent = readSpend()
    if (spent >= MONTHLY_CAP_USD && !capBypassedRef.current) {
      setError(`Maandlimiet bereikt ($${spent.toFixed(2)} / $${MONTHLY_CAP_USD.toFixed(2)}) — zo blijf je veilig binnen je gratis $10-credits.`)
      setPhase('idle')
      releaseMic()
      return
    }

    setError('')
    setPhase('thinking')
    const ac = new AbortController()
    abortRef.current = ac

    const history = messagesRef.current.slice(-10).map(m => ({ role: m.role, text: m.text }))

    try {
      const res = await callJarvisApi({
        mode: 'turn',
        audio,
        text,
        history,
        model: modelRef.current,
        activeTab: activePageRef.current,
      }, ac.signal)

      if (ac.signal.aborted || unmountedRef.current) return
      if (res?.usage?.costUsd) setMonthSpend(addSpend(res.usage.costUsd))

      if (res.silent || !res.reply) {
        silentStreakRef.current += 1
        if (fromHandsfree && handsfreeRef.current && silentStreakRef.current < 2) {
          startListeningRef.current?.(true)
        } else {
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
      useLiveStore.getState().addLog(`Jarvis: ${res.reply.length > 72 ? res.reply.slice(0, 69) + '…' : res.reply}`)

      await speakReply(res.reply, ac.signal)
      if (ac.signal.aborted || unmountedRef.current) return

      if (handsfreeRef.current && !wantCancelRef.current) {
        setTimeout(() => {
          if (!unmountedRef.current && !wantCancelRef.current && phaseRef.current !== 'listening') {
            startListeningRef.current?.(true)
          }
        }, 280)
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
  }, [releaseMic, speakReply])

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

    let stream = streamRef.current
    if (!stream || stream.getTracks().every(t => t.readyState !== 'live')) {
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
    }
    if (unmountedRef.current) return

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
      const chunks = chunksRef.current
      chunksRef.current = []
      recorderRef.current = null
      if (wantCancelRef.current || unmountedRef.current || autoStoppedByIdle) {
        setPhase('idle')
        releaseMic()
        return
      }
      const blob = new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' })
      if (blob.size < 900) {
        setPhase('idle')
        releaseMic()
        return
      }
      const data = await blobToBase64(blob)
      sendTurn({ audio: { mimeType: blob.type || 'audio/webm', data }, fromHandsfree })
    }

    // Web Audio meter + stiltedetectie
    try {
      const ctx = getAudioCtx()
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
          if (rms > SPEECH_THRESHOLD) {
            if (!speechStartAt) speechStartAt = now
            if (now - speechStartAt >= SPEECH_MIN_MS) heardSpeech = true
            silenceStartAt = 0
          } else if (rms < SILENCE_THRESHOLD) {
            speechStartAt = 0
            if (heardSpeech) {
              if (!silenceStartAt) silenceStartAt = now
              if (handsfreeRef.current && now - silenceStartAt >= SILENCE_STOP_MS) {
                try { rec.stop() } catch {}
                return
              }
            } else if (fromHandsfree && now - startedAt >= IDLE_TIMEOUT_MS) {
              autoStoppedByIdle = true
              try { rec.stop() } catch {}
              return
            }
          }

          if (now - startedAt >= MAX_RECORD_MS) {
            try { rec.stop() } catch {}
            return
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      }
    } catch {}

    setPhase('listening')
    rec.start(250)
  }, [releaseMic, sendTurn, stopMeter, stopPlayback])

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
  }, [releaseMic, stopPlayback])

  // Hoofdknop: idle → luisteren | listening → direct versturen | speaking → onderbreken & luisteren | thinking → annuleren
  const toggleMic = useCallback(() => {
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
  }, [startListening, stopAll])

  const sendText = useCallback((text) => {
    const clean = String(text || '').trim()
    if (!clean || phaseRef.current === 'thinking') return
    stopPlayback()
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      wantCancelRef.current = true
      try { recorderRef.current.stop() } catch {}
    }
    wantCancelRef.current = false
    silentStreakRef.current = 0
    sendTurn({ text: clean, fromHandsfree: false })
  }, [sendTurn, stopPlayback])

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
    phase, level, model, setModel, handsfree, setHandsfree, muted, setMuted,
    messages, error, monthSpend, monthlyCap: MONTHLY_CAP_USD, capBypassed, setCapBypassed,
    toggleMic, stopAll, sendText, resetChat,
  }
}
