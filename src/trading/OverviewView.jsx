import React, { useMemo, useState } from 'react'
import { AlertTriangle, BarChart3, CalendarDays, CalendarClock, ChevronLeft, ChevronRight, Hourglass, Newspaper, Percent, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { toISO } from '../utils/recurrence'
import { groupNews, mondayOf, addDays, net, r2 } from './useTrading'

// Trading → Overzicht in de rustige stijl van een prop-firm-dashboard: kaarten met klein label + groot getal,
// balanscurve, doelen met dunne balken en een dagkalender met weekoverzicht. Alles uit de journal + het account.

const usd = (n, sign = false) => `${n < 0 ? '−' : sign && n > 0 ? '+' : ''}$${Math.abs(n).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const usd0 = (n) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('nl-NL')}`
const longDate = (ds) => (ds ? new Date(ds + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '') : '—')
const shortDate = (ds) => new Date(ds + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }).replace('.', '')
const DAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za']
const dayLabel = (ds, today) => ds === today ? 'Vandaag' : ds === addDays(today, 1) ? 'Morgen' : `${DAY[new Date(ds + 'T12:00').getDay()]} ${new Date(ds + 'T12:00').getDate()}/${new Date(ds + 'T12:00').getMonth() + 1}`
const closeDay = (t) => t.close_date || t.date
const pctNl = (n, d = 1) => `${String(Math.max(0, Math.round(n * 10 ** d) / 10 ** d)).replace('.', ',')}%`
const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '')

