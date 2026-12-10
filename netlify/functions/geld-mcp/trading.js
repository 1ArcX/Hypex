// Hypex Trading (fase 3): challenge-account, tradingjournal, weekly outlooks, Forex Factory-nieuws, Porsche-geldstromen.
// Regels van Fachri (EURUSD/GBPUSD, 5GM/ICT, Funding Pips 5K 2-Step): lots eerst, regelbreuk bovenaan, geen advies.

const { helpers: H } = require('./planner')

const FF_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json'
const NEWS_TTL = 6 * 3600 * 1000
const CURRENCIES = ['USD', 'EUR', 'GBP']
const DEFAULT_RULES = { target_pct: 8, phase2_target_pct: 5, daily_loss_pct: 5, max_loss_pct: 10, min_days: 3, inactivity_days: 30, risk_pct: 1, max_trades_day: 1, window: '14:30-17:30' }
const PORSCHE = { model: '911 GT3', target: 250000 }
const r2 = (n) => Math.round(n * 100) / 100

const S = (props, required) => ({ type: 'object', properties: props, ...(required ? { required } : {}) })
const str = (description, extra = {}) => ({ type: 'string', description, ...extra })
const num = (description) => ({ type: 'number', description })
const bool = (description) => ({ type: 'boolean', description })

const TRADE_PROPS = {
  id: str('Bestaande trade bijwerken (weglaten = nieuw)'),
  date: str('YYYY-MM-DD (standaard vandaag)'), instrument: str('bv. EURUSD, GBPUSD'), direction: str('long of short', { enum: ['long', 'short'] }),
  entry_time: str('Instaptijd HH:MM (NL-tijd)'), timeframe: str('Timeframe van het model, bv. M15, H1, H4'), model: str('swing of intraday', { enum: ['swing', 'intraday'] }),
  bias_week: str('DXY-bias week'), bias_day: str('DXY-bias dag'), trigger: str('Trigger, bv. "alert DXY 102,6 geraakt"'),
  sweep: bool('Sweep gezien'), mss: bool('MSS gezien'), fvg: bool('Instap in FVG'), full_model: bool('Volledig model op M15+ en level vooraf genoteerd (nodig buiten het venster)'),
  entry: num('Instapprijs'), stop: num('Stop'), target: num('Target'), risk_pct: num('Risico in % (standaard 1)'), lots: num('Gebruikte lots'),
  status: str('open, closed of skipped (overgeslagen setup)', { enum: ['open', 'closed', 'skipped'] }),
  result_r: num('Resultaat in R'), pnl: num('Resultaat in $ (netto vóór commissie)'), commission: num('Commissie in $'),
  exit_reason: str('Reden van exit: target, stop, BE, handmatig of tijd'), management: str('Wat je onderweg aan de trade deed'),
  exit: num('Uitstapprijs'), close_time: str('Sluittijd HH:MM (NL-tijd)'), close_date: str('Sluitdatum YYYY-MM-DD als die anders is dan date'),
  window: str('Venster als er geen instaptijd is: london (09:00–14:30), us (14:30–17:30) of ander', { enum: ['london', 'us', 'ander'] }),
  planned: bool('Vooraf gepland (level/outlook genoteerd)'), tags: { type: 'array', items: { type: 'string' }, description: 'Labels, bv. unplanned, cpi, runner, plan' },
  close_back: bool('Close back na de sweep'), displacement: bool('Displacement gezien'), positions: num('Aantal posities als dit één sessie-entry is'), r_approx: bool('R is een schatting'),
  rules_followed: bool('Regels gevolgd'), rules_broken: { type: 'array', items: { type: 'string' }, description: 'Welke regels niet' },
  feeling: str('Gevoel: rustig, gehaast, na een verlies…'), lesson: str('Wat je leerde'), shot_before: str('Screenshot-link vóór'), shot_after: str('Screenshot-link na'),
  after_note: str('Bij overgeslagen setup: wat prijs daarna deed'),
}

