// node src/trading/decisions.test.mjs — helpers van de beslissingen-log
import assert from 'node:assert/strict'
import { decisionState, fmtDelay, isoWeek, toCsv, weekCounts, weekOf, zoneLabel, CSV_COLUMNS } from './decisions.js'

const base = { id: 'x', alert_event_id: 7, instrument: 'EURUSD', fired_at: '2026-12-15T14:02:00Z', choice: null, choice_at: null, confidence: null, confidence_at: null, duplicate_of: null, late: false, is_test: false }

assert.equal(decisionState(null), 'missing')
assert.equal(decisionState(base), 'open')
assert.equal(decisionState({ ...base, choice: 'take', choice_at: '2026-12-15T14:03:00Z' }), 'chosen')
assert.equal(decisionState({ ...base, choice: 'pass', choice_at: 'x', confidence: 3, confidence_at: 'y' }), 'done')
assert.equal(decisionState({ ...base, choice: 'no_answer' }), 'no_answer')
assert.equal(decisionState({ ...base, duplicate_of: 3 }), 'duplicate')

assert.equal(zoneLabel({ ...base, zone_tf: 'H1', zone_upper: 1.0851, zone_lower: 1.0842 }), 'H1-zone 1.08420 – 1.08510')
assert.equal(zoneLabel({ ...base, instrument: 'DXY', zone_tf: 'H4', zone_upper: 103.538, zone_lower: 103.538 }), 'H4-level 103.538')
assert.equal(zoneLabel(base), '')

assert.equal(fmtDelay(null), '—')
assert.equal(fmtDelay(45), '45 s')
assert.equal(fmtDelay(180), '3 min')
assert.equal(fmtDelay(3900), '1 u 05 min')

// Week in NL-tijd: zondag 23:30 NL = zondag, maandag 00:30 NL = nieuwe week
assert.equal(weekOf('2026-12-13T22:30:00Z'), '2026-12-07')
assert.equal(weekOf('2026-12-13T23:30:00Z'), '2026-12-14')
assert.equal(isoWeek('2026-12-14'), 51)
assert.equal(isoWeek('2026-12-28'), 53)

const rows = [
  { ...base, choice: 'take', choice_at: 'a', late: true },
  { ...base, choice: 'no_answer' },
  { ...base },
  { ...base, duplicate_of: 7 },
  { ...base, is_test: true, choice: 'pass', choice_at: 'a' },
  { ...base, fired_at: '2026-12-08T10:00:00Z', choice: 'pass', choice_at: 'a' },
]
const w = weekCounts(rows)
assert.deepEqual(w.map(x => x.week), ['2026-12-14', '2026-12-07'])
assert.deepEqual({ ...w[0] }, { week: '2026-12-14', answered: 1, no_answer: 1, late: 1, open: 1, total: 3 })

const csv = toCsv([{ ...base, choice: 'take', choice_at: '2026-12-15T14:03:30Z', response_delay_s: 90, confidence: 4, confidence_at: '2026-12-15T14:03:40Z',
  price_at_answer: { bid: 1.08451, ask: 1.08453, t: 1 }, note: 'zag "sweep", toen MSS' }]).split('\r\n')
assert.equal(csv[0], CSV_COLUMNS.join(','))
for (const k of ['fired_at', 'choice_at', 'confidence_at', 'response_delay_s']) assert.ok(CSV_COLUMNS.includes(k), k)
const parse = (line) => { const out = []; let cur = '', q = false
  for (let i = 0; i < line.length; i++) { const ch = line[i]
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = '' } else cur += ch }
  out.push(cur); return out }
const row = parse(csv[1])
assert.equal(row.length, CSV_COLUMNS.length)
const get = (k) => row[CSV_COLUMNS.indexOf(k)]
assert.equal(get('choice_at'), '2026-12-15T14:03:30.000Z')
assert.equal(get('response_delay_s'), '90')
assert.equal(get('price_at_answer_bid'), '1.08451')
assert.equal(get('note'), 'zag "sweep", toen MSS')
assert.equal(get('confidence_at'), '2026-12-15T14:03:40.000Z')
assert.equal(get('fired_at'), '2026-12-15T14:02:00.000Z')
console.log('decisions: alle tests geslaagd')