export default function OverviewView({ account, st, trades, news, outlooks, today }) {
  const closed = useMemo(() => st.phaseTrades.filter(t => t.status === 'closed'), [st.phaseTrades])
  const stats = useMemo(() => {
    const wins = closed.map(net).filter(n => n > 0), losses = closed.map(net).filter(n => n < 0)
    const sw = wins.reduce((a, b) => a + b, 0), sl = losses.reduce((a, b) => a + b, 0)
    return {
      avgWin: wins.length ? r2(sw / wins.length) : null, avgLoss: losses.length ? r2(sl / losses.length) : null,
      winRate: wins.length + losses.length ? Math.round(wins.length / (wins.length + losses.length) * 1000) / 10 : null,
      pf: losses.length ? r2(sw / Math.abs(sl)) : wins.length ? '∞' : null,
    }
  }, [closed])

  const open = trades.filter(x => x.status === 'open')
  const warnings = []
  if (open.some(x => /EURUSD/.test(x.instrument)) && open.some(x => /GBPUSD/.test(x.instrument))) warnings.push('EURUSD en GBPUSD tegelijk open = 2% op één idee')
  if (trades.filter(x => x.date === today && x.status !== 'skipped').length > st.rules.max_trades_day) warnings.push('Meer dan 1 trade vandaag — overtraden?')
  const inact = st.daysLeft == null ? null : st.daysLeft < 5 ? 'danger' : st.daysLeft < 10 ? 'warning' : null
  const nextRed = groupNews(news).find(n => n.red && n.at > Date.now())
  const week = mondayOf(today)
  const outlook = outlooks.find(o => o.week === week)
  const isChallenge = account.kind === 'challenge'

  return (
    <div className="ov">
      {warnings.map(a => <div key={a} className="tr-alert"><AlertTriangle size={14} aria-hidden="true" />{a}</div>)}
      {inact && (
        <div className={`tr-inact is-${inact}`} role="alert">
          <b>Inactiviteit: {st.daysLeft > 0 ? `nog ${st.daysLeft} ${st.daysLeft === 1 ? 'dag' : 'dagen'}` : st.daysLeft === 0 ? 'vandaag de laatste dag' : `${-st.daysLeft} dagen over de grens`} (vóór {shortDate(st.deadline)})</b>
          <span>Sluit vóór {shortDate(st.deadline)} een trade volgens je plan; forceer geen slechte setup.</span>
        </div>
      )}

      <header className="ov-head">
        <h2>{account.label}</h2>
        <div className="ov-tags">
          <span className="ov-tag is-on">{isChallenge ? 'Lopend' : 'Actief'}</span>
          {isChallenge && <span className="ov-tag">2-Step</span>}
          <span className="ov-tag">{isChallenge ? `Fase ${account.phase}` : account.kind === 'funded' ? 'Funded' : 'Eigen'}</span>
          <span className="ov-tag">MT5</span>
          <span className="ov-tag">Swing</span>
        </div>
      </header>

      <div className="ov-grid4">
        <Stat icon={Wallet} label="Accountgrootte" value={usd(st.start)} />
        <Stat icon={TrendingUp} label="Vandaag" value={usd(st.todayNet, true)} tone={tone(st.todayNet)} />
        <Stat icon={CalendarDays} label="Startdatum" value={longDate(account.phase_started || account.created_at?.slice(0, 10))} />
        <Stat icon={Hourglass} label="Inactiviteit" value={st.deadline ? `nog ${st.daysLeft} d` : '—'} sub={st.deadline ? `vóór ${longDate(st.deadline)}` : 'nog geen gesloten trade'} tone={inact === 'danger' ? 'down' : inact === 'warning' ? 'warn' : ''} />
      </div>

      <div className="ov-split">
        <section className="ov-card ov-curve">
          <div className="ov-card-head"><span>Balans</span><b className="tnum">{usd(st.balance)}</b></div>
          <BalanceCurve closed={closed} balance={st.balance} start={st.start} target={st.target} floor={st.floor} />
        </section>
        <section className="ov-card ov-bars">
          <Meter label="Balans" value={st.balance} min={st.floor} max={st.target != null ? st.start + st.target : st.balance} note={st.target != null ? `doel ${usd(st.start + st.target)}` : null} />
          <Meter label="Winst" value={st.profit} min={0} max={st.target ?? Math.max(st.profit, 1)} display={usd(st.profit, true)} tone={tone(st.profit)} note={st.target != null ? `${pctNl(st.profit / st.target * 100)} van ${usd0(st.target)}` : null} />
          <div className="ov-mini">
            <div><span>Laatste trade</span><b>{st.sinceLast == null ? '—' : st.sinceLast === 0 ? 'vandaag' : `${st.sinceLast} d geleden`}</b></div>
            <div><span>Outlook week</span><b className={outlook ? '' : 'warn'}>{outlook ? (outlook.pair || '✓') : 'nog maken'}</b></div>
          </div>
        </section>
      </div>

      <div className="ov-grid4">
        <Stat icon={TrendingUp} label="Gem. winst" value={stats.avgWin != null ? usd(stats.avgWin) : '—'} tone="up" />
        <Stat icon={Percent} label="Winratio" value={stats.winRate != null ? `${String(stats.winRate).replace('.', ',')}%` : '—'} />
        <Stat icon={TrendingDown} label="Gem. verlies" value={stats.avgLoss != null ? usd(stats.avgLoss) : '—'} tone="down" />
        <Stat icon={BarChart3} label="Profit factor" value={stats.pf != null ? String(stats.pf).replace('.', ',') : '—'} />
      </div>

      <h3 className="ov-h">Doelen</h3>
      <div className="ov-objectives">
        <Objective title="Max. dagverlies" right={`Ruimte: ${usd(st.dailyRoom)}`} used={Math.max(0, -st.todayNet)} max={st.dailyLimit}
          facts={[['Verlies vandaag', usd(Math.min(0, st.todayNet))], ['Max. toegestaan', usd(st.dailyLimit)], ['Start vandaag', usd(st.dayStart)], ['Grens', usd(st.dayStart - st.dailyLimit)]]} danger />
        <Objective title="Max. verlies" right={`Ruimte: ${usd(st.maxRoom)}`} used={Math.max(0, st.start - st.balance)} max={st.start - st.floor}
          facts={[['Max. toegestaan', usd(st.start - st.floor)], ['Grens', usd(st.floor)]]} danger />
        {st.target != null && (
          <Objective title="Winstdoel" right={`Voortgang: ${pctNl(st.profit / st.target * 100, 2)}`} used={Math.max(0, st.profit)} max={st.target}
            facts={[[`${usd(Math.max(0, st.profit))} van ${usd(st.target)}`, null]]} />
        )}
        <Objective title="Min. handelsdagen" right={st.days >= st.rules.min_days ? 'Gehaald' : `${st.days} van ${st.rules.min_days}`} used={Math.min(st.days, st.rules.min_days)} max={st.rules.min_days}
          facts={[[st.days >= st.rules.min_days ? 'Voldaan' : `Nog ${st.rules.min_days - st.days} ${st.rules.min_days - st.days === 1 ? 'dag' : 'dagen'} met een gesloten trade`, null]]} done={st.days >= st.rules.min_days} />
      </div>

      <h3 className="ov-h">Dagoverzicht</h3>
      <DayCalendar trades={trades} today={today} />

      <section className="ov-card ov-news">
        <Newspaper size={15} aria-hidden="true" />
        {nextRed ? (
          <p><b>{dayLabel(nextRed.day, today)} {nextRed.time}</b> · {nextRed.cur} {nextRed.label}{nextRed.inWin && <span className="ov-tag is-warn">in venster</span>}
            <small>Geen instap ervoor; erna pas na een M15-close.</small></p>
        ) : <p className="t-meta">Geen rood nieuws meer deze week.</p>}
      </section>
      {account.balance_date && <p className="t-meta" style={{ margin: 0 }}>Balans bijgewerkt op {longDate(account.balance_date)}. Klopt hij niet met MT5, geef Atlas je balans door.</p>}
    </div>
  )
}

