import React, { useEffect, useMemo, useState } from 'react'
import { Activity, Bell, BellOff, Calculator, Copy, Database, Dumbbell, Eye, EyeOff, Gamepad2, Heart, KeyRound, Link2, ListChecks, MapPin, RefreshCw, Server, SlidersHorizontal, Sparkles, Target, Trash2, Users, Zap } from 'lucide-react'
import { Card, CardHeader, EmptyState, FilterTabs, KpiTile, Pill, ProgressBar } from '../components/ui'
import { STATS, STAT_NAME, fmtDur, fmtNum, mergeProgression, num, parseNum, roman } from './lib/progression'
import { SOURCE_LABEL, SOURCE_TONE, goalPlan, isOnline, mainQuestEta, statPlan } from './lib/planner'
import { useSpts } from './useSpts'
import { pushSupported, requestAndSubscribe } from '../utils/push'
import './spts.css'

// SPTS 2024 Live Dashboard & Smart Planner (alleen admin).
// Data komt van SPTS_Hub.lua via de Supabase-RPC spts_heartbeat (zie docs/spts-telemetry.md).

const TABS = [
  { value: 'overview', label: 'Accounts' },
  { value: 'planner', label: 'Planner' },
  { value: 'setup', label: 'Koppeling' },
]
const TAB_KEY = 'spts_tab', ACC_KEY = 'spts_account'
const RPC_URL = `${import.meta.env.VITE_SUPABASE_URL || 'https://wvxeyfbrwmksixrkfocz.supabase.co'}/rest/v1/rpc/spts_heartbeat`
const SERVER_COLORS = ['#3fd0ff', '#f5a623', '#b46cff', '#34c77b', '#ff6b8a', '#ffd60a']
const STATUS_TONE = { hero: 'info', protector: 'success', villain: 'danger' }
const ago = (ts, now) => { const s = Math.max(0, Math.round((now - new Date(ts).getTime()) / 1000)); return s < 60 ? `${s}s` : fmtDur(s) }
const activityText = (a) => (typeof a === 'string' ? a : a?.text) || null
const store = (k, v) => { try { localStorage.setItem(k, v) } catch { /* */ } }
const read = (k, d) => { try { return localStorage.getItem(k) || d } catch { return d } }

export default function SptsPage({ userId }) {
  return <SptsView s={useSpts(userId)} />
}

export function SptsView({ s }) {
  const [tab, setTabState] = useState(() => read(TAB_KEY, 'overview'))
  const setTab = (v) => { setTabState(v); store(TAB_KEY, v) }
  const [sel, setSelState] = useState(() => read(ACC_KEY, null))
  const setSel = (v) => { setSelState(v); store(ACC_KEY, v || '') }
  // Pushmelding geopend terwijl SPTS al open stond → dat account kiezen
  useEffect(() => {
    const on = (e) => { setSelState(String(e.detail)); setTabState('overview') }
    window.addEventListener('spts-select', on)
    return () => window.removeEventListener('spts-select', on)
  }, [])

  const list = useMemo(() => Object.values(s.accounts).sort((a, b) =>
    (isOnline(b, s.now) - isOnline(a, s.now)) || (!!b.is_main - !!a.is_main) || String(a.username).localeCompare(String(b.username))
  ), [s.accounts, s.now])
  const servers = useMemo(() => {
    const m = new Map()
    for (const a of list) if (a.job_id && isOnline(a, s.now)) { if (!m.has(a.job_id)) m.set(a.job_id, []); m.get(a.job_id).push(a) }
    const color = {}
    let i = 0
    for (const [job, accs] of m) if (accs.length > 1) color[job] = SERVER_COLORS[i++ % SERVER_COLORS.length]
    return { map: m, color }
  }, [list, s.now])
  const selected = s.accounts[sel] || list[0] || null

  return (
    <div className="spts-page">
      <div className="spts-wrap">
        <div className="spts-head">
          <h1 className="t-page hide-mobile">SPTS</h1>
          <FilterTabs items={TABS} value={tab} onChange={setTab} label="SPTS-weergave" />
        </div>
        {!s.loaded ? <p className="t-meta">Laden…</p>
          : s.missing ? <Card><EmptyState icon={Database} title="Database nog niet klaar" text="Draai supabase/migrations/add_spts.sql in Supabase → SQL Editor en herlaad de pagina." /></Card>
          : tab === 'setup' ? <Setup s={s} list={list} />
          : !list.length ? <Card><EmptyState icon={Gamepad2} title="Nog geen accounts" text="Maak bij Koppeling een sleutel aan en zet die in SPTS_Hub.lua. Zodra het script een heartbeat stuurt, verschijnt het account hier live." action={<button className="btn-primary spts-btn" onClick={() => setTab('setup')}>Naar Koppeling</button>} /></Card>
          : tab === 'planner' ? <Planner s={s} list={list} acc={selected} onSelect={setSel} />
          : <Overview s={s} list={list} servers={servers} acc={selected} onSelect={setSel} />}
      </div>
    </div>
  )
}

