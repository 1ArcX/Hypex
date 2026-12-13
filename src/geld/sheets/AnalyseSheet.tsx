import { Sheet } from '../components/ui/Sheet'
import { glassCardSm } from '../components/ui/Glass'
import { WeekBars } from '../charts/WeekBars'
import { DayHeatmap } from '../charts/DayHeatmap'
import { CategoryDonut } from '../charts/CategoryDonut'
import { BalanceLine } from '../charts/BalanceLine'
import type { BudgetStats } from '../hooks/useBudgetStats'
import { useGeldStore } from '../store/geldStore'

// Analyse van de maand: weekbalken, dagheatmap, categorie-donut en saldolijn
export function AnalyseSheet({ stats, onClose, onOpenDay }: {
  stats: BudgetStats
  onClose: () => void
  onOpenDay: (iso: string) => void
}) {
  return (
    <Sheet onClose={onClose} title="📊 Analyse">
      <AnalysePanel stats={stats} onOpenDay={onOpenDay} />
    </Sheet>
  )
}

// Inhoud van de analyse; op desktop staat deze direct op Home (middelste kolom)
export function AnalysePanel({ stats, onOpenDay, title }: {
  stats: BudgetStats
  onOpenDay: (iso: string) => void
  title?: boolean
}) {
  const selYear = useGeldStore(s => s.selYear)
  const selMonth = useGeldStore(s => s.selMonth)

  return (
    <>
      {title && <h2 className="text-[17px] font-extrabold text-white/90 m-0 mb-2.5 mt-1">📊 Analyse</h2>}
      <div className={`${glassCardSm} p-4 mb-2.5`}>
        <p className="text-[12px] font-semibold text-white/60 mb-3">Uitgaven per week</p>
        <WeekBars weekTotals={stats.weekTotals}
          maxWeekVal={stats.maxWeekVal} currentWeekIdx={stats.currentWeekIdx} />
      </div>

      <div className={`${glassCardSm} p-3.5 pb-2.5 mb-2.5`}>
        <div className="flex items-baseline justify-between mb-2.5">
          <p className="text-[12px] font-semibold text-white/60 m-0">📅 Uitgaven per dag</p>
          <span className="text-[10px] text-white/30">Tik op een dag</span>
        </div>
        <DayHeatmap budgetExpenses={stats.budgetExpenses} selYear={selYear} selMonth={selMonth} onDayClick={onOpenDay} />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className={`${glassCardSm} p-3.5`}>
          <p className="text-[12px] font-semibold text-white/60 mb-2.5">Categorieën</p>
          <CategoryDonut data={stats.catWithSpend} totalSpent={stats.totalSpent} />
        </div>
        <div className={`${glassCardSm} p-3.5`}>
          <p className="text-[12px] font-semibold text-white/60 mb-2.5">Saldo verloop</p>
          <BalanceLine balanceByDay={stats.balanceByDay} dayOfMonth={stats.dayOfMonth}
            daysInMonth={stats.daysInMonth} adjustedBase={stats.adjustedBase} totalSpent={stats.totalSpent} />
        </div>
      </div>
    </>
  )
}
