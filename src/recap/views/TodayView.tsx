import { useEffect, useMemo, useState } from 'react'
import { CheckSquare, Flame, Repeat, Target, Timer, Wallet, PenLine, Sparkles } from 'lucide-react'
import { useDayDetails } from '../hooks/useDayDetails'
import { DeadlineList, HoursCard, LifeCard, MoneyCard, PlannedCard, StudyCard } from '../components/DayCards'
import { Card, CardHeader, KpiTile, FilterTabs } from '../components/ui'
import { routineStats } from '../../utils/recurrence'
import { addDays, fmtDur, todayISO } from '../../focus/lib/format'
// @ts-ignore JS-module
import { useLiveStore } from '../../live/liveStore'
import { recapKey, useRecapStore } from '../store/recapStore'
import { SCORES, goalProgress, recapStreak, bestStreak } from '../lib/recapStats'
import type { Activity } from '../hooks/useActivity'
import type { Goal, Recap, RecapInput } from '../types'
import { GoalChecklist, GoalInputs, GoalSummary, NoteCard, RecapRead, ScoreChips, ScoreInput, TextField, cap, longDate } from '../components/parts'

interface Task { id: string; title?: string; date?: string | null; recurrence?: string | null; completed?: boolean; last_completed_date?: string | null }

const blank = (day: string): RecapInput => ({
  kind: 'day', day, energy: null, focus: null, mood: null, went_well: '', improve: '', highlight: '', note_next: '', goals: [],
})
const toDraft = (r: Recap | undefined, day: string): RecapInput => (r
  ? { kind: 'day', day, energy: r.energy, focus: r.focus, mood: r.mood, went_well: r.went_well || '', improve: r.improve || '', highlight: r.highlight || '', note_next: r.note_next || '', goals: r.goals }
  : blank(day))

const DAY_LABELS = { went_well: 'Wat ging goed', improve: 'Wat kan beter', highlight: 'Hoogtepunt / dankbaar voor', note_next: 'Bericht voor de volgende dag', goals: 'Doelen voor de volgende dag' }