function Stat({ icon: Icon, label, value, sub, tone: t = '' }) {
  return (
    <div className="ov-card ov-stat">
      <span className="ov-label"><Icon size={14} aria-hidden="true" />{label}</span>
      <b className={`tnum ${t}`}>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  )
}

function Meter({ label, value, min, max, display, note, tone: t = '' }) {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0
  return (
    <div className="ov-meter">
      <div className="ov-meter-top"><span>{label}</span><b className={`tnum ${t}`}>{display ?? usd(value)}</b></div>
      <div className="ov-track"><i style={{ width: `${pct}%` }} /><em style={{ left: `${pct}%` }} /></div>
      {note && <small className="tnum">{note}</small>}
    </div>
  )
}

function Objective({ title, right, used, max, facts, danger, done }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (used / max) * 100)) : 0
  const cls = done ? 'is-done' : danger ? (pct >= 80 ? 'is-bad' : pct >= 50 ? 'is-warn' : 'is-safe') : ''
  return (
    <div className={`ov-card ov-obj ${cls}`}>
      <div className="ov-obj-top"><b>{title}</b><span className="tnum">{right}</span></div>
      <div className="ov-obj-facts">{facts.map(([k, v]) => <span key={k}>{k}{v != null && <>: <b className="tnum">{v}</b></>}</span>)}</div>
      <div className="ov-track thin"><i style={{ width: `${danger ? pct : pct}%` }} /></div>
    </div>
  )
}

// Balans per dag, terug gerekend vanaf de huidige balans (zo klopt het eindpunt altijd met het account)
function BalanceCurve({ closed, balance, start, target, floor }) {
  const W = 640, Hh = 190, P = { l: 52, r: 10, t: 10, b: 22 }
  const pts = useMemo(() => {
    const byDay = new Map()
    for (const t of closed) byDay.set(closeDay(t), (byDay.get(closeDay(t)) || 0) + net(t))
    const days = [...byDay.keys()].sort()
    let v = balance - [...byDay.values()].reduce((a, b) => a + b, 0)
    const out = [{ day: days.length ? addDays(days[0], -1) : null, v: r2(v) }]
    for (const d of days) { v += byDay.get(d); out.push({ day: d, v: r2(v) }) }
    return out
  }, [closed, balance])
  if (pts.length < 2) return <p className="t-meta ov-empty">De curve verschijnt na je eerste gesloten trade in deze fase.</p>
  const vals = pts.map(p => p.v).concat(start)
  const lo = Math.min(...vals), hi = Math.max(...vals)
  const pad = Math.max((hi - lo) * 0.15, start * 0.002)
  const y0 = lo - pad, y1 = hi + pad
  const x = (i) => P.l + (i / (pts.length - 1)) * (W - P.l - P.r)
  const y = (v) => P.t + (1 - (v - y0) / (y1 - y0)) * (Hh - P.t - P.b)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const area = `${line}L${x(pts.length - 1)},${Hh - P.b}L${x(0)},${Hh - P.b}Z`
  const ticks = [y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1]
  const refs = [[start, 'start'], target != null && start + target <= y1 ? [start + target, 'doel'] : null, floor >= y0 ? [floor, 'grens'] : null].filter(Boolean)
  const labelIdx = [0, Math.floor((pts.length - 1) / 2), pts.length - 1].filter((v, i, a) => a.indexOf(v) === i)
  return (
    <svg className="ov-svg" viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label={`Balanscurve, nu ${usd(balance)}`}>
      <defs><linearGradient id="ovg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".28" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
      {ticks.map(v => <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="ov-grid" /><text x={P.l - 6} y={y(v) + 3} textAnchor="end" className="ov-axis">{usd0(v)}</text></g>)}
      {refs.map(([v, l]) => <g key={l}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className={`ov-ref ${l}`} /><text x={W - P.r - 2} y={y(v) - 4} textAnchor="end" className="ov-axis">{l}</text></g>)}
      <path d={area} fill="url(#ovg)" />
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
      {pts.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.v)} r={i === pts.length - 1 ? 3.5 : 2} fill="var(--accent)"><title>{p.day ? `${shortDate(p.day)}: ${usd(p.v)}` : usd(p.v)}</title></circle>)}
      {labelIdx.map(i => pts[i].day && <text key={i} x={x(i)} y={Hh - 6} textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'} className="ov-axis">{shortDate(pts[i].day)}</text>)}
    </svg>
  )
}