const TOOLS = [
  { name: 'get_trading', description: 'Trading-overzicht: challenge-account (balans, fase-doel en voortgang, ruimte tot dag-/maxverlies, handelsdagen, dagen sinds laatste trade), deze week (trades, R, $), outlook van de week, rood nieuws vandaag/deze week (USD/EUR/GBP) en alerts. Gebruik bij trading-vragen en bij "plan mijn dag" op een handelsdag.',
    inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'calc_lots', description: 'Lots uitrekenen voor het gekozen risico: risico in $ ÷ (stop-pips × $10). Geef lots als eerste getal terug aan Fachri. Opnieuw uitrekenen bij elke wijziging van instap of stop.',
    inputSchema: S({ risk_pct: num('Risico in % (standaard 1)'), stop_pips: num('Stop in pips'), entry: num('Instap (in plaats van stop_pips)'), stop: num('Stop (met entry)'), instrument: str('Standaard EURUSD') }), annotations: { readOnlyHint: true } },
  { name: 'log_trade', description: 'Trade (of overgeslagen setup) in de journal zetten of bijwerken; Fachri vertelt, jij vult in (zonder bevestiging). Rekent stop-pips, RR, lots en maandaglabel uit en geeft warnings (regelbreuken) die je BOVENAAN zet. Een gesloten trade met pnl werkt de accountbalans bij.',
    inputSchema: S(TRADE_PROPS) },
  { name: 'delete_trade', description: 'Trade uit de journal verwijderen (balans wordt teruggezet als hij gesloten was). Vraag eerst bevestiging.',
    inputSchema: S({ id: str('Trade-id') }, ['id']), annotations: { destructiveHint: true } },
  { name: 'list_trades', description: 'Journal met statistieken: winrate, gem. R, per venster (London/US/ander), maandag tegenover de rest, regels gevolgd %, overgeslagen setups.',
    inputSchema: S({ from: str('Vanaf YYYY-MM-DD (standaard 30 dagen terug)'), to: str('T/m YYYY-MM-DD'), status: str('open, closed, skipped of alle', { enum: ['open', 'closed', 'skipped', 'alle'] }) }), annotations: { readOnlyHint: true } },
  { name: 'save_outlook', description: 'Weekly outlook vastleggen (zondag/maandag). Vóór de week begint mag alles; vanaf maandag 00:00 alleen nog hit per scenario, review en score (vooraf vastgelegd, nooit achteraf aanpassen).',
    inputSchema: S({ week: str('Maandag van de week (standaard: komende week op za/zo, anders deze week)'), dxy_close: str('Hoe DXY de week sloot t.o.v. het key level (sweep of doorbraak)'),
      primary_draw: str('Waar de wick van de week waarschijnlijk komt'), secondary_draw: str('Doel van de week'), pair: str('Welk paar (via EURGBP)'),
      scenarios: { type: 'array', description: '1–3 scenario\'s; na de start alleen hit (op volgorde)', items: { type: 'object', properties: { market: { type: 'string' }, trigger: { type: 'string' }, target: { type: 'string' }, invalid: { type: 'string' }, hit: { type: ['boolean', 'null'] } } } },
      news_notes: str('Nieuws per dag gekoppeld aan het venster'), review: str('Na de week: wat raakte'), score: num('Score 0–10') }) },
  { name: 'get_news', description: 'Belangrijk nieuws (Forex Factory) voor USD/EUR/GBP: high impact, en medium alleen als het in het venster 14:30–17:30 valt. Tijden in NL-tijd.',
    inputSchema: S({ days: num('Aantal dagen vanaf vandaag (standaard rest van de week)') }), annotations: { readOnlyHint: true } },
  { name: 'update_trading_account', description: 'Account bijwerken: balans (bv. van MT5), naar fase 2 of funded (start_balance/phase_started opnieuw), label of regels. Geen accountnummers of namen opslaan.',
    inputSchema: S({ balance: num('Balans in $'), phase: str('1, 2 of funded'), kind: str('challenge, funded of eigen', { enum: ['challenge', 'funded', 'eigen'] }), start_balance: num('Startbalans van de (nieuwe) fase'), phase_started: str('YYYY-MM-DD'), label: str('Label (geen accountnummer)') }) },
  { name: 'log_money_stream', description: 'Echt geld richting de Porsche: een payout van een funded account, inkomen uit online business of beleggingen (in euro). Challenge-winst telt niet (is kapitaal van de prop firm).',
    inputSchema: S({ source: str('trading_payout, business of beleggen', { enum: ['trading_payout', 'business', 'beleggen'] }), amount_eur: num('Bedrag in euro'), date: str('YYYY-MM-DD'), note: str('Korte notitie') }, ['source', 'amount_eur']) },
  { name: 'list_price_alerts', description: 'Prijsalerts van Fachri (Trading → Alerts) + status van de prijs-agent op zijn pc (MT5-demo). Prijsalerts werken alleen als de agent online is.',
    inputSchema: S({ include_fired: bool('Ook gevuurde alerts (laatste 10)') }), annotations: { readOnlyHint: true } },
  { name: 'set_price_alert', description: 'Prijsalert zetten (of met id aanpassen) op een level dat Fachri noemt: "cross" = prijs kruist het level, "close_beyond" = candle sluit erboven/eronder op tf M15/M30/H1/H4/D (zijn close-back-regel). Hypex stuurt een pushmelding. Kies nooit zelf levels of richting voor hem; vraag als het onduidelijk is.',
    inputSchema: S({ id: str('Bestaande alert aanpassen'), symbol: str('DXY, EURUSD, GBPUSD, EURGBP, XAUUSD of NAS100', { enum: ['DXY', 'EURUSD', 'GBPUSD', 'EURGBP', 'XAUUSD', 'NAS100'] }),
      level: num('Prijsniveau'), kind: str('cross of close_beyond (standaard close_beyond als hij "close" zegt, anders cross)', { enum: ['cross', 'close_beyond'] }),
      direction: str('above of below; verplicht bij close_beyond, weglaten bij cross = beide kanten', { enum: ['above', 'below'] }),
      tf: str('Timeframe voor close_beyond', { enum: ['M15', 'M30', 'H1', 'H4', 'D'] }), note: str('Korte notitie, bv. "weekly high"'), active: bool('Aan/uit (bv. gevuurde alert opnieuw aanzetten)') }) },
  { name: 'get_chart', description: 'Live koersen en wat Fachri in de Hypex-grafiek heeft getekend (Trading → Grafiek, data van de prijs-agent op zijn pc). Zonder symbol: koers + dagverandering van DXY (berekend), EURUSD, GBPUSD, EURGBP, XAUUSD, NAS100 en hoeveel tekeningen per instrument. Met symbol: ook hoog/laag van vandaag, gisteren, deze en vorige week, de laatste candles op tf, en zijn tekeningen uitgelezen: long/short-posities (instap, stop, target, pips, RR, lots bij zijn risico, afstand tot de prijs en of instap/stop/target al geraakt is), horizontale lijnen/rays (met alert?), zones (prijs erin/erboven/eronder), trendlijnen, kanalen, tekst. Beschrijf wat er staat; geen advies of eigen levels.',
    inputSchema: S({ symbol: str('Instrument voor details', { enum: ['DXY', 'EURUSD', 'GBPUSD', 'EURGBP', 'XAUUSD', 'NAS100'] }), tf: str('Timeframe van de candles (standaard M15)', { enum: ['M15', 'M30', 'H1', 'H4', 'D', 'W', 'M'] }),
      candles: num('Aantal laatste candles (standaard 12, max 60; 0 = geen)') }), annotations: { readOnlyHint: true } },
  { name: 'delete_price_alert', description: 'Prijsalert verwijderen.', inputSchema: S({ id: str('Alert-id') }, ['id']), annotations: { destructiveHint: true } },
]
const NAMES = new Set(TOOLS.map(t => t.name))

const INSTRUCTIONS = 'Trading (Hypex Trading): Fachri tradet EURUSD/GBPUSD (richting uit DXY, kiest het zwakste paar via EURGBP) met de 5GM/ICT-methode op een 5K 2-Step challenge. '
  + 'Regels: 1% risico (tijdens de challenge vast over de startbalans: 1% = $50, 0,5% = $25; funded over de actuele balans), max 1 trade per dag, venster 14:30–17:30 NL (daarbuiten alleen met volledig model op M15+ en zonder rood nieuws binnen 30 min), nooit onder M15, niet EURUSD en GBPUSD tegelijk, geen instap vóór rood nieuws, maandag = label. '
  + 'Jij: lots eerst (calc_lots), regelbreuk bovenaan, bij een instap kort met hooguit één waarschuwing, bij een scalp onder M15 eerst "nee" zonder getal tenzij hij aandringt; spreek hem aan op overtraden, revenge, achter prijs aan na een TP en van markt willen wisselen uit frustratie. '
  + 'NOOIT: trades voor hem kiezen, financieel/koop-verkoopadvies, winst beloven, inloggen of orders plaatsen, namen of accountnummers opslaan, cursusmateriaal verspreiden. '
  + 'get_chart = live koersen + zijn tekeningen in de Hypex-grafiek (posities, levels, zones); vertel wat er staat en hoe ver de prijs ervan af is, kies geen levels en geef geen instapadvies. '
  + 'Prijsalerts (set_price_alert) alleen op levels die hij zelf noemt; ze werken als de prijs-agent op zijn pc online is (zeg het als hij offline is). '
  + 'Weekly outlook op zondag/maandag met save_outlook (vooraf vastgelegd, achteraf alleen scoren). Payouts/business-inkomen → log_money_stream (Porsche-meter).'

