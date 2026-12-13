import { supabase } from '../../supabaseClient'

// Data voor de grafiek: candles (van de prijs-agent) en tekeningen per instrument.
// Los van de grafiek zodat hij met nepdata te testen is.

const PAGE = 1000
const STEP = { M15: 15, M30: 30, H1: 60, H4: 240, D: 20 * 60 }

/** Verschoven dubbele candles (oude agent, weekend-tijdzone) weglaten: een candle die eerder
 *  begint dan de vorige + één timeframe hoort er niet. W/M blijven zoals ze zijn. */
export function cleanBars(bars, tf) {
  const step = STEP[tf] * 60000
  if (!step) return bars
  const out = []
  for (const b of bars) {
    const prev = out[out.length - 1]
    if (prev && b.timestamp < prev.timestamp + step) continue
    out.push(b)
  }
  return out
}

export const chartApi = {
  /** Candles ouder dan `before` (ms), nieuwste eerst opgehaald, oplopend terug. */
  async candles(symbol, tf, before = null) {
    let q = supabase.from('trading_candles').select('t,o,h,l,c').eq('symbol', symbol).eq('tf', tf).order('t', { ascending: false }).limit(PAGE)
    if (before) q = q.lt('t', new Date(before).toISOString())
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const bars = cleanBars((data || []).map(r => ({ timestamp: Date.parse(r.t), open: r.o, high: r.h, low: r.l, close: r.c })).reverse(), tf)
    return { bars, more: (data || []).length === PAGE }
  },
  async drawings(symbol) {
    const { data, error } = await supabase.from('trading_drawings').select('*').eq('symbol', symbol)
    if (error) throw new Error(error.message)
    return data || []
  },
  async saveDrawing(row) {
    const { error } = await supabase.from('trading_drawings').upsert({ ...row, updated_at: new Date().toISOString() })
    if (error) console.warn('[chart] tekening opslaan', error.message)
  },
  async deleteDrawing(id) {
    const { error } = await supabase.from('trading_drawings').delete().eq('id', id)
    if (error) console.warn('[chart] tekening verwijderen', error.message)
  },
}
