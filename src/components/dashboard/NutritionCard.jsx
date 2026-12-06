import { Utensils } from 'lucide-react'
import { Card, CardHeader, ProgressBar } from '../ui'
import { todayISO } from '../../utils/recurrence'
import { useNutrition } from '../../nutrition/useNutrition'
import { dayStatus } from '../../nutrition/lib/targets'
import '../../nutrition/nutrition.css'

// Compacte voedingskaart op het dashboard: kcal-ring + eiwit, "nog … te gaan"; tik = Voeding.
const n0 = (v) => Math.round(Number(v) || 0)

export default function NutritionCard({ userId, onOpen }) {
  const n = useNutrition(userId, todayISO())
  if (!n.loaded || n.missing) return null
  const t = n.targets
  const d = new Date()
  const st = t ? dayStatus(n.totals, t, `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`) : null
  const pct = t?.kcal ? Math.min(1, n.totals.kcal / t.kcal) : 0
  const R = 52, C = 2 * Math.PI * R
  return (
    <Card interactive onClick={onOpen} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') onOpen?.() }} aria-label="Open Voeding">
      <CardHeader icon={Utensils} title="Voeding" />
      {t ? (
        <div className="nu-card">
          <div className="nu-ring">
            <svg viewBox="0 0 120 120">
              <circle cx="60" cy="60" r={R} fill="none" stroke="var(--c-surface-3)" strokeWidth="11" />
              <circle cx="60" cy="60" r={R} fill="none" stroke="var(--accent)" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${C * pct} ${C}`} transform="rotate(-90 60 60)" />
            </svg>
            <div className="nu-ring-text"><b className="tnum">{n0(n.totals.kcal)}</b><small className="tnum">/ {t.kcal}</small></div>
          </div>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="nu-macro-top"><span>Eiwit</span><span className="tnum">{n0(n.totals.protein)} / {t.protein_g} g</span></div>
            <ProgressBar value={n.totals.protein} max={t.protein_g} tone="success" label="Eiwit" />
            <span className={`nu-status ${st?.done ? 'ok' : st?.behind ? 'behind' : ''}`} style={{ fontSize: 12 }}>
              {st?.done ? 'Doel gehaald' : `Nog ${n0(st?.leftKcal)} kcal${st?.behind ? ' · achter op schema' : ''}`}
            </span>
          </div>
        </div>
      ) : <p className="t-meta" style={{ margin: 0 }}>Stel je doelen in om je macro's te volgen.</p>}
    </Card>
  )
}
