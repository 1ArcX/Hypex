import { ProgressBar } from '../components/ui/Glass'
import { fmtShort, todayStr } from '../lib/format'

// Uitgaven per week van de maand: ma–zo, afgekapt op de maand
// (zelfde weken als "Deze week" op Home)
export function WeekBars({ weekTotals, maxWeekVal, currentWeekIdx }: {
  weekTotals: { start: string; label: string; total: number; budget: number }[]
  maxWeekVal: number
  currentWeekIdx: number
}) {
  const today = todayStr()
  return (
    <div className="flex flex-col gap-2">
      {weekTotals.map((w, i) => {
        if (w.start > today && w.total === 0) return null
        const pct = (w.total / maxWeekVal) * 100
        const barColor = w.total > w.budget * 1.2 ? '#F87171' : w.total > w.budget * 0.8 ? '#FBBF24' : 'var(--accent)'
        const cur = i === currentWeekIdx
        return (
          <div key={w.start}>
            <div className="flex justify-between mb-1">
              <span className={`text-[11px] ${cur ? 'text-accent font-bold' : 'text-white/35'}`}>
                Week {i + 1} <span className="font-normal opacity-70">· {w.label}</span>{cur ? ' ●' : ''}
              </span>
              <span className="text-[11px] font-semibold text-white/60 tabular-nums">{fmtShort(w.total)}</span>
            </div>
            <ProgressBar pct={pct} color={barColor} height={7} />
          </div>
        )
      })}
    </div>
  )
}