export default function TodayView({ tasks, activity, userId, isAdmin }: { tasks: Task[]; activity: Activity; userId: string; isAdmin: boolean }) {
  const byKey = useRecapStore(s => s.byKey)
  const recaps = useRecapStore(s => s.recaps)
  const save = useRecapStore(s => s.save)
  const noteMissing = useRecapStore(s => s.noteMissing)
  const setGoals = useRecapStore(s => s.setGoals)

  const today = todayISO()
  const yesterday = addDays(today, -1)
  const yesterdayMissing = !byKey[recapKey('day', yesterday)]
  // 's Ochtends en gisteren vergeten → eerst gisteren invullen
  const [target, setTarget] = useState<string>(() => (yesterdayMissing && new Date().getHours() < 12 ? yesterday : today))
  const existing = byKey[recapKey('day', target)]
  const [editing, setEditing] = useState(!existing)
  const [draft, setDraft] = useState<RecapInput>(() => toDraft(existing, target))
  const [saving, setSaving] = useState(false)

  // Hypex Live: Claude vult de recap in (save_recap) → nieuwe waarden meteen tonen en de velden kort oplichten.
  // Alleen als het seintje net binnenkwam, zodat je eigen typwerk niet zomaar wordt overschreven.
  const flash = useLiveStore((s: any) => s.flash)
  const liveFresh = !!flash && flash.area === 'recap' && Date.now() - flash.at < 12000
  const hot = liveFresh ? new Set<string>(flash.keys) : undefined
  useEffect(() => {
    if (!liveFresh || !existing || saving) return
    setDraft(toDraft(existing, target))
    setEditing(false)
  }, [existing?.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  // Claude vulde een andere dag in (bv. na middernacht nog de recap van gisteren) → naar die dag
  useEffect(() => {
    if (liveFresh && flash.kind === 'day' && flash.date && flash.date !== target && (flash.date === today || flash.date === yesterday)) setTarget(flash.date)
  }, [flash?.at]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setDraft(toDraft(byKey[recapKey('day', target)], target)); setEditing(!byKey[recapKey('day', target)]) }, [target]) // eslint-disable-line react-hooks/exhaustive-deps

  const details = useDayDetails(userId, target, tasks)

  // Doelen voor de gekozen dag staan op de recap van de dag ervoor
  const goalSource = byKey[recapKey('day', addDays(target, -1))]
  // Gekoppelde taak klaar (op of na de doeldag, of de taak staat op afgerond) → doel telt als gehaald
  const linkedDone = (g: Goal) => !!g.task_id && (activity.completions.some(c => c.task_id === g.task_id && c.day >= target)
    || !!tasks.find(t => t.id === g.task_id && t.completed))
  const goalsToday = (goalSource?.goals.filter(g => g.text.trim()) || []).map(g => (linkedDone(g) && !g.done ? { ...g, done: true } : g))
  // ...en dat ook opslaan, zodat het in de geschiedenis en via Claude klopt
  useEffect(() => {
    if (!goalSource || !goalSource.goals.some(g => !g.done && linkedDone(g))) return
    setGoals(goalSource, goalSource.goals.map(g => (!g.done && linkedDone(g) ? { ...g, done: true } : g)))
  }, [goalSource, activity.completions, tasks]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggleGoal = (idx: number) => {
    if (!goalSource) return
    const real = goalSource.goals.map((g, i) => ({ g, i })).filter(x => x.g.text.trim())[idx]
    if (!real) return
    setGoals(goalSource, goalSource.goals.map((g, i) => (i === real.i ? { ...g, done: !g.done } : g)))
  }

  const routines = useMemo(() => {
    // Zelfde regel als Dashboard en connector: afvinklogboek per dag (date schuift door na afvinken)
    return routineStats(tasks, target, activity.completions.filter(c => c.recurring), today)
  }, [tasks, target, today, activity.completions])
  const gp = goalProgress(goalsToday)
  const streak = recapStreak(byKey, today)
  const best = bestStreak(recaps)

  const onSave = async () => {
    setSaving(true)
    const goals: Goal[] = draft.goals.filter(g => g.text.trim()).map(g => ({ text: g.text.trim(), done: g.done, ...(g.task_id ? { task_id: g.task_id } : {}) }))
    const row = await save({ ...draft, goals, went_well: draft.went_well?.trim() || null, improve: draft.improve?.trim() || null, highlight: draft.highlight?.trim() || null, note_next: draft.note_next?.trim() || null })
    setSaving(false)
    // Gisteren ingevuld → door naar vandaag
    if (row) { if (target !== today) setTarget(today); else setEditing(false) }
  }
  const patch = (p: Partial<RecapInput>) => setDraft(d => ({ ...d, ...p }))
  // Open eenmalige taken om aan een doel te koppelen (eerst die met een datum)
  const openTasks = tasks.filter(t => !t.recurrence && !t.completed && t.title)
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')).slice(0, 60).map(t => ({ id: t.id, title: t.title! }))
  const isToday = target === today

  return (
    <div className="rc-cols">
      <div className="rc-col">
        {(yesterdayMissing || target !== today) && (
          <FilterTabs variant="segmented" label="Welke dag" value={target} onChange={(v: string) => setTarget(v)}
            items={[{ value: today, label: 'Vandaag' }, { value: yesterday, label: yesterdayMissing ? 'Gisteren (nog open)' : 'Gisteren' }]} style={{ alignSelf: 'flex-start' }} />
        )}

        {goalSource?.note_next?.trim() && (
          <NoteCard title={isToday ? 'Van jezelf, gisteren' : 'Van jezelf, eergisteren'} text={goalSource.note_next} />
        )}

        <Card>
          <CardHeader icon={Target} title={isToday ? 'Doelen voor vandaag' : 'Doelen voor gisteren'} action={<GoalSummary goals={goalsToday} />} />
          {goalsToday.length
            ? <GoalChecklist goals={goalsToday} onToggle={toggleGoal} />
            : <p className="t-meta" style={{ margin: 0 }}>Geen doelen gezet. In je recap kies je de doelen voor de volgende dag.</p>}
        </Card>

        <div className="rc-tiles">
          <KpiTile icon={CheckSquare} value={activity.tasksByDay[target] || 0} label="Taken gedaan" tone="success" />
          <KpiTile icon={Timer} value={fmtDur(activity.focusByDay[target] || 0)} label="Focus" tone="accent" dimWhenZero={!activity.focusByDay[target]} />
          <KpiTile icon={Repeat} value={routines.due ? `${routines.done}/${routines.due}` : '–'} label="Routines" tone="routine" dimWhenZero={!routines.due} />
          <KpiTile icon={Target} value={gp.total ? `${gp.done}/${gp.total}` : '–'} label="Doelen" tone="info" dimWhenZero={!gp.total} />
          {activity.spendByDay && (
            <KpiTile icon={Wallet} value={`€${Math.round(activity.spendByDay[target] || 0)}`} label="Uitgegeven" tone="warning" dimWhenZero={!activity.spendByDay[target]} />
          )}
          <KpiTile icon={Flame} value={streak} label="Recap-streak" sub={best > streak ? `dagen op rij een recap · record ${best}` : "dagen op rij een recap"} tone="danger" />
        </div>

        <PlannedCard details={details} day={target} done={activity.completions.filter(c => c.day === target)} />
        <HoursCard details={details} />
        <StudyCard details={details} />
        <LifeCard userId={userId} day={target} />
        {isAdmin && <MoneyCard userId={userId} day={target} />}
      </div>

      <div className="rc-col">
        <Card className="glow-bg" style={{ '--glow': 'var(--accent)' }}>
          <CardHeader icon={editing ? PenLine : Sparkles} title={`Recap · ${cap(longDate(target))}`}
            action={!editing && existing ? <button type="button" className="rc-linkbtn" onClick={() => setEditing(true)}>Bewerken</button> : undefined} />

          {!editing && existing ? (
            <>
              <ScoreChips recap={existing} hot={hot} />
              <div style={{ height: 12 }} />
              <RecapRead recap={existing} labels={DAY_LABELS} hot={hot} />
            </>
          ) : (
            <>
              {SCORES.map(s => (
                <ScoreInput key={s.key} label={s.label} color={s.color} value={draft[s.key]} onChange={v => patch({ [s.key]: v })} />
              ))}
              <div style={{ height: 16 }} />
              <TextField label="Wat ging goed?" value={draft.went_well || ''} onChange={v => patch({ went_well: v })} placeholder="Waar ben je tevreden over?" />
              <TextField label="Wat kan beter?" value={draft.improve || ''} onChange={v => patch({ improve: v })} placeholder="Wat doe je morgen anders?" />
              <TextField label="Hoogtepunt" hint="of waar je dankbaar voor bent" value={draft.highlight || ''} onChange={v => patch({ highlight: v })} />
              <div className="rc-field">
                <span className="rc-label">Deadlines komende 3 dagen</span>
                <DeadlineList details={details} day={target} />
              </div>
              <div className="rc-field">
                <span className="rc-label">Top 3 doelen voor {isToday ? 'morgen' : 'vandaag'} <span className="rc-hint">· koppel een taak, dan vinkt het doel vanzelf af</span></span>
                <GoalInputs goals={draft.goals} onChange={goals => patch({ goals })} placeholder={['Belangrijkste doel', 'Tweede doel', 'Derde doel']}
                  tasks={openTasks} />
              </div>
              <TextField label={`Bericht voor ${isToday ? 'morgen' : 'vandaag'}`} hint="motivatie voor jezelf, staat er bovenaan"
                value={draft.note_next || ''} onChange={v => patch({ note_next: v })} placeholder="Bijv. Begin met het moeilijkste, je kunt dit!" />
              {noteMissing && <span className="rc-field-warn">Wordt nog niet opgeslagen: draai add_recap_note.sql in Supabase.</span>}
              <div className="rc-actions">
                {existing && <button type="button" className="btn-ghost" onClick={() => { setDraft(toDraft(existing, target)); setEditing(false) }}>Annuleren</button>}
                <button type="button" className="btn-primary" onClick={onSave} disabled={saving}>{saving ? 'Opslaan…' : 'Recap opslaan'}</button>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  )
}