// ── helpers ──────────────────────────────────────────────────────────────────
const pipSize = (inst) => (/JPY/i.test(inst || '') ? 0.01 : /XAU/i.test(inst || '') ? 0.1 : 0.0001)
// pips eerst op 0,1 afronden (1.0800 − 1.0790 = 0.0010000000000000009 → anders 0,49 i.p.v. 0,50 lots)
const lotsFor = (balance, riskPct, pips) => { const p = Math.round(pips * 10) / 10; return p > 0 ? Math.floor(Math.round((balance * riskPct / 100) / (p * 10) * 1e6) / 1e4) / 100 : null }
// Vensters (NL-tijd): London 09:00–14:30, US 14:30–17:30 (grenzen inclusief), anders 'ander'
const windowOf = (hm) => (!hm ? null : hm >= '14:30' && hm <= '17:30' ? 'us' : hm >= '09:00' && hm < '14:30' ? 'london' : 'ander')
const closeDay = (t) => t.close_date || t.date
// Nieuws op hetzelfde moment samen, belangrijkste voorop: NFP > CPI > FOMC-rentebesluit > PPI > Retail Sales > rest
const NEWS_PRIO = [/non-farm/i, /\bCPI\b/i, /federal funds rate|fomc/i, /\bPPI\b/i, /retail sales/i]
const newsPrio = (title) => { const i = NEWS_PRIO.findIndex(re => re.test(title || '')); return i < 0 ? NEWS_PRIO.length : i }
const newsShort = (title) => (/non-farm employment change/i.test(title || '') ? 'NFP' : title)
function groupNews(list) {
  const g = new Map()
  for (const n of list) { const k = `${n.at}|${n.cur}`; if (!g.has(k)) g.set(k, []); g.get(k).push(n) }
  return [...g.values()].map(items => {
    const sorted = [...items].sort((a, b) => newsPrio(a.title) - newsPrio(b.title))
    return { ...sorted[0], title: sorted.map(x => newsShort(x.title)).join(' + '), impact: sorted.some(x => x.impact === 'rood') ? 'rood' : 'oranje', ...(sorted.some(x => x.in_venster) ? { in_venster: true } : {}) }
  }).sort((a, b) => a.at - b.at)
}
const net = (t) => (t && t.status === 'closed' ? Number(t.pnl || 0) - Number(t.commission || 0) : 0)
const weekOf = (day) => H.mondayOf(day)

async function account(sb, uid) {
  const { data, error } = await sb.from('trading_accounts').select('*').eq('user_id', uid).eq('active', true).order('created_at').limit(1)
  if (error) throw new Error(error.message.includes('does not exist') ? 'Trading nog niet beschikbaar: draai eerst de migratie add_trading.sql' : error.message)
  const a = data?.[0]
  if (!a) throw new Error('Nog geen trading-account. Maak er een met update_trading_account (balance + start_balance).')
  return { ...a, rules: { ...DEFAULT_RULES, ...(a.rules || {}) }, balance: Number(a.balance), start_balance: Number(a.start_balance) }
}

/** Forex Factory-week uit de cache (app_cache.ff_week), ververst als hij ouder is dan 6 uur. */
async function loadNews(sb, { force = false } = {}) {
  const { data: c } = await sb.from('app_cache').select('data, fetched_at').eq('key', 'ff_week').maybeSingle()
  const fresh = c && Date.now() - new Date(c.fetched_at).getTime() < NEWS_TTL
  if (fresh && !force) return c.data || []
  try {
    const r = await fetch(FF_URL, { headers: { 'user-agent': 'Hypex/1.0' }, signal: AbortSignal.timeout(6000) })
    if (!r.ok) throw new Error(`FF ${r.status}`)
    const list = await r.json()
    if (Array.isArray(list)) { await sb.from('app_cache').upsert({ key: 'ff_week', data: list, fetched_at: new Date().toISOString() }); return list }
  } catch (e) { console.warn('[trading] nieuws ophalen mislukt:', e.message) }
  return c?.data || []
}

/** Fachri's filter: high voor USD/EUR/GBP, medium alleen in het venster. */
function filterNews(list, win = DEFAULT_RULES.window) {
  const [ws, we] = String(win).split('-')
  const out = []
  for (const e of list || []) {
    if (!CURRENCIES.includes(e.country)) continue
    const at = new Date(e.date)
    if (isNaN(+at)) continue
    const day = H.localDay(at), time = H.localHM(at), inWin = time >= ws && time <= we
    const high = e.impact === 'High', med = e.impact === 'Medium'
    if (!high && !(med && inWin)) continue
    out.push({ day, time, at: +at, cur: e.country, title: e.title, impact: high ? 'rood' : 'oranje', ...(inWin ? { in_venster: true } : {}),
      ...(e.forecast ? { forecast: e.forecast } : {}), ...(e.previous ? { previous: e.previous } : {}), ...(e.actual ? { actual: e.actual } : {}) })
  }
  return out.sort((a, b) => a.at - b.at)
}
const slimNews = (n) => ({ day: n.day, time: n.time, cur: n.cur, title: n.title, impact: n.impact, ...(n.in_venster ? { in_venster: true } : {}), ...(n.forecast ? { forecast: n.forecast } : {}), ...(n.previous ? { previous: n.previous } : {}), ...(n.actual ? { actual: n.actual } : {}) })

async function accountStatus(sb, uid, a) {
  const today = H.todayLocal()
  const { data: trades } = await sb.from('trades').select('id, date, close_date, instrument, status, pnl, commission, result_r, rules_followed, planned, positions').eq('user_id', uid).eq('account_id', a.id).order('date')
  const closed = (trades || []).filter(t => t.status === 'closed')
  const phaseTrades = closed.filter(t => !a.phase_started || closeDay(t) >= a.phase_started)
  const targetPct = String(a.phase) === '2' ? a.rules.phase2_target_pct : a.rules.target_pct
  const target = a.kind === 'challenge' ? r2(a.start_balance * targetPct / 100) : null
  const profit = r2(a.balance - a.start_balance)
  const todayNet = closed.filter(t => t.date === today).reduce((s, t) => s + net(t), 0)
  const dayStart = a.balance - todayNet
  const dailyLimit = r2(dayStart * a.rules.daily_loss_pct / 100)
  const floor = r2(a.start_balance * (1 - a.rules.max_loss_pct / 100))
  // Laatste gesloten trade uit de journal; Funding Pips: elke 30 kalenderdagen een trade volledig sluiten (open telt niet)
  const last = closed.reduce((m, t) => (closeDay(t) > m ? closeDay(t) : m), '') || null
  const sinceLast = last ? H.daysBetween(last, today) : null
  const deadline = last ? H.addDays(last, a.rules.inactivity_days) : null
  const daysLeft = deadline ? H.daysBetween(today, deadline) : null
  const days = new Set(phaseTrades.map(closeDay)).size
  return {
    trades: trades || [],
    status: {
      label: a.label, kind: a.kind, fase: a.phase, balans: r2(a.balance), ...(a.balance_date ? { balans_van: a.balance_date } : {}),
      ...(target ? { fase_doel: `+$${target} (${targetPct}%)`, voortgang: `${profit >= 0 ? '+' : ''}$${profit} van $${target} (${Math.round(Math.max(0, profit) / target * 100)}%)`, nog_nodig: r2(Math.max(0, target - profit)) } : { winst: profit }),
      dagverlies_ruimte: r2(dailyLimit + Math.min(0, todayNet)), maxverlies_ruimte: r2(a.balance - floor), bodem: floor,
      handelsdagen: `${days}/${a.rules.min_days}${days >= a.rules.min_days ? ' (minimum gehaald)' : ''}`,
      ...(last ? { laatste_trade_gesloten: last, dagen_sinds_laatste_trade: sinceLast, inactiviteit: `nog ${daysLeft} dagen (vóór ${deadline})` } : {}),
    },
    sinceLast, deadline, daysLeft,
  }
}

