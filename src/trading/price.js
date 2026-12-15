// Prijsnotatie per instrument (zonder Supabase, zodat het ook in node-tests werkt)
export const digits = (s) => (s === 'DXY' || /JPY/.test(s) ? 3 : s === 'XAUUSD' || s === 'NAS100' ? 2 : 5)
export const fmtPrice = (s, v) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(digits(s)))
export const symbolLabel = (s) => (s === 'DXY' ? 'DXY (berekend)' : s)
