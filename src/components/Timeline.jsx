import { useLiveStore } from '../live/liveStore'
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { supabase } from '../supabaseClient'
import { Plus, ChevronLeft, ChevronRight, X, Repeat } from 'lucide-react'
import { callMagister } from '../utils/magisterApi'
import { callSomtoday, ensureSomtodayCreds } from '../utils/somtodayApi'
import { appliesOn } from '../utils/recurrence'
import { taskCategory, eventCategory, categoryColor, CATEGORIES, CATEGORY_ORDER } from '../utils/category'
import { eventDisplay } from '../utils/eventTitle'
import { loadExternalEvents, saveOverride } from '../utils/externalEvents'
import { taskOnDay, isMultiDay } from '../utils/taskStatus'
import { minutesOnDay, lastDay, crossesMidnight } from '../utils/timeRange'
import { DAYPARTS } from '../utils/daypart'
import ExternalEventModal from './agenda/ExternalEventModal'
import MiniMonth from './agenda/MiniMonth'
import WeekStrip from './agenda/WeekStrip'
import ItemModal from './ItemModal'
import { FilterTabs, IconButton, DragGhost } from './ui'
import { useViewport } from '../hooks/useViewport'
import { usePointerDrag } from '../hooks/usePointerDrag'
import { NoteProgress } from '../utils/linkedNotes'
import { saveTask } from '../utils/itemSave'
import { typeIdOf } from '../utils/category'

const WORK = 'var(--cat-werk)' // = categoryColor('werk')

// v2 event-blok: lichte tint van de categoriekleur, duidelijke rand, dikke linkerrand
function blockStyle(color, extra = {}) {
  return {
    position: 'absolute', overflow: 'hidden', boxSizing: 'border-box', marginLeft: '2px', cursor: 'pointer',
    borderRadius: 6, padding: '3px 7px',
    background: `color-mix(in srgb, ${color} 13%, var(--c-bg))`,
    border: `1px solid color-mix(in srgb, ${color} 38%, transparent)`,
    borderLeft: `3px solid ${color}`,
    ...extra,
  }
}
// Toetsenbord-toegang voor klikbare blokken (Enter/Spatie = klik)
const kbdClick = (label, fn) => ({
  role: 'button', tabIndex: 0, 'aria-label': label,
  onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e) } },
})
const blockTitle = (color, extra = {}) => ({ fontSize: '11px', fontWeight: 700, color: `color-mix(in srgb, ${color} 55%, white)`, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...extra })
const blockMeta = (color) => ({ fontSize: '10px', color: `color-mix(in srgb, ${color} 45%, var(--c-text-2))`, lineHeight: 1.3, marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })

// Reistijd boven/onder een event: zelfde kleur, veel lichter en gestreept
const travelStyle = (color, edge, h) => ({
  height: h, flexShrink: 0, boxSizing: 'border-box', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 4,
  padding: '0 6px', fontSize: 9, fontWeight: 600, whiteSpace: 'nowrap', opacity: 0.75,
  color: `color-mix(in srgb, ${color} 60%, var(--c-text-2))`,
  background: `repeating-linear-gradient(135deg, color-mix(in srgb, ${color} 16%, transparent) 0 4px, color-mix(in srgb, ${color} 6%, transparent) 4px 8px)`,
  border: `1px dashed color-mix(in srgb, ${color} 30%, transparent)`,
  ...(edge === 'top' ? { borderBottom: 'none', borderRadius: '6px 6px 0 0' } : { borderTop: 'none', borderRadius: '0 0 6px 6px' }),
})
// Dagdeel-blok: kop + één regel per taak (px), zodat het blok zo hoog is als de inhoud
const DP_HEAD_PX = 20, DP_ROW_PX = 21, DP_PAD_PX = 8

const BASE_HOUR_H = 56 // mobiel; desktop schaalt mee met de vensterhoogte (zie hourHeight)

// Uurhoogte zodat ~15 uur (07–22) in beeld past; hoge schermen krijgen fijnere vakjes
function hourHeight(viewportH) {
  return Math.round(Math.min(140, Math.max(48, (viewportH - 210) / 15)))
}
// Achtergrond van een uurvak: halfuurlijn, en kwartierlijnen als er ruimte is
function slotBackground(hourH) {
  const line = (pct, a) => `linear-gradient(to bottom, transparent calc(${pct}% - 0.5px), rgba(255,255,255,${a}) calc(${pct}% - 0.5px), rgba(255,255,255,${a}) calc(${pct}% + 0.5px), transparent calc(${pct}% + 0.5px))`
  if (hourH >= 96) return [line(25, 0.014), line(50, 0.03), line(75, 0.014)].join(', ')
  return line(50, 0.018)
}
const TIME_COL = 48
const magisterKey = (userId) => `magister_credentials_${userId}`

const MONTHS_FULL = ['Januari','Februari','Maart','April','Mei','Juni','Juli','Augustus','September','Oktober','November','December']
const MONTHS_SHORT = ['Jan','Feb','Mrt','Apr','Mei','Jun','Jul','Aug','Sep','Okt','Nov','Dec']
const DAYS_SHORT = ['Zo','Ma','Di','Wo','Do','Vr','Za']
const DAYS_FULL = ['Zondag','Maandag','Dinsdag','Woensdag','Donderdag','Vrijdag','Zaterdag']

