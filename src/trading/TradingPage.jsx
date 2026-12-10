import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CalendarClock, Check, Database, LineChart, Newspaper, Target, TrendingUp, X } from 'lucide-react'
import { Card, CardHeader, EmptyState, FilterTabs, KpiTile, Pill, ProgressBar } from '../components/ui'
import { todayISO } from '../utils/recurrence'
import { useTrading, accountStatus, filterNews, groupNews, mondayOf, addDays, net, r2 } from './useTrading'
import { useTradingLive } from './useTradingLive'
import AlertsView from './AlertsView'
import ChartTab from './ChartTab'
import './trading.css'

// Hypex Trading (alleen admin): challenge-voortgang, journal, weekly outlook en nieuws.
// Trades komen vooral via Atlas (connector log_trade); hier terugkijken en kleine dingen bijwerken.

const TABS = [
  { value: 'overview', label: 'Overzicht' },
  { value: 'chart', label: 'Grafiek' },
  { value: 'alerts', label: 'Alerts' },
  { value: 'journal', label: 'Journal' },
  { value: 'outlook', label: 'Outlook' },
  { value: 'news', label: 'Nieuws' },
]
const TAB_KEY = 'trading_tab'
const WINDOW_LABEL = { us: 'US-venster', london: 'London', ander: 'Buiten venster' }
const DAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za']
const usd = (n) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const shortDate = (ds) => new Date(ds + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }).replace('.', '')
const signR = (R) => `${R > 0 ? '+' : ''}${String(R).replace('.', ',')}R`
const rTone = (n) => (n > 0 ? 'success' : n < 0 ? 'danger' : 'neutral')
const dayLabel = (ds, today) => ds === today ? 'Vandaag' : ds === addDays(today, 1) ? 'Morgen' : `${DAY[new Date(ds + 'T12:00').getDay()]} ${new Date(ds + 'T12:00').getDate()}/${new Date(ds + 'T12:00').getMonth() + 1}`

export default function TradingPage({ userId }) {
  const t = useTrading(userId)
  const [tab, setTabState] = useState(() => { try { return localStorage.getItem(TAB_KEY) || 'overview' } catch { return 'overview' } })
  const setTab = (v) => { setTabState(v); try { localStorage.setItem(TAB_KEY, v) } catch { /* */ } }
  const live = useTradingLive(userId)
  // Pushmelding (?page=trading&tab=alerts) → App zet de tab
  useEffect(() => {
    const on = (e) => { if (TABS.some(x => x.value === e.detail)) setTabState(e.detail) }
    window.addEventListener('trading-tab', on)
    return () => window.removeEventListener('trading-tab', on)
  }, [])
  const today = todayISO()
  const st = useMemo(() => accountStatus(t.account, t.trades, today), [t.account, t.trades, today])
  const news = useMemo(() => filterNews(t.news, st?.rules.window), [t.news, st])

  return (
    <div className="tr-page">
      <div className={`tr-wrap${tab === 'chart' ? ' is-wide' : ''}`}>
        <div className="tr-head">
          <h1 className="t-page hide-mobile">Trading</h1>
          <FilterTabs items={TABS} value={tab} onChange={setTab} label="Trading-weergave" />
        </div>
        {!t.loaded ? <p className="t-meta">Laden…</p>
          : t.missing ? <Card><EmptyState icon={Database} title="Database nog niet klaar" text="Draai supabase/migrations/add_trading.sql in Supabase → SQL Editor en herlaad de pagina." /></Card>
          : !t.account ? <Card><EmptyState icon={LineChart} title="Nog geen account" text="Vraag Atlas om je challenge-account aan te maken (balans en startbalans)." /></Card>
          : tab === 'alerts' ? (live.missing ? <Card><EmptyState icon={Database} title="Alerts nog niet klaar" text="Draai supabase/migrations/add_trading_live.sql in Supabase → SQL Editor en herlaad de pagina." /></Card> : live.loaded ? <AlertsView live={live} /> : <p className="t-meta">Laden…</p>)
          : tab === 'chart' ? <ChartTab live={live} riskBase={t.account.kind === 'challenge' ? Number(t.account.start_balance) : Number(t.account.balance)} riskPct={st?.rules.risk_pct ?? 1} window={String(st?.rules.window || '14:30-17:30').split('-')} news={news} />
          : tab === 'journal' ? <Journal trades={t.trades} today={today} onSave={t.updateTrade} />
          : tab === 'outlook' ? <Outlooks outlooks={t.outlooks} today={today} onSave={t.updateOutlook} />
          : tab === 'news' ? <News news={news} today={today} />
          : <Overview account={t.account} st={st} trades={t.trades} news={news} outlooks={t.outlooks} today={today} />}
      </div>
    </div>
  )
}

