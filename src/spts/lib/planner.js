// SPTS Smart Planner: gain/sec per stat (Live → Gekalibreerd → Geschat) en multi-stage ETA's.
// Model: gain/sec op een plek = baseRate × Give(plek) × (huidige multiplier / multiplier bij kalibratie).
// baseRate = gemeten gain/sec ÷ Give van de plek waar gemeten is (bevat dus alle verborgen bonussen: wing/shard/rank/event, tick-tijd).

import { STATS, ladder, bestSpot, nextSpot, num, parseNum, gearTier, spotByGive } from './progression'

export const ONLINE_MS = 20000
export const isOnline = (acc, now = Date.now()) => !!acc && now - new Date(acc.last_seen).getTime() < ONLINE_MS
const PASS = { FS: 'x2FS', BT: 'x2BT', PP: 'x2PP' }

export const SOURCE_LABEL = { live: 'Live', calibrated: 'Gekalibreerd', estimated: 'Geschat' }
export const SOURCE_TONE = { live: 'success', calibrated: 'info', estimated: 'warning' }

/** Snelheid per eenheid Give voor één stat. → { base, source, at?, spot? } */
export function rateFor(acc, cal, stat, now = Date.now()) {
  const live = acc?.live || {}
  const multiNow = num(live.multipliers?.[stat], NaN)
  const g = num(live.gainPerSec?.[stat], 0), give = num(live.spotGive?.[stat], 0)
  if (isOnline(acc, now) && g > 0 && give > 0) return { base: g / give, source: 'live', gainNow: g, spotGive: give }
  const c = cal?.[stat]
  if (c && c.base_rate > 0) {
    const ratio = Number.isFinite(multiNow) && c.stat_multi > 0 ? multiNow / c.stat_multi : 1
    return { base: c.base_rate * ratio, source: 'calibrated', at: c.updated_at, spot: c.spot, ratio }
  }
  // Simpele schatting: multiplier × x2-gamepass per tick (het script kan estBaseRate sturen als het beter weet)
  const est = num(live.estBaseRate?.[stat], NaN)
  if (Number.isFinite(est) && est > 0) return { base: est, source: 'estimated' }
  const pass = live.gamepasses?.[PASS[stat]] ? 2 : 1
  const tick = num(live.tickSeconds, 1) || 1
  return { base: ((Number.isFinite(multiNow) && multiNow > 0 ? multiNow : 1) * pass) / tick, source: 'estimated' }
}

/**
 * Van `from` naar `to`, telkens op de beste plek die op dat moment vrij is (upgrades worden meegenomen).
 * startGive: Give waar je nu echt traint (anders de beste plek met je huidige gear).
 */
export function simulate(spots, from, to, base, startGive, startLabel) {
  const res = { seconds: 0, steps: [], flatSeconds: Infinity, saved: 0 }
  if (!(to > from)) return { ...res, flatSeconds: 0 }
  if (!(base > 0)) return { ...res, seconds: Infinity }
  let v = from
  // Eerste stuk: waar je nu echt traint (een al vrije betere plek telt pas mee als "Upgrade klaar", niet stilzwijgend)
  const cur0 = startGive || bestSpot(spots, v)?.give || 0
  let give = cur0
  res.flatSeconds = cur0 > 0 ? (to - from) / (base * cur0) : Infinity
  const breaks = [...new Set(spots.map(s => s.req).filter(r => r > from && r < to))].sort((a, b) => a - b)
  for (const b of [...breaks, to]) {
    const spot = v === from ? null : bestSpot(spots, v)
    const g = Math.max(spot?.give || 0, give) // nooit terug naar een slechtere plek
    if (!(g > 0)) return { ...res, seconds: Infinity }
    const sec = (b - v) / (base * g)
    const last = res.steps[res.steps.length - 1]
    if (last && last.give === g) { last.to = b; last.seconds += sec }
    else res.steps.push({ label: spot?.label || startLabel || spotByGive(spots, g)?.label || 'Huidige plek', give: g, from: v, to: b, rate: base * g, seconds: sec })
    res.seconds += sec
    v = b
    give = g
  }
  res.saved = Math.max(0, res.flatSeconds - res.seconds)
  return res
}

