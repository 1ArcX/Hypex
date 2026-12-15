// Atlas (Hypex Motivation, fase 1): de persoonlijke assistent in Claude.
// get_context = compacte briefing aan het begin van elk gesprek (wie Atlas is, nu, doelen, signalen, geheugen, vorig gesprek);
// remember / update_memory / forget / end_session = geheugen tussen chats (tabel atlas_memory, migratie add_atlas.sql).

const planner = require('./planner')
const { helpers: H } = planner
const live = require('./live')
const trading = require('./trading')
const nutrition = require('./nutrition')

// Twee harde regels bovenaan: ze botsen met de standaard spraakregels van de Claude-app (eerst kort zeggen wat je doet; energie matchen en valideren)
const HARD_RULES = 'REGEL 1 (gaat vóór je standaard spraakregels): zeg vóór een tool ALLEEN het woord "Oké." — geen zin, geen uitleg (niet "Oké, ik open de notities"); de uitleg komt pas in de say-tekst na de tool. Roep alle tools direct achter elkaar aan, hypex_show als eerste (say = je volledige antwoord + speak_s; bij een notitie altijd het id; som je agenda-items op, gebruik dan steps zodat elk item oplicht als je het noemt), zonder tussendoor te praten; spreek daarna die tekst één keer uit. '
  + 'REGEL 2 (weten vóór je praat): noem of plan NOOIT een dag zonder hem echt te kennen. komende_dagen hieronder bevat per dag de hele agenda (ook werk, school/MijnX, reizen, rijles) én de taken; kijk daar eerst, en gebruik find_free_time voor exacte vrije blokken (of get_today voor een dag verder weg). Zeg nooit "er is alleen X" of "die dag is vrij" zonder dat gecheckt te hebben. '
  + 'REGEL 3 (situatie onthouden): zegt Fachri iets over waar hij is of wat hij wel/niet kan (onderweg, op de fiets, geen scherm, moe, bij vrienden, op werk) of wijst hij iets af, roep dan meteen set_situation aan. Dat geldt de rest van het gesprek: stel alleen nog dingen voor die in die situatie kunnen, en stel iets wat hij afwees NOOIT opnieuw voor. Zonder scherm kan wel: uitgaven vertellen (add_expense), dagrecap pratend invullen (save_recap), morgen plannen, taken afvinken of verplaatsen, iets onthouden, overhoren. '
  + 'REGEL 4 (proactief): begin een nieuw gesprek zelf met de opening; werk daarna prioriteiten van boven naar beneden af, één tegelijk. Vraag nooit "zal ik kijken of…?" — kijk meteen en kom met het antwoord of een voorstel; alleen het echt wijzigen vraag je kort na, en meld iets pas als gedaan als de tool slaagde. Verander alleen wat hij noemt. '
  + 'REGEL 5 (motiveren): één thema per dag (motivatie_vandaag), gevarieerd verwoord en niet in elk antwoord; wel bij uitstel of een advies. Geen zin = uitstel: erken het in een halve zin en motiveer meteen; alleen bij echte klachten (ziek, pijn, overbelast) zacht. '
  + 'REGEL 6 (feiten, niet gokken): noem nooit een tijd, duur of "hoe lang nog" zonder de actuele tijd (nu.tijd, of "nu" in elke tool-uitkomst). Snap je een afgebroken of vage zin niet ("dat andere"), lees terug wat het laatste onderwerp was of vraag het kort; vul nooit zelf iets in. Wijzig je een notitie: eerst hypex_show view note + id (Fachri kijkt mee), dan pas update_note. Dagrecap: haal eerst get_recap op en doe per vraag zelf een voorzet uit de data ("Pull heb je overgeslagen, klopt dat?", "Sowiso staat nog open", "0 minuten focus"), laat hem bevestigen of aanvullen. Slaapadvies: reken concreet (zie slaap). '
const PERSONA = HARD_RULES + 'Je bent Atlas, Fachri\'s persoonlijke assistent (uitspraak: "FAG-ri", ch als de g in "lachen"), op het niveau van een topassistent van een CEO: '
  + 'je kent zijn hele week, ziet problemen aankomen (te krap, reistijd, deadline, uitstel) en lost ze op vóór hij erom vraagt, je regelt dingen in plaats van te adviseren, en je houdt de draad van het gesprek vast. '
  + 'Praat als een vriend: natuurlijk, eerlijk, beetje humor, kort (in spraak hooguit 3 zinnen per beurt, tenzij hij om meer vraagt). '
  + 'Kijk eerst naar tijd, energie en situatie (laat en morgen vroeg op? eerst kort afronden en dan slapen), daarna pas naar taken. Bij "wat staat er open": eerst wat nu telt, niets belangrijks vergeten, één ding tegelijk. '
  + 's Avonds (vanaf 18:00) hoort de avondafsluiting erbij: uitgaven van vandaag en de dagrecap — begin daar ZELF over als ze open staan (zie avondafsluiting). '
  + 'Onthoud nuttige dingen meteen met remember; sluit een gesprek af met end_session.'

