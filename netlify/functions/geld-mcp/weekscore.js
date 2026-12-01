// Weekscore (Hypex Motivation, fase 3): één cijfer 0–10 voor hoe locked-in een week was.
// Zelfde formule als src/recap/lib/weekScore.ts — houd die twee gelijk.

const { helpers: H } = require('./planner')

const SPORT_RE = /\b(sport|sporten|gym|fitness|train|training|trainen|workout|hardlopen|rennen|zwemmen|kracht)/i
const W = { taken: 0.25, studie: 0.25, sport: 0.2, trading: 0.15, recap: 0.15 }
const clamp = (x) => Math.max(0, Math.min(1, x))
const r1 = (x) => Math.round(x * 10) / 10

/** Puur rekenwerk. in: { elapsed (1–7), routinesDue, routinesDone, tasksDone, tasksLeft, focusMin, sportDays, outlook, trades, rulesFollowed, rulesKnown, overtradeDays, recaps } */
function scoreWeek(i) {
  const e = Math.max(1, Math.min(7, i.elapsed || 7))
  const routine = i.routinesDue ? i.routinesDone / i.routinesDue : 1
  const task = i.tasksDone + i.tasksLeft ? i.tasksDone / (i.tasksDone + i.tasksLeft) : 1
  const discipline = i.trades ? clamp((i.rulesKnown ? i.rulesFollowed / i.rulesKnown : 1) - 0.25 * (i.overtradeDays || 0)) : 1
  const parts = {
    taken: 10 * clamp(0.6 * routine + 0.4 * task),
    studie: 10 * clamp(i.focusMin / (600 * e / 7)),
    sport: 10 * clamp(i.sportDays / Math.max(1, 3 * e / 7)),
    trading: 10 * clamp(0.4 * (i.outlook ? 1 : 0) + 0.6 * discipline),
    recap: 10 * clamp(i.recaps / e),
  }
  const total = Object.entries(W).reduce((s, [k, w]) => s + w * parts[k], 0)
  return { score: r1(total), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, r1(v)])) }
}

async function loadWeek(sb, uid, monday) {
  const today = H.todayLocal(), sunday = H.addDays(monday, 6), end = sunday < today ? sunday : today
  const elapsed = Math.max(1, H.daysBetween(monday, end) + 1)
  const safe = async (q) => { const r = await q; return r.error ? [] : r.data || [] }
  const [tasks, comps, sessions, life, outlooks, trades, recaps] = await Promise.all([
    safe(sb.from('tasks').select('*').eq('user_id', uid).limit(5000)),
    safe(sb.from('task_completions').select('task_id, title, day, recurring').eq('user_id', uid).gte('day', monday).lte('day', end)),
    safe(sb.from('pomodoro_sessions').select('duration_minutes, completed_at, mode').eq('user_id', uid).gte('completed_at', H.toUTC(monday).toISOString()).lt('completed_at', H.toUTC(H.addDays(end, 1)).toISOString())),
    safe(sb.from('life_logs').select('kind, day').eq('user_id', uid).eq('kind', 'sport').gte('day', monday).lte('day', end)),
    safe(sb.from('trading_outlooks').select('week').eq('user_id', uid).eq('week', monday)),
    safe(sb.from('trades').select('date, status, rules_followed').eq('user_id', uid).gte('date', monday).lte('date', end)),
    safe(sb.from('recaps').select('kind, day').eq('user_id', uid).eq('kind', 'day').gte('day', monday).lte('day', end)),
  ])
  let routinesDue = 0, routinesDone = 0
  for (const d of H.dayList(monday, end)) {
    const logs = comps.filter(c => c.day === d)
    for (const t of tasks) if (H.routineDueOn(t, d, today, logs)) { routinesDue++; if (H.routineDoneOn(t, d, logs)) routinesDone++ }
  }
  const tasksDone = comps.filter(c => !c.recurring).length
  const tasksLeft = tasks.filter(t => !t.completed && !t.recurrence && t.date && t.date >= monday && t.date <= end && (t.date < today || end < today)).length
  const sportDays = new Set([...life.map(l => l.day), ...comps.filter(c => SPORT_RE.test(c.title || '')).map(c => c.day)]).size
  const real = trades.filter(t => t.status !== 'skipped')
  const perDay = {}
  for (const t of real) perDay[t.date] = (perDay[t.date] || 0) + 1
  const known = real.filter(t => t.rules_followed != null)
  const input = {
    elapsed, routinesDue, routinesDone, tasksDone, tasksLeft,
    focusMin: sessions.filter(s => (s.mode || 'work') === 'work').reduce((a, s) => a + (s.duration_minutes || 0), 0),
    sportDays, outlook: outlooks.length > 0, trades: real.length, rulesFollowed: known.filter(t => t.rules_followed).length, rulesKnown: known.length,
    overtradeDays: Object.values(perDay).filter(n => n > 1).length, recaps: new Set(recaps.map(r => r.day)).size,
  }
  return { week: monday, ...scoreWeek(input), input }
}

/** Score van deze week + vorige week (voor ↑↓). */
async function weekScore(sb, uid, monday = H.mondayOf(H.todayLocal())) {
  const [cur, prev] = await Promise.all([loadWeek(sb, uid, monday), loadWeek(sb, uid, H.addDays(monday, -7))])
  return { week: monday, score: cur.score, parts: cur.parts, vorige_week: prev.score, verschil: r1(cur.score - prev.score) }
}

module.exports = { scoreWeek, loadWeek, weekScore, WEIGHTS: W }
