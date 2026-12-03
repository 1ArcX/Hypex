import { create } from 'zustand'

// Hypex Live ("Jarvis"): gedeelde staat van de HUD. `on` = Live-modus (per apparaat), `status` = Realtime-verbinding.
const KEY = 'hypex_live'
const readOn = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
let toastId = 0

export const AREA_LABEL = { tasks: 'Taak', events: 'Afspraak', feeds: 'Agenda-item', notes: 'Notitie', focus: 'Focus', recap: 'Recap', geld: 'Geld' }
export const ACTION_LABEL = { created: 'toegevoegd', updated: 'aangepast', completed: 'afgerond', reopened: 'weer open', deleted: 'verwijderd' }

export const useLiveStore = create((set, get) => ({
  on: readOn(),
  status: 'off',                 // off | connecting | connected | error
  topic: { title: '', points: [] },
  log: [],                       // [{ at, text }]
  toasts: [],                    // [{ id, text, sub }]
  pulse: 0,                      // telt op bij elk seintje (orb licht op)
  show: null,                    // laatste 'show' { view, date, range, id, item_type, at }
  jarvis: { phase: 'idle', reply: '', tools: [], monthSpend: null, at: 0 }, // live status/antwoord/spend van Jarvis (ook vanaf ander apparaat)
  subs: [],                      // ondertitels van Atlas (Claude): [{ at, say, heard }], nieuwste eerst
  timerCmd: null,                // focus via Atlas: { action: 'start'|'stop', minutes, course, topic, sessionKind, task_id, at }
  setOn: (on) => { try { localStorage.setItem(KEY, on ? '1' : '0') } catch {} set({ on }) },
  toggle: () => get().setOn(!get().on),
  setStatus: (status) => set({ status }),
  bump: () => set(s => ({ pulse: s.pulse + 1 })),
  addLog: (text) => set(s => ({ log: [{ at: Date.now(), text }, ...s.log].slice(0, 30) })),
  setJarvis: (patch) => set(s => ({ jarvis: { ...s.jarvis, ...patch, at: Date.now() } })),
  setTopic: ({ title, points, clear }) => set(s => clear
    ? { topic: { title: '', points: [] }, log: [], subs: [], jarvis: { phase: 'idle', reply: '', tools: [], monthSpend: s.jarvis.monthSpend, at: 0 } }
    : { topic: { title: title !== undefined ? title : s.topic.title, points: points !== undefined ? points : s.topic.points } }),
  toast: (text, sub) => {
    const id = ++toastId
    set(s => ({ toasts: [...s.toasts, { id, text, sub }].slice(-3) }))
    setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), 5500)
  },
  setShow: (show) => set({ show: { ...show, at: Date.now() } }),
  // ms = hoe lang de ondertitel blijft staan (Claude's schatting speak_s, anders ~2,5 woord/s van de tekst, minimaal 8 s)
  addSub: (say, heard, speakS) => set(s => {
    const at = Date.now()
    const steps = s.show?.steps
    // Oplichten synchroon met de spraak: koppel elke stap aan het woord in de ondertitel
    const cue = say && steps?.length && at - (s.show.at || 0) < 10000 ? { subAt: at, showAt: s.show.at, steps: cueIndex(say, steps), active: [] } : s.cue
    return { subs: [{ at, say: say || '', heard: heard || '', ms: subDuration(say, speakS) }, ...s.subs].slice(0, 8), cue }
  }),
  cue: null, // { subAt, showAt, steps: [{ keys, idx }], active: [keys] }
  setCueActive: (active) => set(s => (s.cue && s.cue.active.join('|') !== active.join('|') ? { cue: { ...s.cue, active } } : {})),
  setTimerCmd: (cmd) => set({ timerCmd: cmd ? { ...cmd, at: Date.now() } : null }),
  // Kort oplichten van losse onderdelen: { area: 'taken'|'recap'|'note'|'geld', keys: [...], at }
  flash: null,
  setFlash: (area, keys, extra = {}) => set({ flash: { ...extra, area, keys: (keys || []).map(k => (typeof k === 'number' ? k : String(k))), at: Date.now() } }),
}))

const norm = (w) => String(w || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
/** Per stap het woordnummer in say waar het woord (eerste deel) voor het eerst na de vorige stap staat. */
export function cueIndex(say, steps) {
  const words = String(say).trim().split(/\s+/).map(norm)
  let from = 0
  return steps.map(st => {
    const target = norm(String(st.word || '').split(/\s+/)[0])
    let idx = target ? words.findIndex((w, i) => i >= from && (w === target || (target.length >= 4 && w.startsWith(target)))) : -1
    if (idx < 0) idx = from // niet gevonden: samen met de vorige stap
    from = idx
    return { keys: st.keys || [], idx }
  })
}

/** Ondertitelduur: Claude's schatting (+3 s marge), anders het volledige antwoord aan ~3 woord/s + 3 s. */
export function subDuration(say, speakS) {
  if (Number(speakS) > 0) return Math.min(150000, (Number(speakS) + 3) * 1000)
  const words = String(say || '').trim().split(/\s+/).filter(Boolean).length
  return Math.max(6000, Math.min(150000, (words / 3) * 1000 + 3000))
}

const FLASH_MS = 12000
/** Hoort `key` bij het laatste oplicht-seintje van dit deel? (gebruik in een selector: useLiveStore(s => isFlashed(s.flash, 'taken', id))) */
export const isFlashed = (flash, area, key) =>
  !!flash && flash.area === area && Date.now() - flash.at < FLASH_MS && flash.keys.includes(key)
