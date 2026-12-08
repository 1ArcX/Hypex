import type { Expense } from '../types'
import { toISODate, todayStr } from './format'
import { sumAmounts } from './budget'

// Eén weekdefinitie voor heel Geld: maandag t/m zondag (zoals de rest van Dash).
// Weken worden afgekapt op de maandgrenzen (1 dec op een dinsdag → week 1 = 1–6 dec).
export function getWeekStartDate(today: Date = new Date()): Date {
  const d = new Date(today)
  const dow = d.getDay() // 0 = zo
  d.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1))
  d.setHours(0, 0, 0, 0)
  return d
}

const DAY = 86400000
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY) + 1

export interface WeekBudgetStats {
  weekStartStr: string
  weekEndStr: string
  weekLabel: string
  weekSpentSoFar: number
  remainingWeeks: number
  weekAllowance: number
  weekRemaining: number
}

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
export function rangeLabel(a: Date, b: Date): string {
  return a.getMonth() === b.getMonth()
    ? (a.getDate() === b.getDate() ? `${a.getDate()} ${MONTHS[a.getMonth()]}` : `${a.getDate()}–${b.getDate()} ${MONTHS[a.getMonth()]}`)
    : `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`
}

// Weekbudget: wat er aan het begin van deze week over was, naar rato van het
// aantal dagen van deze week dat nog in de maand valt (korte laatste week = kleiner budget).
export function calcWeekBudget(
  budgetExpenses: Expense[],
  adjustedRemaining: number,
  daysInMonth: number,
  today: Date = new Date(),
): WeekBudgetStats {
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
  const monthEnd = new Date(today.getFullYear(), today.getMonth(), daysInMonth)
  const ws = getWeekStartDate(today)
  const we = new Date(ws); we.setDate(ws.getDate() + 6)
  const start = ws < monthStart ? monthStart : ws
  const end = we > monthEnd ? monthEnd : we
  const weekStartStr = toISODate(start)
  const weekEndStr = toISODate(end)

  const weekSpentSoFar = sumAmounts(
    budgetExpenses.filter(e => e.date >= weekStartStr && e.date <= todayStr())
  )

  let weeksLeft = 0
  const c = new Date(ws)
  while (c <= monthEnd) { weeksLeft++; c.setDate(c.getDate() + 7) }
  const remainingWeeks = Math.max(1, weeksLeft)

  // Pot aan het begin van de week = nu over + al deze week uitgegeven
  const pot = Math.max(0, adjustedRemaining + weekSpentSoFar)
  const share = daysBetween(start, end) / Math.max(1, daysBetween(start, monthEnd))
  const weekAllowance = Math.round(pot * share * 100) / 100
  const weekRemaining = Math.round((weekAllowance - weekSpentSoFar) * 100) / 100

  return {
    weekStartStr, weekEndStr, weekLabel: rangeLabel(start, end),
    weekSpentSoFar, remainingWeeks, weekAllowance, weekRemaining,
  }
}

export interface MonthWeek { start: string; end: string; label: string; total: number; days: number }

// De weken (ma–zo, afgekapt op de maand) van een maand met hun uitgaven
export function monthWeeks(year: number, month: number): Omit<MonthWeek, 'total'>[] {
  const first = new Date(year, month, 1)
  const last = new Date(year, month + 1, 0)
  const out: Omit<MonthWeek, 'total'>[] = []
  let ws = getWeekStartDate(first)
  while (ws <= last) {
    const we = new Date(ws); we.setDate(ws.getDate() + 6)
    const a = ws < first ? first : ws
    const b = we > last ? last : we
    out.push({ start: toISODate(a), end: toISODate(b), label: rangeLabel(a, b), days: daysBetween(a, b) })
    ws = new Date(ws); ws.setDate(ws.getDate() + 7)
  }
  return out
}

export function calcWeekTotals(budgetExpenses: Expense[], year: number, month: number): MonthWeek[] {
  return monthWeeks(year, month).map(w => ({
    ...w,
    total: sumAmounts(budgetExpenses.filter(e => e.date >= w.start && e.date <= w.end)),
  }))
}

export function weekIndexOfDate(weeks: { start: string; end: string }[], iso: string): number {
  return weeks.findIndex(w => iso >= w.start && iso <= w.end)
}