// Maandkalender (ma–zo) met per dag het aantal gesloten posities en het netto resultaat, rechts per week
function DayCalendar({ trades, today }) {
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const byDay = useMemo(() => {
    const m = new Map()
    for (const t of trades) {
      if (t.status !== 'closed') continue
      const d = closeDay(t), cur = m.get(d) || { n: 0, pnl: 0 }
      cur.n += t.positions || 1; cur.pnl = r2(cur.pnl + net(t)); m.set(d, cur)
    }
    return m
  }, [trades])
  const first = `${month}-01`
  const gridStart = mondayOf(first)
  const nextMonth = toISO(new Date(new Date(first + 'T12:00').getFullYear(), new Date(first + 'T12:00').getMonth() + 1, 1, 12))
  const weeks = []
  for (let w = gridStart; w < nextMonth; w = addDays(w, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)))
  const shift = (n) => { const d = new Date(first + 'T12:00'); d.setMonth(d.getMonth() + n); setMonth(toISO(d).slice(0, 7)) }
  const monthDays = [...byDay.entries()].filter(([d]) => d.startsWith(month))
  const mPnl = r2(monthDays.reduce((s, [, v]) => s + v.pnl, 0))
  const title = new Date(first + 'T12:00').toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
  return (
    <section className="ov-card ov-cal">
      <div className="ov-cal-bar">
        <button type="button" className="ov-iconbtn" onClick={() => shift(-1)} aria-label="Vorige maand"><ChevronLeft size={16} /></button>
        <b className="ov-cal-title">{title}</b>
        <button type="button" className="ov-iconbtn" onClick={() => shift(1)} aria-label="Volgende maand"><ChevronRight size={16} /></button>
        {month !== today.slice(0, 7) && <button type="button" className="ov-pillbtn" onClick={() => setMonth(today.slice(0, 7))}><CalendarClock size={13} /> Vandaag</button>}
        <span className="ov-cal-sum tnum">Resultaat: <b className={tone(mPnl)}>{usd(mPnl, true)}</b><i />Dagen: <b>{monthDays.length}</b></span>
      </div>
      <div className="ov-cal-body">
        <div className="ov-cal-grid">
          {['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map(d => <span key={d} className="ov-cal-dow">{d}</span>)}
          {weeks.flat().map(d => {
            const v = byDay.get(d), inMonth = d.startsWith(month)
            return (
              <div key={d} className={`ov-day${inMonth ? '' : ' is-out'}${d === today ? ' is-today' : ''}${v ? ` has ${tone(v.pnl)}` : ''}`}>
                <span className="ov-day-n">{Number(d.slice(8))}</span>
                {v && <span className="ov-day-v tnum"><small>{v.n} {v.n === 1 ? 'positie' : 'posities'}</small>{usd(v.pnl, true)}</span>}
              </div>
            )
          })}
        </div>
        <div className="ov-weeks">
          <span className="ov-cal-dow">Per week</span>
          {weeks.map((w, i) => {
            const days = w.map(d => byDay.get(d)).filter(Boolean)
            const pnl = r2(days.reduce((s, v) => s + v.pnl, 0))
            return (
              <div key={w[0]} className="ov-week">
                <div><b>Week {i + 1}</b><small>{shortDate(w[0])} – {shortDate(w[6])}</small></div>
                {days.length ? <div><span>Resultaat: <b className={`tnum ${tone(pnl)}`}>{usd(pnl, true)}</b></span><small>Dagen: {days.length}</small></div> : <span className="t-meta">Geen trades</span>}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
