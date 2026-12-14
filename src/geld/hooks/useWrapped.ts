import { useEffect, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { todayStr } from '../lib/format'
import { buildWrapped, type Wrapped, type WrapCat, type WrapTx, type WrapExpense } from '../lib/wrapped'

const COLS = 'booking_date, paid_date, amount, counterparty, counterparty_iban, description, status, suggested_kind, account_uid'

async function loadTx(userId: string, from: string, to: string, withPaid: boolean): Promise<WrapTx[]> {
  const out: WrapTx[] = []
  for (let page = 0; page < 10; page++) {
    const { data, error } = await supabase.from('bank_transactions')
      .select(withPaid ? COLS : COLS.replace('paid_date, ', ''))
      .eq('user_id', userId).gte('booking_date', from).lte('booking_date', to)
      .order('booking_date').range(page * 1000, page * 1000 + 999)
    if (error) throw new Error(error.message)
    out.push(...((data || []) as unknown as WrapTx[]))
    if (!data || data.length < 1000) break
  }
  return out
}

/** Laadt alle ING-transacties + uitgaven van een jaar en rekent de Wrapped uit. */
export function useWrapped(userId: string, year: number, cats: WrapCat[], enabled: boolean) {
  const [data, setData] = useState<Wrapped | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    setData(null); setError(null)
    ;(async () => {
      const from = `${year}-01-01`, to = `${year}-12-31`
      // tot 7 dagen in het nieuwe jaar: betaaldatum kan in het oude jaar vallen
      const toPlus = `${year + 1}-01-07`
      try {
        // Alleen de betaalrekening(en): transacties op een spaarrekening zelf tellen niet
        const { data: accs } = await supabase.from('bank_accounts').select('uid, kind').eq('user_id', userId)
        const spaar = new Set(((accs || []) as { uid: string; kind: string }[]).filter(a => a.kind === 'spaar').map(a => a.uid))
        let txs: WrapTx[]
        try { txs = await loadTx(userId, from, toPlus, true) } catch { txs = await loadTx(userId, from, toPlus, false) }
        const { data: exp } = await supabase.from('expenses')
          .select('amount, date, category, is_income, is_planned, is_savings_withdrawal, is_savings_contribution, is_loan_repayment')
          .eq('user_id', userId).gte('date', from).lte('date', to).limit(5000)
        if (cancelled) return
        const own = txs.filter(t => !spaar.has(t.account_uid))
        setData(buildWrapped(own, (exp || []) as WrapExpense[], cats, year, todayStr()))
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => { cancelled = true }
    // cats wisselt van referentie bij elke render; alleen de ids tellen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, year, enabled, cats.map(c => c.id).join(',')])

  return { data, error }
}
