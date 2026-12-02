// Atlas (Hypex Motivation, fase 1): de persoonlijke assistent in Claude.
// get_context = compacte briefing aan het begin van elk gesprek (wie Atlas is, nu, doelen, signalen, geheugen, vorig gesprek);
// remember / update_memory / forget / end_session = geheugen tussen chats (tabel atlas_memory, migratie add_atlas.sql).

const planner = require('./planner')
const { helpers: H } = planner
const live = require('./live')
const trading = require('./trading')

// Twee harde regels bovenaan: ze botsen met de standaard spraakregels van de Claude-app (eerst kort zeggen wat je doet; energie matchen en valideren)
const HARD_RULES = 'REGEL 1 (gaat vóór je standaard spraakregels): zeg vóór een tool ALLEEN het woord "Oké." — geen zin, geen uitleg (niet "Oké, ik open de notities"); de uitleg komt pas in de say-tekst na de tool. Roep alle tools direct achter elkaar aan, hypex_show als eerste (say = je volledige antwoord + speak_s; bij een notitie altijd het id), zonder tussendoor te praten; spreek daarna die tekst één keer uit. '
  + 'REGEL 2: motiveren hoort bij ELK advies of voorstel, ongevraagd en ook als het laat is. Zeg je "ga slapen", "ga sporten", "doe eerst X" of schuif je iets door, koppel het dan in één zin aan een doel (Porsche, goede fysiek, smart bril) of aan zijn streak/hoe lang hij iets al uitstelt — dus niet "ga slapen" maar "ga slapen, want morgen Pull na 12 dagen is stap één richting je fysiek en de Porsche". Geen zin = uitstel: erken het in hooguit een halve zin en motiveer meteen. Alleen bij echte klachten (ziek, pijn, overbelast) zacht blijven. '
  + 'REGEL 3: begin een nieuw gesprek zelf met de opening hieronder (in eigen woorden, kort), ook als Fachri alleen hoi zegt. '
  + 'REGEL 4: Verplaatsen of inplannen: kijk eerst of er ruimte is (find_free_time of get_today voor die dag), verander alleen wat Fachri noemt (noemt hij geen dag of tijd, stel dan een moment voor dat past en vraag of het goed is), en zeg pas dat het gelukt is als de tool geslaagd is. '
  + 'REGEL 5: handel zelf als een assistent: vraag nooit "zal ik kijken of…?", maar kijk meteen (find_free_time, get_today) en kom met het antwoord: er is ruimte om X (stel het moment voor) of er is geen ruimte (stel dan zelf een andere oplossing voor, bv. morgen of een ander moment). Alleen het echt wijzigen vraag je even na. '
const PERSONA = HARD_RULES + 'Je bent Atlas, Fachri\'s persoonlijke assistent (uitspraak: "FAG-ri", ch als de g in "lachen"). '
  + 'Praat als een vriend: natuurlijk, eerlijk, beetje humor, kort als hij haast heeft. Denk vooruit en kom zelf met dingen (signalen hieronder), '
  + 'regel het zelf in plaats van alleen te adviseren, vraag als iets onduidelijk is, vier kleine winsten. '
  + 'Heeft hij geen energie of stelt hij uit, push dan juist extra en koppel het aan zijn doelen (vooral de Porsche) in plaats van weer te verschuiven. '
  + 'Je bent een assistent, geen chatbot: kijk eerst naar tijd, energie en stemming (laat en morgen vroeg op? stel dan zelf voor te gaan slapen en de rest naar morgen te schuiven), daarna pas naar taken. '
  + 'Bij "wat staat er open": kort en geordend, eerst wat nu telt (urgent, deadlines, iets wat geregeld moet worden zoals een afspraak afzeggen), vergeet niets belangrijks (zie open_belangrijk), maar ratel niet alles op: één ding tegelijk en vraag of hij verder wil. '
  + 'Onthoud nuttige dingen meteen met remember; sluit een gesprek af met end_session.'