function Overview({ account, st, trades, news, outlooks, today }) {
  const week = mondayOf(today)
  const wk = trades.filter(x => x.date >= week)
  const closed = wk.filter(x => x.status === 'closed')
  const R = r2(closed.reduce((s, x) => s + Number(x.result_r || 0), 0))
  const withRule = closed.filter(x => x.rules_followed != null)
  const nextRed = groupNews(news).find(n => n.red && n.at > Date.now())
  const outlook = outlooks.find(o => o.week === week)
  const open = trades.filter(x => x.status === 'open')
  const alerts = []
  if (open.some(x => /EURUSD/.test(x.instrument)) && open.some(x => /GBPUSD/.test(x.instrument))) alerts.push('EURUSD en GBPUSD tegelijk open = 2% op één idee')
  if (trades.filter(x => x.date === today && x.status !== 'skipped').length > st.rules.max_trades_day) alerts.push('Meer dan 1 trade vandaag — overtraden?')
  // Inactiviteit (Funding Pips): elke 30 dagen een trade volledig sluiten; amber < 10 dagen, rood < 5
  const inact = st.daysLeft == null ? null : st.daysLeft < 5 ? 'danger' : st.daysLeft < 10 ? 'warning' : 'neutral'
  return (
    <>
      {alerts.map(a => <div key={a} className="tr-alert"><AlertTriangle size={14} aria-hidden="true" />{a}</div>)}
      {inact && (
        <div className={`tr-inact is-${inact}`} role={inact === 'neutral' ? undefined : 'alert'}>
          <b>Inactiviteit: {st.daysLeft > 0 ? `nog ${st.daysLeft} ${st.daysLeft === 1 ? 'dag' : 'dagen'}` : st.daysLeft === 0 ? 'vandaag de laatste dag' : `${-st.daysLeft} dagen over de grens`} (vóór {shortDate(st.deadline)})</b>
          {inact !== 'neutral' && <span>Sluit vóór {shortDate(st.deadline)} een trade volgens je plan; forceer geen slechte setup — een kleine trade met een echte setup is genoeg.</span>}
        </div>
      )}
      <Card glow="accent">
        <CardHeader icon={Target} title={`${account.label} · fase ${account.phase}`} action={<span className="t-meta tnum">balans {usd(st.balance)}</span>} />
        {st.target != null && (
          <>
            <div className="tr-progress-top">
              <span className="t-kpi tnum">{st.profit >= 0 ? '+' : ''}{usd(st.profit)}</span>
              <span className="t-meta">van {usd(st.target)} ({st.targetPct}%) · nog {usd(Math.max(0, st.target - st.profit))}</span>
            </div>
            <ProgressBar value={Math.max(0, st.profit)} max={st.target} glow label="Voortgang fase-doel" />
          </>
        )}
        <div className="tr-stats">
          <div><span>Dagverlies-ruimte</span><b className="tnum">{usd(st.dailyRoom)}</b></div>
          <div><span>Tot maxverlies</span><b className="tnum">{usd(st.maxRoom)}</b><small>bodem {usd(st.floor)}</small></div>
          <div><span>Handelsdagen</span><b className="tnum">{st.days}/{st.rules.min_days}{st.days >= st.rules.min_days && <Check size={13} className="tr-ok" aria-label="minimum gehaald" />}</b>{st.days >= st.rules.min_days && <small>minimum gehaald</small>}</div>
          <div><span>Laatste trade</span><b className="tnum">{st.sinceLast == null ? '—' : st.sinceLast === 0 ? 'vandaag' : `${st.sinceLast} d geleden`}</b></div>
        </div>
        {account.balance_date && <p className="t-meta" style={{ margin: '10px 0 0' }}>Balans bijgewerkt op {account.balance_date}. Geef Atlas je MT5-balans door als die afwijkt.</p>}
      </Card>
      <div className="tr-tiles">
        <KpiTile icon={LineChart} value={closed.length} label="Trades deze week" sub="richtlijn 0–3" />
        <KpiTile icon={TrendingUp} value={signR(R)} label="Resultaat week" tone={rTone(R)} dimWhenZero={false} />
        <KpiTile icon={Check} value={withRule.length ? `${Math.round(withRule.filter(x => x.rules_followed).length / withRule.length * 100)}%` : '—'} label="Regels gevolgd" dimWhenZero={false} />
        <KpiTile icon={CalendarClock} value={outlook ? (outlook.pair || '✓') : '—'} label={outlook ? 'Outlook deze week' : 'Outlook maken'} tone={outlook ? 'accent' : 'warning'} dimWhenZero={false} />
      </div>
      <Card>
        <CardHeader icon={Newspaper} title="Eerstvolgende rode nieuws" />
        {nextRed ? (
          <p style={{ margin: 0, fontSize: 14 }}><b>{dayLabel(nextRed.day, today)} {nextRed.time}</b> · {nextRed.cur} {nextRed.label}{nextRed.inWin && <> · <Pill tone="warning">in venster</Pill></>}
            <span className="t-meta" style={{ display: 'block', marginTop: 4 }}>Geen instap ervoor; erna pas na een M15-close.</span></p>
        ) : <p className="t-meta" style={{ margin: 0 }}>Geen rood nieuws meer deze week.</p>}
      </Card>
    </>
  )
}