function pad(n) { return String(n).padStart(2, '0') }
function stripHtml(html) {
  if (!html) return ''
  return html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/\s+/g, ' ').trim()
}
function toDateStr(d) { return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}` }
function isSameDay(a, b) {
  return a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate()
}
function getWeekDays(date) {
  const start = new Date(date)
  const day = date.getDay()
  start.setDate(date.getDate() - (day === 0 ? 6 : day - 1))
  return Array.from({length:7}, (_, i) => { const d = new Date(start); d.setDate(start.getDate()+i); return d })
}
function getMonthRange(date) {
  const firstDay = new Date(date.getFullYear(), date.getMonth(), 1)
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0)
  const startDow = (firstDay.getDay() + 6) % 7
  const endDow = (lastDay.getDay() + 6) % 7
  const start = new Date(firstDay); start.setDate(start.getDate() - startDow)
  const end = new Date(lastDay); end.setDate(end.getDate() + (6 - endDow))
  return { start, end }
}
function mergeLessons(prev, next) {
  const keys = new Set(next.map(l => `${l.start}|${l.vak || ''}|${l.lokaal || ''}`))
  return [...prev.filter(l => !keys.has(`${l.start}|${l.vak || ''}|${l.lokaal || ''}`)), ...next]
}
function timeStrToMins(str) {
  if (!str) return 0
  const [h, m] = str.split(':').map(Number)
  return (h||0)*60 + (m||0)
}
function fmtTime(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// Compute side-by-side layout for overlapping items (Apple Calendar style)
function layoutOverlaps(items) {
  if (!items.length) return []
  const sorted = [...items].sort((a, b) =>
    a.startMins !== b.startMins ? a.startMins - b.startMins : b.endMins - a.endMins
  )
  const colEnds = []
  for (const item of sorted) {
    let placed = false
    for (let ci = 0; ci < colEnds.length; ci++) {
      if (colEnds[ci] <= item.startMins) {
        item._col = ci
        colEnds[ci] = item.endMins
        placed = true
        break
      }
    }
    if (!placed) {
      item._col = colEnds.length
      colEnds.push(item.endMins)
    }
  }
  for (const item of sorted) {
    let maxCol = item._col
    for (const other of sorted) {
      if (other.startMins < item.endMins && other.endMins > item.startMins) {
        maxCol = Math.max(maxCol, other._col)
      }
    }
    item._colTotal = maxCol + 1
  }
  return sorted
}

// Hele-dag-item: expliciet (feed/aanpassing) of start om 00:00 (eigen items)
// Dagdelen in het rooster (minuten): ochtend 08–12, middag 12–17, avond 17–22
const DAYPART_RANGE = { ochtend: [8 * 60, 12 * 60], middag: [12 * 60, 17 * 60], avond: [17 * 60, 22 * 60] }

function isAllDayEvent(ev) {
  if (ev.all_day) return true
  const s = new Date(ev.start_time)
  return s.getHours() === 0 && s.getMinutes() === 0
}


const SOMTODAY_EMAIL = 'jbrugman.prive@gmail.com'

export default function Timeline({ userId, userEmail, tasks: tasksIn, subjects, onEditTask, onViewDetail, defaultView = 'week', initialDate, isMobile = false, hideToolbar = false, onLessonsChange, onEventsChange, onMagisterError, onDateChange, highlightKey, routines }) {
  const [view, setView] = useState(defaultView)
  const vp = useViewport()
  // Smal maar hoog venster: legenda + mini-maand als strook onder het rooster (zie .agenda-shell in index.css)
  const railBelow = !isMobile && vp.w < 1280 && vp.h >= 1100
  const HOUR_H = isMobile ? BASE_HOUR_H : hourHeight(vp.h - (railBelow ? 250 : 0))
  const quarterSlots = HOUR_H >= 96
  const [current, setCurrent] = useState(initialDate || new Date())
  // Hypex Live: Claude laat een dag/week zien → daarheen (pc: altijd weekweergave), dag kort uitlichten (.hl-day),
  // items oplichten (ids en/of types), een tijdvak met eventueel een voorstel ("spook-blok") en ernaartoe scrollen.
  const liveShow = useLiveStore(s => s.show)
  const [liveDay, setLiveDay] = useState(null)
  const [liveHL, setLiveHL] = useState(null) // { keys: Set, types: [], ds, slot, proposal, scrollTo, at }
  useEffect(() => {
    if (!liveShow || liveShow.view !== 'agenda' || !liveShow.date || Date.now() - liveShow.at > 6000) return
    setCurrent(new Date(liveShow.date + 'T12:00'))
    if (!isMobile) setView('week')
    setLiveDay({ ds: liveShow.date, at: liveShow.at })
    const hl = {
      keys: new Set(liveShow.keys || []), types: (liveShow.types || []).map(t => String(t).toLowerCase()),
      ds: liveShow.date, slot: liveShow.slot || null, proposal: liveShow.proposal || null, scrollTo: liveShow.scroll_to || null, at: liveShow.at,
      cueMode: !!liveShow.steps?.length,
    }
    setLiveHL(hl)
    const t1 = setTimeout(() => setLiveDay(null), 3200)
    // Oplichten na 8 s weg; een voorstel blijft staan tot je kiest
    const t2 = setTimeout(() => setLiveHL(cur => (cur?.at === hl.at ? (cur.proposal ? { ...cur, keys: new Set(), types: [] } : null) : cur)), hl.cueMode ? 45000 : 8000)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [liveShow?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  const liveCue = useLiveStore(s => s.cue)
  const cueSet = useMemo(() => (liveCue && liveHL?.cueMode && liveCue.showAt === liveHL.at ? new Set(liveCue.active) : null), [liveCue, liveHL])
  const itemCat = (item) => item.type === 'lesson' ? 'school' : item.type === 'work' ? 'werk'
    : item.type === 'event' ? eventCategory(item.data) : item.type === 'task' ? taskCategory(item.data) : null
  const TYPE_ALIAS = {
    work: 'werk', werkdag: 'werk', werkdagen: 'werk', werkdienst: 'werk', werkdiensten: 'werk', jumbo: 'werk', wdk: 'werk',
    studie: 'school', college: 'school', colleges: 'school', les: 'school', lessen: 'school', mijnx: 'school',
    gym: 'sport', training: 'sport', sporten: 'sport',
    persoonlijk: 'prive', privé: 'prive',
  }
  const liveMatch = (item) => {
    if (!liveHL) return false
    if (liveHL.cueMode) return !!cueSet && cueSet.has(getItemHighlightKey(item)) // stap voor stap, meelopend met de spraak
    if (liveHL.keys.size && liveHL.keys.has(getItemHighlightKey(item))) return true
    if (!liveHL.types.length) return false
    const cat = itemCat(item)
    const label = (CATEGORIES[cat]?.label || '').toLowerCase()
    return liveHL.types.some(raw => {
      const t = TYPE_ALIAS[raw] || raw
      return t === cat || t === label
    })
  }
  const acceptProposal = async () => {
    const p = liveHL?.proposal, sl = liveHL?.slot
    if (!p || !sl) return
    const [h1, m1] = sl.start.split(':').map(Number), [h2, m2] = sl.end.split(':').map(Number)
    const cat = p.type ? Object.keys(CATEGORIES).find(k => k === String(p.type).toLowerCase() || CATEGORIES[k].label.toLowerCase() === String(p.type).toLowerCase()) : null
    const { error } = await saveTask(userId, {
      title: p.title, date: liveHL.ds, time: sl.start, start_time: sl.start, end_time: sl.end,
      duration_minutes: Math.max(5, (h2 * 60 + m2) - (h1 * 60 + m1)), ...(cat && typeIdOf(cat) ? { type_id: typeIdOf(cat) } : {}),
    })
    const st = useLiveStore.getState()
    if (error) st.toast('Voorstel opslaan mislukt', error.message)
    else { st.addLog(`Voorstel geaccepteerd: ${p.title}`); st.toast(`Ingepland: ${p.title}`, `${sl.start}–${sl.end}`) }
    setLiveHL(null)
  }
  const rejectProposal = () => { useLiveStore.getState().addLog(`Voorstel geweigerd: ${liveHL?.proposal?.title || ''}`); setLiveHL(null) }
  // Scrollen naar het tijdvak / scroll_to / het eerste opgelichte item
  useEffect(() => {
    if (!liveHL) return
    const t = setTimeout(() => {
      const el = scrollRef.current
      if (!el) return
      const toMins = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + (m || 0) }
      let top = null
      if (liveHL.scrollTo) top = (toMins(liveHL.scrollTo) / 60) * HOUR_H
      else if (liveHL.slot) top = (toMins(liveHL.slot.start) / 60) * HOUR_H
      else {
        const box = el.getBoundingClientRect()
        const tops = [...el.querySelectorAll('[data-hl="1"]')].map(n => n.getBoundingClientRect().top - box.top + el.scrollTop)
        if (tops.length) {
          // Negeer nacht-uitlopers (00:00–06:00, bv. dienst tot 01:00) als er overdag/avond opgelichte items zijn
          const daytime = tops.filter(y => y >= 6 * HOUR_H)
          top = daytime.length ? Math.min(...daytime) : Math.min(...tops)
        }
      }
      if (top != null) el.scrollTo({ top: Math.max(0, top - 90), behavior: 'smooth' })
    }, 250)
    return () => clearTimeout(t)
  }, [liveHL?.at, liveHL?.cueMode && cueSet?.size > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  const [events, setEvents] = useState([])
  // Versleepte taken meteen op hun nieuwe plek tonen; na het verversen van de takenlijst valt dit weg
  const [taskPatch, setTaskPatch] = useState({})
  useEffect(() => { setTaskPatch({}) }, [tasksIn])
  const tasks = useMemo(() => (Object.keys(taskPatch).length ? (tasksIn || []).map(t => taskPatch[t.id] ? { ...t, ...taskPatch[t.id] } : t) : tasksIn), [tasksIn, taskPatch])
  // Hypex Live view 'event': het item ook echt openen (zelfde popup als een klik), zodra het geladen is
  const liveOpenedRef = useRef(0)
  useEffect(() => {
    const want = liveShow?.view === 'agenda' && liveShow.open?.length ? liveShow : null
    if (!want || liveOpenedRef.current === want.at || Date.now() - want.at > 15000) return
    for (const k of want.open) {
      if (k.startsWith('event:')) {
        const ev = events.find(e => `event:${e.id}` === k)
        if (ev) { liveOpenedRef.current = want.at; setTimeout(() => openEditEvent(ev), 350); return }
      } else if (k.startsWith('task:')) {
        const t = (tasks || []).find(x => `task:${x.id}` === k)
        if (t) { liveOpenedRef.current = want.at; setTimeout(() => (onViewDetail ? onViewDetail(t) : onEditTask?.(t)), 350); return }
      }
    }
  }, [liveShow?.at, events, tasks]) // eslint-disable-line react-hooks/exhaustive-deps
  const [modal, setModal] = useState(null)
  const [draft, setDraft] = useState(null) // live preview van ItemModal: { start, end, allDay, color, title, id }
  const draftOnDay = (d) => {
    if (!draft) return false
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    const a = new Date(draft.start.getFullYear(), draft.start.getMonth(), draft.start.getDate())
    const b = new Date(draft.end.getFullYear(), draft.end.getMonth(), draft.end.getDate())
    return day >= a && day <= b
  }
  // Preview springt mee naar de gekozen week/dag als die buiten beeld valt.
  // Split-screen (desktop): zelf een dag gekozen → dagweergave van die dag; meerdere dagen → week.
  const draftDayKey = draft ? toDateStr(draft.start) : null
  useEffect(() => {
    if (!draft) return
    if (draft.dateFromUser && !isMobile) {
      const want = draft.multiDay ? 'week' : 'day'
      if (view !== want) setView(want)
      setCurrent(new Date(draft.start))
      return
    }
    const visible = view === 'week' ? getWeekDays(current).some(w => isSameDay(w, draft.start)) : view === 'day' ? isSameDay(current, draft.start) : true
    if (!visible) setCurrent(new Date(draft.start))
  }, [draftDayKey, draft?.dateFromUser, draft?.multiDay]) // eslint-disable-line react-hooks/exhaustive-deps
  // Preview met een tijd buiten beeld: rooster ernaartoe scrollen
  const draftTimeKey = draft && !draft.allDay ? `${draftDayKey}-${draft.start.getHours()}-${draft.start.getMinutes()}` : null
  useEffect(() => {
    if (!draftTimeKey || !scrollRef.current) return
    const t = setTimeout(() => {
      const el = scrollRef.current
      if (!el) return
      const top = ((draft.start.getHours() * 60 + draft.start.getMinutes() - (draft.travelBefore || 0)) / 60) * HOUR_H
      const bottom = ((draft.end.getHours() * 60 + draft.end.getMinutes() + (draft.travelAfter || 0)) / 60) * HOUR_H
      if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight) el.scrollTo({ top: Math.max(0, top - HOUR_H), behavior: 'smooth' })
    }, 60)
    return () => clearTimeout(t)
  }, [draftTimeKey, view]) // eslint-disable-line react-hooks/exhaustive-deps
  // Weergave van vóór het openen van de modal; bij sluiten gaan we daarheen terug
  const restoreRef = useRef(null)
  const [pick, setPick] = useState(null) // klik in het rooster terwijl het paneel open is
  const splitOpen = !isMobile && !!modal && modal.mode !== 'view'
  const [magisterLessons, setMagisterLessons] = useState([])
  const [somtodayLessons, setSomtodayLessons] = useState([])
  const [lessonDetail, setLessonDetail] = useState(null)
  const [showHidden, setShowHidden] = useState(() => { try { return localStorage.getItem('agenda_show_hidden') === '1' } catch { return false } })
  const [scheduleVersion, setScheduleVersion] = useState(0)
  const [magisterSyncing, setMagisterSyncing] = useState(false)
  const [magisterError, setMagisterError] = useState(null)
  const scrollRef = useRef(null)
  const autoScrollKeyRef = useRef('')
  const swipeStartX = useRef(null)
  const swipeStartY = useRef(null)
  const swipeIntent = useRef(null) // 'h' | 'v' | null
  const monthScrollRef = useRef(null)
  const monthItemRefs = useRef({})
  const highlightRef = useRef(null)
  const now = new Date()

  const getItemHighlightKey = (item) => {
    const d = item.data
    if (item.type === 'lesson') return `lesson:${d.start}`
    if (item.type === 'event') return `event:${d.id}`
    if (item.type === 'work') { const t = d.start_time || d.start || ''; return `work:${d.date?.slice(0,10)}:${t}` }
    if (item.type === 'task') return `task:${d.id}`
    return null
  }

  useEffect(() => {
    if (!highlightKey) return
    const timer = setTimeout(() => {
      if (highlightRef.current && scrollRef.current) {
        const el = highlightRef.current
        scrollRef.current.scrollTo({ top: Math.max(0, el.offsetTop - 80), behavior: 'smooth' })
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [highlightKey])

  useEffect(() => {
    fetchEvents()
    window.addEventListener('refreshCalendarEvents', fetchEvents)
    window.addEventListener('refreshExternalCalendarEvents', fetchEvents)
    return () => {
      window.removeEventListener('refreshCalendarEvents', fetchEvents)
      window.removeEventListener('refreshExternalCalendarEvents', fetchEvents)
    }
  }, [])
  useEffect(() => { onLessonsChange?.([...magisterLessons, ...somtodayLessons]) }, [magisterLessons, somtodayLessons])
  useEffect(() => { onEventsChange?.(events) }, [events])

  useLayoutEffect(() => {
    if (!scrollRef.current) return
    const isToday = view === 'day' && isSameDay(current, now)
    if (isToday) {
      scrollRef.current.scrollTop = Math.max(0, now.getHours() - 1) * HOUR_H
      return
    }
    // Scroll naar eerste event/les/werk, maar niet opnieuw als data al geladen was
    const dataKey = `${view}-${toDateStr(current)}-${magisterLessons.length}-${somtodayLessons.length}`
    if (autoScrollKeyRef.current === dataKey) return
    autoScrollKeyRef.current = dataKey

    const days = view === 'week' ? getWeekDays(current) : [current]
    let minMins = Infinity
    for (const d of days) {
      for (const les of getMagisterLessonsForDay(d)) {
        const s = new Date(les.start)
        if (s.getHours() === 0 && s.getMinutes() === 0) continue
        minMins = Math.min(minMins, s.getHours() * 60 + s.getMinutes())
      }
      for (const sh of getWorkShiftsForDay(d)) {
        const m = sh._tail ? 0 : timeStrToMins(sh.start); if (m > 0) minMins = Math.min(minMins, m)
      }
      for (const ev of getEventsForDay(d)) {
        const s = new Date(ev.start_time)
        if (s.getHours() === 0 && s.getMinutes() === 0) continue
        minMins = Math.min(minMins, s.getHours() * 60 + s.getMinutes())
      }
      for (const task of getTasksForDay(d)) {
        const timeStr = task.start_time || task.time
        if (timeStr) minMins = Math.min(minMins, timeStrToMins(timeStr))
      }
    }
    scrollRef.current.scrollTop = minMins === Infinity
      ? 7 * HOUR_H
      : Math.max(0, (minMins / 60 - 0.5) * HOUR_H)
  }, [view, toDateStr(current), magisterLessons.length, somtodayLessons.length])

  // Scroll to current month when in month view
  useLayoutEffect(() => {
    if (view !== 'month') return
    const key = `${current.getFullYear()}-${current.getMonth()}`
    const el = monthItemRefs.current[key]
    if (el && monthScrollRef.current) el.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [view, current.getFullYear(), current.getMonth()])

  const handleSwipeStart = (e) => {
    if (view === 'month') return
    const t = e.touches[0]
    swipeStartX.current = t.clientX
    swipeStartY.current = t.clientY
    swipeIntent.current = null
  }
  const handleSwipeMove = (e) => {
    if (view === 'month' || swipeStartX.current === null) return
    if (swipeIntent.current === null) {
      const dx = Math.abs(e.touches[0].clientX - swipeStartX.current)
      const dy = Math.abs(e.touches[0].clientY - swipeStartY.current)
      if (dx < 6 && dy < 6) return
      swipeIntent.current = dx > dy ? 'h' : 'v'
    }
    if (swipeIntent.current === 'h') e.preventDefault()
  }
  const handleSwipeEnd = (e) => {
    if (view === 'month' || swipeStartX.current === null || swipeIntent.current !== 'h') {
      swipeStartX.current = null; swipeIntent.current = null; return
    }
    const dx = e.changedTouches[0].clientX - swipeStartX.current
    swipeStartX.current = null; swipeIntent.current = null
    if (Math.abs(dx) < 40) return
    navigate(dx < 0 ? 1 : -1)
  }

  // Listen for Magister login → clear cache and re-fetch schedule
  useEffect(() => {
    const handler = () => {
      Object.keys(sessionStorage)
        .filter(k => k.startsWith('magister_sched_'))
        .forEach(k => sessionStorage.removeItem(k))
      setScheduleVersion(v => v + 1)
    }
    window.addEventListener('magisterLogin', handler)
    return () => window.removeEventListener('magisterLogin', handler)
  }, [])

  // Listen for SOMtoday login → clear cache + re-fetch
  useEffect(() => {
    const handler = () => {
      Object.keys(sessionStorage).filter(k => k.startsWith('somtoday_sched_')).forEach(k => sessionStorage.removeItem(k))
      setScheduleVersion(v => v + 1)
    }
    window.addEventListener('somtodayLogin', handler)
    return () => window.removeEventListener('somtodayLogin', handler)
  }, [])

  // Prefetch multiple weeks on mount / after login so month view is populated
  useEffect(() => {
    const creds = (() => { try { return JSON.parse(localStorage.getItem(magisterKey(userId))) } catch { return null } })()
    if (!creds) return
    const weekStart = getWeekDays(new Date())[0]
    for (let i = 0; i < 5; i++) {
      const ws = new Date(weekStart); ws.setDate(ws.getDate() + i * 7)
      const we = new Date(ws); we.setDate(we.getDate() + 6)
      const key = `magister_sched_${toDateStr(ws)}_${toDateStr(we)}`
      if (sessionStorage.getItem(key) && scheduleVersion === 0) {
        try {
          const cached = JSON.parse(sessionStorage.getItem(key))
          if (Array.isArray(cached)) setMagisterLessons(prev => mergeLessons(prev, cached))
        } catch {}
        continue
      }
      callMagister(creds, 'schedule', { start: toDateStr(ws), end: toDateStr(we) })
        .then(d => {
          if (Array.isArray(d)) {
            sessionStorage.setItem(key, JSON.stringify(d))
            setMagisterLessons(prev => mergeLessons(prev, d))
          }
        })
        .catch(() => {})
    }
  }, [scheduleVersion])

  // Fetch Magister schedule for visible range, cached per range in sessionStorage
  useEffect(() => {
    let start, end
    if (view === 'week') {
      const days = getWeekDays(current)
      start = toDateStr(days[0]); end = toDateStr(days[6])
    } else if (view === 'month') {
      const { start: ms, end: me } = getMonthRange(current)
      start = toDateStr(ms); end = toDateStr(me)
    } else {
      start = toDateStr(current); end = toDateStr(current)
    }
    const cacheKey = `magister_sched_${start}_${end}`
    const cached = sessionStorage.getItem(cacheKey)
    if (cached && scheduleVersion === 0) {
      try { setMagisterLessons(prev => mergeLessons(prev, JSON.parse(cached))) } catch {}
      return
    }
    const creds = (() => { try { return JSON.parse(localStorage.getItem(magisterKey(userId))) } catch { return null } })()
    if (!creds) return
    if (view !== 'month') setMagisterSyncing(true)
    setMagisterError(null)
    callMagister(creds, 'schedule', { start, end }).then(data => {
      if (Array.isArray(data)) {
        sessionStorage.setItem(cacheKey, JSON.stringify(data))
        setMagisterLessons(prev => mergeLessons(prev, data))
        setMagisterError(null)
        onMagisterError?.(null)
      } else {
        const msg = data?.error || 'Geen lessen ontvangen'
        setMagisterError(msg)
        onMagisterError?.(msg)
      }
    }).catch(() => {
      const msg = 'Verbindingsfout'
      setMagisterError(msg)
      onMagisterError?.(msg)
    }).finally(() => setMagisterSyncing(false))
  }, [view, toDateStr(current), scheduleVersion])

  // Fetch SOMtoday schedule — only for the designated account
  useEffect(() => {
    if (userEmail !== SOMTODAY_EMAIL) return
    const weekDays = getWeekDays(current)
    const from = toDateStr(weekDays[0])
    const to = toDateStr(weekDays[6])
    const cacheKey = `somtoday_sched_v6_${from}_${to}`
    const cached = sessionStorage.getItem(cacheKey)
    if (cached && scheduleVersion === 0) {
      try {
        const parsed = JSON.parse(cached)
        if (Array.isArray(parsed) && parsed.length > 0) { setSomtodayLessons(parsed); return }
      } catch {}
    }
    ensureSomtodayCreds(userId)
      .then(creds => callSomtoday('schedule', { accessToken: creds.accessToken, somtodayApiUrl: creds.somtodayApiUrl, from, to }))
      .then(data => {
        if (Array.isArray(data)) {
          sessionStorage.setItem(cacheKey, JSON.stringify(data))
          setSomtodayLessons(data)
        }
      })
      .catch(e => console.warn('[SOMtoday schedule]', e.message))
  }, [toDateStr(getWeekDays(current)[0]), scheduleVersion])

  const fetchEvents = async () => {
    const [own, imported] = await Promise.all([
      supabase.from('calendar_events').select('*').eq('user_id', userId),
      loadExternalEvents({ since: new Date(Date.now() - 365 * 86400000).toISOString() }), // laatste jaar is genoeg, scheelt verkeer
    ])
    if (own.data) setEvents([...own.data, ...(imported || [])])
  }

  const getWorkShiftsForDay = (date) => {
    try {
      const ds = toDateStr(date)
      const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1)
      const ps = toDateStr(prev)
      const all = JSON.parse(localStorage.getItem('pmt_work_shifts')) || []
      // Dienst tot na middernacht (bv. 15:30–01:00): het staartje staat ook op de volgende dag
      const tails = all.filter(s => s.date?.slice(0, 10) === ps && crossesMidnight(s.start, s.end) && s.end > '00:00').map(s => ({ ...s, _tail: true }))
      return [...all.filter(s => s.date?.slice(0, 10) === ds), ...tails]
    } catch { return [] }
  }

  const getMagisterLessonsForDay = (date) => [...magisterLessons, ...somtodayLessons].filter(les => {
    if (!les.start) return false
    return isSameDay(new Date(les.start), date)
  })

  const getEventsForDay = (date) => events.filter(ev => !ev.description?.startsWith('pmt:') && (showHidden || !ev.hidden)).filter(ev => {
    const start = new Date(ev.start_time)
    const end = lastDay(start, new Date(ev.end_time))
    const startD = new Date(start.getFullYear(), start.getMonth(), start.getDate())
    const endD = new Date(end.getFullYear(), end.getMonth(), end.getDate())
    const checkD = new Date(date.getFullYear(), date.getMonth(), date.getDate())
    if (checkD >= startD && checkD <= endD) return true
    if (checkD < startD) return false
    const r = ev.recurrence
    if (r === 'daily') return true
    if (r === 'weekdays') return date.getDay() >= 1 && date.getDay() <= 5
    if (r === 'weekly') return ev.recurrence_days?.includes(date.getDay())
    if (r === 'biweekly') {
      const targetDays = ev.recurrence_days?.length ? ev.recurrence_days : [start.getDay()]
      if (!targetDays.includes(date.getDay())) return false
      const startDow = startD.getDay() === 0 ? 6 : startD.getDay() - 1
      const startMon = new Date(startD.getTime() - startDow * 86400000)
      const checkDow = checkD.getDay() === 0 ? 6 : checkD.getDay() - 1
      const checkMon = new Date(checkD.getTime() - checkDow * 86400000)
      const weeksDiff = Math.round((checkMon - startMon) / (7 * 86400000))
      return weeksDiff % 2 === 0
    }
    if (r === 'monthly') return start.getDate() === date.getDate()
    if (r === 'yearly') return start.getMonth() === date.getMonth() && start.getDate() === date.getDate()
    return false
  })

  // Alle taken voor een dag: eenmalige taken op die datum + routines die volgens
  // hun patroon op die dag vallen. Getimede taken komen in het raster, taken
  // zonder tijd (hele dag / dagdeel) in de dag-strip bovenaan.
  const getTasksForDay = (date) => {
    const ds = toDateStr(date)
    return (tasks || []).filter(t => taskOnDay(t, ds))
  }

  // Nieuw item vanuit de agenda: ItemModal (standaard Event, met Event | Taak-schakelaar)
  // Modal openen en de huidige weergave onthouden (bij sluiten terug)
  const openModal = (m) => {
    if (m.mode !== 'view') restoreRef.current = { view, current }
    setModal(m)
  }
  const closeModal = () => {
    setModal(null); setDraft(null); setPick(null)
    const r = restoreRef.current
    restoreRef.current = null
    if (r && !isMobile) { setView(r.view); setCurrent(r.current) }
  }
  // Klik op een leeg tijdslot: eerst Event of Taak kiezen. Is het paneel al open, dan neemt dat het tijdslot over.
  const openNew = (date, hour, minute = 0) => {
    const d = date || current
    const slot = hour !== undefined
      ? { date: toDateStr(d), startTime: `${pad(hour)}:${pad(minute)}`, endTime: hour >= 23 ? '23:59' : `${pad(hour + 1)}:${pad(minute)}` }
      : { date: toDateStr(d) }
    if (modal && modal.mode !== 'view') { setPick({ ...slot, seq: Date.now() }); return }
    openModal({ mode: 'new', choose: true, defaults: hour !== undefined ? { ...slot, allDay: false } : slot })
  }
  // "Nieuw" / spatie: keuzestap, begint in weekweergave; de agenda volgt zodra je een dag kiest
  const openFresh = () => {
    if (modal) return
    openModal({ mode: 'new', choose: true, defaults: { date: toDateStr(current) } })
    if (!isMobile && view !== 'week') setView('week')
  }
  // Plusje bij een dagdeel-blok: direct een taak in dat dagdeel
  const openDaypartTask = (d, dp) => {
    if (modal) return
    openModal({ mode: 'new', kind: 'task', defaults: { date: toDateStr(d), allDay: true, daypart: dp } })
  }

  // Spatie (niet in een invoerveld/knop, geen andere popup open) = Nieuw
  useEffect(() => {
    if (isMobile || hideToolbar) return
    const onKey = (e) => {
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target
      if (t?.closest?.('input, textarea, select, button, [contenteditable="true"], [role="button"], [role="tab"], [role="slider"]')) return
      if (modal || lessonDetail || document.querySelector('.modal-overlay')) return
      e.preventDefault()
      openFresh()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const openEditEvent = (ev, e) => {
    e?.stopPropagation()
    if (modal) return
    // Geïmporteerde items (Google / MyX): eigen popup met aanpassingen bovenop de feed
    if (ev.external) { openModal({ mode: 'view', event: ev }); return }
    openModal({ mode: 'edit', event: ev })
  }

  // ─── Slepen: events en taken verplaatsen ─────────────────────────────
  // Getimede items volgen de pointer in het rooster (per kwartier, ook naar een andere dag).
  // Hele-dag-/dagdeel-taken wisselen van dag; laat je ze in het rooster los, dan krijgen ze die tijd.
  // Een taak naar de DAG-strook (of de dagkoppen) = tijd eraf. Routines/herhalende events: alleen de tijd.
  const gridRef = useRef(null)     // het 24-uursvlak van het getoonde rooster
  const gridDaysRef = useRef([])   // de dagen van dat rooster
  const dragRef = useRef(null)
  const [, bumpDrag] = useState(0)
  const { drag, bind } = usePointerDrag({
    onStart: (it, d) => {
      // Waar in het blok je het pakte, zodat het niet verspringt
      const r = gridRef.current?.getBoundingClientRect()
      it.grab = it.mode === 'timed' && r ? Math.max(0, Math.min(it.dur, ((d.y0 - r.top) / HOUR_H) * 60 - it.evStart)) : 15
    },
    onDrop: (it, d) => moveItem(it, dropTarget(it, d)),
  })
  dragRef.current = drag
  const dragBind = (desc) => (desc ? bind(desc) : {})
  const isDragSrc = (key) => drag?.item.key === key

  const dropTarget = (it, d) => {
    const g = gridRef.current, days = gridDaysRef.current
    if (!g || !d || !days.length) return null
    const r = g.getBoundingClientRect()
    const N = days.length
    const colW = (r.width - TIME_COL) / N
    const di = it.lockDay ? it.di : Math.max(0, Math.min(N - 1, Math.floor((d.x - r.left - TIME_COL) / colW)))
    if (!days[di]) return null
    const dayStr = toDateStr(days[di])
    const sr = scrollRef.current?.getBoundingClientRect()
    const inStrip = !!d.el?.closest?.('[data-tl-strip]') || (sr && d.y < sr.top)
    const isTask = it.kind === 'task'
    if (!isTask && it.mode === 'day') return { di, dayStr, allDay: true }
    if (inStrip) return isTask ? { di, dayStr, allDay: true } : null // een getimed event blijft getimed
    const minStart = isTask ? 0 : 15 // event om 00:00 zou als hele dag gaan gelden
    let start = Math.round((((d.y - r.top) / HOUR_H) * 60 - it.grab) / 15) * 15
    start = Math.max(minStart, Math.min(24 * 60 - it.dur, start))
    return { di, dayStr, allDay: false, start, end: start + it.dur }
  }

  const hmStr = (m) => (m >= 24 * 60 ? '23:59' : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`)
  const shiftDay = (ds, n) => { const x = new Date(ds + 'T00:00:00'); x.setDate(x.getDate() + n); return toDateStr(x) }
  const moveItem = async (it, t) => {
    if (!t) return
    const delta = Math.round((new Date(t.dayStr + 'T00:00:00') - new Date(it.dayStr + 'T00:00:00')) / 86400000)
    if (it.kind === 'task') {
      const task = it.data
      const patch = {}
      if (!task.recurrence && delta && task.date) {
        patch.date = shiftDay(task.date, delta)
        if (task.end_date) patch.end_date = shiftDay(task.end_date, delta)
      }
      if (t.allDay) {
        if (task.start_time || task.time) Object.assign(patch, { time: null, start_time: null, end_time: null })
      } else {
        const st = hmStr(t.start), en = hmStr(t.end)
        if (st !== (task.start_time || task.time || '').slice(0, 5) || en !== (task.end_time || '').slice(0, 5))
          Object.assign(patch, { time: st, start_time: st, end_time: en })
        if (it.mode === 'day') {
          patch.duration_minutes = t.end - t.start
          if (task.daypart) patch.daypart = null
        }
      }
      if (!Object.keys(patch).length) return
      setTaskPatch(p => ({ ...p, [task.id]: patch }))
      const { error } = await supabase.from('tasks').update(patch).eq('id', task.id)
      if (error) {
        console.warn('[taak verplaatsen]', error.message)
        setTaskPatch(p => { const n = { ...p }; delete n[task.id]; return n })
      }
      window.dispatchEvent(new Event('refreshTasks'))
      return
    }
    const ev = it.data
    const s0 = new Date(ev.start_time), e0 = new Date(ev.end_time)
    let s, e
    if (it.mode === 'day') {
      if (!delta) return
      s = new Date(s0); s.setDate(s.getDate() + delta)
      e = new Date(e0); e.setDate(e.getDate() + delta)
    } else {
      // Herhalend: de reeks houdt haar begindatum, alleen de tijd verandert
      s = ev.recurrence ? new Date(s0) : new Date(t.dayStr + 'T00:00:00')
      s.setHours(Math.floor(t.start / 60), t.start % 60, 0, 0)
      e = new Date(s.getTime() + (e0 - s0))
    }
    if (s.getTime() === s0.getTime()) return
    const patch = { start_time: s.toISOString(), end_time: e.toISOString() }
    setEvents(list => list.map(x => (x.id === ev.id ? { ...x, ...patch } : x)))
    const { error } = ev.external
      ? await saveOverride(ev, { ...patch, all_day: it.mode === 'day' })
      : await supabase.from('calendar_events').update(patch).eq('id', ev.id)
    if (error) console.warn('[event verplaatsen]', error.message)
    if (!ev.external) fetchEvents()
  }

  // Automatisch scrollen als je met een item bij de boven- of onderrand van het rooster komt
  useEffect(() => {
    if (!drag) return
    const id = setInterval(() => {
      const el = scrollRef.current, p = dragRef.current
      if (!el || !p) return
      const r = el.getBoundingClientRect()
      const strip = el.querySelector('[data-tl-strip]')
      const top = strip ? strip.getBoundingClientRect().bottom : r.top
      const dy = p.y > top && p.y < top + 36 ? -12 : p.y > r.bottom - 36 && p.y < r.bottom + 40 ? 12 : 0
      if (dy) { el.scrollTop += dy; bumpDrag(n => n + 1) }
    }, 16)
    return () => clearInterval(id)
  }, [!!drag]) // eslint-disable-line react-hooks/exhaustive-deps

  const navigate = (dir) => {
    const d = new Date(current)
    if (view === 'day') d.setDate(d.getDate() + dir)
    else if (view === 'week') d.setDate(d.getDate() + dir * 7)
    else d.setMonth(d.getMonth() + dir)
    setCurrent(d)
    onDateChange?.(d)
  }

  const headerLabel = () => {
    if (view === 'day') return `${DAYS_FULL[current.getDay()]} ${current.getDate()} ${MONTHS_FULL[current.getMonth()]} ${current.getFullYear()}`
    if (view === 'week') {
      const days = getWeekDays(current)
      const first = days[0], last = days[6]
      if (first.getMonth() === last.getMonth())
        return `${MONTHS_FULL[first.getMonth()]} ${first.getFullYear()}`
      return `${MONTHS_SHORT[first.getMonth()]} – ${MONTHS_SHORT[last.getMonth()]} ${last.getFullYear()}`
    }
    return `${MONTHS_FULL[current.getMonth()]} ${current.getFullYear()}`
  }

  // Sleepbaar getimed event (niet: over meerdere dagen)
  const eventDrag = (item, ev, di, d, color, title) => {
    const s = new Date(ev.start_time), en = new Date(ev.end_time)
    if (!isSameDay(s, en)) return null
    return { key: item.key, kind: 'event', mode: 'timed', data: ev, di, dayStr: toDateStr(d), evStart: item.evStart, evEnd: item.evEnd,
      dur: Math.max(15, Math.round((en - s) / 60000)), lockDay: !!ev.recurrence, title, color }
  }

  // ─── TIME GRID (day + week) ───────────────────────────────────────────
  const TimeGrid = ({ days, hideHeader = false }) => {
    const nowMins = now.getHours() * 60 + now.getMinutes()
    const nowTop = (nowMins / 60) * HOUR_H
    const showNowLine = days.some(d => isSameDay(d, now))
    const isDay = days.length === 1
    const N = days.length
    gridDaysRef.current = days
    const tgt = drag ? dropTarget(drag.item, drag) : null

    // LIVE-scan over de meegegeven dag én elke dag met een opgelicht item (bv. rijles za + zo).
    // De kolommen met treffers worden tijdens het tekenen verzameld; de scan staat daarom onderaan.
    const liveCols = new Set()
    if (liveDay) { const i = days.findIndex(d => toDateStr(d) === liveDay.ds); if (i >= 0) liveCols.add(i) }

    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, position: 'relative' }}>

        {/* Day header row */}
        {!hideHeader && (
          <div style={{
            display: 'grid',
            gridTemplateColumns: `${TIME_COL}px repeat(${N}, minmax(0, 1fr))`,
            borderBottom: '1px solid var(--c-border)',
            flexShrink: 0,
          }}>
            <div />
            {days.map((d, i) => {
              const isToday = isSameDay(d, now)
              return (
                <div key={i} style={{ padding: '8px 6px', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', letterSpacing: '0.06em', color: isToday ? 'var(--accent)' : 'var(--c-text-3)', marginBottom: '4px', textTransform: 'uppercase', fontWeight: isToday ? 700 : 500 }}>
                    {DAYS_SHORT[d.getDay()]}
                  </div>
                  <div
                    onClick={() => { if (!isDay) { setCurrent(d); setView('day') } }}
                    style={{ width: isDay ? '36px' : '28px', height: isDay ? '36px' : '28px', borderRadius: '50%', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', background: isToday ? 'var(--accent)' : 'transparent', color: isToday ? 'var(--on-accent)' : 'var(--c-text)', fontSize: isDay ? '18px' : '14px', fontWeight: isToday ? 700 : 500, cursor: isDay ? 'default' : 'pointer', transition: 'background 0.15s', boxShadow: isToday ? '0 0 12px color-mix(in srgb, var(--accent) 40%, transparent)' : 'none' }}>
                    {d.getDate()}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Scrollable grid body — all-day strip is sticky inside this scroller */}
        <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', position: 'relative' }}>

          {/* All-day events strip — sticky inside scrollRef so it works regardless of outer layout */}
          {(() => {
            // Meerdaagse items (taak met einddatum, eigen hele-dag-item over meerdere dagen) als één
            // doorlopende balk bovenin; de rest per dag eronder.
            const dayStrs = days.map(toDateStr)
            const first = dayStrs[0], last = dayStrs[dayStrs.length - 1]
            const spanEvent = ev => !ev.recurrence && isAllDayEvent(ev) && toDateStr(new Date(ev.start_time)) !== toDateStr(new Date(ev.end_time))
            const spanTask = t => isMultiDay(t) && !t.start_time && !t.time
            const draftSpans = draft?.allDay && !isSameDay(draft.start, draft.end)
            const spans = [
              ...(draftSpans ? [{ key: 'draft', kind: 'draft', from: toDateStr(draft.start), to: toDateStr(draft.end), color: draft.color, title: draft.title }] : []),
              ...events.filter(ev => !ev.description?.startsWith('pmt:') && (showHidden || !ev.hidden) && spanEvent(ev)).map(ev => ({
                key: ev.id, kind: 'event', from: toDateStr(new Date(ev.start_time)), to: toDateStr(new Date(ev.end_time)),
                color: categoryColor(eventCategory(ev)), title: `${ev.hidden ? '🙈 ' : ''}${eventDisplay(ev).title}${ev.edited ? ' ✎' : ''}`, onClick: e => openEditEvent(ev, e),
              })),
              ...(tasks || []).filter(t => spanTask(t) && !t.completed).map(t => ({
                key: `task-span-${t.id}`, kind: 'task', from: t.date, to: t.end_date,
                color: categoryColor(taskCategory(t)), title: t.title, onClick: e => { e.stopPropagation(); onViewDetail ? onViewDetail(t) : onEditTask?.(t) },
              })),
            ].filter(sp => sp.from <= last && sp.to >= first).map(sp => ({
              ...sp,
              s: Math.max(0, dayStrs.findIndex(d => d >= sp.from)),
              e: (() => { let i = dayStrs.length - 1; while (i > 0 && dayStrs[i] > sp.to) i--; return i })(),
              cutLeft: sp.from < first, cutRight: sp.to > last,
            })).sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s))
            // Banen: elke balk in de eerste baan waar hij niet overlapt
            const laneEnds = []
            for (const sp of spans) {
              let lane = laneEnds.findIndex(end => end < sp.s)
              if (lane === -1) { lane = laneEnds.length; laneEnds.push(sp.e) } else laneEnds[lane] = sp.e
              sp.lane = lane
            }
            const lanes = laneEnds.length

            const allDayByDay = days.map(d => {
              const dayStr = toDateStr(d), di = days.indexOf(d)
              const allDayEvs = getEventsForDay(d).filter(ev => isAllDayEvent(ev) && !spanEvent(ev)).map(ev => {
                const color = categoryColor(eventCategory(ev))
                const title = `${ev.hidden ? '🙈 ' : ''}${eventDisplay(ev).title}`
                return {
                  kind: 'event', key: ev.id, color, title, edited: ev.edited, onClick: e => openEditEvent(ev, e),
                  // Eigen hele-dag-item van één dag: naar een andere dag te slepen
                  drag: !ev.external && !ev.recurrence ? { key: `ad-ev-${ev.id}-${di}`, kind: 'event', mode: 'day', data: ev, di, dayStr, dur: 60, title, color } : null,
                }
              })
              const allDayLes = getMagisterLessonsForDay(d).filter(les => {
                const s = new Date(les.start)
                return s.getHours() === 0 && s.getMinutes() === 0
              }).map((les, i) => {
                const isSomtoday = les._source === 'somtoday'
                const somtodayColor = (() => { try { return localStorage.getItem('somtoday_lesson_color') || '#FACC15' } catch { return '#FACC15' } })()
                const color = (les.uitgevallen || les.cancelled) ? 'var(--c-danger)' : isSomtoday ? somtodayColor : categoryColor('school')
                const title = les.vak || les.description || les.title || 'Les'
                return { kind: 'lesson', key: `les-allday-${i}`, color, title, onClick: e => { e.stopPropagation(); setLessonDetail(les) } }
              })
              // Taken zonder tijd (hele dag / dagdeel) + routines op deze dag
              const allDayTasks = getTasksForDay(d)
                .filter(t => !t.start_time && !t.time && !spanTask(t) && !t.daypart)
                .map(t => {
                  const color = categoryColor(taskCategory(t))
                  return {
                    kind: 'task', key: `task-allday-${t.id}`, color, done: !t.recurrence && t.completed,
                    title: `${t.recurrence ? '🔁 ' : ''}${t.completed ? '✓ ' : ''}${t.title}`,
                    onClick: e => { e.stopPropagation(); onViewDetail ? onViewDetail(t) : onEditTask?.(t) },
                    drag: !t.recurrence ? { key: `ad-task-${t.id}-${di}`, kind: 'task', mode: 'day', data: t, di, dayStr, dur: t.duration_minutes >= 15 ? t.duration_minutes : 60, title: t.title, color } : null,
                  }
                })
              const draftItem = draft?.allDay && !draftSpans && draftOnDay(d)
                ? [{ kind: 'draft', key: 'draft', color: draft.color, title: draft.title, onClick: undefined }] : []
              return [...draftItem, ...allDayEvs, ...allDayLes, ...allDayTasks]
            })
            if (!spans.length && allDayByDay.every(arr => arr.length === 0)) return null
            return (
              <div data-tl-strip="" style={{ display: 'grid', gridTemplateColumns: `${TIME_COL}px repeat(${N}, minmax(0, 1fr))`, rowGap: 2, borderBottom: '1px solid var(--c-border)', padding: '4px 0', position: 'sticky', top: 0, zIndex: 15, background: 'var(--c-surface-solid)', maxHeight: 92, overflowY: 'auto' }}>
                <div style={{ gridColumn: 1, gridRow: `1 / span ${lanes + 1}`, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 8 }}>
                  <span style={{ fontSize: 9, color: 'var(--c-text-3)', letterSpacing: '0.06em', textTransform: 'uppercase', userSelect: 'none' }}>dag</span>
                </div>
                {spans.map(sp => (
                  <div key={sp.key} onClick={sp.onClick} title={sp.title}
                    style={{ gridColumn: `${sp.s + 2} / ${sp.e + 3}`, gridRow: sp.lane + 1, margin: '0 2px', minWidth: 0,
                      fontSize: 10, fontWeight: 600, padding: '2px 6px', cursor: sp.onClick ? 'pointer' : 'default',
                      borderRadius: `${sp.cutLeft ? 0 : 4}px ${sp.cutRight ? 0 : 4}px ${sp.cutRight ? 0 : 4}px ${sp.cutLeft ? 0 : 4}px`,
                      background: `color-mix(in srgb, ${sp.color} 16%, var(--c-surface-solid))`,
                      borderLeft: sp.cutLeft ? 'none' : `3px solid ${sp.color}`, color: `color-mix(in srgb, ${sp.color} 60%, white)`,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      ...(sp.kind === 'draft' ? { outline: `1px dashed ${sp.color}`, outlineOffset: -1 } : {}) }}>
                    {sp.cutLeft ? '‹ ' : ''}{sp.title}{sp.cutRight ? ' ›' : ''}
                  </div>
                ))}
                {allDayByDay.map((items, di) => (
                  <div key={di} style={{ gridColumn: di + 2, gridRow: lanes + 1, padding: '0 2px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    {items.map(item => (
                      <div key={item.key} onClick={item.onClick} {...dragBind(item.drag)} className={item.drag && isDragSrc(item.drag.key) ? 'is-drag-src' : undefined}
                        style={{ fontSize: 10, fontWeight: 600, padding: '2px 6px', borderRadius: 4, cursor: item.onClick ? 'pointer' : 'default', background: `color-mix(in srgb, ${item.color} 16%, var(--c-surface-solid))`, borderLeft: `3px solid ${item.color}`, color: `color-mix(in srgb, ${item.color} 60%, white)`, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          ...(item.done ? { opacity: 0.55, textDecoration: 'line-through' } : {}),
                          ...(item.kind === 'draft' ? { border: `1px dashed ${item.color}`, borderLeft: `3px solid ${item.color}`, opacity: 0.9 } : {}) }}>
                        {item.title}{item.edited ? ' ✎' : ''}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )
          })()}

          <div ref={gridRef} style={{ position: 'relative', height: `${24 * HOUR_H}px` }}>

            {/* Slepen: waar het item terechtkomt */}
            {tgt && !tgt.allDay && (
              <div aria-hidden="true" style={{
                position: 'absolute', zIndex: 25, pointerEvents: 'none', boxSizing: 'border-box', borderRadius: 8, padding: '4px 6px',
                top: (tgt.start / 60) * HOUR_H, height: Math.max(22, ((tgt.end - tgt.start) / 60) * HOUR_H - 2),
                left: `calc(${TIME_COL}px + (100% - ${TIME_COL}px) * ${tgt.di / N} + 2px)`, width: `calc((100% - ${TIME_COL}px) / ${N} - 6px)`,
                border: `1.5px dashed ${drag.item.color}`, background: `color-mix(in srgb, ${drag.item.color} 24%, var(--c-surface-solid))`,
                boxShadow: `0 8px 24px rgba(0,0,0,0.35), 0 0 0 3px color-mix(in srgb, ${drag.item.color} 15%, transparent)`,
                color: `color-mix(in srgb, ${drag.item.color} 60%, white)`, fontSize: 11, fontWeight: 700, overflow: 'hidden',
              }}>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{drag.item.title}</div>
                <div style={{ fontSize: 10, fontWeight: 600, opacity: 0.9, fontVariantNumeric: 'tabular-nums' }}>{hmStr(tgt.start)} – {hmStr(tgt.end)}</div>
              </div>
            )}
            {tgt && tgt.allDay && N > 1 && (
              <div aria-hidden="true" style={{
                position: 'absolute', top: 0, height: '100%', zIndex: 0, pointerEvents: 'none',
                left: `calc(${TIME_COL}px + (100% - ${TIME_COL}px) * ${tgt.di / N})`, width: `calc((100% - ${TIME_COL}px) / ${N})`,
                background: 'color-mix(in srgb, var(--accent) 9%, transparent)', boxShadow: 'inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 40%, transparent)',
              }} />
            )}

            {/* Today column highlight */}
            {days.map((d, di) => isSameDay(d, now) && N > 1 && (
              <div key={`today-col-${di}`} style={{
                position: 'absolute', top: 0, height: '100%',
                left: `calc(${TIME_COL}px + ${di} * (100% - ${TIME_COL}px) / ${N})`,
                width: `calc((100% - ${TIME_COL}px) / ${N})`,
                background: 'color-mix(in srgb, var(--accent) 5%, transparent)',
                borderLeft: '1px solid color-mix(in srgb, var(--accent) 14%, transparent)',
                borderRight: '1px solid color-mix(in srgb, var(--accent) 14%, transparent)',
                pointerEvents: 'none', zIndex: 0,
              }} />
            ))}

            {/* Hour lines + labels */}
            {Array.from({ length: 24 }, (_, h) => (
              <React.Fragment key={h}>
                <div style={{ position: 'absolute', top: `${h * HOUR_H}px`, left: 0, width: `${TIME_COL}px`, height: `${HOUR_H}px`, display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', paddingRight: '10px', boxSizing: 'border-box', pointerEvents: 'none', transform: h === 0 ? 'none' : 'translateY(-8px)' }}>
                  <span style={{ fontSize: '10px', color: 'var(--c-text-3)', fontVariantNumeric: 'tabular-nums', lineHeight: 1, userSelect: 'none' }}>
                    {/* verberg het uurlabel als de rode nu-pill er overheen valt */}
                    {h === 0 || (showNowLine && Math.abs(nowMins - h * 60) < 15) ? '' : `${pad(h)}:00`}
                  </span>
                  {quarterSlots && !(showNowLine && Math.abs(nowMins - (h * 60 + 30)) < 15) && (
                    <span style={{ position: 'absolute', top: HOUR_H / 2, right: 10, fontSize: '9px', color: 'var(--c-text-3)', opacity: 0.55, fontVariantNumeric: 'tabular-nums', lineHeight: 1, userSelect: 'none' }}>
                      :30
                    </span>
                  )}
                </div>
                <div style={{ position: 'absolute', top: `${h * HOUR_H}px`, left: `${TIME_COL}px`, right: 0, height: `${HOUR_H}px`, borderTop: '1px solid rgba(255,255,255,0.045)', display: 'grid', gridTemplateColumns: `repeat(${N}, minmax(0, 1fr))` }}>
                  {days.map((d, di) => (
                    <div key={di}
                      onClick={e => {
                        // Hoge vakken: klik snapt naar het kwartier
                        if (!quarterSlots) return openNew(d, h)
                        const q = Math.min(3, Math.floor((e.nativeEvent.offsetY / HOUR_H) * 4))
                        openNew(d, h, q * 15)
                      }}
                      style={{ borderLeft: di > 0 ? '1px solid rgba(255,255,255,0.035)' : 'none', cursor: 'pointer', backgroundImage: slotBackground(HOUR_H) }}
                    />
                  ))}
                </div>
              </React.Fragment>
            ))}

            {/* Live preview van ItemModal: gestippeld blok op de gekozen tijd */}
            {draft && !draft.allDay && days.map((d, di) => {
              if (!draftOnDay(d)) return null
              const s = draft.start, e = draft.end
              const multi = !isSameDay(s, e)
              // Taak: zelfde tijdslot elke dag. Event: loopt door van begin tot eind.
              const startMins = draft.kind === 'task' || isSameDay(d, s) ? s.getHours() * 60 + s.getMinutes() : 0
              const endMins = draft.kind === 'task' || !multi ? e.getHours() * 60 + e.getMinutes() : isSameDay(d, e) ? e.getHours() * 60 + e.getMinutes() : 24 * 60
              const top = (startMins / 60) * HOUR_H
              const height = Math.max(22, ((Math.max(endMins, startMins + 15) - startMins) / 60) * HOUR_H - 2)
              return (
                <div key={`draft-${di}`} aria-hidden="true" style={{
                  position: 'absolute', top, height, zIndex: 6, pointerEvents: 'none', borderRadius: 8, padding: '4px 6px',
                  left: `calc(${TIME_COL}px + (100% - ${TIME_COL}px) * ${di / N} + 2px)`, width: `calc((100% - ${TIME_COL}px) / ${N} - 6px)`,
                  border: `1.5px dashed ${draft.color}`, background: `color-mix(in srgb, ${draft.color} 14%, transparent)`,
                  color: `color-mix(in srgb, ${draft.color} 70%, white)`, fontSize: 11, fontWeight: 700, boxSizing: 'border-box',
                }}>
                  <div style={{ overflow: 'hidden', height: '100%' }}>
                    {draft.title}
                    <div style={{ fontSize: 10, fontWeight: 500, opacity: 0.85 }}>{fmtTime(s)} – {fmtTime(e)}</div>
                  </div>
                  {/* Reistijd in de preview: lichte gestreepte strook erboven/eronder */}
                  {draft.travelBefore > 0 && isSameDay(d, s) && <div style={{ ...travelStyle(draft.color, 'top', (draft.travelBefore / 60) * HOUR_H), position: 'absolute', left: -1.5, right: -1.5, bottom: '100%' }}>🚗 {draft.travelBefore} min</div>}
                  {draft.travelAfter > 0 && isSameDay(d, e) && <div style={{ ...travelStyle(draft.color, 'bottom', (draft.travelAfter / 60) * HOUR_H), position: 'absolute', left: -1.5, right: -1.5, top: '100%' }}>🚗 {draft.travelAfter} min</div>}
                </div>
              )
            })}

            {/* Hypex Live: tijdvak + voorstel ("spook-blok") dat je kunt accepteren of weigeren */}
            {liveHL?.slot && days.map((d, di) => {
              if (toDateStr(d) !== liveHL.ds) return null
              const toMins = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + (m || 0) }
              const sm = toMins(liveHL.slot.start), em = Math.max(sm + 15, toMins(liveHL.slot.end))
              const p = liveHL.proposal
              return (
                <div key={`live-slot-${liveHL.at}`} className="hl-slot" style={{
                  top: (sm / 60) * HOUR_H, height: Math.max(26, ((em - sm) / 60) * HOUR_H - 2),
                  left: `calc(${TIME_COL}px + (100% - ${TIME_COL}px) * ${di / N} + 2px)`, width: `calc((100% - ${TIME_COL}px) / ${N} - 6px)`,
                }}>
                  <div className="hl-slot-label">{p ? 'VOORSTEL' : 'TIJDVAK'} · {liveHL.slot.start}–{liveHL.slot.end}</div>
                  {p && <div className="hl-slot-title">{p.title}</div>}
                  {p && (
                    <div className="hl-slot-actions">
                      <button type="button" onClick={e => { e.stopPropagation(); acceptProposal() }}>Accepteren</button>
                      <button type="button" className="is-ghost" onClick={e => { e.stopPropagation(); rejectProposal() }}>Weigeren</button>
                    </div>
                  )}
                </div>
              )
            })}

            {/* Events + Lessons + Tasks per day, with overlap layout */}
            {days.map((d, di) => {
              const colEvents = getEventsForDay(d)
              const colTasks = getTasksForDay(d)
              const colLessons = getMagisterLessonsForDay(d)
              const colWorkShifts = getWorkShiftsForDay(d)

              // Build unified item list for overlap computation
              const allItems = [
                ...colWorkShifts.map((sh, si) => {
                  // Over middernacht: op de begindag tot 24:00, op de volgende dag (staartje) vanaf 00:00
                  const night = crossesMidnight(sh.start, sh.end)
                  const startMins = sh._tail ? 0 : timeStrToMins(sh.start)
                  const endMins = sh._tail ? timeStrToMins(sh.end) : night ? 24 * 60 : Math.max(startMins + 30, timeStrToMins(sh.end))
                  return { type: 'work', key: `work-${di}-${si}`, startMins, endMins, data: sh }
                }),
                ...colLessons.filter(les => {
                  const s = new Date(les.start)
                  return !(s.getHours() === 0 && s.getMinutes() === 0)
                }).map((les, li) => {
                  const s = new Date(les.start), en = new Date(les.einde || les.end || les.start)
                  const startMins = s.getHours()*60 + s.getMinutes()
                  const endMins = Math.max(startMins + 30, en.getHours()*60 + en.getMinutes())
                  return { type: 'lesson', key: `les-${di}-${li}`, startMins, endMins, data: les }
                }),
                ...colEvents.filter(ev => !isAllDayEvent(ev)).map(ev => {
                  // Alleen het deel dat op deze dag valt (bv. 15:30–01:00: vandaag 15:30–24:00, morgen 00:00–01:00).
                  // Herhalend: dezelfde tijden, verplaatst naar deze dag.
                  let s = new Date(ev.start_time), en = new Date(ev.end_time)
                  if (ev.recurrence && !minutesOnDay(s, en, d)) {
                    const s2 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), s.getHours(), s.getMinutes())
                    en = new Date(s2.getTime() + (en - s)); s = s2
                  }
                  const part = minutesOnDay(s, en, d)
                  if (!part) return null
                  const evStart = Math.min(part.start, 24 * 60 - 30)
                  const evEnd = Math.min(24 * 60, Math.max(evStart + 30, part.end))
                  // Reistijd hoort bij het blok: neemt ook ruimte in naast andere items (heen alleen op de begindag, terug op de einddag)
                  const tb = part.fromPrev ? 0 : Math.min(evStart, ev.travel_before || 0), ta = part.toNext ? 0 : Math.min(24 * 60 - evEnd, ev.travel_after || 0)
                  return { type: 'event', key: `ev-${ev.id}`, startMins: evStart - tb, endMins: evEnd + ta, tb, ta, evStart, evEnd, fromPrev: part.fromPrev, toNext: part.toNext, data: ev }
                }).filter(Boolean),
                // Taken met een dagdeel (zonder tijd): één compact blok per dagdeel (zie plaatsing hieronder)
                ...Object.entries(colTasks
                  .filter(t => !t.start_time && !t.time && t.daypart && DAYPART_RANGE[t.daypart] && !(isMultiDay(t)))
                  .reduce((g, t) => { (g[t.daypart] ||= []).push(t); return g }, {}))
                  .map(([dp, list]) => ({ type: 'daypart', key: `dp-${di}-${dp}`, startMins: DAYPART_RANGE[dp][0], endMins: DAYPART_RANGE[dp][1], data: { dp, list } })),
                ...colTasks.filter(task => task.start_time || task.time).map(task => {
                  const timeStr = task.start_time || task.time
                  const startMins = timeStrToMins(timeStr)
                  // Eindtijd vóór de begintijd = loopt door na middernacht: hier tot 24:00
                  const endMins = task.end_time ? (crossesMidnight(timeStr.slice(0, 5), task.end_time.slice(0, 5)) ? 24 * 60 : timeStrToMins(task.end_time)) : Math.min(24 * 60, startMins + (task.duration_minutes >= 5 ? task.duration_minutes : 60))
                  // Reistijd hoort bij het blok (zoals bij events)
                  const tb = Math.min(startMins, task.travel_before || 0), ta = Math.min(24 * 60 - endMins, task.travel_after || 0)
                  return { type: 'task', key: `task-${task.id}`, startMins: startMins - tb, endMins: endMins + ta, tb, ta, evStart: startMins, evEnd: endMins, data: task }
                }),
              ]

              // Dagdeel-blokken: zo hoog als hun inhoud, in het eerste vrije gat binnen het dagdeel.
              // Past het nergens, dan doet het mee in de naast-elkaar-indeling zoals andere items.
              const busy = allItems.filter(it => it.type !== 'daypart').sort((a, b) => a.startMins - b.startMins)
              const placed = []
              const flow = allItems.filter(it => {
                if (it.type !== 'daypart') return true
                const px = DP_HEAD_PX + it.data.list.length * DP_ROW_PX + DP_PAD_PX
                const need = Math.ceil((px / HOUR_H) * 60)
                const [rs, re] = DAYPART_RANGE[it.data.dp]
                let cursor = rs, at = null
                for (const b of busy) {
                  if (b.endMins <= rs || b.startMins >= re) continue
                  if (b.startMins - cursor >= need) { at = cursor; break }
                  cursor = Math.max(cursor, b.endMins)
                }
                if (at === null && re - cursor >= need) at = cursor
                it.data.px = px
                if (at !== null) { placed.push({ ...it, startMins: at, endMins: at + need, _col: 0, _colTotal: 1 }); return false }
                it.startMins = rs; it.endMins = rs + need
                return true
              })
              const laid = [...layoutOverlaps(flow), ...placed]

              return (
                <React.Fragment key={`col-${di}`}>
                  {laid.map(item => {
                    const top = (item.startMins / 60) * HOUR_H
                    const height = Math.max(22, ((item.endMins - item.startMins) / 60) * HOUR_H - 2)
                    const showDetail = height >= 36
                    // Position within this day column, with sub-column for overlaps
                    const dayFrac = 1 / N
                    const subFrac = dayFrac / item._colTotal
                    // Fracties van de dagkolommen-breedte (100% − tijdkolom), niet van de hele breedte
                    const leftFrac = (di + item._col / item._colTotal) * dayFrac
                    const leftStyle = `calc(${TIME_COL}px + (100% - ${TIME_COL}px) * ${leftFrac})`
                    const widthStyle = `calc((100% - ${TIME_COL}px) * ${subFrac} - 4px)`
                    const isLive = liveMatch(item)
                    if (isLive && liveDay) liveCols.add(di)
                    const isHL = (highlightKey && getItemHighlightKey(item) === highlightKey) || isLive
                    const hlStyle = isLive ? { outline: '2px solid #3fd0ff', outlineOffset: '1px', boxShadow: '0 0 0 4px rgba(63,208,255,0.18), 0 0 20px rgba(63,208,255,0.35)', zIndex: 20, opacity: 1, animation: 'hl-pop 0.5s ease-in-out 0.3s 2' } : isHL ? { outline: '2px solid rgba(255,255,255,0.9)', outlineOffset: '1px', boxShadow: '0 0 0 4px rgba(255,255,255,0.18), 0 0 18px rgba(255,255,255,0.25)', zIndex: 20, opacity: 1 } : {}

                    if (item.type === 'work') {
                      const sh = item.data
                      return (
                        <div key={item.key} ref={isHL ? highlightRef : undefined} data-hl={isHL ? '1' : undefined} style={blockStyle(WORK, { top: `${top}px`, height: `${height}px`, left: leftStyle, width: widthStyle, zIndex: 1, cursor: 'default', ...hlStyle })}>
                          <div style={blockTitle(WORK)}>
                            Jumbo
                          </div>
                          {showDetail && (
                            <div style={blockMeta(WORK)}>
                              {sh.start} – {sh.end}{sh.label ? ` · ${sh.label}` : ''}
                            </div>
                          )}
                        </div>
                      )
                    }

                    if (item.type === 'lesson') {
                      const les = item.data
                      const cancelled = les.uitgevallen || les.cancelled
                      const isSomtoday = les._source === 'somtoday'
                      const somtodayColor = (() => { try { return localStorage.getItem('somtoday_lesson_color') || '#FACC15' } catch { return '#FACC15' } })()
                      const baseColor = isSomtoday ? somtodayColor : categoryColor('school')
                      const color = cancelled ? 'var(--c-danger)' : baseColor
                      const lesTitle = les.vak || les.description || les.title || 'Les'
                      const teachers = isSomtoday
                        ? (les.teachers || []).filter(t => t !== les.title)
                        : null
                      const subLabel = [
                        les.lokaal || les.location,
                        les.docent || (teachers ? teachers.join(', ') : les.teachers?.join(', ')),
                      ].filter(Boolean).join(' · ')
                      return (
                        <div key={item.key}
                          ref={isHL ? highlightRef : undefined} data-hl={isHL ? '1' : undefined}
                          onClick={e => { e.stopPropagation(); setLessonDetail(les) }}
                          {...kbdClick(`Les ${lesTitle}`, e => { e.stopPropagation(); setLessonDetail(les) })}
                          style={blockStyle(color, { top: `${top}px`, height: `${height}px`, left: leftStyle, width: widthStyle, zIndex: 1, opacity: cancelled ? 0.55 : 1, ...hlStyle })}>
                          <div style={blockTitle(color, { textDecoration: cancelled ? 'line-through' : 'none' })}>
                            {lesTitle}
                          </div>
                          {showDetail && subLabel && (
                            <div style={blockMeta(color)}>
                              {subLabel}
                            </div>
                          )}
                        </div>
                      )
                    }

                    if (item.type === 'event' && (item.tb || item.ta)) {
                      const ev = item.data
                      const s = new Date(ev.start_time), en = new Date(ev.end_time)
                      const color = categoryColor(eventCategory(ev))
                      const disp = eventDisplay(ev)
                      const tbH = (item.tb / 60) * HOUR_H, taH = (item.ta / 60) * HOUR_H
                      const evH = Math.max(20, ((item.evEnd - item.evStart) / 60) * HOUR_H - 2)
                      return (
                        <div key={item.key}
                          ref={isHL ? highlightRef : undefined} data-hl={isHL ? '1' : undefined}
                          {...dragBind(eventDrag(item, ev, di, d, color, disp.title))} className={isDragSrc(item.key) ? 'is-drag-src' : undefined}
                          onClick={e => openEditEvent(ev, e)}
                          {...kbdClick(`${disp.title}, ${fmtTime(s)} tot ${fmtTime(en)}`, e => openEditEvent(ev, e))}
                          title={[disp.title, item.tb ? `${item.tb} min reistijd heen` : '', item.ta ? `${item.ta} min reistijd terug` : ''].filter(Boolean).join(' · ')}
                          style={{ position: 'absolute', top, height: tbH + evH + taH, left: leftStyle, width: widthStyle, marginLeft: 2, zIndex: 2, display: 'flex', flexDirection: 'column', cursor: 'pointer', opacity: ev.hidden ? 0.45 : 1, ...hlStyle }}>
                          {item.tb > 0 && <div style={travelStyle(color, 'top', tbH)}>{tbH >= 13 && <>🚗 {item.tb} min</>}</div>}
                          <div style={blockStyle(color, { position: 'relative', marginLeft: 0, height: evH, flexShrink: 0,
                            ...(item.tb ? { borderTopLeftRadius: 0, borderTopRightRadius: 0 } : {}), ...(item.ta ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : {}) })}>
                            <div style={blockTitle(color)}>
                              {ev.hidden ? '🙈 ' : ''}{disp.title}{ev.edited ? ' ✎' : ''}
                            </div>
                            {evH >= 36 && <div style={blockMeta(color)}>{fmtTime(s)} – {fmtTime(en)}</div>}
                            {evH >= 58 && disp.code && (
                              <div style={{ ...blockMeta(color), fontSize: '9px', letterSpacing: '0.02em', opacity: 0.85 }}>{ev.external ? '↗ ' : ''}{disp.code}</div>
                            )}
                          </div>
                          {item.ta > 0 && <div style={travelStyle(color, 'bottom', taH)}>{taH >= 13 && <>🚗 {item.ta} min</>}</div>}
                        </div>
                      )
                    }

                    if (item.type === 'event') {
                      const ev = item.data
                      const s = new Date(ev.start_time), en = new Date(ev.end_time)
                      const color = categoryColor(eventCategory(ev))
                      const disp = eventDisplay(ev)
                      return (
                        <div key={item.key}
                          ref={isHL ? highlightRef : undefined} data-hl={isHL ? '1' : undefined}
                          {...dragBind(eventDrag(item, ev, di, d, color, disp.title))} className={isDragSrc(item.key) ? 'is-drag-src' : undefined}
                          onClick={e => openEditEvent(ev, e)}
                          {...kbdClick(`${disp.title}, ${fmtTime(s)} tot ${fmtTime(en)}`, e => openEditEvent(ev, e))}
                          title={[disp.title, disp.code, ev.location].filter(Boolean).join(' · ')}
                          style={blockStyle(color, { top: `${top}px`, height: `${height}px`, left: leftStyle, width: widthStyle, zIndex: 2, opacity: ev.hidden ? 0.45 : 1, ...hlStyle })}>
                          <div style={blockTitle(color)}>
                            {ev.hidden ? '🙈 ' : ''}{disp.title}{ev.edited ? ' ✎' : ''}
                          </div>
                          {showDetail && (
                            <div style={blockMeta(color)}>
                              {fmtTime(s)} – {fmtTime(en)}
                            </div>
                          )}
                          {height >= 58 && disp.code && (
                            <div style={{ ...blockMeta(color), fontSize: '9px', letterSpacing: '0.02em', opacity: 0.85 }}>{ev.external ? '↗ ' : ''}{disp.code}</div>
                          )}
                        </div>
                      )
                    }

                    if (item.type === 'daypart') {
                      const { dp, list, px } = item.data
                      const label = DAYPARTS.find(x => x.id === dp)
                      return (
                        // Alleen kop + taken zijn klikbaar; daarnaast valt een klik door naar het rooster (= nieuw event)
                        <div key={item.key} style={{
                          position: 'absolute', top, height: px, left: leftStyle, width: widthStyle, zIndex: 1, overflow: 'hidden', pointerEvents: 'none',
                          borderRadius: 8, border: '1px dashed var(--c-border-strong)', background: 'color-mix(in srgb, var(--c-text-3) 7%, transparent)',
                          padding: '3px 5px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 2, marginLeft: 2,
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, height: DP_HEAD_PX - 4, flexShrink: 0 }}>
                            <span style={{ flex: 1, minWidth: 0, fontSize: 10, fontWeight: 700, color: 'var(--c-text-3)', letterSpacing: '0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {label?.emoji} {label?.label}{list.length > 1 ? ` · ${list.length}` : ''}
                            </span>
                            <button type="button" onClick={e => { e.stopPropagation(); openDaypartTask(d, dp) }}
                              aria-label={`Taak toevoegen aan ${label?.label?.toLowerCase()} van ${d.getDate()} ${MONTHS_SHORT[d.getMonth()].toLowerCase()}`}
                              title={`Taak toevoegen (${label?.label?.toLowerCase()})`}
                              style={{ pointerEvents: 'auto', flexShrink: 0, width: 16, height: 16, borderRadius: 5, border: '1px solid var(--c-border-strong)', background: 'var(--c-surface-2)', color: 'var(--c-text-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer' }}>
                              <Plus size={11} aria-hidden="true" />
                            </button>
                          </div>
                          {list.map(t => {
                            const c = categoryColor(taskCategory(t))
                            const dk = `dp-task-${t.id}-${di}`
                            // Hypex Live: losse taak in een dagdeel-blok oplichten (+ scan over die dag)
                            const dpLive = !!liveHL?.keys?.has(`task:${t.id}`)
                            if (dpLive && liveDay) liveCols.add(di)
                            return (
                              <div key={t.id} data-hl={dpLive ? '1' : undefined}
                                {...dragBind(!t.recurrence ? { key: dk, kind: 'task', mode: 'day', data: t, di, dayStr: toDateStr(d), dur: t.duration_minutes >= 15 ? t.duration_minutes : 60, title: t.title, color: c } : null)}
                                className={isDragSrc(dk) ? 'is-drag-src' : undefined}
                                onClick={e => { e.stopPropagation(); onViewDetail ? onViewDetail(t) : onEditTask?.(t) }}
                                {...kbdClick(`Taak ${t.title} (${label?.label})`, e => { e.stopPropagation(); onViewDetail ? onViewDetail(t) : onEditTask?.(t) })}
                                title={t.title}
                                style={{ pointerEvents: 'auto', height: DP_ROW_PX - 2, boxSizing: 'border-box', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 11, fontWeight: 600, padding: '0 5px', borderRadius: 5,
                                  background: `color-mix(in srgb, ${c} 16%, var(--c-surface-solid))`, borderLeft: `3px solid ${c}`, color: `color-mix(in srgb, ${c} 60%, white)`,
                                  whiteSpace: 'nowrap', overflow: 'hidden', opacity: t.completed ? 0.55 : 1, textDecoration: t.completed ? 'line-through' : 'none',
                                  ...(dpLive ? { outline: '2px solid #3fd0ff', outlineOffset: '1px', boxShadow: '0 0 14px rgba(63,208,255,0.45)', opacity: 1, animation: 'hl-pop 0.5s ease-in-out 0.3s 2' } : {}) }}>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.recurrence ? '🔁 ' : ''}{t.title}</span>
                                {t.note_id && <NoteProgress noteId={t.note_id} style={{ marginLeft: 'auto', flexShrink: 0 }} />}
                              </div>
                            )
                          })}
                        </div>
                      )
                    }

                    if (item.type === 'task') {
                      const task = item.data
                      const subject = subjects?.find(s => s.id === task.subject_id)
                      const color = task.completed ? 'var(--c-success)' : categoryColor(taskCategory(task))
                      const open = e => { e.stopPropagation(); onViewDetail ? onViewDetail(task) : onEditTask?.(task) }
                      const hm = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`
                      const travel = item.tb || item.ta
                      const tbH = (item.tb / 60) * HOUR_H, taH = (item.ta / 60) * HOUR_H
                      const ownH = travel ? Math.max(20, ((item.evEnd - item.evStart) / 60) * HOUR_H - 2) : height
                      const body = (
                        <>
                          <div style={blockTitle(color, { textDecoration: task.completed ? 'line-through' : 'none' })}>
                            {task.completed ? '✓ ' : ''}{task.title}
                            {task.note_id && <NoteProgress noteId={task.note_id} style={{ marginLeft: 6 }} />}
                          </div>
                          {ownH >= 36 && (
                            <div style={blockMeta(color)}>
                              {hm(item.evStart)} – {hm(item.evEnd)}{subject ? ` · ${subject.name}` : ''}
                            </div>
                          )}
                        </>
                      )
                      const common = {
                        ref: isHL ? highlightRef : undefined, 'data-hl': isHL ? '1' : undefined, onClick: open,
                        ...dragBind({ key: item.key, kind: 'task', mode: 'timed', data: task, di, dayStr: toDateStr(d), evStart: item.evStart, evEnd: item.evEnd, dur: item.evEnd - item.evStart, lockDay: !!task.recurrence, title: task.title, color }),
                        className: isDragSrc(item.key) ? 'is-drag-src' : undefined,
                        ...kbdClick(`Taak ${task.title}`, open),
                      }
                      if (!travel) return (
                        <div key={item.key} {...common}
                          style={blockStyle(color, { top: `${top}px`, height: `${height}px`, left: leftStyle, width: widthStyle, zIndex: 3, opacity: task.completed ? 0.55 : 1, ...hlStyle })}>
                          {body}
                        </div>
                      )
                      return (
                        <div key={item.key} {...common}
                          title={[task.title, item.tb ? `${item.tb} min reistijd heen` : '', item.ta ? `${item.ta} min reistijd terug` : ''].filter(Boolean).join(' · ')}
                          style={{ position: 'absolute', top, height: tbH + ownH + taH, left: leftStyle, width: widthStyle, marginLeft: 2, zIndex: 3, display: 'flex', flexDirection: 'column', cursor: 'pointer', opacity: task.completed ? 0.55 : 1, ...hlStyle }}>
                          {item.tb > 0 && <div style={travelStyle(color, 'top', tbH)}>{tbH >= 13 && <>🚗 {item.tb} min</>}</div>}
                          <div style={blockStyle(color, { position: 'relative', marginLeft: 0, height: ownH, flexShrink: 0,
                            ...(item.tb ? { borderTopLeftRadius: 0, borderTopRightRadius: 0 } : {}), ...(item.ta ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : {}) })}>
                            {body}
                          </div>
                          {item.ta > 0 && <div style={travelStyle(color, 'bottom', taH)}>{taH >= 13 && <>🚗 {item.ta} min</>}</div>}
                        </div>
                      )
                    }

                    return null
                  })}
                </React.Fragment>
              )
            })}

            {/* Current time line */}
            {showNowLine && (
              <div aria-hidden="true" style={{ position: 'absolute', top: `${nowTop}px`, left: 0, right: 0, height: 0, zIndex: 10, pointerEvents: 'none' }}>
                <div style={{ position: 'absolute', left: `${TIME_COL}px`, right: 0, top: -1, height: 2, background: 'var(--c-danger)', boxShadow: '0 0 6px color-mix(in srgb, var(--c-danger) 50%, transparent)' }} />
                <div style={{ position: 'absolute', left: 2, top: -9, height: 18, padding: '0 5px', borderRadius: 5, background: 'var(--c-danger)', color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', fontVariantNumeric: 'tabular-nums' }}>
                  {pad(now.getHours())}:{pad(now.getMinutes())}
                </div>
                <div style={{ position: 'absolute', left: `${TIME_COL - 4}px`, top: -4, width: 8, height: 8, borderRadius: '50%', background: 'var(--c-danger)' }} />
              </div>
            )}
          </div>
        </div>
        {liveDay && [...liveCols].map(i => (
          <div key={`${liveDay.at}-${i}`} className="hl-day" aria-hidden="true"
            style={{ left: `calc(${TIME_COL}px + (100% - ${TIME_COL}px) * ${i} / ${N})`, width: `calc((100% - ${TIME_COL}px) / ${N})` }}>
            <span className="hl-day-label">LIVE</span>
          </div>
        ))}
      </div>
    )
  }

  // ─── MONTH VIEW ──────────────────────────────────────────────────────
  const renderMonthGrid = (monthDate) => {
    const firstDay = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1)
    const lastDay = new Date(monthDate.getFullYear(), monthDate.getMonth()+1, 0)
    const startPad = (firstDay.getDay() + 6) % 7
    const cells = [...Array(startPad).fill(null)]
    for (let d = 1; d <= lastDay.getDate(); d++)
      cells.push(new Date(monthDate.getFullYear(), monthDate.getMonth(), d))
    while (cells.length % 7 !== 0) cells.push(null)
    const key = `${monthDate.getFullYear()}-${monthDate.getMonth()}`
    return (
      <div key={key} ref={el => { monthItemRefs.current[key] = el }} data-month={key}
        style={{ flexShrink: 0 }}>
        {/* Month label */}
        <div style={{ padding: '12px 12px 6px', fontSize: 14, fontWeight: 700, color: 'var(--c-text)', letterSpacing: '0.02em', borderTop: '1px solid var(--c-border)' }}>
          {MONTHS_FULL[monthDate.getMonth()]} {monthDate.getFullYear()}
        </div>
        {/* Day-of-week header */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
          {['Ma','Di','Wo','Do','Vr','Za','Zo'].map(d => (
            <div key={d} style={{ padding: '4px', textAlign: 'center', fontSize: '10px', fontWeight: 500, color: 'var(--c-text-3)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{d}</div>
          ))}
        </div>
        {/* Day cells */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
          {cells.map((date, i) => {
            if (!date) return <div key={i} style={{ borderRight: '1px solid rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(0,0,0,0.1)', minHeight: '64px' }} />
            const evs = getEventsForDay(date)
            const workEvs = events.filter(ev => ev.description?.startsWith('pmt:')).filter(ev => {
              const s = new Date(ev.start_time)
              return s.getFullYear() === date.getFullYear() && s.getMonth() === date.getMonth() && s.getDate() === date.getDate()
            })
            const tsks = getTasksForDay(date)
            const les = getMagisterLessonsForDay(date)
            const all = [...evs, ...workEvs, ...tsks, ...les]
            const isToday = isSameDay(date, now)
            const isWeekend = date.getDay() === 0 || date.getDay() === 6
            return (
              <div key={i} onClick={() => { setCurrent(date); setView('day') }}
                style={{ padding: '4px 5px', borderRight: '1px solid rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.04)', cursor: 'pointer', background: isToday ? 'color-mix(in srgb, var(--accent) 4%, transparent)' : isWeekend ? 'rgba(255,255,255,0.01)' : 'transparent', minHeight: '64px' }}>
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '3px' }}>
                  <div style={{ width: '22px', height: '22px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: isToday ? 'var(--accent)' : 'transparent', color: isToday ? 'var(--on-accent)' : isWeekend ? 'var(--c-text-3)' : 'var(--c-text-2)', fontSize: '11px', fontWeight: isToday ? 700 : 400 }}>
                    {date.getDate()}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  {all.slice(0, 2).map((item, idx) => {
                    const color = item.vak ? categoryColor('school')
                      : item.start_time ? (item.description?.startsWith('pmt:') ? categoryColor('werk') : categoryColor(eventCategory(item)))
                      : categoryColor(taskCategory(item))
                    const label = item.start_time ? eventDisplay(item).title : (item.title || item.vak || '–')
                    return (
                      <div key={item.id || idx} style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, borderLeft: `2px solid ${color}`, borderRadius: '3px', padding: '1px 5px', fontSize: '9px', color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>
                        {label}
                      </div>
                    )
                  })}
                  {all.length > 2 && (
                    <div style={{ fontSize: '9px', color: 'var(--c-text-3)', paddingLeft: '5px' }}>+{all.length - 2}</div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const MonthView = () => {
    // Render 25 months: 12 before to 12 after current
    const months = []
    for (let i = -12; i <= 12; i++) {
      months.push(new Date(current.getFullYear(), current.getMonth() + i, 1))
    }
    return (
      <div ref={monthScrollRef} style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {months.map(m => renderMonthGrid(m))}
      </div>
    )
  }

  const weekDays = getWeekDays(current)

  // ─── RECHTER RAIL: legenda + mini-maandkalender (desktop, ≥1280px via CSS) ─────
  const SideRail = () => {
    const inView = d => view === 'week' ? weekDays.some(w => isSameDay(w, d)) : view === 'month' ? (d.getMonth() === current.getMonth() && d.getFullYear() === current.getFullYear()) : isSameDay(d, current)
    return (
      <aside className="agenda-rail" aria-label="Legenda en maandoverzicht">
        <div className="card glow-card" style={{ '--glow': 'var(--accent)', padding: 14 }}>
          <p className="t-card" style={{ margin: '0 0 10px' }}>Kleuren</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {CATEGORY_ORDER.map(c => (
              <li key={c} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--c-text-2)' }}>
                <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: CATEGORIES[c].color }} />
                {CATEGORIES[c].label}
              </li>
            ))}
          </ul>
          {events.some(ev => ev.hidden) && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--c-border)', fontSize: 12, color: 'var(--c-text-2)', cursor: 'pointer' }}>
              <input type="checkbox" checked={showHidden} style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
                onChange={e => { setShowHidden(e.target.checked); try { localStorage.setItem('agenda_show_hidden', e.target.checked ? '1' : '0') } catch {} }} />
              Toon verborgen ({events.filter(ev => ev.hidden).length})
            </label>
          )}
        </div>
        <MiniMonth current={current} inView={inView} onPick={d => { setCurrent(d); onDateChange?.(d) }} />
      </aside>
    )
  }

  const MobileWeekStrip = () => {
    const wDays = getWeekDays(current)
    return (
      <div style={{ display: 'flex', gap: 2, padding: '4px 0 8px', flexShrink: 0 }}>
        {wDays.map((d, i) => {
          const isSel = isSameDay(d, current)
          const isToday = isSameDay(d, now)
          return (
            <button key={i} onClick={() => setCurrent(d)}
              style={{
                flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
                padding: '6px 2px', borderRadius: 10, border: 'none', cursor: 'pointer',
                background: isSel ? 'var(--accent)' : isToday ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : 'transparent',
                color: isSel ? '#000' : isToday ? 'var(--accent)' : 'var(--c-text-3)',
                transition: 'background 0.15s',
              }}>
              <span style={{ fontSize: 9, fontWeight: 500, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{DAYS_SHORT[d.getDay()]}</span>
              <span style={{ fontSize: 15, fontWeight: isSel || isToday ? 700 : 400, marginTop: 2 }}>{d.getDate()}</span>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <div className="agenda-shell" style={{ display: 'flex', height: '100%', overflow: 'hidden', gap: 12, transition: 'padding-right 0.22s ease',
      // Split-screen: het paneel van ItemModal staat rechts; het rooster schuift opzij en blijft zichtbaar
      paddingRight: splitOpen ? 'calc(var(--split-w) - 16px)' : 0 }}>
    <div className="glow-bg" style={{ '--glow': 'var(--accent)', flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', borderRadius: 'var(--r-lg)', backgroundColor: 'var(--c-surface)', border: '1px solid var(--c-border)' }}>
      {/* Toolbar */}
      {!hideToolbar && <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid var(--c-border)', flexShrink: 0, gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <button onClick={() => setCurrent(new Date())} className="btn-ghost">Vandaag</button>
          <IconButton icon={ChevronLeft} label={view === 'day' ? 'Vorige dag' : view === 'week' ? 'Vorige week' : 'Vorige maand'} onClick={() => navigate(-1)} />
          <IconButton icon={ChevronRight} label={view === 'day' ? 'Volgende dag' : view === 'week' ? 'Volgende week' : 'Volgende maand'} onClick={() => navigate(1)} />
          <span className="t-section" style={{ whiteSpace: 'nowrap', marginLeft: 4 }}>
            {headerLabel()}
          </span>
          {magisterSyncing && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 6, background: 'rgba(250,204,21,0.1)', border: '1px solid rgba(250,204,21,0.25)' }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#FACC15', animation: 'pulse 1s infinite' }} />
              <span style={{ fontSize: 10, color: '#FACC15', fontWeight: 500 }}>Syncing Magister</span>
            </div>
          )}
          {!magisterSyncing && magisterError && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 6, background: 'rgba(255,80,80,0.1)', border: '1px solid rgba(255,80,80,0.25)' }}>
              <span style={{ fontSize: 10, color: '#FF6B6B', fontWeight: 500 }}>Magister: {magisterError}</span>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {/* Routines verbergen/tonen (zie hooks/useHideRoutines.js); AgendaPage filtert de taken */}
          {routines && routines.count > 0 && (
            <button type="button" onClick={routines.onToggle} aria-pressed={!routines.hidden}
              className={`routine-toggle${routines.hidden ? ' is-off' : ''}`}
              title={routines.hidden ? 'Routines tonen' : 'Routines verbergen'}>
              <Repeat size={14} aria-hidden="true" /> {routines.hidden ? `Routines verborgen (${routines.count})` : 'Routines'}
            </button>
          )}
          <FilterTabs variant="segmented" label="Weergave" value={view} onChange={setView}
            items={(isMobile ? [['week','Week'], ['month','Maand']] : [['day','Dag'], ['week','Week'], ['month','Maand']]).map(([value, label]) => ({ value, label }))} />
          <button onClick={openFresh} className="btn-primary" title="Nieuw (spatie)">
            <Plus size={14} aria-hidden="true" /> Nieuw
          </button>
        </div>
      </div>}

      {/* Magister sync badge — shown when toolbar is hidden (mobile dag view) */}
      {hideToolbar && (magisterSyncing || magisterError) && (
        <div style={{ flexShrink: 0, padding: '6px 12px', display: 'flex', justifyContent: 'center' }}>
          {magisterSyncing && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 20, background: 'rgba(250,204,21,0.1)', border: '1px solid rgba(250,204,21,0.25)' }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#FACC15', animation: 'pulse 1s infinite' }} />
              <span style={{ fontSize: 11, color: '#FACC15', fontWeight: 500 }}>Syncing Magister</span>
            </div>
          )}
          {!magisterSyncing && magisterError && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 20, background: 'rgba(255,80,80,0.1)', border: '1px solid rgba(255,80,80,0.25)' }}>
              <span style={{ fontSize: 11, color: '#FF6B6B', fontWeight: 500 }}>Magister: {magisterError}</span>
            </div>
          )}
        </div>
      )}

      {/* View content — call as functions to prevent remount on re-render */}
      <div
        style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 0 }}
        onTouchStart={handleSwipeStart}
        onTouchMove={handleSwipeMove}
        onTouchEnd={handleSwipeEnd}
      >
        {view === 'month' && MonthView({})}
        {view === 'week' && !isMobile && TimeGrid({ days: weekDays })}
        {view === 'week' && isMobile && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
            {MobileWeekStrip({})}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
              {TimeGrid({ days: [current], hideHeader: true })}
            </div>
          </div>
        )}
        {view === 'day' && isMobile && TimeGrid({ days: [current], hideHeader: true })}
        {/* Desktop dagweergave: dezelfde weekstrook als op de telefoon, om snel van dag te wisselen */}
        {view === 'day' && !isMobile && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
            <WeekStrip
              selectedDay={current}
              onSelectDay={d => { setCurrent(d); onDateChange?.(d) }}
              onPrevWeek={() => setCurrent(c => { const n = new Date(c); n.setDate(n.getDate() - 7); return n })}
              onNextWeek={() => setCurrent(c => { const n = new Date(c); n.setDate(n.getDate() + 7); return n })}
              tasks={tasks}
              calendarEvents={events.filter(ev => showHidden || !ev.hidden)}
              magisterLessons={[...magisterLessons, ...somtodayLessons]}
              showToday={false}
            />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
              {TimeGrid({ days: [current], hideHeader: true })}
            </div>
          </div>
        )}
      </div>

    </div>
    {!isMobile && !hideToolbar && !splitOpen && SideRail()}

      {/* Slepen naar een dag (hele dag) of naar een plek waar het niet kan: label bij de pointer */}
      {drag && (() => {
        const t = dropTarget(drag.item, drag)
        if (t && !t.allDay) return null
        const day = t && new Date(t.dayStr + 'T00:00:00')
        return <DragGhost drag={drag} title={drag.item.title} color={drag.item.color}
          hint={day ? `→ ${DAYS_SHORT[day.getDay()].toLowerCase()} ${day.getDate()}${drag.item.kind === 'task' ? ' · hele dag' : ''}` : 'kan hier niet'} />
      })()}

      {/* Lesson detail popup (fixed, dus positie in de flex-rij maakt niet uit) */}
      {lessonDetail && (
        <div className="modal-overlay" style={{ padding: '16px' }}
          onClick={() => setLessonDetail(null)}>
          <div className="glass-card modal-content" style={{ width: '100%', maxWidth: '340px', padding: '20px' }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '18px' }}>🎓</span>
                <span style={{ color: 'white', fontWeight: 700, fontSize: '15px' }}>
                  {lessonDetail.description || lessonDetail.vak || lessonDetail.title || 'Les'}
                </span>
                {(lessonDetail.uitgevallen || lessonDetail.cancelled) && (
                  <span style={{ fontSize: '10px', color: '#FF6B6B', background: 'rgba(255,80,80,0.15)', border: '1px solid rgba(255,80,80,0.3)', borderRadius: '6px', padding: '1px 6px' }}>
                    Uitgevallen
                  </span>
                )}
              </div>
              <button onClick={() => setLessonDetail(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-text-3)' }}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {/* Tijd */}
              {lessonDetail.start && (
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', color: 'var(--c-text-3)', width: '60px', flexShrink: 0 }}>Tijd</span>
                  <span style={{ fontSize: '13px', color: 'white', fontWeight: 500 }}>
                    {fmtTime(new Date(lessonDetail.start))}
                    {(lessonDetail.einde || lessonDetail.end) ? ` – ${fmtTime(new Date(lessonDetail.einde || lessonDetail.end))}` : ''}
                  </span>
                </div>
              )}
              {/* Lokaal */}
              {(lessonDetail.lokaal || lessonDetail.location) && (
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', color: 'var(--c-text-3)', width: '60px', flexShrink: 0 }}>Lokaal</span>
                  <span style={{ fontSize: '13px', color: 'white', fontWeight: 500 }}>{lessonDetail.lokaal || lessonDetail.location}</span>
                </div>
              )}
              {/* Docent */}
              {(lessonDetail.docent || lessonDetail.teachers?.length > 0) && (
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', color: 'var(--c-text-3)', width: '60px', flexShrink: 0 }}>Docent</span>
                  <span style={{ fontSize: '13px', color: 'white', fontWeight: 500 }}>{lessonDetail.docent || lessonDetail.teachers?.join(', ')}</span>
                </div>
              )}
              {/* Huiswerk */}
              {lessonDetail.huiswerk && (
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '11px', color: 'var(--c-text-3)', width: '60px', flexShrink: 0, paddingTop: '2px' }}>Huiswerk</span>
                  <span style={{ fontSize: '12px', color: '#FACC15', fontWeight: 500, lineHeight: 1.4 }}>{stripHtml(lessonDetail.huiswerk)}</span>
                </div>
              )}
              {/* Omschrijving */}
              {lessonDetail.omschrijving && (
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '11px', color: 'var(--c-text-3)', width: '60px', flexShrink: 0, paddingTop: '2px' }}>Info</span>
                  <span style={{ fontSize: '12px', color: 'var(--c-text-2)', lineHeight: 1.4 }}>{stripHtml(lessonDetail.omschrijving)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Geïmporteerd item (Google / MijnX): bekijken + aanpassen */}
      {modal?.mode === 'view' && (
        <ExternalEventModal ev={modal.event} onClose={closeModal}
          siblings={events.filter(e => e.external && e.id !== modal.event.id && e.connection_id === modal.event.connection_id &&
            (e._original?.title ?? e.title) === (modal.event._original?.title ?? modal.event.title))} />
      )}

      {/* Nieuw / bewerken: gedeelde ItemModal (Event | Taak) met live preview in het rooster */}
      {modal && modal.mode !== 'view' && (
        <ItemModal
          kind={modal.kind || 'event'}
          chooseKind={!!modal.choose}
          pick={pick}
          event={modal.mode === 'edit' ? modal.event : null}
          defaults={modal.defaults}
          userId={userId}
          subjects={subjects}
          tasks={tasks}
          allTasks={tasks}
          calendarEvents={events}
          preview={!isMobile}
          onDraftChange={setDraft}
          onClose={closeModal}
        />
      )}
    </div>
  )
}