/* ───────────── Overzicht ───────────── */

function Overview({ s, list, servers, acc, onSelect }) {
  const online = list.filter(a => isOnline(a, s.now))
  const shared = [...servers.map.values()].filter(x => x.length > 1).reduce((n, x) => n + x.length, 0)
  return (
    <>
      <div className="spts-kpis">
        <KpiTile icon={Users} value={`${online.length}/${list.length}`} label="Accounts online" tone="success" dimWhenZero={false} />
        <KpiTile icon={Server} value={servers.map.size} label="Servers" tone="info" />
        <KpiTile icon={Link2} value={shared} label="Samen in een server" tone="accent" />
      </div>
      <div className="spts-grid">
        {list.map(a => (
          <AccountCard key={a.roblox_user_id} a={a} now={s.now} active={acc?.roblox_user_id === a.roblox_user_id}
            serverColor={servers.color[a.job_id]} mates={(servers.map.get(a.job_id) || []).filter(x => x.roblox_user_id !== a.roblox_user_id && isOnline(x, s.now))}
            onClick={() => onSelect(String(a.roblox_user_id))} />
        ))}
      </div>
      {acc && <AccountDetail s={s} acc={acc} />}
    </>
  )
}

function AccountCard({ a, now, active, serverColor, mates, onClick }) {
  const L = a.live || {}
  const on = isOnline(a, now)
  const hp = num(L.hp), maxHp = num(L.maxHp)
  const act = activityText(L.activity)
  return (
    <button type="button" className={`card card-interactive spts-acc${active ? ' is-active' : ''}${on ? '' : ' is-off'}`} onClick={onClick}
      style={serverColor ? { '--srv': serverColor } : undefined}>
      <div className="spts-acc-top">
        <span className={`spts-dot${on ? ' on' : ''}`} aria-hidden="true" />
        <div className="spts-acc-name">
          <b>{a.display_name || a.username || a.roblox_user_id}</b>
          <small>@{a.username || '?'} · {a.roblox_user_id}</small>
        </div>
        {a.is_main != null && <Pill tone={a.is_main ? 'accent' : 'neutral'}>{a.is_main ? 'Main' : 'Alt'}</Pill>}
        <Pill tone={on ? 'success' : 'neutral'}>{on ? 'Online' : `Offline · ${ago(a.last_seen, now)}`}</Pill>
      </div>
      {act && <div className="spts-acc-act"><Activity size={13} aria-hidden="true" />{act}</div>}
      <div className="spts-acc-facts">
        <span><small>Rank</small><b>{L.rank ?? '–'}</b></span>
        <span><small>Status</small><b>{L.status ? <Pill tone={STATUS_TONE[String(L.status).toLowerCase()] || 'neutral'}>{L.status}</Pill> : '–'}</b></span>
        <span><small>Reputatie</small><b className="tnum">{L.reputation != null ? fmtNum(L.reputation) : '–'}</b></span>
        <span><small>Tokens</small><b className="tnum">{L.tokens != null ? fmtNum(L.tokens) : '–'}</b></span>
        <span><small>Alive</small><b className="tnum">{L.aliveTime != null ? fmtDur(num(L.aliveTime)) : '–'}</b></span>
        <span><small>Server</small><b className="tnum">{a.server_players != null ? `${a.server_players}${a.max_players ? `/${a.max_players}` : ''}` : '–'}</b></span>
      </div>
      {maxHp > 0 && (
        <div className="spts-hp">
          <Heart size={12} aria-hidden="true" />
          <ProgressBar value={hp} max={maxHp} tone={hp / maxHp < 0.35 ? 'danger' : hp / maxHp < 0.65 ? 'warning' : 'success'} height={5} label="HP" style={{ flex: 1 }} />
          <span className="tnum">{fmtNum(hp)} / {fmtNum(maxHp)}</span>
        </div>
      )}
      <div className="spts-acc-job">
        <span className="spts-job" title={a.job_id || ''}>job {a.job_id ? a.job_id.slice(0, 8) : '–'}</span>
        {mates.length > 0 && <span className="spts-srv-badge">Zelfde server als {mates.map(m => m.username).join(', ')}</span>}
      </div>
    </button>
  )
}

function AccountDetail({ s, acc }) {
  const id = String(acc.roblox_user_id)
  const detail = s.details[id]?.detail || {}
  const cal = s.calibration[id] || {}
  const prog = useMemo(() => mergeProgression(detail.progression), [detail.progression])
  const L = acc.live || {}
  return (
    <>
      <h2 className="spts-section">{acc.display_name || acc.username} — details</h2>
      <div className="spts-cols">
        <div className="spts-col">
          <NowCard acc={acc} />
          {!s.controlMissing && <ControlCard s={s} acc={acc} />}
          <StatsCard acc={acc} cal={cal} prog={prog} now={s.now} />
        </div>
        <div className="spts-col">
          <MainQuestCard acc={acc} cal={cal} prog={prog} quest={detail.mainQuest} now={s.now} />
          <SideQuests quests={detail.quests} />
          {L.gamepasses && <PassesCard passes={L.gamepasses} />}
        </div>
      </div>
    </>
  )
}