// Prijs-agent (fase 5a): online = laatste tick < 2 min geleden
async function priceAgent(sb, uid) {
  const { data, error } = await sb.from('trading_agent').select('last_seen, info').eq('user_id', uid).maybeSingle()
  if (error || !data) return { online: false, status: error ? 'niet beschikbaar' : 'nog niet ingesteld' }
  const online = !!data.last_seen && Date.now() - new Date(data.last_seen).getTime() < 2 * 60 * 1000
  return { online, ...(data.last_seen ? { laatst_gezien: `${H.localDay(new Date(data.last_seen))} ${H.localHM(new Date(data.last_seen))}` } : { status: 'nog nooit verbonden' }) }
}
const slimAlert = (a) => {
  const o = { id: a.id, symbol: a.symbol, kind: a.kind, level: a.level }
  if (a.direction) o.direction = a.direction
  if (a.tf) o.tf = a.tf
  if (a.note) o.note = a.note
  if (a.active === false && !a.fired_at) o.gepauzeerd = true
  if (a.fired_at) Object.assign(o, { gevuurd: `${H.localDay(new Date(a.fired_at))} ${H.localHM(new Date(a.fired_at))}`, op: a.fired_price })
  return o
}

// ── Hypex-grafiek (fase 5b): koersen, candles en tekeningen uitlezen ─────────
const WATCH = ['DXY', 'EURUSD', 'GBPUSD', 'EURGBP', 'XAUUSD', 'NAS100']
const DIGITS = { DXY: 3, XAUUSD: 2, NAS100: 1 }
const digitsOf = (s) => DIGITS[s] ?? (/JPY/.test(s) ? 3 : 5)
const px = (s, v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(Number(v).toFixed(digitsOf(s))))
const fxSym = (s) => !['DXY', 'NAS100', 'XAUUSD'].includes(s)
const unitOf = (s) => (s === 'DXY' || s === 'NAS100' ? 'punten' : s === 'XAUUSD' ? 'dollar' : 'pips')
const gap = (s, d) => { const a = Math.abs(d); return s === 'DXY' ? Math.round(a * 1000) / 1000 : s === 'NAS100' ? Math.round(a * 10) / 10 : s === 'XAUUSD' ? r2(a) : Math.round(a / pipSize(s) * 10) / 10 }
const stamp = (ms) => `${H.localDay(new Date(ms))} ${H.localHM(new Date(ms))}`
const KIND_NL = { hline: 'horizontale lijn', hray: 'horizontale ray', trend: 'trendlijn', channel: 'parallel kanaal', rect: 'zone', position: 'positie', text: 'tekst' }

async function loadPrices(sb, uid) {
  const { data, error } = await sb.from('trading_prices').select('data, updated_at').eq('user_id', uid).maybeSingle()
  if (error) throw new Error(error.message.includes('does not exist') ? 'Grafiekdata nog niet beschikbaar: draai eerst de migratie add_trading_live.sql' : error.message)
  return { prices: data?.data || {}, updated: data?.updated_at || null }
}
const quote = (s, p) => (p?.b == null ? null : { prijs: px(s, p.b), ...(p.o ? { dag_verandering_pct: r2((p.b - p.o) / p.o * 100), dag_open: px(s, p.o) } : {}) })

async function candlesOf(sb, uid, symbol, tf, { limit = 12, since = null } = {}) {
  let q = sb.from('trading_candles').select('t, o, h, l, c').eq('user_id', uid).eq('symbol', symbol).eq('tf', tf)
  q = since ? q.gte('t', new Date(since).toISOString()).order('t', { ascending: true }).limit(limit) : q.order('t', { ascending: false }).limit(limit)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const rows = (data || []).map(r => ({ t: new Date(r.t).getTime(), o: r.o, h: r.h, l: r.l, c: r.c }))
  return since ? rows : rows.reverse()
}

// Long/short-tekening tegen de M15-candles sinds hij getekend is: instap geraakt? daarna eerst stop of target?
function positionStatus(pos, bars) {
  const long = pos.target != null ? pos.target > pos.entry : pos.stop < pos.entry
  let filled = null
  for (const b of bars) {
    if (b.t < pos.from - 15 * 60000) continue
    if (!filled) { if (b.l <= pos.entry && b.h >= pos.entry) filled = b.t; else continue }
    const hitStop = long ? b.l <= pos.stop : b.h >= pos.stop
    const hitTarget = pos.target != null && (long ? b.h >= pos.target : b.l <= pos.target)
    if (hitStop && hitTarget) return { status: 'stop en target in dezelfde candle (onduidelijk welke eerst)', instap_geraakt: stamp(filled), om: stamp(b.t) }
    if (hitStop) return { status: 'stop geraakt', instap_geraakt: stamp(filled), om: stamp(b.t) }
    if (hitTarget) return { status: 'target geraakt', instap_geraakt: stamp(filled), om: stamp(b.t) }
  }
  return filled ? { status: 'instap geraakt, loopt nog', instap_geraakt: stamp(filled) } : { status: 'instap nog niet geraakt' }
}

function readDrawing(row, s, price, alertsByDrawing, riskBase, riskPct) {
  const pts = (row.data?.points || []).filter(p => Number.isFinite(Number(p.value)))
  if (!pts.length && row.data?.price != null) pts.push({ value: Number(row.data.price) })
  if (!pts.length) return null
  const o = { id: row.id, soort: KIND_NL[row.kind] || row.kind }
  const rel = (v) => (price == null ? {} : { [`afstand_${unitOf(s)}`]: gap(s, v - price), prijs_staat: price > v ? 'erboven' : price < v ? 'eronder' : 'erop' })
  if (row.kind === 'hline' || row.kind === 'hray') {
    Object.assign(o, { level: px(s, pts[0].value), ...rel(pts[0].value) })
    if (row.data?.seed) o.uit_lijst = true
    const al = alertsByDrawing.get(row.id)
    o.alert = al ? (al.kind === 'close_beyond' ? `${al.tf}-close ${al.direction === 'above' ? 'boven' : 'onder'}` : 'kruisen') : false
  } else if (row.kind === 'rect') {
    const top = Math.max(pts[0].value, pts[1]?.value ?? pts[0].value), bot = Math.min(pts[0].value, pts[1]?.value ?? pts[0].value)
    Object.assign(o, { boven: px(s, top), onder: px(s, bot), ...(pts[0].timestamp ? { vanaf: stamp(pts[0].timestamp) } : {}) })
    if (price != null) Object.assign(o, price > top ? { prijs_staat: 'erboven', [`afstand_${unitOf(s)}`]: gap(s, price - top) } : price < bot ? { prijs_staat: 'eronder', [`afstand_${unitOf(s)}`]: gap(s, bot - price) } : { prijs_staat: 'in de zone' })
  } else if (row.kind === 'position') {
    const [e, st, tg] = pts
    if (!st) return null
    const long = st.value < e.value
    const stopDiff = Math.abs(e.value - st.value)
    Object.assign(o, { richting: long ? 'long' : 'short', instap: px(s, e.value), stop: px(s, st.value), [`stop_${unitOf(s)}`]: gap(s, stopDiff) })
    if (tg) Object.assign(o, { target: px(s, tg.value), [`target_${unitOf(s)}`]: gap(s, tg.value - e.value), rr: stopDiff ? r2(Math.abs(tg.value - e.value) / stopDiff) : null })
    if (fxSym(s)) Object.assign(o, { lots: lotsFor(riskBase, riskPct, stopDiff / pipSize(s)), risico: `$${r2(riskBase * riskPct / 100)} (${riskPct}%)` })
    if (price != null) Object.assign(o, { [`prijs_tot_instap_${unitOf(s)}`]: gap(s, e.value - price) })
    if (e.timestamp) o.getekend_bij = stamp(e.timestamp)
    o._pos = { entry: e.value, stop: st.value, target: tg?.value ?? null, from: e.timestamp || 0 }
  } else if (row.kind === 'trend' || row.kind === 'channel') {
    o.punten = pts.map(p => ({ ...(p.timestamp ? { tijd: stamp(p.timestamp) } : {}), prijs: px(s, p.value) }))
  } else if (row.kind === 'text') {
    Object.assign(o, { tekst: row.data?.text || '', prijs: px(s, pts[0].value), ...(pts[0].timestamp ? { tijd: stamp(pts[0].timestamp) } : {}) })
  }
  return o
}

