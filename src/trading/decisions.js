// Beslissingen-log bij prijsalerts (add_trading_decisions.sql). Pure helpers: labels, weektellingen, CSV.
// Geen scores of uitkomsten: die rekent een apart script later uit, zodat het log je niet beïnvloedt.
import { fmtPrice } from './price.js'

export const ZONE_TFS = ['M15', 'H1', 'H4', 'D1', 'W1']
export const CONFIDENCE_Q = 'Hoe zeker ben ik dat deze zone houdt en mijn kant op loopt?'
export const NO_ANSWER_MIN = 60

const TZ = 'Europe/Amsterdam'
const hm = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })
const ymdFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })

export const timeNL = (iso) => (iso ? hm.format(new Date(iso)) : '')
export const dayNL = (iso) => (iso ? dayFmt.format(new Date(iso)) : '')

export const choiceLabel = (c) => (c === 'take' ? 'Neem' : c === 'pass' ? 'Pass' : c === 'no_answer' ? 'Geen antwoord' : 'Open')
export const dirLabel = (d) => (d === 'long' ? 'Long' : d === 'short' ? 'Short' : '')

// "H1-zone 1.08420 – 1.08510" / "H4-level 103.538" / "" als de alert geen zonegegevens heeft
export function zoneLabel(d) {
  const up = d.zone_upper, lo = d.zone_lower
  if (up == null && lo == null) return d.zone_tf ? `${d.zone_tf}-zone` : ''
  const same = up == null || lo == null || Number(up) === Number(lo)
  const price = same ? fmtPrice(d.instrument, up ?? lo) : `${fmtPrice(d.instrument, Math.min(up, lo))} – ${fmtPrice(d.instrument, Math.max(up, lo))}`
  return `${d.zone_tf ? `${d.zone_tf}-${same ? 'level' : 'zone'} ` : ''}${price}`
}

// Status van één rij voor de pagina: open → chosen (Neem/Pass vast, zekerheid nog leeg) → done
export function decisionState(d) {
  if (!d) return 'missing'
  if (d.duplicate_of != null) return 'duplicate'
  if (d.choice === 'no_answer') return 'no_answer'
  if (d.choice && d.confidence == null) return 'chosen'
  if (d.choice) return 'done'
  return 'open'
}

// "45 s" / "3 min" / "1 u 05 min"
export function fmtDelay(sec) {
  if (sec == null) return '—'
  if (sec < 60) return `${sec} s`
  const m = Math.round(sec / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} u ${String(m % 60).padStart(2, '0')} min`
}

// Maandag (NL-datum, YYYY-MM-DD) van de week waarin de alert vuurde
export function weekOf(iso) {
  const ymd = ymdFmt.format(new Date(iso))
  const d = new Date(`${ymd}T12:00:00Z`)
  const wd = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - wd)
  return d.toISOString().slice(0, 10)
}

// ISO-weeknummer van een maandag (YYYY-MM-DD)
export function isoWeek(monday) {
  const thu = new Date(`${monday}T12:00:00Z`)
  thu.setUTCDate(thu.getUTCDate() + 3) // donderdag bepaalt het jaar en de week
  const doy = Math.round((thu - Date.UTC(thu.getUTCFullYear(), 0, 1, 12)) / 86400000)
  return 1 + Math.floor(doy / 7)
}

// Per week (nieuwste eerst): beantwoord / geen antwoord / te laat / open. Tests en dubbele meldingen tellen niet mee.
export function weekCounts(rows) {
  const by = new Map()
  for (const d of rows) {
    if (d.is_test || d.duplicate_of != null) continue
    const w = weekOf(d.fired_at)
    const c = by.get(w) || { week: w, answered: 0, no_answer: 0, late: 0, open: 0, total: 0 }
    c.total++
    if (d.choice === 'take' || d.choice === 'pass') c.answered++ // keuze vastgelegd (zekerheid mag leeg zijn)
    else if (d.choice === 'no_answer') c.no_answer++
    else c.open++
    if (d.late) c.late++
    by.set(w, c)
  }
  return [...by.values()].sort((a, b) => (a.week < b.week ? 1 : -1))
}

export const CSV_COLUMNS = ['id', 'alert_event_id', 'alert_id', 'drawing_id', 'instrument', 'zone_tf', 'zone_upper', 'zone_lower', 'direction',
  'fired_at', 'choice', 'choice_at', 'response_delay_s', 'confidence', 'confidence_at', 'price_at_answer_bid', 'price_at_answer_ask', 'price_at_answer_last',
  'duplicate_of', 'late', 'note', 'is_test', 'created_at']

const cell = (v) => {
  if (v == null) return ''
  const s = String(v)
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const iso = (v) => (v ? new Date(v).toISOString() : null)

// Alle kolommen van decisions; price_at_answer uitgesplitst in bid/ask/last. Tijden in UTC (ISO).
export function toCsv(rows) {
  const lines = [CSV_COLUMNS.join(',')]
  for (const d of rows) {
    const p = d.price_at_answer || {}
    const flat = { ...d, price_at_answer_bid: p.bid, price_at_answer_ask: p.ask, price_at_answer_last: p.last,
      fired_at: iso(d.fired_at), choice_at: iso(d.choice_at), confidence_at: iso(d.confidence_at),
      created_at: iso(d.created_at) }
    lines.push(CSV_COLUMNS.map(k => cell(flat[k])).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}