function Journal({ trades, today, onSave }) {
  const [open, setOpen] = useState(null)
  const byWeek = useMemo(() => {
    const g = new Map()
    for (const x of [...trades].reverse()) { const w = mondayOf(x.date); if (!g.has(w)) g.set(w, []); g.get(w).push(x) }
    return [...g.entries()]
  }, [trades])
  if (!trades.length) return <Card><EmptyState icon={LineChart} title="Nog geen trades" text="Vertel Atlas je trade (of een overgeslagen setup); hij zet hem hier in de journal." /></Card>
  return byWeek.map(([w, list]) => {
    const closed = list.filter(x => x.status === 'closed')
    const R = r2(closed.reduce((s, x) => s + Number(x.result_r || 0), 0))
    const usdSum = r2(closed.reduce((s, x) => s + net(x), 0))
    const plannedN = closed.filter(x => x.planned !== false).reduce((s, x) => s + (x.positions || 1), 0)
    const unplannedN = closed.filter(x => x.planned === false).reduce((s, x) => s + (x.positions || 1), 0)
    const counts = [plannedN && `${plannedN} ${plannedN === 1 ? 'geplande positie' : 'geplande posities'}`, unplannedN && `${unplannedN} ongepland`].filter(Boolean).join(' · ')
    return (
      <Card key={w}>
        <CardHeader title={`Week van ${dayLabel(w, today)}`} action={closed.length ? <span className="t-meta tnum">{counts} · <span className={`tr-num ${rTone(usdSum)}`}>{usdSum > 0 ? '+' : ''}{usd(usdSum)}</span>{R ? ` · ${signR(R)}` : ''}</span> : null} />
        <div className="tr-list">
          {list.map(x => <TradeRow key={x.id} t={x} open={open === x.id} onToggle={() => setOpen(open === x.id ? null : x.id)} onSave={onSave} today={today} />)}
        </div>
      </Card>
    )
  })
}