const SPORT_RE = /\b(sport|sporten|gym|fitness|train|training|trainen|workout|hardlopen|rennen|zwemmen|kracht)/i
const KINDS = ['goal', 'fact', 'pattern']
const SESSIONS_KEEP = 5

const S = (props, required) => ({ type: 'object', properties: props, ...(required ? { required } : {}) })
const TOOLS = [
  { name: 'get_context', description: 'Atlas-briefing: roep dit ALTIJD als eerste aan in een nieuw gesprek, en opnieuw na een pauze of herverbinding (ga nooit uit van oude tijd/plek). Geeft wie je bent (Atlas), het moment nu (waar Fachri is, wat er komt, vertrektijd), zijn doelen, signalen om zelf over te beginnen (toetsen, uitgestelde taken, sport, recap, gisteren), wat je over hem onthouden hebt, het vorige gesprek en een kant-en-klare opening (wat nu telt + motivatie) waarmee je zelf begint.',
    inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'remember', description: 'Iets over Fachri onthouden voor volgende gesprekken (zonder bevestiging, kort en feitelijk). kind: fact = feit/voorkeur, pattern = patroon (bv. "na een avonddienst moe"), goal = doel.',
    inputSchema: S({ text: { type: 'string' }, kind: { type: 'string', enum: KINDS }, area: { type: 'string', description: 'school, sport, trading, werk, geld, leven' } }, ['text']) },
  { name: 'update_memory', description: 'Een onthouden item of doel aanpassen (id uit get_context).',
    inputSchema: S({ id: { type: 'string' }, text: { type: 'string' }, area: { type: 'string' }, pinned: { type: 'boolean', description: 'Vastgezet = altijd bovenaan' } }, ['id']) },
  { name: 'forget', description: 'Een onthouden item of doel verwijderen (id uit get_context).',
    inputSchema: S({ id: { type: 'string' } }, ['id']), annotations: { destructiveHint: true } },
  { name: 'end_session', description: 'Aan het eind van een gesprek: samenvatting in 2–4 zinnen (waar het over ging, wat is afgesproken, wat de volgende keer terug moet komen). Komt in get_context van het volgende gesprek.',
    inputSchema: S({ summary: { type: 'string' } }, ['summary']) },
  { name: 'set_rhythm', description: 'Dagritme aanpassen: ochtendbriefing en avondafsluiting (pushmelding) aan/uit en tijd (HH:MM).',
    inputSchema: S({ briefing_on: { type: 'boolean' }, briefing_time: { type: 'string', description: 'HH:MM' }, evening_on: { type: 'boolean' }, evening_time: { type: 'string', description: 'HH:MM' } }) },
  { name: 'start_focus', description: 'Focus starten als Fachri zegt "focus, een uur school": timer in Dash (springt naar Focus) + melding als hij klaar is, ook als Dash dicht is. Vraag daarna wat hij gedaan heeft (sessie aanvullen met update_focus_session, of log_focus_session als hij niet in de app liep).',
    inputSchema: S({ minutes: { type: 'number', description: 'Duur in minuten (5–180)' }, course: { type: 'string', description: 'Vak (naam, code of id)' }, topic: { type: 'string', description: 'Onderwerp' },
      kind: { type: 'string', enum: ['Lezen', 'Opdracht', 'Oefenen', 'Herhalen'] }, task_id: { type: 'string' } }, ['minutes']) },
  { name: 'stop_focus', description: 'Lopende focus-timer stoppen.', inputSchema: S({}) },
  { name: 'log_life', description: 'Sport of eten loggen in een paar woorden (zonder bevestiging). sport: wat + minuten (vinkt ook een sport-routine van vandaag af). meal: wat hij at + grove schatting eiwitten (protein_g).',
    inputSchema: S({ kind: { type: 'string', enum: ['sport', 'meal'] }, text: { type: 'string' }, minutes: { type: 'number' }, protein_g: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD (standaard vandaag)' } }, ['kind', 'text']) },
  { name: 'list_life', description: 'Gelogde sport en maaltijden per dag (standaard 7 dagen).',
    inputSchema: S({ kind: { type: 'string', enum: ['sport', 'meal'] }, days: { type: 'number' } }), annotations: { readOnlyHint: true } },
]
const NAMES = new Set(TOOLS.map(t => t.name))

const INSTRUCTIONS = HARD_RULES + 'Atlas: je bent Atlas, Fachri\'s persoonlijke assistent. Begin elk gesprek met get_context (en opnieuw na een pauze of herverbinding), '
  + 'begin zelf over de signalen als het past, onthoud nuttige dingen met remember en sluit af met end_session.'

const safe = async (q) => { const r = await q; return r.error ? { data: null, error: r.error } : r }
const dayDiff = (a, b) => H.daysBetween(a, b)
const inDays = (n) => n === 0 ? 'vandaag' : n === 1 ? 'morgen' : `over ${n} dagen`
const fmtMin = (m) => H.fmtHours(m)

async function getContext(sb, uid) {
  const today = H.todayLocal(), yday = H.addDays(today, -1), now = Date.now(), nowHM = H.localHM(now)
  const types = await H.loadTypes(sb, uid)
  const [agenda, tasksR, compsR, recapsR, datesR, coursesR, sessR, memR] = await Promise.all([
    H.loadAgenda(sb, uid, types, today, H.addDays(today, 1)).catch(() => []),
    safe(sb.from('tasks').select('*').eq('user_id', uid).limit(5000)),
    safe(sb.from('task_completions').select('title, day, recurring, task_id').eq('user_id', uid).gte('day', H.addDays(today, -60))),
    safe(sb.from('recaps').select('kind, day').eq('user_id', uid).gte('day', H.addDays(today, -8))),
    safe(sb.from('focus_course_dates').select('id, course_id, title, date, is_final').eq('user_id', uid).gte('date', today).lte('date', H.addDays(today, 7)).order('date')),
    safe(sb.from('focus_courses').select('id, name, code').eq('user_id', uid)),
    safe(sb.from('pomodoro_sessions').select('duration_minutes, completed_at, course_id, mode').eq('user_id', uid).gte('completed_at', H.toUTC(H.addDays(today, -14)).toISOString())),
    safe(sb.from('atlas_memory').select('id, kind, area, text, pinned, created_at, updated_at').eq('user_id', uid).order('updated_at', { ascending: false }).limit(300)),
  ])
  const [timerR, lifeR, pantryR, tradeSig] = await Promise.all([
    safe(sb.from('timer_sessions').select('end_time, mode').eq('user_id', uid).maybeSingle()),
    safe(sb.from('life_logs').select('kind, day, text, minutes, protein_g').eq('user_id', uid).gte('day', H.addDays(today, -60))),
    safe(sb.from('notes').select('content').eq('user_id', uid).ilike('title', 'voorraad%').limit(1)),
    trading.signals(sb, uid).catch(() => ({ signals: [] })),
  ])
  const life = lifeR.data || []
  const tasks = tasksR.data || [], comps = compsR.data || []
  const open = tasks.filter(t => !t.completed)
  const logsOn = (d) => comps.filter(c => c.day === d)

  // ── nu ──
  const vis = agenda.filter(x => !x.hidden && !x.all_day)
  const busy = vis.filter(x => +x.start <= now && +x.end > now)
  const next = vis.find(x => +x.start - (x.travel_before || 0) * 60000 > now)
  const lo = +H.toUTC(today), hi = +H.toUTC(H.addDays(today, 1))
  const restAgenda = vis.filter(x => +x.start > now && +x.start < hi)
  const todayTasks = open.filter(t => !t.recurrence && H.taskOnDay(t, today) && H.taskLast(t) <= today)
  const routinesDue = tasks.filter(t => H.routineDueOn(t, today, today, logsOn(today)))
  const routinesOpen = routinesDue.filter(t => !H.routineDoneOn(t, today, logsOn(today)))
  const nu = {
    tijd: `${H.WEEKDAYS[H.dow(today)]} ${today} ${nowHM}`,
    ...(busy.length ? { bezig: busy.map(x => `${x.title} (tot ${H.localHM(x.end)})`).join('; ') } : {}),
    ...(next ? { volgende: {
      id: next.id, title: next.title, start: H.localDay(next.start) === today ? H.localHM(next.start) : `${H.localDay(next.start) === H.addDays(today, 1) ? 'morgen' : H.localDay(next.start)} ${H.localHM(next.start)}`,
      ...(next.travel_before ? { vertrek: H.localHM(+next.start - next.travel_before * 60000) } : {}),
      over_min: Math.round((+next.start - (next.travel_before || 0) * 60000 - now) / 60000),
    } } : {}),
    vandaag_nog: `${restAgenda.length} agenda-items, ${todayTasks.length} open taken, ${routinesOpen.length} routines open`,
    ...(H.hmToMin(nowHM) >= 22 * 60 ? { let_op: 'Het is laat: denk aan slapen en schuif wat niet hoeft naar morgen' } : {}),
    ...(timerR.data && +new Date(timerR.data.end_time) > now ? { focus: `${timerR.data.mode === 'work' ? 'Focus' : 'Pauze'} loopt tot ${H.localHM(timerR.data.end_time)}` } : {}),
  }
  const meals = life.filter(l => l.kind === 'meal' && l.day === today)
  const protein = meals.reduce((a, m) => a + (m.protein_g || 0), 0)
  const eten = meals.length ? `${meals.length} maaltijd(en): ${meals.map(m => m.text).join('; ')}${protein ? ` · ~${protein} g eiwit` : ''}` : null
  const pantryText = pantryR.data?.[0]?.content
  const pantry = pantryText ? String(pantryText).split('\n').slice(1).map(l => l.replace(/^\s*(- \[[ xX]\]|- |\d+\. )/, '').trim()).filter(Boolean).slice(0, 30).join(', ') : null

  // ── signalen ──
  const sig = []
  const courseName = new Map((coursesR.data || []).map(c => [c.id, c.name || c.code]))
  const studied = new Map()
  for (const s of sessR.data || []) if (s.course_id && (s.mode || 'work') === 'work') studied.set(s.course_id, (studied.get(s.course_id) || 0) + (s.duration_minutes || 0))
  for (const d of datesR.data || []) {
    const n = dayDiff(today, d.date), m = studied.get(d.course_id) || 0
    sig.push({ s: `${d.is_final ? 'Tentamen' : 'Toets/datum'} ${courseName.get(d.course_id) || ''}: ${d.title} ${inDays(n)} (${d.date}); laatste 14 dagen ${m ? fmtMin(m) : 'niets'} voor dit vak gestudeerd`, area: 'school' })
  }
  for (const t of open.filter(t => t.due_date && t.due_date >= today && t.due_date <= H.addDays(today, 7)).slice(0, 3)) {
    sig.push({ s: `Deadline "${t.title}" ${inDays(dayDiff(today, t.due_date))}`, id: `task:${t.id}` })
  }
  const postponed = open.filter(t => !t.recurrence && (t.postpone_count || 0) >= 2).sort((a, b) => b.postpone_count - a.postpone_count)
  for (const t of postponed.slice(0, 3)) sig.push({ s: `"${t.title}" al ${t.postpone_count}× verschoven — niet weer verplaatsen, motiveer om het te doen`, id: `task:${t.id}` })
  const overdue = open.filter(t => !t.recurrence && t.date && H.taskLast(t) < today)
  if (overdue.length) sig.push({ s: `${overdue.length} taak/taken te laat: ${overdue.slice(0, 3).map(t => t.title).join(', ')}`, ids: overdue.slice(0, 5).map(t => `task:${t.id}`) })
  const urgent = todayTasks.filter(t => t.priority === 1)
  if (urgent.length) sig.push({ s: `Urgent vandaag: ${urgent.map(t => t.title).join(', ')}`, ids: urgent.map(t => `task:${t.id}`) })
  const urgentLoose = open.filter(t => !t.recurrence && !t.date && t.priority === 1)
  if (urgentLoose.length) sig.push({ s: `Urgent zonder datum (nog inplannen): ${urgentLoose.slice(0, 4).map(t => t.title).join(', ')}`, ids: urgentLoose.slice(0, 4).map(t => `task:${t.id}`) })
  // Sport (simpel: routine/taak die op sport lijkt; later een eigen sportfunctie)
  const sportTasks = tasks.filter(t => SPORT_RE.test(t.title || ''))
  const sportLogs = life.filter(l => l.kind === 'sport').map(l => l.day)
  if (!sportTasks.length && !sportLogs.length) sig.push({ s: 'Nog geen sportroutine in Hypex (doel: goede fysiek) — stel voor er een te maken (bv. routine "Sporten")', area: 'sport' })
  else {
    const ids = new Set(sportTasks.map(t => t.id))
    const days = [...comps.filter(c => ids.has(c.task_id) || SPORT_RE.test(c.title || '')).map(c => c.day), ...sportTasks.map(t => t.last_completed_date).filter(Boolean), ...sportLogs].sort()
    const last = days[days.length - 1]
    const n = last ? dayDiff(last, today) : null
    if (n === null || n >= 3) sig.push({ s: n === null ? 'Sporten nog nooit afgevinkt' : `${n} dagen niet gesport (laatst ${last})`, area: 'sport' })
  }
  // Recap
  const recaps = recapsR.data
  if (recaps) {
    const has = (kind, day) => recaps.some(r => r.kind === kind && r.day === day)
    if (!has('day', yday)) sig.push({ s: 'Recap van gisteren niet ingevuld' })
    if (nowHM >= '20:00' && !has('day', today)) sig.push({ s: 'Dagrecap van vandaag nog open — samen doen?' })
    if (H.dow(today) === 0 && nowHM >= '18:00' && !has('week', H.mondayOf(today))) sig.push({ s: 'Weekrecap nog open (zondag)' })
  }
  sig.push(...(tradeSig.signals || []))
  // Zondag (en zaterdagavond): weekscore als gespreksonderwerp voor de weekrecap
  if (H.dow(today) === 0 || (H.dow(today) === 6 && nowHM >= '18:00')) {
    const ws = await require('./weekscore').weekScore(sb, uid).catch(() => null)
    if (ws) sig.push({ s: `Weekscore ${ws.score}/10 (vorige week ${ws.vorige_week}) — taken ${ws.parts.taken}, studie ${ws.parts.studie}, sport ${ws.parts.sport}, trading ${ws.parts.trading}, recap ${ws.parts.recap}` })
  }
  // Gisteren in cijfers
  const yLogs = logsOn(yday)
  const yRoutines = tasks.filter(t => H.routineDueOn(t, yday, today, yLogs))
  const yFocus = (sessR.data || []).filter(s => (s.mode || 'work') === 'work' && H.localDay(s.completed_at) === yday).reduce((a, s) => a + (s.duration_minutes || 0), 0)
  sig.push({ s: `Gisteren: ${yLogs.filter(c => !c.recurring).length} taken af, routines ${yRoutines.filter(t => H.routineDoneOn(t, yday, yLogs)).length}/${yRoutines.length}, focus ${yFocus ? fmtMin(yFocus) : '0'}` })

  // Alles wat telt in één lijst, zodat Atlas niets belangrijks vergeet (te laat, urgent, urgent zonder datum, deadlines ≤ 7 d, vandaag)
  const seen = new Set(), openImportant = []
  const addImp = (t, why) => { if (seen.has(t.id) || openImportant.length >= 12) return; seen.add(t.id); openImportant.push({ id: `task:${t.id}`, title: t.title, why }) }
  for (const t of open.filter(t => !t.recurrence && t.date && H.taskLast(t) < today)) addImp(t, 'te laat')
  for (const t of todayTasks.filter(t => t.priority === 1)) addImp(t, 'urgent vandaag')
  for (const t of open.filter(t => !t.recurrence && !t.date && t.priority === 1)) addImp(t, 'urgent, nog geen datum')
  for (const t of open.filter(t => t.due_date && t.due_date >= today && t.due_date <= H.addDays(today, 7))) addImp(t, `deadline ${t.due_date}`)
  for (const t of todayTasks) addImp(t, (t.start_time || t.time) ? `vandaag ${String(t.start_time || t.time).slice(0, 5)}` : 'vandaag')

  // Kant-en-klare opening: wat nu telt + één motiverende zin gekoppeld aan een doel (Atlas mag hem in eigen woorden zeggen)
  const S_ = sig.map(x => x.s)
  const sportS = S_.find(s => /niet gesport|nog nooit afgevinkt/.test(s))
  const examS = S_.find(s => /^(Tentamen|Toets)/.test(s))
  const postS = S_.find(s => /verschoven/.test(s))
  const late = H.hmToMin(nowHM) >= 22 * 60
  const v = nu.volgende
  const tomorrowEarly = v && String(v.start).startsWith('morgen') && String(v.start).slice(-5) < '10:00'
  const sportNext = v && SPORT_RE.test(v.title || '') || /pull|push|legs|benen/i.test(v?.title || '')
  let opening
  if (late && tomorrowEarly) {
    opening = `Ga nu slapen: morgen ${v.title} om ${String(v.start).slice(-5)}${v.vertrek ? ` (vertrek ${v.vertrek})` : ''}`
      + (sportNext && sportS ? ` — na ${sportS.match(/\d+/)?.[0] || 'een paar'} dagen niet trainen is dat stap één richting je fysiek en die Porsche.` : ' — goed uitgerust begin je sterk, elke dag telt richting de Porsche.')
  } else if (postS) opening = `${postS.split(' — ')[0]}. Vandaag gewoon doen: wat je blijft verschuiven wordt alleen zwaarder, en zo kom je niet bij die Porsche.`
  else if (examS) opening = `${examS.split(';')[0]}. Nu een blok leren scheelt straks stampen — zo bouw je richting je smart bril-project.`
  else if (openImportant[0]) opening = `Eerst: ${openImportant[0].title} (${openImportant[0].why}). Even doorpakken${sportS ? `, en vergeet niet: ${sportS}, je fysiek bouwt zich niet vanzelf` : ' — elke afgevinkte taak is een stap richting de Porsche'}.`
  else if (sportS) opening = `${sportS}. Vandaag even trainen: je fysiek bouwt zich niet vanzelf, en discipline hier is discipline overal.`
  else opening = 'Goede dag om door te pakken. Wat ga je vandaag echt afmaken? Elke stap telt richting de Porsche.'

  // Quote van de dag: alleen in het eerste gesprek van de dag (bijgehouden in app_cache)
  let quote = null
  try {
    const key = `atlas_quote:${uid}`
    const { data: qc } = await sb.from('app_cache').select('data').eq('key', key).maybeSingle()
    if (qc?.data?.day !== today) {
      quote = require('./quotes').quoteOf(today)
      await sb.from('app_cache').upsert({ key, data: { day: today }, fetched_at: new Date().toISOString() }, { onConflict: 'key' })
    }
  } catch { /* geen cache: dan geen quote */ }

  // ── geheugen ──
  const mem = memR.data || []
  const goals = {}
  for (const m of mem.filter(m => m.kind === 'goal').sort((a, b) => b.pinned - a.pinned)) (goals[m.area || 'leven'] ||= []).push({ id: m.id, text: m.text })
  const facts = mem.filter(m => m.kind === 'fact' || m.kind === 'pattern').sort((a, b) => b.pinned - a.pinned).slice(0, 15)
    .map(m => ({ id: m.id, text: m.text, ...(m.kind === 'pattern' ? { patroon: true } : {}), ...(m.area ? { area: m.area } : {}) }))
  const last = mem.filter(m => m.kind === 'session').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]

  return {
    atlas: PERSONA, opening, ...(quote ? { quote_van_vandaag: { ...quote, zo: 'Eerste gesprek van vandaag: noem deze quote kort na je opening (met wie hem zei) en koppel hem in een halve zin aan wat nu telt.' } } : {}), nu, ...(openImportant.length ? { open_belangrijk: openImportant } : {}), doelen: goals, signalen: sig.slice(0, 12), onthouden: facts,
    ...(eten ? { vandaag_gegeten: eten } : {}), ...(pantry ? { voorraad: pantry } : {}),
    ...(tradeSig.trading ? { trading: tradeSig.trading } : {}), ...(tradeSig.porsche ? { porsche: tradeSig.porsche } : {}),
    ...(last ? { vorig_gesprek: { datum: H.localDay(last.created_at), samenvatting: last.text } } : {}),
    ...(memR.error ? { let_op: 'Geheugen nog niet beschikbaar: migratie add_atlas.sql is nog niet gedraaid.' } : {}),
  }
}

async function callTool(sb, uid, name, args = {}) {
  if (name === 'get_context') return getContext(sb, uid)
  const tbl = () => sb.from('atlas_memory')
  if (name === 'remember') {
    const text = String(args.text || '').trim()
    H.need(text, 'text is verplicht')
    const kind = KINDS.includes(args.kind) ? args.kind : 'fact'
    const { data: dup } = await tbl().select('id').eq('user_id', uid).eq('kind', kind).eq('text', text).maybeSingle()
    if (dup) { await tbl().update({ updated_at: new Date().toISOString() }).eq('id', dup.id); return { remembered: { id: dup.id, text }, already_known: true } }
    const { data, error } = await tbl().insert({ user_id: uid, kind, area: args.area || null, text }).select('id, kind, text').single()
    if (error) throw new Error(error.message)
    return { remembered: data }
  }
  if (name === 'update_memory') {
    H.need(args.id, 'id is verplicht')
    const patch = { updated_at: new Date().toISOString() }
    if (args.text !== undefined) patch.text = String(args.text).trim()
    if (args.area !== undefined) patch.area = args.area || null
    if (args.pinned !== undefined) patch.pinned = !!args.pinned
    const { data, error } = await tbl().update(patch).eq('id', args.id).eq('user_id', uid).select('id, kind, text, pinned').maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new Error('Niet gevonden')
    return { updated: data }
  }
  if (name === 'forget') {
    H.need(args.id, 'id is verplicht')
    const { data, error } = await tbl().delete().eq('id', args.id).eq('user_id', uid).select('id, text').maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new Error('Niet gevonden')
    return { forgotten: data }
  }
  if (name === 'end_session') {
    const text = String(args.summary || '').trim()
    H.need(text, 'summary is verplicht')
    const { error } = await tbl().insert({ user_id: uid, kind: 'session', text })
    if (error) throw new Error(error.message)
    const { data: old } = await tbl().select('id').eq('user_id', uid).eq('kind', 'session').order('created_at', { ascending: false }).range(SESSIONS_KEEP, SESSIONS_KEEP + 100)
    if (old?.length) await tbl().delete().in('id', old.map(o => o.id))
    return { saved: true }
  }
  if (name === 'set_rhythm') {
    const patch = { user_id: uid, updated_at: new Date().toISOString() }
    for (const k of ['briefing_on', 'evening_on']) if (args[k] !== undefined) patch[k] = !!args[k]
    for (const k of ['briefing_time', 'evening_time']) if (args[k] !== undefined) { H.need(H.isHM(args[k]), `${k} moet HH:MM zijn`); patch[k] = args[k] }
    // Nieuwe tijd die vandaag nog moet komen → vandaag alsnog sturen
    const nowHM = H.localHM(Date.now())
    if (args.briefing_time && args.briefing_time >= nowHM) patch.last_briefing = null
    if (args.evening_time && args.evening_time >= nowHM) patch.last_evening = null
    const { data, error } = await sb.from('atlas_settings').upsert(patch, { onConflict: 'user_id' }).select('briefing_on, briefing_time, evening_on, evening_time').single()
    if (error) throw new Error(error.message)
    return { rhythm: { ...data, briefing_time: String(data.briefing_time).slice(0, 5), evening_time: String(data.evening_time).slice(0, 5) } }
  }
  if (name === 'start_focus') {
    const minutes = Math.round(Number(args.minutes))
    H.need(minutes >= 1 && minutes <= 180, 'minutes moet tussen 1 en 180 liggen')
    const end = new Date(Date.now() + minutes * 60000)
    // timer_sessions → pomodoro-cron stuurt een melding als hij klaar is, ook als Dash dicht is
    await sb.from('timer_sessions').upsert({ user_id: uid, end_time: end.toISOString(), mode: 'work', sessions_in_cycle: 0, sessions_per_long: 4, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    await live.broadcast(uid, { kind: 'timer', action: 'start', minutes, course: args.course || null, topic: args.topic || null, sessionKind: args.kind || null, task_id: args.task_id || null })
    return { started: true, minutes, ends_at: H.localHM(end), ...(args.course ? { course: args.course } : {}) }
  }
  if (name === 'stop_focus') {
    await sb.from('timer_sessions').delete().eq('user_id', uid)
    await live.broadcast(uid, { kind: 'timer', action: 'stop' })
    return { stopped: true }
  }
  if (name === 'log_life') {
    H.need(['sport', 'meal'].includes(args.kind), 'kind moet sport of meal zijn')
    const text = String(args.text || '').trim()
    H.need(text, 'text is verplicht')
    const day = H.optDate(args.date, 'date') || H.todayLocal()
    const row = { user_id: uid, kind: args.kind, day, text, ...(args.minutes ? { minutes: Math.round(args.minutes) } : {}), ...(args.protein_g ? { protein_g: Math.round(args.protein_g) } : {}) }
    const { data, error } = await sb.from('life_logs').insert(row).select('id, kind, day, text, minutes, protein_g').single()
    if (error) throw new Error(error.message)
    const out = { logged: data }
    // Sport vandaag → sport-routine van vandaag ook afvinken (zelfde logica als complete_task)
    if (args.kind === 'sport' && day === H.todayLocal()) {
      const { data: rts } = await sb.from('tasks').select('*').eq('user_id', uid).not('recurrence', 'is', null)
      const { data: logs } = await sb.from('task_completions').select('task_id, day').eq('user_id', uid).eq('day', day)
      const r = (rts || []).find(t => SPORT_RE.test(t.title || '') && H.routineDueOn(t, day, day, logs || []) && !H.routineDoneOn(t, day, logs || []))
      if (r) { await planner.callTool(sb, uid, 'complete_task', { id: r.id }); out.routine_done = r.title }
    }
    return out
  }
  if (name === 'list_life') {
    const days = Math.min(60, Math.max(1, Math.round(args.days || 7)))
    let q = sb.from('life_logs').select('kind, day, text, minutes, protein_g').eq('user_id', uid).gte('day', H.addDays(H.todayLocal(), -(days - 1))).order('day').order('created_at')
    if (args.kind) q = q.eq('kind', args.kind)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const byDay = {}
    for (const l of data || []) {
      const d = (byDay[l.day] ||= { sport: [], meals: [], protein_g: 0 })
      if (l.kind === 'sport') d.sport.push(l.minutes ? `${l.text} (${l.minutes} min)` : l.text)
      else { d.meals.push(l.text); d.protein_g += l.protein_g || 0 }
    }
    return { days: byDay }
  }
  throw new Error(`Onbekende tool: ${name}`)
}

module.exports = { TOOLS, NAMES, INSTRUCTIONS, callTool, PERSONA, getContext }
