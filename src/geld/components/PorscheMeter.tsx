import { useEffect, useState } from 'react'
import { Flag } from 'lucide-react'
import { GlassCard } from './ui/Glass'
// @ts-ignore JS-module
import { supabase } from '../../supabaseClient'
import { fmt } from '../lib/format'
import { PorscheArt, PHOTO_CREDIT } from './PorscheSilhouette'

// Porsche-meter (Hypex Motivation): hoe dichtbij de Porsche komt. Alleen echt geld telt (money_streams:
// trading-payouts, online business, beleggen); challenge-winst is kapitaal van de prop firm en staat er los onder.

const MILESTONES = [1, 1000, 10000, 50000, 100000, 250000]
const LABEL: Record<string, string> = { trading_payout: 'Trading-payouts', business: 'Online business', beleggen: 'Beleggen' }

type Data = { model: string; target: number; total: number; by: Record<string, number>; challenge: { profit: number; target: number; phase: string } | null }

export function PorscheMeter() {
  const [d, setD] = useState<Data | null>(null)
  useEffect(() => {
    let off = false
    ;(async () => {
      const [cfg, streams, acc] = await Promise.all([
        supabase.from('budget_config').select('porsche').maybeSingle(),
        supabase.from('money_streams').select('source, amount_eur'),
        supabase.from('trading_accounts').select('kind, phase, start_balance, balance, rules').eq('active', true).limit(1),
      ])
      if (off || streams.error) return // migratie add_trading.sql nog niet gedraaid → niet tonen
      const goal = { model: '911 GT3', target: 250000, ...((cfg.data as { porsche?: object } | null)?.porsche || {}) } as { model: string; target: number }
      const by: Record<string, number> = { trading_payout: 0, business: 0 }
      for (const s of (streams.data || []) as { source: string; amount_eur: number }[]) by[s.source] = (by[s.source] || 0) + Number(s.amount_eur || 0)
      const a = (acc.data || [])[0] as { kind: string; phase: string; start_balance: number; balance: number; rules?: { target_pct?: number; phase2_target_pct?: number } } | undefined
      const challenge = a && a.kind === 'challenge' ? {
        profit: Math.round((Number(a.balance) - Number(a.start_balance)) * 100) / 100,
        target: Number(a.start_balance) * (String(a.phase) === '2' ? (a.rules?.phase2_target_pct ?? 5) : (a.rules?.target_pct ?? 8)) / 100,
        phase: String(a.phase),
      } : null
      setD({ ...goal, total: Object.values(by).reduce((x, y) => x + y, 0), by, challenge })
    })()
    return () => { off = true }
  }, [])
  if (!d) return null
  const pct = Math.min(100, d.total / d.target * 100)
  const next = MILESTONES.find(m => m > d.total) ?? d.target
  return (
    <GlassCard className="p-4 relative overflow-hidden">
      <PorscheArt pct={pct} />
      <div className="relative">
      <div className="flex items-center gap-2">
        <Flag size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" />
        <p className="m-0 text-[13px] font-bold text-white/85 flex-1">Porsche {d.model}</p>
        <span className="text-[12px] text-white/45 tabular-nums">{fmt(d.target)}</span>
      </div>
      <p className="m-0 mt-2 text-[24px] font-extrabold tabular-nums" style={{ color: 'var(--c-text)' }}>{fmt(d.total)}
        <span className="text-[12px] font-semibold text-white/40 ml-2">{pct < 0.1 && d.total > 0 ? '<0,1' : pct.toLocaleString('nl-NL', { maximumFractionDigits: 1 })}%</span></p>
      <div className="mt-2 h-2 rounded-full overflow-hidden" style={{ background: 'var(--c-surface-3)' }} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Porsche-meter">
        <div style={{ width: `${Math.max(pct, d.total > 0 ? 1 : 0)}%`, height: '100%', background: 'var(--accent)', borderRadius: 999 }} />
      </div>
      <p className="m-0 mt-1.5 text-[11px] text-white/40">Volgende mijlpaal: {next === 1 ? 'eerste euro' : fmt(next)}</p>
      <div className="mt-3 flex flex-col gap-1.5">
        {Object.entries(d.by).map(([k, v]) => (
          <div key={k} className="flex items-center text-[12px]">
            <span className="flex-1 text-white/60">{LABEL[k] || k}</span>
            <span className="tabular-nums font-semibold" style={{ color: v > 0 ? 'var(--c-text)' : 'var(--c-text-3)' }}>{v > 0 ? fmt(v) : k === 'business' ? 'nog te starten' : '€ 0'}</span>
          </div>
        ))}
      </div>
      {d.challenge && (
        <p className="m-0 mt-3 text-[11px] leading-relaxed text-white/45">
          Challenge fase {d.challenge.phase}: {d.challenge.profit >= 0 ? '+' : '−'}${Math.abs(d.challenge.profit).toFixed(2)} van ${d.challenge.target.toFixed(0)} → funded halen is de eerste echte stap (payouts tellen mee).
        </p>
      )}
      <a href={PHOTO_CREDIT.url} target="_blank" rel="noreferrer" className="porsche-credit">{PHOTO_CREDIT.text}</a>
      </div>
    </GlassCard>
  )
}