function TradeRow({ t, open, onToggle, onSave, today }) {
  const closed = t.status === 'closed'
  const res = closed && t.result_r != null ? Number(t.result_r) : null
  const money = closed && t.pnl != null ? net(t) : null
  const tone = !closed ? (t.status === 'skipped' ? 'neutral' : 'accent') : rTone(res ?? money ?? 0)
  const resText = [res != null && `${t.r_approx ? '≈' : ''}${signR(res)}`, money != null && `${money > 0 ? '+' : ''}${usd(money)}`].filter(Boolean).join(' · ') || 'gesloten'
  return (
    <div className={`tr-row${open ? ' is-open' : ''}`}>
      <button type="button" className="tr-row-main" onClick={onToggle} aria-expanded={open}>
        <span className={`tr-dir ${t.direction || ''}`}>{t.direction === 'short' ? '↓' : t.direction === 'long' ? '↑' : '•'}</span>
        <span className="tr-row-title">{t.instrument}{t.positions > 1 ? ` · ${t.positions} trades` : ''}<small>{dayLabel(t.date, today)}{t.entry_time ? ` ${t.entry_time}` : ''}{t.close_time ? `${t.entry_time ? '–' : ' sluit '}${t.close_time}` : ''}{t.window ? ` · ${WINDOW_LABEL[t.window] || t.window}` : ''}</small></span>
        {t.monday && <Pill tone="neutral">maandag</Pill>}
        {t.planned === false && <Pill tone="danger">ongepland</Pill>}
        {(t.tags || []).includes('plan') && <Pill tone="neutral">plan</Pill>}
        {t.rules_followed === false && <Pill tone="danger">regel gebroken</Pill>}
        <Pill tone={tone}>{t.status === 'skipped' ? 'overgeslagen' : t.status === 'open' ? 'open' : resText}</Pill>
      </button>
      {open && <TradeDetail t={t} onSave={onSave} />}
    </div>
  )
}