function NowCard({ acc }) {
  const L = acc.live || {}
  const a = L.activity
  const g = L.gear || {}
  return (
    <Card glow="accent">
      <CardHeader icon={Activity} title="Nu bezig" />
      <p className="spts-now">{activityText(a) || 'Geen activiteit doorgegeven'}</p>
      {a && typeof a === 'object' && (
        <div className="spts-tags">
          {a.mode && <Pill tone="accent">{a.mode}</Pill>}
          {a.stat && <Pill>{a.stat}</Pill>}
          {a.zone != null && <Pill>Zone #{a.zone}</Pill>}
          {a.spot && <Pill tone={a.spot === 'death' ? 'danger' : 'success'}>{a.spot === 'death' ? 'Death' : a.spot === 'safe' ? 'Safe' : a.spot}</Pill>}
          {a.target && <Pill tone="warning">→ {a.target}</Pill>}
          {a.cooldown != null && <Pill tone="warning">Cooldown {Math.round(num(a.cooldown))}s</Pill>}
        </div>
      )}
      <div className="spts-gear">
        <GearTile label="Dumbbell" tier={g.dumbbell} max={7} roman />
        <GearTile label="Chain" tier={g.chain} max={4} roman />
        <GearTile label="Leg Weight" tier={g.legWeight} max={24} />
        <div className="spts-gear-tile"><small><MapPin size={11} aria-hidden="true" /> Mob Zone</small><b>{g.mobZone != null ? `#${g.mobZone}` : '–'}</b><span>{g.sessionDrops != null ? `${fmtNum(g.sessionDrops)} drops deze sessie` : ''}</span></div>
      </div>
    </Card>
  )
}

function GearTile({ label, tier, max, roman: useRoman }) {
  const t = tier == null ? null : num(tier)
  return (
    <div className="spts-gear-tile">
      <small><Dumbbell size={11} aria-hidden="true" /> {label}</small>
      <b>{t == null ? '–' : t === 0 ? 'Geen' : useRoman ? roman(t) : t}</b>
      {t != null && <ProgressBar value={t} max={max} height={3} label={`${label} tier`} />}
    </div>
  )
}

function SourcePill({ source }) {
  return <Pill tone={SOURCE_TONE[source]} dot>{SOURCE_LABEL[source]}</Pill>
}

function StatsCard({ acc, cal, prog, now }) {
  const L = acc.live || {}
  return (
    <Card>
      <CardHeader icon={Zap} title="Live stats & multipliers" />
      <div className="spts-stats">
        {STATS.map(st => {
          const p = statPlan(acc, cal, prog, st, 'death', now)
          const live = p.rate.source === 'live'
          return (
            <div key={st} className={`spts-stat${live ? ' is-live' : ''}`}>
              <div className="spts-stat-name"><b>{st}</b><small>{STAT_NAME[st]}</small></div>
              <div className="spts-stat-val tnum">{L.stats?.[st] != null ? fmtNum(L.stats[st]) : '–'}</div>
              <div className="spts-stat-multi tnum">{L.multipliers?.[st] != null ? `×${fmtNum(L.multipliers[st])}` : ''}</div>
              <div className="spts-stat-gain tnum">
                {p.gainNow > 0 && <span className={live ? 'is-live' : ''}>+{fmtNum(p.gainNow)}/s{live ? ' LIVE' : ''}</span>}
                <SourcePill source={p.rate.source} />
              </div>
            </div>
          )
        })}
      </div>
      <p className="t-meta spts-note">Live = nu gemeten · Gekalibreerd = laatste meting, meegeschaald met je multiplier · Geschat = simpele formule (nog nooit getraind met het script aan).</p>
    </Card>
  )
}

function PassesCard({ passes }) {
  const names = ['VIP', 'x2FS', 'x2BT', 'x2PP', 'x2SkillSpeed', ...Object.keys(passes).filter(k => !['VIP', 'x2FS', 'x2BT', 'x2PP', 'x2SkillSpeed'].includes(k))]
  return (
    <Card>
      <CardHeader icon={Sparkles} title="Gamepasses" />
      <div className="spts-tags">{names.map(n => <Pill key={n} tone={passes[n] ? 'success' : 'neutral'}>{passes[n] ? '✓' : '✕'} {n}</Pill>)}</div>
    </Card>
  )
}

function MainQuestCard({ acc, cal, prog, quest, now }) {
  const q = useMemo(() => (quest ? mainQuestEta(acc, cal, prog, quest, now) : null), [acc, cal, prog, quest, now])
  if (!quest) return <Card><CardHeader icon={Target} title="Main Quest" /><EmptyState compact icon={Target} text="Het script stuurt nog geen detail.mainQuest." /></Card>
  return (
    <Card>
      <CardHeader icon={Target} title={`Main Quest ${quest.number != null ? `#${quest.number}` : ''}${quest.name ? ` · ${quest.name}` : ''}`}
        action={q.hasEta ? <span className="t-meta tnum">klaar over ≈ {fmtDur(q.total)}</span> : null} />
      <div className="spts-goals">
        {q.goals.map((g, i) => (
          <div key={i} className={`spts-goal${g.done ? ' is-done' : ''}`}>
            <div className="spts-goal-top">
              <span>{g.done ? '✓ ' : ''}{g.label || g.name}</span>
              <span className="tnum">{fmtNum(g.current)} / {fmtNum(g.target)}</span>
            </div>
            <ProgressBar value={g.current} max={g.target} tone={g.done ? 'success' : 'accent'} height={5} label={g.label} />
            {g.eta != null && <div className="spts-goal-eta t-meta">ETA {fmtDur(g.eta)} <SourcePill source={g.source} /></div>}
          </div>
        ))}
      </div>
      {q.hasEta && (
        <p className="t-meta spts-note">
          Na elkaar trainen: <b>{fmtDur(q.total)}</b> · tegelijk (langste doel): {fmtDur(q.parallel)}
          {q.otherOpen ? ` · ${q.otherOpen} doel${q.otherOpen > 1 ? 'en' : ''} zonder ETA` : ''}
        </p>
      )}
    </Card>
  )
}

function SideQuests({ quests }) {
  const groups = [['daily', 'Daily'], ['weekly', 'Weekly'], ['grim', 'Grim']].filter(([k]) => Array.isArray(quests?.[k]) && quests[k].length)
  if (!groups.length) return null
  return (
    <Card>
      <CardHeader icon={ListChecks} title="Daily / Weekly / Grim" />
      {groups.map(([k, label]) => {
        const items = quests[k]
        const open = items.filter(x => !x.done).length
        return (
          <div key={k} className="spts-qgroup">
            <h4>{label} <span className="t-meta">{open ? `${open} open` : 'alles klaar'}</span></h4>
            {items.map((x, i) => (
              <div key={i} className={`spts-q${x.done ? ' is-done' : ''}`}>
                <span>{x.done ? '✓' : '○'} {x.name || x.label}</span>
                {x.target != null && <span className="tnum t-meta">{fmtNum(x.current ?? 0)} / {fmtNum(x.target)}</span>}
                {x.claimable && <Pill tone="success">Claim klaar</Pill>}
                {x.reward && <Pill>{x.reward}</Pill>}
              </div>
            ))}
          </div>
        )
      })}
    </Card>
  )
}

/* ───────────── Planner ───────────── */

function AccountChips({ list, acc, onSelect, now }) {
  if (list.length < 2) return null
  return (
    <div className="spts-chips">
      {list.map(a => (
        <button key={a.roblox_user_id} type="button" className={`spts-chip${acc?.roblox_user_id === a.roblox_user_id ? ' is-on' : ''}`} onClick={() => onSelect(String(a.roblox_user_id))}>
          <span className={`spts-dot${isOnline(a, now) ? ' on' : ''}`} aria-hidden="true" />{a.username || a.roblox_user_id}
        </button>
      ))}
    </div>
  )
}

function Planner({ s, list, acc, onSelect }) {
  const id = String(acc.roblox_user_id)
  const detail = s.details[id]?.detail || {}
  const cal = s.calibration[id] || {}
  const prog = useMemo(() => mergeProgression(detail.progression), [detail.progression])
  const rows = [['FS', 'death', 'FS'], ['BT', 'death', 'BT Death'], ['BT', 'safe', 'BT Safe'], ['PP', 'death', 'PP']]
  return (
    <>
      <AccountChips list={list} acc={acc} onSelect={onSelect} now={s.now} />
      <Card>
        <CardHeader icon={MapPin} title={`Volgende trainingsplekken · ${acc.username || id}`} />
        <div className="spts-spots">
          <div className="spts-spot head"><span>Stat</span><span>Nu</span><span>Volgende</span><span>Nog nodig</span><span>Sprong</span><span>ETA</span></div>
          {rows.map(([st, variant, label]) => {
            const p = statPlan(acc, cal, prog, st, variant, s.now)
            const curLabel = p.current?.label
            return (
              <div key={label} className="spts-spot">
                <span><b>{label}</b><small className="tnum">{fmtNum(p.value)}</small></span>
                <span>{curLabel || '–'}<small className="tnum">{p.gainNow > 0 ? `${fmtNum(p.gainNow)}/s` : ''} <SourcePill source={p.rate.source} /></small>
                  {p.upgradeReady && <small className="spts-up">Upgrade klaar: {p.upgradeReady.label}</small>}</span>
                <span>{p.next ? p.next.label : 'Alles vrij'}<small className="tnum">{p.next ? `vanaf ${fmtNum(p.next.req)}${p.next.unknownReq ? ' (eis onbekend)' : ''}` : ''}</small></span>
                <span className="tnum">{p.need != null ? fmtNum(p.need) : '–'}</span>
                <span className="tnum">{p.jump ? `×${fmtNum(p.jump)}` : '–'}</span>
                <span className="tnum"><b>{p.etaNext != null ? fmtDur(p.etaNext) : '–'}</b></span>
              </div>
            )
          })}
        </div>
      </Card>
      <GoalCalculator acc={acc} cal={cal} prog={prog} quest={detail.mainQuest} now={s.now} />
      <MainQuestCard acc={acc} cal={cal} prog={prog} quest={detail.mainQuest} now={s.now} />
      <CalibrationCard cal={cal} acc={acc} now={s.now} onReset={(stat) => s.resetCalibration(acc.roblox_user_id, stat)} />
    </>
  )
}

function GoalCalculator({ acc, cal, prog, quest, now }) {
  const [stat, setStat] = useState('FS')
  const [variant, setVariant] = useState('death')
  const [target, setTarget] = useState('')
  const plan = useMemo(() => goalPlan(acc, cal, prog, stat, target || NaN, variant, now), [acc, cal, prog, stat, target, variant, now])
  const questGoal = (quest?.goals || []).find(g => String(g.stat || g.label || '').toUpperCase().startsWith(stat))
  const presets = [
    plan.next && { label: 'Next Spot', value: fmtNum(plan.next.req, 4) },
    questGoal && { label: 'Main Quest', value: fmtNum(parseNum(questGoal.target), 4) },
    plan.value > 0 && { label: '×10', value: fmtNum(plan.value * 10, 4) },
  ].filter(Boolean)
  const sim = plan.sim
  const bad = target && !Number.isFinite(plan.target)
  return (
    <Card glow="accent" className="spts-clip">
      <CardHeader icon={Calculator} title="Doel-calculator (multi-stage)" />
      <div className="spts-calc">
        <FilterTabs variant="segmented" items={STATS.map(x => ({ value: x, label: x }))} value={stat} onChange={setStat} label="Stat" />
        {stat === 'BT' && <FilterTabs variant="segmented" items={[{ value: 'death', label: 'Death' }, { value: 'safe', label: 'Safe' }]} value={variant} onChange={setVariant} label="BT-plek" />}
        <input className="spts-input" value={target} onChange={e => setTarget(e.target.value)} placeholder="Doel, bv. 5Qa · 10Qi · 500T" aria-label="Doel" aria-invalid={bad || undefined} />
      </div>
      {presets.length > 0 && <div className="spts-tags">{presets.map(p => <button key={p.label} type="button" className="spts-chip" onClick={() => setTarget(p.value)}>{p.label}: {p.value}</button>)}</div>}
      <p className="t-meta spts-note">Nu {fmtNum(plan.value)} {stat} · {fmtNum(plan.gainNow)}/s <SourcePill source={plan.rate.source} /></p>
      {bad && <p className="spts-err">Dat getal snap ik niet. Gebruik bv. 250T, 5Qa, 1.5Qi of 2e18.</p>}
      {sim && Number.isFinite(plan.target) && (
        plan.target <= plan.value ? <p className="spts-now">Al gehaald ✓</p> : (
          <>
            <div className="spts-calc-res">
              <div><small>Met upgrades</small><b className="tnum">{fmtDur(sim.seconds)}</b></div>
              <div><small>Zonder upgrades</small><b className="tnum">{fmtDur(sim.flatSeconds)}</b></div>
              <div><small>Bespaard</small><b className="tnum">{fmtDur(sim.saved)}</b></div>
            </div>
            <ol className="spts-steps">
              {sim.steps.map((st, i) => (
                <li key={i}>
                  <span><b>{st.label}</b><small className="tnum">{fmtNum(st.from)} → {fmtNum(st.to)} · {fmtNum(st.rate)}/s</small></span>
                  <span className="tnum">{fmtDur(st.seconds)}</span>
                </li>
              ))}
            </ol>
          </>
        )
      )}
    </Card>
  )
}

function CalibrationCard({ cal, acc, now, onReset }) {
  const [err, setErr] = useState(null)
  const reset = async (st) => {
    if (!window.confirm(`Kalibratie van ${st} wissen? De volgende echte meting (±45 s trainen) wordt dan opgeslagen.`)) return
    try { setErr(null); await onReset(st) } catch (e) { setErr(`Wissen mislukt: ${e.message}`) }
  }
  return (
    <Card>
      <CardHeader icon={RefreshCw} title="Kalibratie (opgeslagen)" />
      <div className="spts-cal">
        {STATS.map(st => {
          const c = cal[st]
          const multiNow = num(acc.live?.multipliers?.[st], NaN)
          return (
            <div key={st}>
              <b>{st}</b>
              {c ? (
                <span className="t-meta tnum">
                  {fmtNum(c.gain_per_sec)}/s op {c.spot || `Give ${fmtNum(c.spot_give)}`} · base {fmtNum(c.base_rate)}
                  {c.stat_multi ? ` · ×${fmtNum(c.stat_multi)}${Number.isFinite(multiNow) && multiNow !== c.stat_multi ? ` → ×${fmtNum(multiNow)}` : ''}` : ''}
                  {' · '}{ago(c.updated_at, now)} geleden
                </span>
              ) : <span className="t-meta">nog niet gemeten — train deze stat ±45 s met het script aan</span>}
              {c && <button type="button" className="spts-reset" onClick={() => reset(st)} aria-label={`Reset kalibratie ${st}`}>Reset</button>}
            </div>
          )
        })}
      </div>
      {err && <p className="spts-err" role="alert">{err}</p>}
      <p className="t-meta spts-note">Metingen met minder dan 3 ticks, of per multiplier meer dan 50× lager dan de opgeslagen waarde, worden genegeerd. Staat er een foute (te hoge) meting? Reset hem.</p>
    </Card>
  )
}

/* ───────────── Koppeling ───────────── */

function Setup({ s, list }) {
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const copy = async (txt, what) => { try { await navigator.clipboard.writeText(txt); setMsg(`${what} gekopieerd`) } catch { setMsg('Kopiëren lukte niet') } }
  const rotate = async () => {
    if (s.apiKey && !window.confirm('Nieuwe sleutel maken? De oude werkt meteen niet meer in je script.')) return
    setBusy(true)
    try { await s.rotateKey(); setShow(true); setMsg('Nieuwe sleutel gemaakt') } catch (e) { setMsg(`Mislukt: ${e.message}`) }
    setBusy(false)
  }
  return (
    <>
      {s.controlMissing
        ? <Card><EmptyState icon={Bell} title="Bediening en meldingen nog niet klaar" text="Draai supabase/migrations/add_spts_control.sql in Supabase → SQL Editor en herlaad de pagina." /></Card>
        : <AlertsCard s={s} list={list} />}
      <Card>
        <CardHeader icon={KeyRound} title="API-sleutel voor SPTS_Hub.lua" />
        {s.apiKey ? (
          <div className="spts-key">
            <code>{show ? s.apiKey : '•'.repeat(24)}</code>
            <button type="button" className="spts-icon" onClick={() => setShow(v => !v)} aria-label={show ? 'Verberg sleutel' : 'Toon sleutel'}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            <button type="button" className="spts-icon" onClick={() => copy(s.apiKey, 'Sleutel')} aria-label="Kopieer sleutel"><Copy size={15} /></button>
          </div>
        ) : <p className="t-meta">Nog geen sleutel.</p>}
        <div className="spts-row">
          <button type="button" className="btn-primary spts-btn" onClick={rotate} disabled={busy}>{s.apiKey ? 'Nieuwe sleutel' : 'Sleutel maken'}</button>
          <span className="t-meta">{s.keyUsed ? `Laatst gebruikt ${ago(s.keyUsed, s.now)} geleden` : 'Nog niet gebruikt'}</span>
        </div>
        {msg && <p className="t-meta" role="status">{msg}</p>}
        <p className="t-meta spts-note">Deel de sleutel met niemand: wie hem heeft kan accounts naar jouw dashboard sturen (niet lezen).</p>
      </Card>
      <Card>
        <CardHeader icon={Link2} title="Endpoint" />
        <dl className="spts-facts">
          <dt>URL</dt><dd><code>POST {RPC_URL}</code> <button type="button" className="spts-icon" onClick={() => copy(RPC_URL, 'URL')} aria-label="Kopieer URL"><Copy size={13} /></button></dd>
          <dt>Headers</dt><dd><code>Content-Type: application/json</code><br /><code>apikey: &lt;Supabase anon key&gt;</code><br /><code>x-spts-key: &lt;jouw sleutel&gt;</code></dd>
          <dt>Elke</dt><dd>3–5 s per account; <code>detail</code> (quests) alleen elke ~30 s of bij wijziging</dd>
          <dt>Schema</dt><dd><code>docs/spts-telemetry.md</code></dd>
        </dl>
      </Card>
      {list.length > 0 && (
        <Card>
          <CardHeader icon={Users} title="Accounts" count={list.length} />
          {list.map(a => (
            <div key={a.roblox_user_id} className="spts-row spts-acc-row">
              <span className={`spts-dot${isOnline(a, s.now) ? ' on' : ''}`} aria-hidden="true" />
              <span style={{ flex: 1 }}>{a.username || a.roblox_user_id} <span className="t-meta">· eerst gezien {new Date(a.first_seen).toLocaleDateString('nl-NL')}</span></span>
              <button type="button" className="spts-icon" aria-label={`Verwijder ${a.username}`}
                onClick={() => window.confirm(`${a.username || a.roblox_user_id} met kalibratie en quests verwijderen? Komt terug bij de volgende heartbeat.`) && s.removeAccount(a.roblox_user_id)}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </Card>
      )}
    </>
  )
}

/* ───────────── Bediening ───────────── */

const FLAG_GROUPS = [
  { title: 'Training', keys: [['FS', 'FS'], ['BT', 'BT Safe'], ['BTDeath', 'BT Death'], ['BTHealSwap', 'Heal-swap'], ['PP', 'PP'], ['MS', 'MS'], ['JF', 'JF']] },
  { title: 'Quests & mobs', keys: [['AutoMainQuest', 'Auto Main Quest'], ['MainQuestBTDeath', 'MQ via BT Death'], ['AutoClaim', 'Auto-claim'], ['MobFarm', 'Mob farm']] },
  { title: 'Gear & veiligheid', keys: [['AutoTP', 'Auto-TP'], ['AutoWeight', 'Beste weight'], ['AutoDumbbell', 'Beste dumbbell'], ['AutoChain', 'Beste chain'], ['SafeHP', 'Low-HP safety'], ['AntiAFK', 'Anti-AFK'], ['AutoRejoin', 'Auto-rejoin'], ['AutoLowServer', 'Rustige server']] },
]
const FLAG_LABEL = Object.fromEntries(FLAG_GROUPS.flatMap(g => g.keys))
const CMD_LABEL = { claim_quests: 'Quests claimen', hop: 'Server hop', rejoin: 'Rejoin', stop_all: 'Alles stoppen', ping: 'Test-melding' }
const CMD_STATUS = { pending: ['Wacht', 'neutral'], sent: ['Verstuurd', 'info'], done: ['Klaar', 'success'], failed: ['Mislukt', 'danger'], expired: ['Verlopen', 'warning'] }
const cmdLabel = (c) => c.cmd === 'toggle' ? `${FLAG_LABEL[c.args?.key] || c.args?.key} ${c.args?.value ? 'aan' : 'uit'}` : CMD_LABEL[c.cmd] || c.cmd

function ControlCard({ s, acc }) {
  const rid = acc.roblox_user_id
  const on = isOnline(acc, s.now)
  const flags = acc.live?.flags
  const [err, setErr] = useState(null)
  const mine = s.commands.filter(c => String(c.roblox_user_id) === String(rid))
  const open = mine.filter(c => c.status === 'pending' || c.status === 'sent')
  const send = async (cmd, args, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return
    try { setErr(null); await s.sendCommand(rid, cmd, args) } catch (e) { setErr(`Versturen mislukt: ${e.message}`) }
  }
  const mute = async () => { try { await s.setMuted(rid, !acc.alerts_muted) } catch (e) { setErr(e.message) } }
  return (
    <Card>
      <CardHeader icon={SlidersHorizontal} title="Bediening" action={
        <button type="button" className="spts-icon" onClick={mute} aria-pressed={!!acc.alerts_muted}
          aria-label={acc.alerts_muted ? 'Meldingen voor dit account aanzetten' : 'Meldingen voor dit account dempen'}
          title={acc.alerts_muted ? 'Meldingen staan uit voor dit account' : 'Meldingen staan aan voor dit account'}>
          {acc.alerts_muted ? <BellOff size={15} /> : <Bell size={15} />}
        </button>
      } />
      {!on && <p className="t-meta spts-ctl-note">Offline: opdrachten gaan mee zodra het account weer een heartbeat stuurt (na 5 min vervallen ze).</p>}
      {flags ? FLAG_GROUPS.map(g => (
        <div key={g.title} className="spts-ctl-group">
          <small>{g.title}</small>
          <div className="spts-chips">
            {g.keys.map(([key, label]) => {
              const pend = open.find(c => c.cmd === 'toggle' && c.args?.key === key)
              const val = pend ? !!pend.args.value : !!flags[key]
              if (flags[key] === undefined && !pend) return null
              return (
                <button key={key} type="button" className={`spts-chip spts-flag${val ? ' is-on' : ''}${pend ? ' is-pending' : ''}`}
                  aria-pressed={val} disabled={!!pend} onClick={() => send('toggle', { key, value: !val })}>
                  <span className="spts-flag-dot" aria-hidden="true" />{label}
                </button>
              )
            })}
          </div>
        </div>
      )) : <p className="t-meta">Herstart SPTS_Hub.lua: de nieuwe versie stuurt de stand van de toggles mee.</p>}
      <div className="spts-row">
        <button type="button" className="spts-chip" onClick={() => send('claim_quests')}>Quests claimen</button>
        <button type="button" className="spts-chip" onClick={() => send('hop', {}, `${acc.username} naar een rustigere server laten hoppen?`)}>Server hop</button>
        <button type="button" className="spts-chip" onClick={() => send('rejoin', {}, `${acc.username} dezelfde server opnieuw laten joinen?`)}>Rejoin</button>
        <button type="button" className="spts-chip" onClick={() => send('ping', { text: 'Test vanuit Dash' })}>Test-melding</button>
        <button type="button" className="spts-chip spts-chip-danger" onClick={() => send('stop_all', {}, `Alle training op ${acc.username} stoppen?`)}>Alles stoppen</button>
      </div>
      {err && <p className="spts-err" role="alert">{err}</p>}
      {mine.length > 0 && (
        <ul className="spts-cmds">
          {mine.slice(0, 5).map(c => {
            const [txt, tone] = CMD_STATUS[c.status] || [c.status, 'neutral']
            return (
              <li key={c.id}>
                <span>{cmdLabel(c)}</span>
                {c.result && <span className="t-meta">{c.result}</span>}
                <span className="t-meta tnum">{ago(c.created_at, s.now)}</span>
                <Pill tone={tone}>{txt}</Pill>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/* ───────────── Meldingen ───────────── */

const ALERT_KINDS = [
  ['quest', 'Main quest klaar', 'Alle doelen van de main quest gehaald'],
  ['idle', 'Groeit niet', 'Training staat aan maar de stats stijgen niet', 'idle_min'],
  ['offline', 'Offline', 'Een account dat online was stuurt geen heartbeat meer', 'offline_min'],
]
const ALERT_TONE = { quest: 'success', idle: 'warning', offline: 'danger' }

function AlertsCard({ s, list }) {
  const cfg = { quest: true, idle: true, offline: true, idle_min: 5, offline_min: 10, ...(s.alertCfg || {}) }
  const [perm, setPerm] = useState(() => (pushSupported() ? Notification.permission : 'unsupported'))
  const [err, setErr] = useState(null)
  const save = async (patch) => { try { setErr(null); await s.setAlertCfg({ ...cfg, ...patch }) } catch (e) { setErr(`Opslaan mislukt: ${e.message}`) } }
  const enablePush = async () => { const r = await requestAndSubscribe(s.userId); setPerm(r === 'granted' ? 'granted' : r === 'denied' ? 'denied' : perm); if (r === 'error') setErr('Aanmelden voor meldingen mislukt') }
  const muted = list.filter(a => a.alerts_muted)
  return (
    <Card>
      <CardHeader icon={Bell} title="Meldingen op je telefoon" />
      <div className="spts-alert-cfg">
        {ALERT_KINDS.map(([key, title, text, minKey]) => (
          <div key={key} className="spts-alert-row">
            <label className="spts-switch">
              <input type="checkbox" checked={!!cfg[key]} onChange={e => save({ [key]: e.target.checked })} />
              <span><b>{title}</b><small>{text}</small></span>
            </label>
            {minKey && (
              <label className="spts-min">
                na <input type="number" min={1} max={120} value={cfg[minKey]} disabled={!cfg[key]}
                  onChange={e => { const v = Math.max(1, Math.min(120, parseInt(e.target.value, 10) || 1)); save({ [minKey]: v }) }} /> min
              </label>
            )}
          </div>
        ))}
      </div>
      <div className="spts-row">
        {perm === 'granted' ? <Pill tone="success" dot>Meldingen staan aan op dit apparaat</Pill>
          : perm === 'unsupported' ? <span className="t-meta">Dit apparaat ondersteunt geen pushmeldingen (op iPhone: zet Dash op je beginscherm).</span>
          : perm === 'denied' ? <span className="t-meta">Meldingen zijn geblokkeerd in je browser-instellingen.</span>
          : <button type="button" className="btn-primary spts-btn" onClick={enablePush}>Meldingen aanzetten op dit apparaat</button>}
        {muted.length > 0 && <span className="t-meta">Gedempt: {muted.map(a => a.username).join(', ')}</span>}
      </div>
      {err && <p className="spts-err" role="alert">{err}</p>}
      {s.alerts.length > 0 && (
        <ul className="spts-cmds spts-alerts">
          {s.alerts.slice(0, 8).map(a => (
            <li key={a.id}>
              <Pill tone={ALERT_TONE[a.kind] || 'neutral'}>{a.kind === 'quest' ? 'Quest' : a.kind === 'idle' ? 'Groeit niet' : a.kind === 'offline' ? 'Offline' : a.kind}</Pill>
              <span>{a.title}<small className="t-meta"> · {a.body}</small></span>
              <span className="t-meta tnum">{ago(a.created_at, s.now)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="t-meta spts-note">Per account dempen kan met de bel bij Accounts → Bediening.</p>
    </Card>
  )
}