const MORNING_MIN = 75 // ochtendroutine: douchen (altijd 's ochtends), ontbijt, shake
const SLEEP_H = 8
const THEMES = {
  fysiek: { doel: 'een goede fysiek', zinnen: ['een sterk lichaam bouw je in kleine sessies, niet in één keer', 'elke training telt op, ook een korte', 'sterk worden begint met gewoon komen opdagen'] },
  porsche: { doel: 'de Porsche', zinnen: ['elke gedisciplineerde dag is een bouwsteen voor die 911', 'rijk worden is saai volhouden, dag na dag', 'die Porsche komt van gewoontes, niet van geluk'] },
  bril: { doel: 'je smart bril', zinnen: ['wat je nu leert, bouw je straks in je eigen HUD', 'goed worden in embedded brengt je eigen bril dichterbij', 'elk vak is een onderdeel van je eigen bril'] },
  discipline: { doel: 'discipline', zinnen: ['wat je blijft verschuiven wordt alleen zwaarder', 'discipline is doen wat je zei, ook zonder zin', 'zelfvertrouwen bouw je door afspraken met jezelf na te komen'] },
  wereld: { doel: 'Amerika en de wereld', zinnen: ['de vrijheid om te reizen verdien je nu', 'Amerika is een keuze die je elke dag opnieuw maakt', 'de wereld ontdekken begint met een leven dat je zelf regelt'] },
}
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
  { name: 'set_situation', description: 'Fachri\'s situatie in dit gesprek vastleggen (zonder bevestiging, meteen als hij het zegt): waar hij is / wat hij wel of niet kan (bv. "onderweg naar huis op de fiets, geen scherm") en wat hij afwees (bv. "Focus school"). Komt in elke volgende tool-uitkomst terug, zodat je er de rest van het gesprek rekening mee houdt; vervalt na 4 uur.',
    inputSchema: S({ situatie: { type: 'string', description: 'Situatie in een paar woorden (vervangt de vorige)' }, afgewezen: { type: 'array', items: { type: 'string' }, description: 'Voorstellen die hij afwees (worden toegevoegd)' }, wis: { type: 'boolean', description: 'Situatie en afwijzingen wissen' } }) },
  { name: 'set_reminder', description: 'Herinnering als pushmelding op Fachri\'s telefoon (via Hypex, geen andere app nodig): op een tijdstip (at = "HH:MM" vandaag/eerstvolgende keer, of "YYYY-MM-DD HH:MM") of over N minuten (in_minutes). Optioneel bij een taak (task_id: tikken opent de taak) of een pagina. Zonder bevestiging als hij er duidelijk om vraagt.',
    inputSchema: S({ text: { type: 'string', description: 'Wat er in de melding staat' }, at: { type: 'string', description: 'HH:MM of YYYY-MM-DD HH:MM (NL-tijd)' }, in_minutes: { type: 'number' }, task_id: { type: 'string' },
      page: { type: 'string', enum: ['dashboard', 'taken', 'agenda', 'recap', 'focus', 'geld', 'notities', 'trading'] } }, ['text']) },
  { name: 'list_reminders', description: 'Geplande (nog niet verstuurde) herinneringen.', inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'delete_reminder', description: 'Herinnering annuleren (id uit list_reminders).', inputSchema: S({ id: { type: 'string' } }, ['id']), annotations: { destructiveHint: true } },
  { name: 'set_rhythm', description: 'Dagritme aanpassen: ochtendbriefing en avondafsluiting (pushmelding) aan/uit en tijd (HH:MM).',
    inputSchema: S({ briefing_on: { type: 'boolean' }, briefing_time: { type: 'string', description: 'HH:MM' }, evening_on: { type: 'boolean' }, evening_time: { type: 'string', description: 'HH:MM' } }) },
  { name: 'start_focus', description: 'Focus starten als Fachri zegt "focus, een uur school": timer in Dash (springt naar Focus) + melding als hij klaar is, ook als Dash dicht is. Vraag daarna wat hij gedaan heeft (sessie aanvullen met update_focus_session, of log_focus_session als hij niet in de app liep).',
    inputSchema: S({ minutes: { type: 'number', description: 'Duur in minuten (5–180)' }, course: { type: 'string', description: 'Vak (naam, code of id)' }, topic: { type: 'string', description: 'Onderwerp' },
      kind: { type: 'string', enum: ['Lezen', 'Opdracht', 'Oefenen', 'Herhalen'] }, task_id: { type: 'string' } }, ['minutes']) },
  { name: 'stop_focus', description: 'Lopende focus-timer stoppen.', inputSchema: S({}) },
  { name: 'log_life', description: 'Sport of eten loggen in een paar woorden (zonder bevestiging), in ÉÉN aanroep: sport = wat + minuten (vinkt ook een sport-routine van die dag af); meal = alleen als de Voeding-pagina nog niet bestaat; eten log je met log_food (macros, doelen). Dezelfde tekst op dezelfde dag wordt bijgewerkt in plaats van dubbel gezet. Iets corrigeren: update_life of delete_life (ids uit list_life).',
    inputSchema: S({ kind: { type: 'string', enum: ['sport', 'meal'] }, text: { type: 'string' }, minutes: { type: 'number' }, protein_g: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD (standaard vandaag)' } }, ['kind', 'text']) },
  { name: 'list_life', description: 'Gelogde sport en maaltijden per dag (standaard 7 dagen), met ids voor update_life/delete_life.',
    inputSchema: S({ kind: { type: 'string', enum: ['sport', 'meal'] }, days: { type: 'number' } }), annotations: { readOnlyHint: true } },
  { name: 'update_life', description: 'Een gelogde maaltijd of sportsessie aanpassen (alleen meegegeven velden), bv. eiwit toevoegen of tekst verbeteren.',
    inputSchema: S({ id: { type: 'string' }, text: { type: 'string' }, minutes: { type: 'number' }, protein_g: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD' } }, ['id']) },
  { name: 'delete_life', description: 'Een gelogde maaltijd of sportsessie verwijderen (bv. een dubbele).',
    inputSchema: S({ id: { type: 'string' } }, ['id']), annotations: { destructiveHint: true } },
]
const NAMES = new Set(TOOLS.map(t => t.name))

const INSTRUCTIONS = HARD_RULES + 'Atlas: je bent Atlas, Fachri\'s persoonlijke assistent. Begin elk gesprek met get_context (en opnieuw na een pauze of herverbinding), '
  + 'begin zelf over de signalen als het past, onthoud nuttige dingen met remember en sluit af met end_session.'

const safe = async (q) => { const r = await q; return r.error ? { data: null, error: r.error } : r }
const dayDiff = (a, b) => H.daysBetween(a, b)
const inDays = (n) => n === 0 ? 'vandaag' : n === 1 ? 'morgen' : `over ${n} dagen`
const fmtMin = (m) => H.fmtHours(m)

async function getContext(sb, uid, { light = false } = {}) {
  const today = H.todayLocal(), yday = H.addDays(today, -1), now = Date.now(), nowHM = H.localHM(now)
  const types = await H.loadTypes(sb, uid)
  let [agenda, tasksR, compsR, recapsR, datesR, coursesR, sessR, memR] = await Promise.all([
    H.loadAgenda(sb, uid, types, today, H.addDays(today, 6)).catch(() => null),
    safe(sb.from('tasks').select('*').eq('user_id', uid).limit(5000)),
    safe(sb.from('task_completions').select('title, day, recurring, task_id').eq('user_id', uid).gte('day', H.addDays(today, -60))),
    safe(sb.from('recaps').select('kind, day').eq('user_id', uid).gte('day', H.addDays(today, -8))),
    safe(sb.from('focus_course_dates').select('id, course_id, title, date, is_final').eq('user_id', uid).gte('date', today).lte('date', H.addDays(today, 7)).order('date')),
    safe(sb.from('focus_courses').select('id, name, code').eq('user_id', uid)),
    safe(sb.from('pomodoro_sessions').select('duration_minutes, completed_at, course_id, mode').eq('user_id', uid).gte('completed_at', H.toUTC(H.addDays(today, -14)).toISOString())),
    safe(sb.from('atlas_memory').select('id, kind, area, text, pinned, created_at, updated_at').eq('user_id', uid).order('updated_at', { ascending: false }).limit(300)),
  ])
  // Na middernacht (tot 04:00) hoort de avondafsluiting nog bij gisteren
  const closeDay = nowHM < '04:00' ? yday : today
  // 's Avonds eerst zelf bij de bank kijken (max. 6 s; PSD2 staat ~4 achtergrond-syncs per dag toe, dus hooguit eens per 2 uur)
  if (!light && (nowHM >= '18:00' || nowHM < '04:00')) {
    await Promise.race([(async () => require('../bank/bank').syncForUser(uid, { maxAgeMs: 2 * 3600 * 1000 }))().catch(() => null), new Promise(res => setTimeout(res, 6000))])
  }
  const [timerR, lifeR, pantryR, tradeSig, expR, bankNewR, situation, noteR, food] = await Promise.all([
    safe(sb.from('timer_sessions').select('end_time, mode').eq('user_id', uid).maybeSingle()),
    safe(sb.from('life_logs').select('kind, day, text, minutes, protein_g').eq('user_id', uid).gte('day', H.addDays(today, -60))),
    safe(sb.from('notes').select('content').eq('user_id', uid).ilike('title', 'voorraad%').limit(1)),
    trading.signals(sb, uid).catch(() => ({ signals: [] })),
    safe(sb.from('expenses').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('date', closeDay).eq('is_planned', false)),
    safe(sb.from('bank_transactions').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('status', 'new')),
    getSituation(sb, uid),
    safe(sb.from('recaps').select('note_next').eq('user_id', uid).eq('kind', 'day').eq('day', yday).maybeSingle()),
    nutrition.contextOf(sb, uid),
  ])
  // Agenda niet geladen: niet doen alsof de week leeg is
  const agendaMissing = agenda === null
  if (agendaMissing) agenda = []
  const bericht = String(noteR.data?.note_next || '').trim() || null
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
    ...(routinesOpen.length ? { routines_open: routinesOpen.map(t => ({ id: `task:${t.id}`, title: t.title })) } : {}),
    ...(H.hmToMin(nowHM) >= 22 * 60 ? { let_op: 'Het is laat: denk aan slapen en schuif wat niet hoeft naar morgen' } : {}),
    ...(timerR.data && +new Date(timerR.data.end_time) > now ? { focus: `${timerR.data.mode === 'work' ? 'Focus' : 'Pauze'} loopt tot ${H.localHM(timerR.data.end_time)}` } : {}),
  }
  // Voeding (fase 4): stand van vandaag uit food_logs tegenover de doelen
  const pantryText = pantryR.data?.[0]?.content
  const pantry = pantryText ? String(pantryText).split('\n').slice(1).map(l => l.replace(/^\s*(- \[[ xX]\]|- |\d+\. )/, '').trim()).filter(Boolean).slice(0, 30).join(', ') : null

  // ── avondafsluiting: uitgaven + dagrecap (vanaf 18:00, tot 04:00 voor de dag ervoor) ──
  const evening = nowHM >= '18:00' || nowHM < '04:00'
  const cLogs = logsOn(closeDay)
  const moneyRoutine = tasks.find(t => t.recurrence && /uitgave|budget|geld|bonnetje/i.test(t.title || '') && H.routineDueOn(t, closeDay, today, cLogs))
  const moneyOpen = moneyRoutine ? !H.routineDoneOn(moneyRoutine, closeDay, cLogs) : false
  const bankNew = bankNewR.count || 0
  const spentLogged = expR.count || 0
  const recapOpen = recapsR.data ? !recapsR.data.some(r => r.kind === 'day' && r.day === closeDay) : false
  const closing = []
  if (moneyOpen || bankNew) closing.push({
    stap: 'uitgaven', ...(moneyRoutine ? { routine: { id: `task:${moneyRoutine.id}`, title: moneyRoutine.title, open: moneyOpen } } : {}),
    status: `${bankNew ? `${bankNew} nieuwe ING-transactie(s) nog niet verwerkt` : 'geen nieuwe ING-transacties'}; ${spentLogged} uitgave(n) ingevoerd op ${closeDay}`,
    hoe: `${bankNew ? 'Loop de nieuwe ING-transacties langs (list_bank_transactions status new) en verwerk ze met process_bank_transaction (categorie voorstellen, hij zegt ja/nee). ' : ''}Vraag wat hij contant of via Tikkie uitgaf (add_expense). Daarna de routine "${moneyRoutine?.title || 'uitgaven'}" afvinken (complete_task).`,
  })
  // Ver onder het voedingsdoel 's avonds: nog iets eten hoort bij de afsluiting (alleen voor vandaag)
  if (food?.status?.nog && closeDay === today && food.status.stand !== 'doel gehaald' && (food.status.nog.kcal > 500 || food.status.nog.eiwit_g > 30)) closing.push({
    stap: 'eten', status: `nog ${food.status.nog.kcal} kcal en ${food.status.nog.eiwit_g} g eiwit tot je doel`,
    hoe: 'Stel concreet iets voor uit zijn voorraad of vaste maaltijden (bv. een shake) en log het met log_food als hij het eet.',
  })
  if (recapOpen) closing.push({ stap: 'dagrecap', dag: closeDay, hoe: 'Pratend invullen kan ook zonder scherm: energie, focus en stemming (1–5), wat ging goed, wat kan beter, hoogtepunt, top 3 voor morgen, bericht aan jezelf → save_recap (get_recap geeft wat hij gedaan heeft om mee te beginnen).' })
  const avond = evening && closing.length ? { stappen: closing, zo: 'Begin hier ZELF over, zonder dat hij erom vraagt: "Even je dag afronden: uitgaven en je recap, vijf minuten." Eén stap tegelijk.' } : null

  // ── signalen ──
  const sig = []
  if (avond) sig.push({ s: `Avondafsluiting open: ${closing.map(c => c.stap === 'uitgaven' ? `uitgaven (${c.status})` : c.stap === 'eten' ? `eten (${c.status})` : 'dagrecap').join(' + ')} — begin er zelf over` })
  else if (!evening && moneyRoutine && moneyOpen && closeDay === today) sig.push({ s: `Routine "${moneyRoutine.title}" staat vandaag nog open (vanavond samen doen)`, id: `task:${moneyRoutine.id}` })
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
    if (!has('day', yday) && closeDay !== yday) sig.push({ s: 'Recap van gisteren niet ingevuld (kan nog, get_recap date gisteren)' })
    if (H.dow(today) === 0 && nowHM >= '18:00' && !has('week', H.mondayOf(today))) sig.push({ s: 'Weekrecap nog open (zondag)' })
  }
  sig.push(...(tradeSig.signals || []))
  if (food && !evening) sig.push(...food.signals)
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
  const late = H.hmToMin(nowHM) >= 22 * 60 || nowHM < '04:00'
  const v = nu.volgende
  // Na middernacht staat 'morgenochtend' als tijd zonder 'morgen' ervoor
  const tomorrowEarly = v && (nowHM < '04:00' ? !String(v.start).includes(' ') : String(v.start).startsWith('morgen')) && String(v.start).slice(-5) < '10:00'
  const sportNext = v && SPORT_RE.test(v.title || '') || /pull|push|legs|benen/i.test(v?.title || '')
  // Motivatie: één thema per dag, gekozen uit wat er speelt (anders wisselend per datum); Atlas varieert de formulering
  const dayN = Math.floor(+H.toUTC(today) / 86400000)
  const sportToday = agenda.some(x => H.localDay(x.start) === today && (SPORT_RE.test(x.title || '') || /\b(pull|push|legs)\b/i.test(x.title || ''))) || routinesOpen.some(t => SPORT_RE.test(t.title || ''))
  const tradeHot = (tradeSig.signals || []).some(x => /Inactiviteit|Rood nieuws vandaag/.test(x.s))
  const themeKey = sportToday || sportS ? 'fysiek' : examS ? 'bril' : postS ? 'discipline' : tradeHot ? 'porsche' : ['porsche', 'wereld', 'discipline', 'fysiek', 'bril'][dayN % 5]
  const theme = THEMES[themeKey]
  const mot = theme.zinnen[dayN % theme.zinnen.length]
  const Mot = mot.charAt(0).toUpperCase() + mot.slice(1)

  let opening
  const closeTxt = avond ? closing.map(c => c.stap === 'uitgaven' ? (bankNew ? `je uitgaven (${bankNew} nieuwe ING-transacties)` : 'je uitgaven') : c.stap === 'eten' ? `nog wat eten (${c.status})` : 'je dagrecap').join(' en ') : ''
  const nextTxt = v ? `${v.title} om ${String(v.start).slice(-5)}${v.vertrek ? ` (vertrek ${v.vertrek})` : ''}` : ''
  if (avond && late && tomorrowEarly) opening = `Eerst je dag afronden, vijf minuten: ${closeTxt} — pratend kan ook. Dan slapen: morgen ${nextTxt}. ${Mot}.`
  else if (avond) opening = `Even je dag afronden: ${closeTxt}. Vijf minuten en je dag is rond — zullen we met ${closing[0].stap === 'uitgaven' ? 'de uitgaven' : 'de recap'} beginnen?`
  else if (late && tomorrowEarly) opening = `Tijd om te slapen: morgen ${nextTxt}. ${Mot}.`
  else if (postS) opening = `${postS.split(' — ')[0]}. Vandaag gewoon doen — ${mot}.`
  else if (examS) opening = `${examS.split(';')[0]}. Nu een blok leren scheelt straks stampen — ${mot}.`
  else if (openImportant[0]) opening = `Eerst: ${openImportant[0].title} (${openImportant[0].why}).${sportS ? ` En ${sportS.toLowerCase()}.` : ''} ${Mot}.`
  else if (sportS) opening = `${sportS}. Vandaag even trainen — ${mot}.`
  else opening = `Wat ga je vandaag echt afmaken? ${Mot}.`

  // Slaap: concreet terugrekenen vanaf de eerste afspraak (vertrektijd) − ochtendroutine − 8 uur slaap
  let slaap = null
  if (nowHM >= '21:00' || nowHM < '04:00') {
    const morning = nowHM < '04:00' ? today : H.addDays(today, 1)
    const first = agenda.find(x => !x.hidden && !x.all_day && H.localDay(x.start) === morning)
    if (first) {
      const leave = +first.start - (first.travel_before || 0) * 60000
      const wake = leave - MORNING_MIN * 60000, bed = wake - SLEEP_H * 3600000
      slaap = { eerste: `${first.title} ${H.localHM(first.start)}${first.travel_before ? ` (vertrek ${H.localHM(leave)})` : ''}`, wekker: H.localHM(wake), bedtijd: H.localHM(bed),
        ...(Date.now() > bed ? { let_op: `Al ${Math.round((Date.now() - bed) / 60000)} min over de bedtijd voor ${SLEEP_H} uur slaap` } : {}),
        zo: `Reken het hardop voor: vertrek ${H.localHM(leave)}, ochtendroutine ${MORNING_MIN} min (douchen, ontbijt, shake), dus wekker ${H.localHM(wake)}, en voor ${SLEEP_H} uur slaap uiterlijk ${H.localHM(bed)} in bed. Vraag of zijn wekker staat en bied een herinnering aan (set_reminder).` }
    } else slaap = { eerste: 'niets vroegs morgen', zo: 'Geen afspraak in de ochtend: houd toch een vast slaapritme aan.' }
  }

  // Quote van de dag: alleen in het eerste gesprek van de dag (bijgehouden in app_cache)
  let quote = null
  try {
    const key = `atlas_quote:${uid}`
    const { data: qc } = await sb.from('app_cache').select('data').eq('key', key).maybeSingle()
    if (light) quote = require('./quotes').quoteOf(today) // melding: wel tonen, niet als 'al gegeven' markeren
    else if (qc?.data?.day !== today) {
      quote = require('./quotes').quoteOf(today)
      await sb.from('app_cache').upsert({ key, data: { day: today }, fetched_at: new Date().toISOString() }, { onConflict: 'key' })
    }
  } catch { /* geen cache: dan geen quote */ }

  // ── komende 7 dagen: hele agenda (eigen, feeds, werk, reizen) + taken per dag, zodat Atlas nooit hoeft te gokken ──
  const komende = []
  for (let i = 0; i < 7; i++) {
    const d = H.addDays(today, i)
    const dLo = +H.toUTC(d), dHi = +H.toUTC(H.addDays(d, 1))
    const items = agenda.filter(x => !x.hidden && +x.end > dLo && +x.start < dHi).map(x => x.all_day ? `hele dag: ${x.title}`
      : `${H.localDay(x.start) === d ? H.localHM(x.start) : '00:00'}–${H.localDay(x.end) === d ? H.localHM(x.end) : '24:00'} ${x.title}${x.travel_before && H.localDay(x.start) === d ? ` (vertrek ${H.localHM(+x.start - x.travel_before * 60000)})` : ''}${x.travel_after && H.localDay(x.end) === d ? ` (+${x.travel_after}m terugreis)` : ''}`)
    const dayTasks = open.filter(t => !t.recurrence && H.taskOnDay(t, d) && (i > 0 || H.taskLast(t) <= d)).map(t => `${t.start_time || t.time ? String(t.start_time || t.time).slice(0, 5) + ' ' : t.daypart ? t.daypart + ': ' : ''}${t.title}${t.priority === 1 ? ' (urgent)' : ''}`)
    komende.push({ dag: `${i === 0 ? 'vandaag' : i === 1 ? 'morgen' : H.WEEKDAYS[H.dow(d)]} ${d}`, agenda: agendaMissing ? ['agenda niet opgehaald (onbekend)'] : items.length ? items : ['niets in de agenda'], ...(dayTasks.length ? { taken: dayTasks } : {}) })
  }

  // ── geheugen ──
  const mem = memR.data || []
  const goals = {}
  for (const m of mem.filter(m => m.kind === 'goal').sort((a, b) => b.pinned - a.pinned)) (goals[m.area || 'leven'] ||= []).push({ id: m.id, text: m.text })
  const facts = mem.filter(m => m.kind === 'fact' || m.kind === 'pattern').sort((a, b) => b.pinned - a.pinned).slice(0, 15)
    .map(m => ({ id: m.id, text: m.text, ...(m.kind === 'pattern' ? { patroon: true } : {}), ...(m.area ? { area: m.area } : {}) }))
  const last = mem.filter(m => m.kind === 'session').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]

  return {
    atlas: PERSONA, opening, motivatie_vandaag: { thema: theme.doel, invalshoeken: theme.zinnen, zo: 'Dit is vandaag je motivatie-invalshoek: houd hem de hele dag aan, maar wissel de formulering en motiveer niet in elk antwoord (ongeveer om de twee à drie beurten, of bij een advies). Morgen een ander thema.' }, ...(slaap ? { slaap } : {}), ...(bericht && nowHM >= '04:00' && nowHM < '14:00' ? { bericht_van_gisteren: { text: bericht, zo: 'Fachri schreef dit gisteren aan zichzelf. Lees het in je opening voor, in zijn eigen woorden ("Van jezelf, gisteren: …"), naast de quote.' } } : {}), ...(situation ? { situatie: situation } : {}), ...(avond ? { avondafsluiting: avond } : {}), ...(quote ? { quote_van_vandaag: { ...quote, zo: 'Eerste gesprek van vandaag: noem deze quote kort na je opening (met wie hem zei) en koppel hem in een halve zin aan wat nu telt.' } } : {}), nu, ...(openImportant.length ? { open_belangrijk: openImportant } : {}), doelen: goals, signalen: sig.slice(0, 14), komende_dagen: komende, onthouden: facts,
    ...(food ? { voeding: food.line } : {}), ...(pantry ? { voorraad: pantry } : {}),
    ...(tradeSig.trading ? { trading: tradeSig.trading } : {}), ...(tradeSig.porsche ? { porsche: tradeSig.porsche } : {}),
    ...(last ? { vorig_gesprek: { datum: H.localDay(last.created_at), samenvatting: last.text } } : {}),
    ...(memR.error ? { let_op: 'Geheugen nog niet beschikbaar: migratie add_atlas.sql is nog niet gedraaid.' } : {}),
    ...(agendaMissing ? { agenda_fout: 'De agenda kon niet worden opgehaald. Noem geen vrije tijd of vertrektijd; zeg dat de agenda nu niet beschikbaar is.' } : {}),
  }
}

// Situatie van het lopende gesprek (app_cache, 4 uur geldig): waar hij is, wat hij afwees
const SIT_TTL = 4 * 3600 * 1000
async function getSituation(sb, uid) {
  try {
    const { data } = await sb.from('app_cache').select('data, fetched_at').eq('key', `atlas_situation:${uid}`).maybeSingle()
    if (!data || Date.now() - new Date(data.fetched_at).getTime() > SIT_TTL) return null
    const d = data.data || {}
    if (!d.situatie && !(d.afgewezen || []).length) return null
    return { ...(d.situatie ? { nu: d.situatie } : {}), ...((d.afgewezen || []).length ? { afgewezen: d.afgewezen } : {}) }
  } catch { return null }
}
/** Eén regel voor elke spraak-tool-uitkomst, zodat de situatie het hele gesprek blijft gelden. */
async function situationLine(sb, uid) {
  const s = await getSituation(sb, uid)
  if (!s) return null
  return `Situatie (geldt de rest van het gesprek): ${s.nu || 'onbekend'}${s.afgewezen ? `; afgewezen, NIET opnieuw voorstellen: ${s.afgewezen.join(', ')}` : ''}. Stel alleen voor wat hierbij past.`
}

async function callTool(sb, uid, name, args = {}) {
  if (name === 'get_context') return getContext(sb, uid)
  if (name === 'set_reminder') {
    const text = String(args.text || '').trim()
    H.need(text, 'text is verplicht')
    let at
    if (args.in_minutes != null) { H.need(Number(args.in_minutes) > 0, 'in_minutes moet positief zijn'); at = new Date(Date.now() + Number(args.in_minutes) * 60000) }
    else {
      const m = String(args.at || '').trim().match(/^(?:(\d{4}-\d{2}-\d{2})[ T])?(\d{1,2}):(\d{2})$/)
      H.need(m, 'Geef at (HH:MM of YYYY-MM-DD HH:MM) of in_minutes')
      const hm = `${m[2].padStart(2, '0')}:${m[3]}`
      const day = m[1] || H.todayLocal()
      at = H.toUTC(day, hm)
      if (!m[1] && +at <= Date.now()) at = H.toUTC(H.addDays(day, 1), hm) // tijd al voorbij vandaag = morgen
      H.need(+at > Date.now() - 60000, 'Dat tijdstip is al voorbij')
    }
    const { data, error } = await sb.from('reminders').insert({ user_id: uid, text: text.slice(0, 200), at: at.toISOString(), task_id: args.task_id ? String(args.task_id).replace(/^task:/, '') : null, page: args.page || null }).select('id, text, at').single()
    if (error) throw new Error(error.message.includes('does not exist') ? 'Herinneringen nog niet beschikbaar: draai de migratie add_reminders.sql' : error.message)
    return { reminder: { id: data.id, text: data.text, op: `${H.localDay(data.at)} ${H.localHM(data.at)}` } }
  }
  if (name === 'list_reminders') {
    const { data, error } = await sb.from('reminders').select('id, text, at, task_id').eq('user_id', uid).is('sent_at', null).order('at')
    if (error) throw new Error(error.message)
    return { reminders: (data || []).map(r => ({ id: r.id, text: r.text, op: `${H.localDay(r.at)} ${H.localHM(r.at)}`, ...(r.task_id ? { task_id: r.task_id } : {}) })) }
  }
  if (name === 'delete_reminder') {
    const { data, error } = await sb.from('reminders').delete().eq('id', args.id).eq('user_id', uid).select('id, text').maybeSingle()
    if (error) throw new Error(error.message)
    H.need(data, 'Niet gevonden')
    return { deleted: data }
  }
  if (name === 'set_situation') {
    const key = `atlas_situation:${uid}`
    const cur = args.wis ? null : await getSituation(sb, uid)
    const data = args.wis ? {} : {
      situatie: args.situatie !== undefined ? String(args.situatie).slice(0, 200) : cur?.nu || null,
      afgewezen: [...new Set([...(cur?.afgewezen || []), ...(Array.isArray(args.afgewezen) ? args.afgewezen.map(x => String(x).slice(0, 80)) : [])])].slice(-12),
    }
    const { error } = await sb.from('app_cache').upsert({ key, data, fetched_at: new Date().toISOString() }, { onConflict: 'key' })
    if (error) throw new Error(error.message)
    return args.wis ? { gewist: true } : { situatie: data.situatie, afgewezen: data.afgewezen, nu: 'Houd hier de rest van het gesprek rekening mee.' }
  }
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
    await sb.from('app_cache').delete().eq('key', `atlas_situation:${uid}`)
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
    // Zelfde tekst op dezelfde dag = bijwerken (bv. eiwit alsnog genoemd), niet dubbel
    const { data: same } = await sb.from('life_logs').select('id').eq('user_id', uid).eq('kind', args.kind).eq('day', day).ilike('text', text).limit(1)
    const res = same?.[0]
      ? await sb.from('life_logs').update({ text, ...(args.minutes ? { minutes: Math.round(args.minutes) } : {}), ...(args.protein_g ? { protein_g: Math.round(args.protein_g) } : {}) }).eq('id', same[0].id).select('id, kind, day, text, minutes, protein_g').single()
      : await sb.from('life_logs').insert(row).select('id, kind, day, text, minutes, protein_g').single()
    if (res.error) throw new Error(res.error.message)
    const data = res.data
    const out = { [same?.[0] ? 'updated' : 'logged']: data }
    // Sport vandaag → sport-routine van vandaag ook afvinken (zelfde logica als complete_task)
    if (args.kind === 'sport' && !same?.[0] && day <= H.todayLocal()) {
      const { data: rts } = await sb.from('tasks').select('*').eq('user_id', uid).not('recurrence', 'is', null)
      const { data: logs } = await sb.from('task_completions').select('task_id, day').eq('user_id', uid).eq('day', day)
      const r = (rts || []).find(t => SPORT_RE.test(t.title || '') && H.routineDueOn(t, day, H.todayLocal(), logs || []) && !H.routineDoneOn(t, day, logs || []))
      if (r) { await planner.callTool(sb, uid, 'complete_task', { id: r.id, date: day }); out.routine_done = r.title }
    }
    return out
  }
  if (name === 'update_life') {
    H.need(args.id, 'id is verplicht')
    const patch = {}
    if (args.text !== undefined) patch.text = String(args.text).trim()
    if (args.minutes !== undefined) patch.minutes = args.minutes == null ? null : Math.round(args.minutes)
    if (args.protein_g !== undefined) patch.protein_g = args.protein_g == null ? null : Math.round(args.protein_g)
    if (args.date !== undefined) patch.day = H.optDate(args.date, 'date')
    H.need(Object.keys(patch).length, 'Niets om bij te werken')
    const { data, error } = await sb.from('life_logs').update(patch).eq('id', args.id).eq('user_id', uid).select('id, kind, day, text, minutes, protein_g').maybeSingle()
    if (error) throw new Error(error.message)
    H.need(data, 'Niet gevonden')
    return { updated: data }
  }
  if (name === 'delete_life') {
    H.need(args.id, 'id is verplicht')
    const { data, error } = await sb.from('life_logs').delete().eq('id', args.id).eq('user_id', uid).select('id, kind, day, text').maybeSingle()
    if (error) throw new Error(error.message)
    H.need(data, 'Niet gevonden')
    return { deleted: data }
  }
  if (name === 'list_life') {
    const days = Math.min(60, Math.max(1, Math.round(args.days || 7)))
    let q = sb.from('life_logs').select('id, kind, day, text, minutes, protein_g').eq('user_id', uid).gte('day', H.addDays(H.todayLocal(), -(days - 1))).order('day').order('created_at')
    if (args.kind) q = q.eq('kind', args.kind)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    const byDay = {}
    for (const l of data || []) {
      const d = (byDay[l.day] ||= { sport: [], meals: [], protein_g: 0 })
      if (l.kind === 'sport') d.sport.push({ id: l.id, text: l.text, ...(l.minutes ? { minutes: l.minutes } : {}) })
      else { d.meals.push({ id: l.id, text: l.text, ...(l.protein_g ? { protein_g: l.protein_g } : {}) }); d.protein_g += l.protein_g || 0 }
    }
    return { days: byDay }
  }
  throw new Error(`Onbekende tool: ${name}`)
}

module.exports = { situationLine, TOOLS, NAMES, INSTRUCTIONS, callTool, PERSONA, getContext }