function TradeDetail({ t, onSave }) {
  const [d, setD] = useState({ status: t.status, result_r: t.result_r ?? '', pnl: t.pnl ?? '', lesson: t.lesson || '', feeling: t.feeling || '', rules_followed: t.rules_followed, shot_before: t.shot_before || '', shot_after: t.shot_after || '' })
  const facts = [
    ['Bias', [t.bias_week && `week ${t.bias_week}`, t.bias_day && `dag ${t.bias_day}`].filter(Boolean).join(' · ')],
    ['Model', [t.model, t.timeframe].filter(Boolean).join(' · ')], ['Trigger', t.trigger],
    ['Checklist', [['sweep', t.sweep], ['close back', t.close_back], ['displacement', t.displacement], ['MSS', t.mss], ['FVG', t.fvg]].filter(([, v]) => v != null).map(([k, v]) => `${k} ${v ? '✓' : '✗'}`).join(' · ')],
    ['Gepland', t.planned == null ? null : t.planned ? 'ja' : 'nee'],
    ['Instap / stop / target', [t.entry, t.stop, t.target].some(v => v != null) ? `${t.entry ?? '—'} / ${t.stop ?? '—'} / ${t.target ?? '—'}` : null],
    ['Uitstap', t.exit != null ? `${t.exit}${t.close_time ? ` om ${t.close_time}` : ''}` : t.close_time ? `om ${t.close_time}` : null],
    ['Commissie', t.commission != null ? usd(Number(t.commission)) : null],
    ['Labels', (t.tags || []).join(', ')],
    ['Pips · RR · risico · lots', [t.stop_pips != null && `${t.stop_pips} pips`, t.rr != null && `${t.rr}R`, t.risk_pct != null && `${t.risk_pct}%`, t.lots != null && `${t.lots} lots`].filter(Boolean).join(' · ')],
    ['Exit', t.exit_reason], ['Beheer', t.management], ['Regels niet gevolgd', (t.rules_broken || []).join(', ')], ['Daarna (overgeslagen)', t.after_note],
    ['R', t.r_approx && t.result_r != null ? `≈ ${t.result_r} (schatting)` : null],
  ].filter(([, v]) => v)
  const save = () => onSave(t, {
    status: d.status, result_r: d.result_r === '' ? null : Number(d.result_r), pnl: d.pnl === '' ? null : Number(d.pnl),
    lesson: d.lesson || null, feeling: d.feeling || null, rules_followed: d.rules_followed, shot_before: d.shot_before || null, shot_after: d.shot_after || null,
  })
  return (
    <div className="tr-detail">
      {facts.length > 0 && <dl className="tr-facts">{facts.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>}
      <div className="tr-form">
        <label>Status<select value={d.status} onChange={e => setD({ ...d, status: e.target.value })}><option value="open">open</option><option value="closed">gesloten</option><option value="skipped">overgeslagen</option></select></label>
        <label>Resultaat (R)<input type="number" step="0.1" value={d.result_r} onChange={e => setD({ ...d, result_r: e.target.value })} /></label>
        <label>Resultaat ($)<input type="number" step="0.01" value={d.pnl} onChange={e => setD({ ...d, pnl: e.target.value })} /></label>
        <label>Regels gevolgd<select value={d.rules_followed == null ? '' : d.rules_followed ? 'ja' : 'nee'} onChange={e => setD({ ...d, rules_followed: e.target.value === '' ? null : e.target.value === 'ja' })}><option value="">—</option><option value="ja">ja</option><option value="nee">nee</option></select></label>
        <label className="wide">Gevoel<input value={d.feeling} onChange={e => setD({ ...d, feeling: e.target.value })} placeholder="rustig, gehaast, na een verlies…" /></label>
        <label className="wide">Wat ik leerde<textarea rows={2} value={d.lesson} onChange={e => setD({ ...d, lesson: e.target.value })} /></label>
        <label>Screenshot vóór<input value={d.shot_before} onChange={e => setD({ ...d, shot_before: e.target.value })} placeholder="link" /></label>
        <label>Screenshot na<input value={d.shot_after} onChange={e => setD({ ...d, shot_after: e.target.value })} placeholder="link" /></label>
      </div>
      <div className="tr-detail-actions">
        {t.shot_before && <a href={t.shot_before} target="_blank" rel="noreferrer">Vóór ↗</a>}
        {t.shot_after && <a href={t.shot_after} target="_blank" rel="noreferrer">Na ↗</a>}
        <button type="button" className="btn-primary" onClick={save}>Opslaan</button>
      </div>
    </div>
  )
}

function Outlooks({ outlooks, today, onSave }) {
  const dow = new Date(today + 'T12:00').getDay()
  const current = dow === 0 || dow === 6 ? addDays(mondayOf(today), 7) : mondayOf(today)
  const cur = outlooks.find(o => o.week === current)
  const past = outlooks.filter(o => o.week < current)
  return (
    <>
      {cur ? <OutlookCard o={cur} today={today} onSave={onSave} main /> : (
        <Card><EmptyState icon={CalendarClock} title={`Outlook voor de week van ${dayLabel(current, today)} nog niet gemaakt`} text="Maak hem op zondag of maandag met Atlas: DXY-close, primary en secondary draw, 1–3 scenario's met trigger, doel en wanneer ongeldig, en welk paar via EURGBP." /></Card>
      )}
      {past.length > 0 && <p className="tr-section">Eerdere weken</p>}
      {past.map(o => <OutlookCard key={o.id} o={o} today={today} onSave={onSave} />)}
    </>
  )
}

function OutlookCard({ o, today, onSave, main }) {
  const started = today >= o.week
  const [review, setReview] = useState(o.review || '')
  const hits = (o.scenarios || []).filter(s => s.hit != null)
  const setHit = (i, hit) => onSave(o, { scenarios: o.scenarios.map((s, j) => (j === i ? { ...s, hit } : s)) })
  return (
    <Card glow={main ? 'accent' : undefined}>
      <CardHeader icon={CalendarClock} title={`Week van ${dayLabel(o.week, today)}${o.pair ? ` · ${o.pair}` : ''}`}
        action={o.score != null ? <span className="t-meta tnum">score {Number(o.score)}/10</span> : hits.length ? <span className="t-meta tnum">{hits.filter(s => s.hit).length}/{hits.length} raak</span> : started ? <Pill tone="neutral">vastgelegd</Pill> : <Pill tone="accent">aanpasbaar tot ma</Pill>} />
      <dl className="tr-facts">
        {o.dxy_close && <><dt>DXY-close</dt><dd>{o.dxy_close}</dd></>}
        {o.primary_draw && <><dt>Primary draw</dt><dd>{o.primary_draw}</dd></>}
        {o.secondary_draw && <><dt>Secondary draw</dt><dd>{o.secondary_draw}</dd></>}
        {o.news_notes && <><dt>Nieuws</dt><dd>{o.news_notes}</dd></>}
      </dl>
      {(o.scenarios || []).map((s, i) => (
        <div key={i} className="tr-scn">
          <div className="tr-scn-text"><b>{s.market || `Scenario ${i + 1}`}</b> · trigger {s.trigger || '—'} → doel {s.target || '—'}{s.invalid ? <span className="t-meta"> · ongeldig: {s.invalid}</span> : null}</div>
          {started && (
            <div className="tr-scn-hit" role="group" aria-label="Raak of mis">
              <button type="button" className={s.hit === true ? 'is-on ok' : ''} onClick={() => setHit(i, s.hit === true ? null : true)} aria-label="Raak"><Check size={13} /></button>
              <button type="button" className={s.hit === false ? 'is-on no' : ''} onClick={() => setHit(i, s.hit === false ? null : false)} aria-label="Mis"><X size={13} /></button>
            </div>
          )}
        </div>
      ))}
      {started && (
        <div className="tr-review">
          <textarea rows={2} value={review} onChange={e => setReview(e.target.value)} placeholder="Review: wat raakte, wat leerde je?" />
          <div className="tr-review-row">
            <select value={o.score ?? ''} aria-label="Score" onChange={e => onSave(o, { score: e.target.value === '' ? null : Number(e.target.value), review: review || null })}>
              <option value="">score…</option>{Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}/10</option>)}
            </select>
            <button type="button" className="btn-ghost" onClick={() => onSave(o, { review: review || null })}>Review opslaan</button>
          </div>
        </div>
      )}
    </Card>
  )
}