async function porsche(sb, uid) {
  const [{ data: cfg }, { data: streams }] = await Promise.all([
    sb.from('budget_config').select('porsche').eq('user_id', uid).maybeSingle(),
    sb.from('money_streams').select('source, amount_eur').eq('user_id', uid),
  ])
  const goal = { ...PORSCHE, ...(cfg?.porsche || {}) }
  const by = {}
  for (const s of streams || []) by[s.source] = r2((by[s.source] || 0) + Number(s.amount_eur || 0))
  const total = r2(Object.values(by).reduce((a, b) => a + b, 0))
  return { model: goal.model, target: goal.target, stand: total, pct: Math.round(total / goal.target * 1000) / 10, per_bron: by }
}

/** Korte trading-signalen voor Atlas get_context (stil als trading niet bestaat). */
async function signals(sb, uid) {
  const out = []
  let a
  try { a = await account(sb, uid) } catch { return { signals: out } }
  const today = H.todayLocal(), dow = H.dow(today)
  const [{ status, deadline, daysLeft }, news, outlookR, p] = await Promise.all([
    accountStatus(sb, uid, a), loadNews(sb).then(l => filterNews(l, a.rules.window)).catch(() => []),
    sb.from('trading_outlooks').select('week, scenarios, score').eq('user_id', uid).in('week', [weekOf(today), H.addDays(weekOf(today), 7)]),
    porsche(sb, uid).catch(() => null),
  ])
  const todayNews = groupNews(news.filter(n => n.day === today)).filter(n => n.impact === 'rood')
  if (todayNews.length) out.push({ s: `Rood nieuws vandaag: ${todayNews.map(n => `${n.time} ${n.cur} ${n.title}${n.in_venster ? ' (in venster)' : ''}`).join('; ')} — geen instap ervoor, erna pas na M15-close`, area: 'trading' })
  const outlooks = outlookR.data || []
  const nextWeek = dow === 0 || dow === 6 ? H.addDays(weekOf(today), 7) : weekOf(today)
  if ((dow === 0 || dow === 1) && !outlooks.some(o => o.week === nextWeek)) out.push({ s: 'Weekly outlook voor deze week nog niet gemaakt', area: 'trading' })
  const cur = outlooks.find(o => o.week === weekOf(today))
  if ((dow === 5 || dow === 6) && cur && cur.score == null) out.push({ s: 'Outlook van deze week nog niet gescoord', area: 'trading' })
  if (daysLeft !== null && daysLeft < 10) out.push({ s: `Inactiviteit challenge: nog ${daysLeft} dagen (vóór ${deadline}). Sluit vóór die datum een trade volgens je plan; forceer geen slechte setup — een kleine trade met een echte setup is genoeg (noem nooit een specifieke trade)`, area: 'trading' })
  return { signals: out, trading: `${status.label} fase ${status.fase}: ${status.voortgang || `winst $${status.winst}`}`, porsche: p ? `€${p.stand.toLocaleString('nl-NL')} van €${p.target.toLocaleString('nl-NL')} (${p.model})${p.stand ? '' : ' · eerste stap: funded halen en payouts, business starten'}` : null }
}

