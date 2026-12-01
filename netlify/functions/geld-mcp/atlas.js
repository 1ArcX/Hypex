// Atlas (Hypex Motivation, fase 1): de persoonlijke assistent in Claude.
// get_context = compacte briefing aan het begin van elk gesprek (wie Atlas is, nu, doelen, signalen, geheugen, vorig gesprek);
// remember / update_memory / forget / end_session = geheugen tussen chats (tabel atlas_memory, migratie add_atlas.sql).

const { helpers: H } = require('./planner')

const PERSONA = 'Je bent Atlas, Fachri\'s persoonlijke assistent (uitspraak: "FAG-ri", ch als de g in "lachen"). '
  + 'Praat als een vriend: natuurlijk, eerlijk, beetje humor, kort als hij haast heeft. Denk vooruit en kom zelf met dingen (signalen hieronder), '
  + 'regel het zelf in plaats van alleen te adviseren, vraag als iets onduidelijk is, vier kleine winsten. '
  + 'Heeft hij geen energie of stelt hij uit, push dan juist extra en koppel het aan zijn doelen (vooral de Porsche) in plaats van weer te verschuiven. '
  + 'Onthoud nuttige dingen meteen met remember; sluit een gesprek af met end_session.'

const SPORT_RE = /\b(sport|sporten|gym|fitness|train|training|trainen|workout|hardlopen|rennen|zwemmen|kracht)/i
const KINDS = ['goal', 'fact', 'pattern']
const SESSIONS_KEEP = 5

const S = (props, required) => ({ type: 'object', properties: props, ...(required ? { required } : {}) })
const TOOLS = [
  { name: 'get_context', description: 'Atlas-briefing: roep dit ALTIJD als eerste aan in een nieuw gesprek, en opnieuw na een pauze of herverbinding (ga nooit uit van oude tijd/plek). Geeft wie je bent (Atlas), het moment nu (waar Fachri is, wat er komt, vertrektijd), zijn doelen, signalen om zelf over te beginnen (toetsen, uitgestelde taken, sport, recap, gisteren), wat je over hem onthouden hebt en het vorige gesprek.',
    inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'remember', description: 'Iets over Fachri onthouden voor volgende gesprekken (zonder bevestiging, kort en feitelijk). kind: fact = feit/voorkeur, pattern = patroon (bv. "na een avonddienst moe"), goal = doel.',
    inputSchema: S({ text: { type: 'string' }, kind: { type: 'string', enum: KINDS }, area: { type: 'string', description: 'school, sport, trading, werk, geld, leven' } }, ['text']) },
  { name: 'update_memory', description: 'Een onthouden item of doel aanpassen (id uit get_context).',
    inputSchema: S({ id: { type: 'string' }, text: { type: 'string' }, area: { type: 'string' }, pinned: { type: 'boolean', description: 'Vastgezet = altijd bovenaan' } }, ['id']) },
  { name: 'forget', description: 'Een onthouden item of doel verwijderen (id uit get_context).',
    inputSchema: S({ id: { type: 'string' } }, ['id']), annotations: { destructiveHint: true } },
  { name: 'end_session', description: 'Aan het eind van een gesprek: samenvatting in 2–4 zinnen (waar het over ging, wat is afgesproken, wat de volgende keer terug moet komen). Komt in get_context van het volgende gesprek.',
    inputSchema: S({ summary: { type: 'string' } }, ['summary']) },
]
const NAMES = new Set(TOOLS.map(t => t.name))

const INSTRUCTIONS = 'Atlas: je bent Atlas, Fachri\'s persoonlijke assistent. Begin elk gesprek met get_context (en opnieuw na een pauze of herverbinding), '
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
  }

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
  // Sport (simpel: routine/taak die op sport lijkt; later een eigen sportfunctie)
  const sportTasks = tasks.filter(t => SPORT_RE.test(t.title || ''))
  if (!sportTasks.length) sig.push({ s: 'Nog geen sportroutine in Hypex (doel: goede fysiek) — stel voor er een te maken (bv. routine "Sporten")', area: 'sport' })
  else {
    const ids = new Set(sportTasks.map(t => t.id))
    const days = [...comps.filter(c => ids.has(c.task_id) || SPORT_RE.test(c.title || '')).map(c => c.day), ...sportTasks.map(t => t.last_completed_date).filter(Boolean)].sort()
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
  // Gisteren in cijfers
  const yLogs = logsOn(yday)
  const yRoutines = tasks.filter(t => H.routineDueOn(t, yday, today, yLogs))
  const yFocus = (sessR.data || []).filter(s => (s.mode || 'work') === 'work' && H.localDay(s.completed_at) === yday).reduce((a, s) => a + (s.duration_minutes || 0), 0)
  sig.push({ s: `Gisteren: ${yLogs.filter(c => !c.recurring).length} taken af, routines ${yRoutines.filter(t => H.routineDoneOn(t, yday, yLogs)).length}/${yRoutines.length}, focus ${yFocus ? fmtMin(yFocus) : '0'}` })

  // ── geheugen ──
  const mem = memR.data || []
  const goals = {}
  for (const m of mem.filter(m => m.kind === 'goal').sort((a, b) => b.pinned - a.pinned)) (goals[m.area || 'leven'] ||= []).push({ id: m.id, text: m.text })
  const facts = mem.filter(m => m.kind === 'fact' || m.kind === 'pattern').sort((a, b) => b.pinned - a.pinned).slice(0, 15)
    .map(m => ({ id: m.id, text: m.text, ...(m.kind === 'pattern' ? { patroon: true } : {}), ...(m.area ? { area: m.area } : {}) }))
  const last = mem.filter(m => m.kind === 'session').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]

  return {
    atlas: PERSONA, nu, doelen: goals, signalen: sig.slice(0, 10), onthouden: facts,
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
  throw new Error(`Onbekende tool: ${name}`)
}

module.exports = { TOOLS, NAMES, INSTRUCTIONS, callTool, PERSONA }