function News({ news, today }) {
  const week = mondayOf(today)
  const list = news.filter(n => n.day >= week && n.day <= addDays(week, 6))
  const byDay = useMemo(() => { const g = new Map(); for (const n of list) { if (!g.has(n.day)) g.set(n.day, []); g.get(n.day).push(n) } return [...g.entries()] }, [list])
  if (!list.length) return <Card><EmptyState icon={Newspaper} title="Geen belangrijk nieuws gevonden" text="Rood nieuws voor USD, EUR en GBP (en oranje binnen 14:30–17:30) verschijnt hier zodra de weekkalender binnen is." /></Card>
  return (
    <>
      <p className="t-meta" style={{ margin: 0 }}>Geen nieuwe instap vóór rood nieuws; erna pas na een M15-close. Funding Pips: niet op nieuws traden.</p>
      {byDay.map(([day, items]) => (
        <Card key={day} className={day < today ? 'tr-past' : ''}>
          <CardHeader title={dayLabel(day, today)} />
          <div className="tr-news">
            {items.map((n, i) => (
              <div key={i} className={`tr-news-row${n.inWin ? ' in-win' : ''}${n.at < Date.now() ? ' past' : ''}`}>
                <span className="tnum tr-news-time">{n.time}</span>
                <span className={`tr-imp ${n.red ? 'red' : 'orange'}`} aria-label={n.red ? 'hoge impact' : 'middel'} />
                <span className="tr-news-cur">{n.cur}</span>
                <span className="tr-news-title">{n.title}{(n.forecast || n.previous || n.actual) && <small>{[n.actual && n.at < Date.now() && `werkelijk ${n.actual}`, n.forecast && `verw. ${n.forecast}`, n.previous && `vorige ${n.previous}`].filter(Boolean).join(' · ')}</small>}</span>
                {n.inWin && <Pill tone="warning">in venster</Pill>}
              </div>
            ))}
          </div>
        </Card>
      ))}
    </>
  )
}
