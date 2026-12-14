// ING Wrapped: jaaroverzicht uit de banktransacties (zoals Spotify Wrapped).
// Puur rekenwerk, los van React, zodat het met nepdata te testen is.

export interface WrapTx {
  booking_date: string
  paid_date?: string | null
  amount: number                 // + = bij, − = af
  counterparty: string | null
  counterparty_iban?: string | null
  description?: string | null
  status: string
  suggested_kind?: string | null
  account_uid: string
}
export interface WrapExpense {
  amount: number; date: string; category: string
  is_income?: boolean; is_planned?: boolean
  is_savings_withdrawal?: boolean; is_savings_contribution?: boolean; is_loan_repayment?: boolean
}
export interface WrapCat { id: string; label: string; emoji: string; color: string }

export interface Place { name: string; total: number; count: number; avg: number }
export interface Wrapped {
  year: number
  untilLabel: string | null       // "t/m 14 dec" als het jaar nog loopt
  txCount: number
  out: number; inn: number; net: number
  saved: number                   // netto naar spaarrekeningen
  cash: number                    // opgenomen bij de geldautomaat
  months: { m: number; out: number; inn: number }[]
  busiest: { m: number; out: number } | null
  calmest: { m: number; out: number } | null
  topVisits: Place[]
  topAmount: Place[]
  biggest: { name: string; amount: number; date: string } | null
  small: { count: number; total: number }
  subs: { name: string; monthly: number; total: number; months: number }[]
  weekdays: number[]              // aantal betalingen ma..zo
  favDay: number                  // 0 = ma
  streak: { days: number; from: string; to: string } | null
  categories: { cat: WrapCat; total: number; pct: number }[]
  first: { name: string; amount: number; date: string } | null
  persona: { title: string; emoji: string; text: string }
}

export const MONTHS_LONG = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
export const DAYS_LONG = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag']

const SMALL_WORDS = new Set(['van', 'de', 'der', 'den', 'het', 'en', 'of', 'bv', 'b.v.', 'nv', 'n.v.'])

