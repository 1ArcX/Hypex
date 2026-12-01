// Weekscore (Hypex Motivation, fase 3): één cijfer 0–10 voor hoe locked-in een week was.
// Zelfde formule als netlify/functions/geld-mcp/weekscore.js — houd die twee gelijk.
/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-ignore JS-module
import { supabase } from '../../supabaseClient'
// @ts-ignore JS-module
import { routineDueOn, routineDoneOn, todayISO, toISO } from '../../utils/recurrence'

export const WEIGHTS = { taken: 0.25, studie: 0.25, sport: 0.2, trading: 0.15, recap: 0.15 } as const
export type Part = keyof typeof WEIGHTS
export const PART_LABEL: Record<Part, string> = { taken: 'Taken & routines', studie: 'Studie', sport: 'Sport', trading: 'Trading-discipline', recap: 'Recap' }
const SPORT_RE = /\b(sport|sporten|gym|fitness|train|training|trainen|workout|hardlopen|rennen|zwemmen|kracht)/i
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const r1 = (x: number) => Math.round(x * 10) / 10
const addDays = (ds: string, n: number) => { const d = new Date(ds + 'T12:00'); d.setDate(d.getDate() + n); return toISO(d) }

export type WeekInput = { elapsed: number; routinesDue: number; routinesDone: number; tasksDone: number; tasksLeft: number; focusMin: number; sportDays: number; outlook: boolean; trades: number; rulesFollowed: number; rulesKnown: number; overtradeDays: number; recaps: number }

export function scoreWeek(i: WeekInput) {
  const e = Math.max(1, Math.min(7, i.elapsed || 7))
  const routine = i.routinesDue ? i.routinesDone / i.routinesDue : 1
  const task = i.tasksDone + i.tasksLeft ? i.tasksDone / (i.tasksDone + i.tasksLeft) : 1
  const discipline = i.trades ? clamp((i.rulesKnown ? i.rulesFollowed / i.rulesKnown : 1) - 0.25 * (i.overtradeDays || 0)) : 1
  const parts: Record<Part, number> = {
    taken: 10 * clamp(0.6 * routine + 0.4 * task),
    studie: 10 * clamp(i.focusMin / (600 * e / 7)),
    sport: 10 * clamp(i.sportDays / Math.max(1, 3 * e / 7)),
    trading: 10 * clamp(0.4 * (i.outlook ? 1 : 0) + 0.6 * discipline),
    recap: 10 * clamp(i.recaps / e),
  }
  const total = (Object.keys(WEIGHTS) as Part[]).reduce((s, k) => s + WEIGHTS[k] * parts[k], 0)
  return { score: r1(total), parts: Object.fromEntries((Object.keys(parts) as Part[]).map(k => [k, r1(parts[k])])) as Record<Part, number> }
}

export async function loadWeekScore(userId: string, monday: string) {
  const today = todayISO(), sunday = addDays(monday, 6), end = sunday < today ? sunday : today
  if (monday > today) return null
  const days: string[] = []
  for (let d = monday; d <= end; d = addDays(d, 1)) days.push(d)
  const safe = async (q: any) => { const r = await q; return r.error ? [] : r.data || [] }
  const from = new Date(monday + 'T00:00').toISOString(), to = new Date(addDays(end, 1) + 'T00:00').toISOString()
  const [tasks, comps, sessions, life, outlooks, trades, recaps] = await Promise.all([
    safe(supabase.from('tasks').select('*').eq('user_id', userId).limit(5000)),
    safe(supabase.from('task_completions').select('task_id, title, day, recurring').eq('user_id', userId).gte('day', monday).lte('day', end)),
    safe(supabase.from('pomodoro_sessions').select('duration_minutes, mode').eq('user_id', userId).gte('completed_at', from).lt('completed_at', to)),
    safe(supabase.from('life_logs').select('day').eq('user_id', userId).eq('kind', 'sport').gte('day', monday).lte('day', end)),
    safe(supabase.from('trading_outlooks').select('week').eq('user_id', userId).eq('week', monday)),
    safe(supabase.from('trades').select('date, status, rules_followed').eq('user_id', userId).gte('date', monday).lte('date', end)),
    safe(supabase.from('recaps').select('day').eq('user_id', userId).eq('kind', 'day').gte('day', monday).lte('day', end)),
  ])
  let routinesDue = 0, routinesDone = 0
  for (const d of days) {
    const logs = comps.filter((c: any) => c.day === d)
    for (const t of tasks) if (routineDueOn(t, d, today, logs)) { routinesDue++; if (routineDoneOn(t, d, logs)) routinesDone++ }
  }
  const real = trades.filter((t: any) => t.status !== 'skipped')
  const perDay: Record<string, number> = {}
  for (const t of real) perDay[t.date] = (perDay[t.date] || 0) + 1
  const known = real.filter((t: any) => t.rules_followed != null)
  const input: WeekInput = {
    elapsed: days.length, routinesDue, routinesDone,
    tasksDone: comps.filter((c: any) => !c.recurring).length,
    tasksLeft: tasks.filter((t: any) => !t.completed && !t.recurrence && t.date && t.date >= monday && t.date <= end && (t.date < today || end < today)).length,
    focusMin: sessions.filter((s: any) => (s.mode || 'work') === 'work').reduce((a: number, s: any) => a + (s.duration_minutes || 0), 0),
    sportDays: new Set([...life.map((l: any) => l.day), ...comps.filter((c: any) => SPORT_RE.test(c.title || '')).map((c: any) => c.day)]).size,
    outlook: outlooks.length > 0, trades: real.length, rulesFollowed: known.filter((t: any) => t.rules_followed).length, rulesKnown: known.length,
    overtradeDays: Object.values(perDay).filter(n => n > 1).length, recaps: new Set(recaps.map((r: any) => r.day)).size,
  }
  return { ...scoreWeek(input), input }
}
