// Leestool voor de iPhone-widget "Hypex Home" (Claude-widgets). Eén aanroep, alleen lezen
// (readOnlyHint, zodat de iPhone hem op de achtergrond mag verversen): vandaag (agenda + taken
// met tijd, te laat, routines) en de koersen + DXY-candles uit de prijs-agent. Geen geld/bank:
// Claude-widgets mogen geen financiële gegevens uit een connector tonen.
const planner = require('./planner')
const trading = require('./trading')

const TOOL = {
  name: 'hypex_widget',
  description: 'Alleen voor de iPhone-widget: compact dagoverzicht + koersen. Niet gebruiken in gesprekken.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
}

// MijnX geeft een vakcode als titel; de beschrijving heeft de leesbare naam (zelfde regel als de app)
function nameOf(e) {
  let n = String(e.title || '').trim()
  const ds = String(e.description || '')
  if (/^[A-Z]{3,}\d/.test(n) && ds.startsWith(n)) {
    const w = ds.slice(n.length).trim().split(/\s+/)
    while (w.length > 1 && /^([A-Z0-9]+|S\d+[a-z]?)$/.test(w[0])) w.shift()
    if (w.join('')) n = w.join(' ')
  }
  return n.replace(/\s*\(.*\)\s*$/, '').slice(0, 60) || 'Bezig'
}

const hm = s => String(s || '').slice(11, 16)

async function build(sb, uid) {
  const [today, quotes, dxy] = await Promise.all([
    planner.callTool(sb, uid, 'get_today', {}),
    trading.callTool(sb, uid, 'get_chart', {}).catch(() => null),
    trading.callTool(sb, uid, 'get_chart', { symbol: 'DXY', tf: 'H1', candles: 24 }).catch(() => null),
  ])
  const day = today.date
  const items = []
  for (const e of today.agenda || []) {
    if (e.all_day || !e.start || !e.end) continue
    items.push({ n: nameOf(e), k: e.type || '', s: hm(e.start), e: e.end.slice(0, 10) > day ? '24:00' : hm(e.end), r: e.travel_before_min || 0 })
  }
  const tk = today.tasks || {}
  for (const list of Object.values(tk.by_daypart || {})) for (const t of list || []) {
    if (!t.time || t.date !== day) continue
    items.push({ n: String(t.title || 'Taak').slice(0, 60), k: t.type || '', s: t.time, e: t.end_time || null, m: t.duration_min || 30, r: t.travel_before_min || 0 })
  }
  items.sort((a, b) => a.s.localeCompare(b.s))
  const rs = (tk.routines || []).filter(r => r.next_due === day || r.last_done === day)
  const q = quotes?.koersen || {}
  const fx = {}
  for (const s of ['DXY', 'EURUSD', 'GBPUSD']) if (q[s]?.prijs != null) fx[s] = { p: q[s].prijs, pct: q[s].dag_verandering_pct ?? null }
  const chart = dxy?.candles_H1 ? {
    c: dxy.candles_H1.map(x => x[4]), t0: dxy.candles_H1[0]?.[0] || null,
    open: dxy.dag_open ?? null, hi: dxy.vandaag?.hoog ?? null, lo: dxy.vandaag?.laag ?? null,
    boven: dxy.dichtstbijzijnde_levels?.erboven ?? null, onder: dxy.dichtstbijzijnde_levels?.eronder ?? null,
  } : null
  return {
    date: day, now: today.now,
    items: items.slice(0, 12),
    late: (tk.overdue || []).length,
    routines: { done: rs.filter(r => r.last_done === day).length, all: rs.length },
    fx, chart,
    agent: dxy?.prijs_agent?.online ?? quotes?.prijs_agent?.online ?? null,
    koersen_van: dxy?.koersen_van || quotes?.koersen_van || null,
  }
}

module.exports = { TOOL, build }