/** "ALBERT HEIJN 1032" → "Albert Heijn", "Jumbo Binnenloop" blijft, "Apple Services" blijft. */
export function cleanName(raw: string | null | undefined): string {
  let s = (raw || '').trim()
  if (!s) return 'Onbekend'
  s = s.replace(/\b(B\.?V\.?|N\.?V\.?)\s*$/i, '').replace(/[\s,]+(\d[\d\s-]*)$/, '').replace(/\s+/g, ' ').trim()
  s = s.replace(/^(CCV|SumUp|Zettle|PAY\.nl|Mollie)\s*\*\s*/i, '')
  if (s === s.toUpperCase() && /[A-Z]/.test(s)) {
    s = s.toLowerCase().split(' ').map((w, i) => (i > 0 && SMALL_WORDS.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  }
  return s || 'Onbekend'
}

const isSavingsLike = (t: WrapTx) =>
  /spaarrekening|oranje spaar/i.test(`${t.counterparty || ''} ${t.description || ''}`)
  || t.suggested_kind === 'spaarstorting' || t.suggested_kind === 'spaaropname'
const isInternal = (t: WrapTx) => t.suggested_kind === 'intern'
const isAtm = (t: WrapTx) => /geldautomaat|\bATM\b|opname/i.test(t.counterparty || '') && !(t.counterparty || '').toLowerCase().includes('spaar')

const dayOf = (t: WrapTx) => (t.paid_date || t.booking_date).slice(0, 10)
/** 0 = maandag */
const weekdayOf = (iso: string) => (new Date(iso + 'T12:00').getDay() + 6) % 7
const addDay = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function buildWrapped(all: WrapTx[], expenses: WrapExpense[], cats: WrapCat[], year: number, today: string): Wrapped {
  const inYear = all.filter(t => t.status !== 'pending' && dayOf(t).startsWith(String(year)))
  const savings = inYear.filter(isSavingsLike)
  const real = inYear.filter(t => !isSavingsLike(t) && !isInternal(t))
  const outs = real.filter(t => t.amount < 0)
  const ins = real.filter(t => t.amount > 0)
  const sum = (xs: WrapTx[]) => xs.reduce((s, t) => s + Math.abs(t.amount), 0)

  const out = sum(outs), inn = sum(ins)
  const saved = -savings.reduce((s, t) => s + t.amount, 0)
  const atm = outs.filter(isAtm)
  const shops = outs.filter(t => !isAtm(t))

  // Per maand
  const lastMonth = today.startsWith(String(year)) ? Number(today.slice(5, 7)) - 1 : 11
  const months = Array.from({ length: 12 }, (_, m) => ({ m, out: 0, inn: 0 }))
  for (const t of real) {
    const m = Number(dayOf(t).slice(5, 7)) - 1
    if (t.amount < 0) months[m].out += -t.amount; else months[m].inn += t.amount
  }
  const active = months.filter(x => x.m <= lastMonth && (x.out > 0 || x.inn > 0))
  const busiest = active.length ? active.reduce((a, b) => b.out > a.out ? b : a) : null
  // Lopende maand telt niet als "zuinigste"
  const done = active.filter(x => x.m < lastMonth || !today.startsWith(String(year)))
  const calmest = done.length > 1 ? done.reduce((a, b) => b.out < a.out ? b : a) : null

  // Per plek
  const places = new Map<string, Place>()
  for (const t of shops) {
    const name = cleanName(t.counterparty)
    const key = name.toLowerCase()
    const p = places.get(key) || { name, total: 0, count: 0, avg: 0 }
    p.total += -t.amount; p.count += 1
    places.set(key, p)
  }
  const list = [...places.values()].map(p => ({ ...p, avg: p.total / p.count }))
  const topVisits = [...list].sort((a, b) => b.count - a.count || b.total - a.total).slice(0, 5)
  const topAmount = [...list].sort((a, b) => b.total - a.total).slice(0, 5)

  const big = shops.reduce<WrapTx | null>((a, t) => !a || t.amount < a.amount ? t : a, null)
  const biggest = big ? { name: cleanName(big.counterparty), amount: -big.amount, date: dayOf(big) } : null

  const smallTx = shops.filter(t => -t.amount < 5)
  const small = { count: smallTx.length, total: sum(smallTx) }

  // Abonnementen: in ≥ 3 verschillende maanden, ongeveer hetzelfde bedrag, niet vaker dan ~2× per maand
  const subs: Wrapped['subs'] = []
  const byPlace = new Map<string, WrapTx[]>()
  for (const t of shops) {
    const k = cleanName(t.counterparty).toLowerCase()
    byPlace.set(k, [...(byPlace.get(k) || []), t])
  }
  for (const txs of byPlace.values()) {
    const ms = new Set(txs.map(t => dayOf(t).slice(0, 7)))
    if (ms.size < 3 || txs.length > ms.size * 2) continue
    const amts = txs.map(t => -t.amount).sort((a, b) => a - b)
    const median = amts[Math.floor(amts.length / 2)]
    const steady = amts.filter(a => Math.abs(a - median) <= Math.max(1, median * 0.2)).length / amts.length
    if (steady < 0.7 || median > 400) continue
    const total = amts.reduce((s, a) => s + a, 0)
    subs.push({ name: cleanName(txs[0].counterparty), monthly: total / ms.size, total, months: ms.size })
  }
  subs.sort((a, b) => b.total - a.total)

  // Weekdagen
  const weekdays = [0, 0, 0, 0, 0, 0, 0]
  for (const t of shops) weekdays[weekdayOf(dayOf(t))] += 1
  const favDay = weekdays.indexOf(Math.max(...weekdays))

  // Langste reeks dagen zonder (winkel)uitgave, binnen de periode met data
  const spendDays = new Set(shops.map(dayOf))
  const firstDay = inYear.map(dayOf).sort()[0]
  const lastDay = today.startsWith(String(year)) ? today : `${year}-12-31`
  let streak: Wrapped['streak'] = null
  if (firstDay) {
    let run = 0, start = firstDay
    for (let d = firstDay; d <= lastDay; d = addDay(d, 1)) {
      if (spendDays.has(d)) { run = 0; continue }
      if (run === 0) start = d
      run += 1
      if (!streak || run > streak.days) streak = { days: run, from: start, to: d }
    }
  }

  // Categorieën uit je uitgaven (de app weet daar de categorie)
  const catTotals = new Map<string, number>()
  for (const e of expenses) {
    if (!e.date.startsWith(String(year)) || e.is_income || e.is_planned || e.is_savings_contribution || e.is_savings_withdrawal || e.is_loan_repayment) continue
    catTotals.set(e.category, (catTotals.get(e.category) || 0) + Number(e.amount))
  }
  const catSum = [...catTotals.values()].filter(v => v > 0).reduce((s, v) => s + v, 0)
  const fallback = cats.find(c => c.id === 'overig') || { id: 'overig', label: 'Overig', emoji: '💸', color: '#94A3B8' }
  const categories = [...catTotals.entries()].filter(([, v]) => v > 0)
    .map(([id, total]) => ({ cat: cats.find(c => c.id === id) || { ...fallback, id }, total, pct: catSum ? total / catSum : 0 }))
    .sort((a, b) => b.total - a.total).slice(0, 5)

  const firstTx = [...shops].sort((a, b) => dayOf(a).localeCompare(dayOf(b)))[0]
  const first = firstTx ? { name: cleanName(firstTx.counterparty), amount: -firstTx.amount, date: dayOf(firstTx) } : null

  return {
    year,
    untilLabel: today.startsWith(String(year)) ? `t/m ${Number(today.slice(8, 10))} ${MONTHS_LONG[lastMonth].slice(0, 3)}` : null,
    txCount: real.length,
    out, inn, net: inn - out, saved, cash: sum(atm),
    months, busiest, calmest, topVisits, topAmount, biggest, small, subs, weekdays, favDay, streak, categories, first,
    persona: personaOf(categories, saved, inn, topVisits[0]),
  }
}

function personaOf(categories: Wrapped['categories'], saved: number, inn: number, fav?: Place): Wrapped['persona'] {
  if (inn > 0 && saved / inn >= 0.2) return { title: 'De Spaarkoning', emoji: '👑', text: `Je zette ${Math.round(saved / inn * 100)}% van wat binnenkwam opzij. Dat doen weinig mensen je na.` }
  const top = categories[0]?.cat.id
  const map: Record<string, Wrapped['persona']> = {
    boodschappen: { title: 'De Huishouder', emoji: '🛒', text: 'Je geld ging vooral naar de supermarkt. Slim: zelf koken is goedkoper dan buiten de deur eten.' },
    eten: { title: 'De Foodie', emoji: '🍔', text: 'Eten en drinken was je grootste post. Je weet wat lekker is.' },
    transport: { title: 'De Reiziger', emoji: '🚌', text: 'Je was veel onderweg: transport was je grootste post.' },
    kleding: { title: 'De Trendsetter', emoji: '👕', text: 'Kleding stond bovenaan. Je loopt er goed bij.' },
    sport: { title: 'De Atleet', emoji: '⚽', text: 'Sport was je grootste post. Investeren in jezelf.' },
    abonnementen: { title: 'De Vaste-Lastenheld', emoji: '🏠', text: 'Het meeste ging naar vaste lasten. Huur en verzekeringen: volwassen hoor.' },
  }
  if (top && map[top]) return map[top]
  if (fav) return { title: 'De Vaste Klant', emoji: '⭐', text: `${fav.name} kent je inmiddels bij naam: ${fav.count} keer dit jaar.` }
  return { title: 'De Allrounder', emoji: '✨', text: 'Je geld ging alle kanten op. Van alles een beetje.' }
}