/** Alles wat de planner per stat nodig heeft. variant voor BT: 'death' | 'safe'. */
export function statPlan(acc, cal, prog, stat, variant = 'death', now = Date.now()) {
  const live = acc?.live || {}
  const v = num(live.stats?.[stat], 0)
  const spots = ladder(stat, prog, variant)
  const rate = rateFor(acc, cal, stat, now)
  const owned = bestSpot(spots, v, live.gear)
  const best = bestSpot(spots, v)
  const training = rate.source === 'live'
  const curGive = training ? rate.spotGive : owned?.give || 0
  // Naam van de plek: bij live trainen de plek met dezelfde Give, anders de beste met je gear
  const current = training ? (spotByGive(spots, curGive) || { label: 'Huidige plek', give: curGive }) : owned
  const kind = best?.gear?.kind
  const tierKnown = kind ? (gearTier(live.gear, kind) ?? 0) > 0 : false
  const next = nextSpot(spots, v, { give: Math.max(curGive, best?.give || 0) })
  const gainNow = rate.base * curGive
  return {
    stat, variant, value: v, spots, rate, owned, current, best, next, curGive, gainNow,
    // alleen als we je gear-tier echt kennen en die lager is dan wat je stat al toelaat
    upgradeReady: best && owned && best.give > owned.give && !training && tierKnown ? best : null,
    need: next ? next.req - v : null,
    jump: next && curGive > 0 ? next.give / curGive : null,
    etaNext: next ? simulate(spots, v, next.req, rate.base, curGive, current?.label).seconds : null,
  }
}

/** Doel-calculator: tijd tot `target` met alle upgrades onderweg. */
export function goalPlan(acc, cal, prog, stat, target, variant = 'death', now = Date.now()) {
  const p = statPlan(acc, cal, prog, stat, variant, now)
  const t = parseNum(target)
  if (!Number.isFinite(t)) return { ...p, target: NaN, sim: null }
  return { ...p, target: t, sim: simulate(p.spots, p.value, t, p.rate.base, p.curGive, p.current?.label) }
}

const STAT_ALIASES = { fs: 'FS', 'fist strength': 'FS', fist: 'FS', bt: 'BT', 'body toughness': 'BT', body: 'BT', pp: 'PP', 'psychic power': 'PP', psychic: 'PP', ms: 'MS', 'movement speed': 'MS', jf: 'JF', 'jump force': 'JF' }
export function goalStat(goal) {
  if (goal?.stat && STATS.includes(String(goal.stat).toUpperCase())) return String(goal.stat).toUpperCase()
  const l = String(goal?.label || goal?.name || '').toLowerCase().trim()
  for (const [k, s] of Object.entries(STAT_ALIASES)) if (l === k || l.startsWith(k + ' ')) return s
  return null
}

/** Main Quest: per stat-doel de ETA + totaal (na elkaar trainen; parallel = langste). */
export function mainQuestEta(acc, cal, prog, quest, now = Date.now()) {
  const goals = (quest?.goals || []).map(g => {
    const stat = goalStat(g)
    const target = parseNum(g.target)
    const current = stat ? num(g.current ?? acc?.live?.stats?.[stat], 0) : num(g.current, 0)
    const done = g.done ?? (Number.isFinite(target) && current >= target)
    let eta = null, source = null
    if (stat && !done && Number.isFinite(target)) {
      const p = goalPlan(acc, cal, prog, stat, target, 'death', now)
      eta = p.sim ? p.sim.seconds : null
      source = p.rate.source
    }
    return { ...g, stat, current, target, done, eta, source }
  })
  const open = goals.filter(g => g.eta != null)
  return {
    goals,
    total: open.reduce((s, g) => s + g.eta, 0),
    parallel: open.reduce((m, g) => Math.max(m, g.eta), 0),
    hasEta: open.length > 0,
    otherOpen: goals.filter(g => !g.done && g.eta == null).length,
  }
}