// ── tools ────────────────────────────────────────────────────────────────────
async function callTool(sb, uid, name, args = {}) {
  const today = H.todayLocal()

  if (name === 'get_news') {
    const list = groupNews(filterNews(await loadNews(sb)))
    const until = args.days ? H.addDays(today, Math.max(1, Math.round(args.days)) - 1) : H.addDays(weekOf(today), 6)
    return { news: list.filter(n => n.day >= today && n.day <= until).map(slimNews), regel: 'Geen nieuwe instap vóór rood nieuws; erna pas na een M15-close. Funding Pips: niet op nieuws traden.' }
  }

  if (name === 'log_money_stream') {
    H.need(['trading_payout', 'business', 'beleggen'].includes(args.source), 'source moet trading_payout, business of beleggen zijn')
    H.need(Number(args.amount_eur) > 0, 'amount_eur moet positief zijn')
    const { data, error } = await sb.from('money_streams').insert({ user_id: uid, source: args.source, amount_eur: r2(Number(args.amount_eur)), date: H.optDate(args.date, 'date') || today, note: args.note || null }).select('id, source, amount_eur, date').single()
    if (error) throw new Error(error.message)
    return { logged: data, porsche: await porsche(sb, uid) }
  }

  if (name === 'list_price_alerts') {
    const [agent, act, fired] = await Promise.all([priceAgent(sb, uid),
      sb.from('trading_alerts').select('id, symbol, kind, level, direction, tf, note, active, created_at').eq('user_id', uid).eq('active', true).order('created_at'),
      args.include_fired ? sb.from('trading_alerts').select('id, symbol, kind, level, direction, tf, note, fired_at, fired_price').eq('user_id', uid).not('fired_at', 'is', null).order('fired_at', { ascending: false }).limit(10) : { data: null }])
    if (act.error) throw new Error(act.error.message.includes('does not exist') ? 'Alerts nog niet beschikbaar: draai eerst de migratie add_trading_live.sql' : act.error.message)
    return { prijs_agent: agent, alerts: (act.data || []).map(slimAlert), ...(fired.data ? { gevuurd: fired.data.map(slimAlert) } : {}) }
  }

  if (name === 'set_price_alert') {
    const f = {}
    for (const k of ['symbol', 'level', 'kind', 'direction', 'tf', 'note', 'active']) if (args[k] !== undefined) f[k] = args[k]
    if (f.active === true) Object.assign(f, { fired_at: null, fired_price: null })
    let row
    if (args.id) {
      const { data, error } = await sb.from('trading_alerts').update(f).eq('id', args.id).eq('user_id', uid).select('*').maybeSingle()
      if (error) throw new Error(error.message)
      H.need(data, 'Alert niet gevonden')
      row = data
    } else {
      H.need(f.symbol && Number.isFinite(Number(f.level)), 'Geef symbol en level')
      f.kind ||= 'cross'
      if (f.kind === 'close_beyond') { H.need(f.direction, 'direction (above/below) is nodig bij close_beyond'); f.tf ||= 'M15' } else f.tf = null
      const { data, error } = await sb.from('trading_alerts').insert({ ...f, user_id: uid, level: Number(f.level) }).select('*').single()
      if (error) throw new Error(error.message.includes('does not exist') ? 'Alerts nog niet beschikbaar: draai eerst de migratie add_trading_live.sql' : error.message)
      row = data
    }
    const agent = await priceAgent(sb, uid)
    return { alert: slimAlert(row), prijs_agent: agent, ...(agent.online ? {} : { let_op: 'De prijs-agent is offline: de alert werkt pas als de pc aanstaat met MT5 en de agent.' }) }
  }

  if (name === 'delete_price_alert') {
    const { data, error } = await sb.from('trading_alerts').delete().eq('id', args.id).eq('user_id', uid).select('id, symbol, level').maybeSingle()
    if (error) throw new Error(error.message)
    H.need(data, 'Alert niet gevonden')
    return { deleted: data }
  }

  const acc = await account(sb, uid)
  // Tijdens de challenge vast over de startbalans (1% = $50, ook als de balans zakt); pas funded groeit het risico mee met de balans
  const a = { ...acc, riskBase: acc.kind === 'challenge' ? acc.start_balance : acc.balance }

  if (name === 'get_chart') {
    const [{ prices, updated }, agent] = await Promise.all([loadPrices(sb, uid), priceAgent(sb, uid)])
    const base = { prijs_agent: agent, ...(updated ? { koersen_van: stamp(new Date(updated).getTime()) } : {}) }
    if (!args.symbol) {
      const { data: dr } = await sb.from('trading_drawings').select('symbol').eq('user_id', uid)
      const count = {}
      for (const d of dr || []) count[d.symbol] = (count[d.symbol] || 0) + 1
      return { ...base, koersen: Object.fromEntries(WATCH.map(sym => [sym, quote(sym, prices[sym])])), tekeningen_per_instrument: count, let_op: 'DXY is berekend uit de zes paren van de MT5-demo en kan een paar punten afwijken van TVC:DXY.' }
    }
    const sym = args.symbol
    H.need(WATCH.includes(sym), `symbol moet een van ${WATCH.join(', ')} zijn`)
    const tf = args.tf || 'M15', n = Math.min(60, Math.max(0, Math.round(args.candles ?? 12)))
    const price = prices[sym]?.b ?? null
    const [days, weeks, recent, drawingsR, alertsR] = await Promise.all([
      candlesOf(sb, uid, sym, 'D', { limit: 2 }), candlesOf(sb, uid, sym, 'W', { limit: 2 }),
      n ? candlesOf(sb, uid, sym, tf, { limit: n }) : [],
      sb.from('trading_drawings').select('id, kind, data, color, created_at').eq('user_id', uid).eq('symbol', sym).order('created_at'),
      sb.from('trading_alerts').select('id, kind, direction, tf, drawing_id').eq('user_id', uid).eq('active', true).not('drawing_id', 'is', null),
    ])
    if (drawingsR.error) throw new Error(drawingsR.error.message)
    const byDrawing = new Map((alertsR.data || []).map(x => [x.drawing_id, x]))
    const hl = (c) => (c ? { hoog: px(sym, c.h), laag: px(sym, c.l), open: px(sym, c.o), ...(c !== days.at(-1) && c !== weeks.at(-1) ? { close: px(sym, c.c) } : {}) } : null)
    const drawings = (drawingsR.data || []).map(r => readDrawing(r, sym, price, byDrawing, Number(a.riskBase), Number(a.rules.risk_pct))).filter(Boolean)
    // Posities nalopen tegen de M15-candles sinds ze getekend zijn
    for (const d of drawings) {
      if (!d._pos) continue
      if (d._pos.from) Object.assign(d, positionStatus(d._pos, await candlesOf(sb, uid, sym, 'M15', { since: d._pos.from - 15 * 60000, limit: 2000 })))
      delete d._pos
    }
    const levels = drawings.filter(d => d.level != null).sort((x, y) => y.level - x.level)
    return {
      ...base, symbol: sym, ...quote(sym, prices[sym]),
      vandaag: hl(days.at(-1)), gisteren: hl(days.length > 1 ? days[0] : null), deze_week: hl(weeks.at(-1)), vorige_week: hl(weeks.length > 1 ? weeks[0] : null),
      ...(price != null && levels.length ? { dichtstbijzijnde_levels: { erboven: levels.filter(l => l.level > price).at(-1)?.level ?? null, eronder: levels.find(l => l.level < price)?.level ?? null } } : {}),
      ...(recent.length ? { [`candles_${tf}`]: recent.map(c => [H.localHM(new Date(c.t)), px(sym, c.o), px(sym, c.h), px(sym, c.l), px(sym, c.c)]), candles_formaat: '[tijd NL, open, hoog, laag, close], oudste eerst; de laatste loopt nog' } : {}),
      posities: drawings.filter(d => d.soort === 'positie'),
      levels,
      overig: drawings.filter(d => d.soort !== 'positie' && d.level == null),
      eenheid: unitOf(sym),
    }
  }

  if (name === 'calc_lots') {
    const inst = args.instrument || 'EURUSD', risk = Number(args.risk_pct || a.rules.risk_pct)
    const pips = args.stop_pips ? Number(args.stop_pips) : (args.entry && args.stop ? Math.abs(args.entry - args.stop) / pipSize(inst) : null)
    H.need(pips > 0, 'Geef stop_pips of entry + stop')
    return { lots: lotsFor(a.riskBase, risk, pips), risico: `$${r2(a.riskBase * risk / 100)} (${risk}% van $${a.riskBase})`, stop_pips: r2(pips), formule: 'risico $ ÷ (pips × $10)' }
  }

  if (name === 'get_trading') {
    const [{ status, trades, daysLeft, deadline }, news, outlookR, agent, alertsR] = await Promise.all([
      accountStatus(sb, uid, a), loadNews(sb).then(l => filterNews(l, a.rules.window)),
      sb.from('trading_outlooks').select('*').eq('user_id', uid).eq('week', weekOf(today)).maybeSingle(),
      priceAgent(sb, uid), sb.from('trading_alerts').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('active', true),
    ])
    const wk = trades.filter(t => t.date >= weekOf(today))
    const closedWk = wk.filter(t => t.status === 'closed')
    const open = trades.filter(t => t.status === 'open')
    const alerts = []
    const todayCount = trades.filter(t => t.date === today && t.status !== 'skipped').length
    if (todayCount > a.rules.max_trades_day) alerts.push(`${todayCount} trades vandaag (max ${a.rules.max_trades_day}) — overtraden`)
    if (open.some(t => /EURUSD/i.test(t.instrument)) && open.some(t => /GBPUSD/i.test(t.instrument))) alerts.push('EURUSD en GBPUSD tegelijk open = 2% op één idee')
    if (closedWk.length > 3) alerts.push(`${closedWk.length} trades deze week (richtlijn 0–3)`)
    if (daysLeft !== null && daysLeft < 10) alerts.push(`Inactiviteit: nog ${daysLeft} dagen (vóór ${deadline}) — sluit een trade volgens je plan, forceer geen slechte setup`)
    const o = outlookR.data
    return {
      ...(alerts.length ? { alerts } : {}), account: status,
      deze_week: { trades: closedWk.length, R: r2(closedWk.reduce((s, t) => s + Number(t.result_r || 0), 0)), pnl: r2(closedWk.reduce((s, t) => s + net(t), 0)), open: open.length, overgeslagen: wk.filter(t => t.status === 'skipped').length },
      ...(o ? { outlook: { week: o.week, pair: o.pair, dxy_close: o.dxy_close, primary_draw: o.primary_draw, secondary_draw: o.secondary_draw, scenarios: o.scenarios, ...(o.score != null ? { score: o.score } : {}) } } : { outlook: 'nog niet gemaakt' }),
      prijs_agent: { ...agent, actieve_alerts: alertsR.count || 0 },
      koersen: await loadPrices(sb, uid).then(({ prices }) => Object.fromEntries(WATCH.filter(x => prices[x]?.b != null).map(x => [x, quote(x, prices[x])]))).catch(() => undefined),
      nieuws_vandaag: groupNews(news.filter(n => n.day === today)).map(slimNews),
      nieuws_week: groupNews(news.filter(n => n.day > today && n.day <= H.addDays(weekOf(today), 6))).filter(n => n.impact === 'rood').map(slimNews),
    }
  }

  if (name === 'log_trade') {
    let orig = null
    if (args.id) {
      const { data } = await sb.from('trades').select('*').eq('id', args.id).eq('user_id', uid).maybeSingle()
      H.need(data, 'Trade niet gevonden')
      orig = data
    }
    const f = {}
    const FIELDS = ['date', 'instrument', 'direction', 'entry_time', 'timeframe', 'model', 'bias_week', 'bias_day', 'trigger', 'sweep', 'mss', 'fvg', 'entry', 'stop', 'target', 'risk_pct', 'lots',
      'status', 'result_r', 'pnl', 'commission', 'exit_reason', 'management', 'rules_followed', 'rules_broken', 'feeling', 'lesson', 'shot_before', 'shot_after', 'after_note',
      'exit', 'close_time', 'close_date', 'window', 'planned', 'tags', 'close_back', 'displacement', 'positions', 'r_approx']
    for (const k of FIELDS) if (args[k] !== undefined) f[k] = args[k]
    if (f.date !== undefined) H.optDate(f.date, 'date')
    if (f.entry_time !== undefined && f.entry_time) H.optHM(f.entry_time, 'entry_time')
    if (f.close_time) H.optHM(f.close_time, 'close_time')
    if (f.close_date) H.optDate(f.close_date, 'close_date')
    if (f.window !== undefined && f.window && !['london', 'us', 'ander'].includes(f.window)) throw new Error('window moet london, us of ander zijn')
    if (f.instrument) f.instrument = String(f.instrument).toUpperCase().replace(/[^A-Z0-9]/g, '')
    const m = { ...(orig || {}), ...f }
    if (!orig) { H.need(m.instrument, 'instrument is verplicht'); m.date = m.date || today; f.date = m.date }
    // Afgeleide waarden
    if (m.entry_time) f.window = m.window = windowOf(m.entry_time)
    f.monday = m.monday = H.dow(m.date) === 1
    const pip = pipSize(m.instrument)
    if (m.entry != null && m.stop != null) f.stop_pips = m.stop_pips = r2(Math.abs(m.entry - m.stop) / pip)
    if (m.entry != null && m.stop != null && m.target != null && m.entry !== m.stop) f.rr = m.rr = r2(Math.abs(m.target - m.entry) / Math.abs(m.entry - m.stop))
    const risk = Number(m.risk_pct || a.rules.risk_pct)
    if (m.risk_pct == null) f.risk_pct = m.risk_pct = risk
    const advised = m.stop_pips ? lotsFor(a.riskBase, risk, m.stop_pips) : null
    if (m.lots == null && advised) f.lots = m.lots = advised
    if (m.result_r == null && m.pnl != null && m.status === 'closed') f.result_r = m.result_r = r2(m.pnl / (a.riskBase * risk / 100))
    // Regels
    const warnings = []
    const tf = String(m.timeframe || '').toUpperCase()
    const tfMin = /^M(\d+)$/.test(tf) ? Number(tf.slice(1)) : null
    if (tfMin !== null && tfMin < 15) warnings.push(`Onder M15 (${tf}) — dat doe je niet`)
    if (m.window && m.window !== 'us' && m.status !== 'skipped' && !args.full_model) warnings.push(`Buiten het venster 14:30–17:30 (${m.entry_time}) — alleen met level vooraf genoteerd, volledig model op M15+ en geen rood nieuws binnen 30 min`)
    if (Math.abs(risk - a.rules.risk_pct) > 0.01) warnings.push(`Risico ${risk}% in plaats van ${a.rules.risk_pct}%`)
    if (advised && args.lots != null && Math.abs(args.lots - advised) > 0.011) warnings.push(`Lots ${args.lots} passen niet bij ${risk}% (hoort ${advised})`)
    if (m.status !== 'skipped') {
      const { data: same } = await sb.from('trades').select('id, instrument, status, date').eq('user_id', uid).neq('status', 'skipped').or(`date.eq.${m.date},status.eq.open`)
      const others = (same || []).filter(t => t.id !== orig?.id)
      if (others.filter(t => t.date === m.date).length >= a.rules.max_trades_day) warnings.push(`Al ${others.filter(t => t.date === m.date).length} trade vandaag (max ${a.rules.max_trades_day}) — overtraden?`)
      const pair = /EURUSD/.test(m.instrument) ? 'GBPUSD' : /GBPUSD/.test(m.instrument) ? 'EURUSD' : null
      if (pair && m.status !== 'closed' && others.some(t => t.status === 'open' && t.instrument === pair)) warnings.push('EURUSD en GBPUSD tegelijk = 2% op één idee')
      if (m.entry_time) {
        const at = +H.toUTC(m.date, m.entry_time)
        const red = filterNews(await loadNews(sb)).filter(n => n.impact === 'rood' && n.at - at > -5 * 60000 && n.at - at < 30 * 60000)
        if (red.length) warnings.push(`Rood nieuws binnen 30 min: ${red.map(n => `${n.time} ${n.cur} ${n.title}`).join(', ')} — geen instap vóór nieuws`)
      }
    }
    if (m.monday) warnings.push('Maandag-trade (label) — bij voorkeur swing op H1 met stop voorbij de maandag-sweep')
    // Opslaan
    f.updated_at = new Date().toISOString()
    let saved
    if (orig) {
      const { data, error } = await sb.from('trades').update(f).eq('id', orig.id).eq('user_id', uid).select('*').single()
      if (error) throw new Error(error.message)
      saved = data
    } else {
      const { data, error } = await sb.from('trades').insert({ ...f, user_id: uid, account_id: a.id, status: f.status || 'open' }).select('*').single()
      if (error) throw new Error(error.message)
      saved = data
    }
    // Balans bijwerken met het verschil in netto resultaat
    const delta = r2(net(saved) - net(orig))
    if (delta) await sb.from('trading_accounts').update({ balance: r2(a.balance + delta), balance_date: saved.date }).eq('id', a.id)
    const slim = Object.fromEntries(Object.entries(saved).filter(([k, v]) => v !== null && !['user_id', 'account_id', 'created_at', 'updated_at'].includes(k)))
    return { ...(warnings.length ? { warnings } : {}), ...(advised ? { lots_bij_risico: advised } : {}), trade: slim, ...(delta ? { nieuwe_balans: r2(a.balance + delta) } : {}) }
  }

  if (name === 'delete_trade') {
    const { data, error } = await sb.from('trades').delete().eq('id', args.id).eq('user_id', uid).select('*').maybeSingle()
    if (error) throw new Error(error.message)
    H.need(data, 'Trade niet gevonden')
    const delta = net(data)
    if (delta) await sb.from('trading_accounts').update({ balance: r2(a.balance - delta) }).eq('id', a.id)
    return { deleted: { id: data.id, instrument: data.instrument, date: data.date }, ...(delta ? { nieuwe_balans: r2(a.balance - delta) } : {}) }
  }

  if (name === 'list_trades') {
    const from = H.optDate(args.from, 'from') || H.addDays(today, -30), to = H.optDate(args.to, 'to') || today
    let q = sb.from('trades').select('*').eq('user_id', uid).gte('date', from).lte('date', to).order('date').order('created_at')
    if (args.status && args.status !== 'alle') q = q.eq('status', args.status)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const rows = data || [], closed = rows.filter(t => t.status === 'closed')
    const grp = (fn) => { const g = {}; for (const t of closed) { const k = fn(t) || 'onbekend'; (g[k] ||= { n: 0, R: 0, wins: 0 }); g[k].n++; g[k].R = r2(g[k].R + Number(t.result_r || 0)); if (Number(t.result_r || t.pnl || 0) > 0) g[k].wins++ } return g }
    const withRule = closed.filter(t => t.rules_followed != null)
    return {
      stats: {
        trades: closed.length, winrate: closed.length ? Math.round(closed.filter(t => Number(t.result_r || t.pnl || 0) > 0).length / closed.length * 100) + '%' : null,
        gem_R: closed.length ? r2(closed.reduce((s, t) => s + Number(t.result_r || 0), 0) / closed.length) : null,
        pnl: r2(closed.reduce((s, t) => s + net(t), 0)), per_venster: grp(t => t.window), maandag: grp(t => (t.monday ? 'maandag' : 'rest')),
        ...(withRule.length ? { regels_gevolgd: Math.round(withRule.filter(t => t.rules_followed).length / withRule.length * 100) + '%' } : {}),
        overgeslagen: rows.filter(t => t.status === 'skipped').length,
        gepland: { posities: closed.filter(t => t.planned !== false).reduce((s, t) => s + (t.positions || 1), 0), pnl: r2(closed.filter(t => t.planned !== false).reduce((s, t) => s + net(t), 0)) },
        ongepland: { posities: closed.filter(t => t.planned === false).reduce((s, t) => s + (t.positions || 1), 0), pnl: r2(closed.filter(t => t.planned === false).reduce((s, t) => s + net(t), 0)) },
      },
      trades: rows.map(t => ({ id: t.id, date: t.date, instrument: t.instrument, direction: t.direction, status: t.status, ...(t.window ? { window: t.window } : {}), ...(t.result_r != null ? { R: Number(t.result_r) } : {}), ...(t.pnl != null ? { pnl: Number(t.pnl) } : {}), ...(t.monday ? { monday: true } : {}), ...(t.planned === false ? { ongepland: true } : {}), ...(t.positions > 1 ? { posities: t.positions } : {}), ...(t.tags?.length ? { tags: t.tags } : {}), ...(t.close_time ? { close_time: t.close_time } : {}), ...(t.rules_followed === false ? { regels_gebroken: t.rules_broken || true } : {}), ...(t.lesson ? { lesson: t.lesson } : {}), ...(t.after_note ? { after_note: t.after_note } : {}) })),
    }
  }

  if (name === 'save_outlook') {
    const dow = H.dow(today)
    const week = H.optDate(args.week, 'week') ? H.mondayOf(args.week) : (dow === 0 || dow === 6 ? H.addDays(weekOf(today), 7) : weekOf(today))
    const started = Date.now() >= +H.toUTC(week)
    const { data: cur } = await sb.from('trading_outlooks').select('*').eq('user_id', uid).eq('week', week).maybeSingle()
    const patch = { updated_at: new Date().toISOString() }
    const PLAN = ['dxy_close', 'primary_draw', 'secondary_draw', 'pair', 'news_notes']
    if (started && cur) {
      const bad = PLAN.filter(k => args[k] !== undefined && args[k] !== cur[k])
      const sc = Array.isArray(args.scenarios) ? args.scenarios : null
      const scBad = sc && sc.some((s, i) => ['market', 'trigger', 'target', 'invalid'].some(k => s[k] !== undefined && s[k] !== (cur.scenarios?.[i] || {})[k]))
      if (bad.length || scBad) throw new Error('Deze outlook is vooraf vastgelegd: na de start van de week kun je alleen nog hit per scenario, review en score aanpassen.')
      if (sc) patch.scenarios = (cur.scenarios || []).map((s, i) => (sc[i] && sc[i].hit !== undefined ? { ...s, hit: sc[i].hit } : s))
    } else {
      for (const k of PLAN) if (args[k] !== undefined) patch[k] = args[k]
      if (Array.isArray(args.scenarios)) patch.scenarios = args.scenarios.slice(0, 3).map(s => ({ market: s.market || null, trigger: s.trigger || null, target: s.target || null, invalid: s.invalid || null, hit: s.hit ?? null }))
      if (started && !cur) patch.locked_at = new Date().toISOString() // te laat gemaakt: meteen vast
    }
    if (args.review !== undefined) patch.review = args.review
    if (args.score !== undefined) patch.score = Math.max(0, Math.min(10, Number(args.score)))
    if (!started) patch.locked_at = null
    const { data, error } = await sb.from('trading_outlooks').upsert({ user_id: uid, week, ...(cur ? {} : { scenarios: [] }), ...patch }, { onConflict: 'user_id,week' }).select('*').single()
    if (error) throw new Error(error.message)
    return { outlook: { week: data.week, pair: data.pair, dxy_close: data.dxy_close, primary_draw: data.primary_draw, secondary_draw: data.secondary_draw, scenarios: data.scenarios, ...(data.review ? { review: data.review } : {}), ...(data.score != null ? { score: Number(data.score) } : {}) }, vastgelegd: started }
  }

  if (name === 'update_trading_account') {
    const patch = {}
    if (args.balance !== undefined) { patch.balance = r2(Number(args.balance)); patch.balance_date = today }
    if (args.start_balance !== undefined) patch.start_balance = r2(Number(args.start_balance))
    if (args.phase !== undefined) { patch.phase = String(args.phase); if (args.phase_started === undefined) patch.phase_started = today }
    if (args.phase_started !== undefined) patch.phase_started = H.optDate(args.phase_started, 'phase_started')
    if (args.kind !== undefined) patch.kind = args.kind
    if (args.label !== undefined) patch.label = String(args.label).slice(0, 40)
    H.need(Object.keys(patch).length, 'Niets om bij te werken')
    const { data, error } = await sb.from('trading_accounts').update(patch).eq('id', a.id).select('*').single()
    if (error) throw new Error(error.message)
    return { account: (await accountStatus(sb, uid, { ...data, rules: { ...DEFAULT_RULES, ...(data.rules || {}) }, balance: Number(data.balance), start_balance: Number(data.start_balance) })).status }
  }

  throw new Error(`Onbekende tool: ${name}`)
}

module.exports = { TOOLS, NAMES, INSTRUCTIONS, callTool, signals, porsche, filterNews, loadNews, _t: { lotsFor, windowOf, filterNews, groupNews, readDrawing, positionStatus } }
