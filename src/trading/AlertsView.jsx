import React, { useMemo, useState } from 'react'
import { Bell, BellOff, Copy, KeyRound, Plug, RotateCcw, Send, Trash2 } from 'lucide-react'
import { Card, CardHeader, EmptyState, Pill } from '../components/ui'
import { ALERT_TFS, WATCH, alertLabel, fmtPrice, symbolLabel } from './useTradingLive'

// Trading → Alerts: status van de prijs-agent, prijsalerts (kruisen / candle-close voorbij een level) en meldingen.
// Prijsalerts werken alleen als de agent op de pc draait; nieuws/venster/inactiviteit komen altijd (Supabase pg_cron).

const time = (iso) => new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
const when = (iso) => {
  const d = new Date(iso), today = new Date()
  return d.toDateString() === today.toDateString() ? time(iso) : `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }).replace('.', '')} ${time(iso)}`
}
const num = (v) => { const n = Number(String(v).replace(',', '.').trim()); return Number.isFinite(n) && String(v).trim() !== '' ? n : null }

/** Afstand tot het level: pips (FX), punten (DXY/NAS100) of $ (goud). */
export function distance(symbol, level, price) {
  if (price == null) return null
  const d = level - price
  if (symbol === 'DXY') return `${d > 0 ? '+' : ''}${d.toFixed(3)} pt`
  if (symbol === 'NAS100') return `${d > 0 ? '+' : ''}${d.toFixed(1)} pt`
  if (symbol === 'XAUUSD') return `${d > 0 ? '+' : ''}$${d.toFixed(2)}`
  const pip = /JPY/.test(symbol) ? 0.01 : 0.0001
  return `${d > 0 ? '+' : ''}${(d / pip).toFixed(1)} pips`
}

const SETTINGS = [
  { key: 'window', label: 'Begin handelsvenster', sub: 'werkdagen om 14:30' },
  { key: 'news', label: 'Rood nieuws', sub: '15 min vooraf (USD/EUR/GBP)' },
  { key: 'inactivity', label: '30-dagenregel', sub: 'om 09:00 vanaf 10 dagen' },
  { key: 'offline', label: 'Prijs-agent offline', sub: 'werkdagen 09:00–18:00' },
]

export default function AlertsView({ live }) {
  const { agent, online, prices, alerts, events } = live
  const active = alerts.filter(a => a.active)
  const fired = alerts.filter(a => !a.active && a.fired_at).slice(0, 10)
  const paused = alerts.filter(a => !a.active && !a.fired_at)
  return (
    <>
      <AgentCard agent={agent} online={online} prices={prices} onRotate={live.rotateKey} />
      <NewAlert prices={prices} online={online} onAdd={live.addAlert} />
      <Card>
        <CardHeader icon={Bell} title={`Actieve alerts${active.length ? ` · ${active.length}` : ''}`} />
        {!active.length && !paused.length ? <p className="t-meta" style={{ margin: 0 }}>Nog geen alerts. Zet er hierboven een, of vraag Atlas ("alert op DXY 103,538 bij een M15-close erboven").</p> : (
          <div className="tr-alerts">
            {[...active, ...paused].map(a => (
              <AlertRow key={a.id} a={a} price={prices[a.symbol]?.b}
                actions={<>
                  <button type="button" className="tr-iconbtn" onClick={() => live.updateAlert(a.id, { active: !a.active })} aria-label={a.active ? 'Pauzeren' : 'Aanzetten'} title={a.active ? 'Pauzeren' : 'Aanzetten'}>
                    {a.active ? <BellOff size={15} /> : <Bell size={15} />}
                  </button>
                  <button type="button" className="tr-iconbtn" onClick={() => { if (window.confirm('Alert verwijderen?')) live.deleteAlert(a.id) }} aria-label="Verwijderen" title="Verwijderen"><Trash2 size={15} /></button>
                </>} />
            ))}
          </div>
        )}
        {fired.length > 0 && (
          <>
            <p className="tr-section">Gevuurd</p>
            <div className="tr-alerts">
              {fired.map(a => (
                <AlertRow key={a.id} a={a} price={prices[a.symbol]?.b} firedInfo
                  actions={<>
                    <button type="button" className="tr-iconbtn" onClick={() => live.updateAlert(a.id, { active: true, fired_at: null, fired_price: null })} aria-label="Opnieuw aanzetten" title="Opnieuw aanzetten"><RotateCcw size={15} /></button>
                    <button type="button" className="tr-iconbtn" onClick={() => live.deleteAlert(a.id)} aria-label="Verwijderen" title="Verwijderen"><Trash2 size={15} /></button>
                  </>} />
              ))}
            </div>
          </>
        )}
      </Card>
      <NotifyCard agent={agent} events={events} onSave={live.saveSettings} onTest={live.sendTest} />
    </>
  )
}

function AlertRow({ a, price, actions, firedInfo }) {
  return (
    <div className={`tr-alert-row${a.active ? '' : ' is-off'}`}>
      <div className="tr-alert-main">
        <b>{a.symbol} <span>{alertLabel(a)}</span></b>
        <small>
          {firedInfo ? `gevuurd ${when(a.fired_at)} op ${fmtPrice(a.symbol, a.fired_price)}`
            : a.active ? (price != null ? `nu ${fmtPrice(a.symbol, price)} · ${distance(a.symbol, a.level, price)}` : 'wacht op prijs van de agent') : 'gepauzeerd'}
          {a.note ? ` · ${a.note}` : ''}
        </small>
      </div>
      {actions}
    </div>
  )
}

function AgentCard({ agent, online, prices, onRotate }) {
  const [show, setShow] = useState(false)
  const status = !agent ? 'Nog niet ingesteld' : online ? 'Online' : agent.last_seen ? `Offline · laatst gezien ${when(agent.last_seen)}` : 'Sleutel gemaakt, nog niet verbonden'
  return (
    <Card glow={online ? 'accent' : undefined}>
      <CardHeader icon={Plug} title="Prijs-agent" action={<Pill tone={online ? 'success' : agent?.last_seen ? 'danger' : 'neutral'}>{status}</Pill>} />
      {online && (
        <div className="tr-quotes">
          {WATCH.map(s => {
            const p = prices[s]
            const ch = p?.o ? ((p.b - p.o) / p.o) * 100 : null
            return (
              <div key={s}>
                <span>{symbolLabel(s)}</span>
                <b className="tnum">{fmtPrice(s, p?.b)}</b>
                {ch != null && <small className={`tr-num ${ch > 0 ? 'success' : ch < 0 ? 'danger' : 'neutral'}`}>{ch > 0 ? '+' : ''}{ch.toFixed(2)}%</small>}
              </div>
            )
          })}
        </div>
      )}
      <p className="t-meta" style={{ margin: online ? '10px 0 0' : 0 }}>
        Prijsalerts werken alleen als je pc aanstaat met MT5 (demo) en de agent. Nieuws, het handelsvenster en de 30-dagenregel komen altijd.
      </p>
      {!agent ? (
        <div className="tr-agent-setup">
          <p className="t-meta" style={{ margin: 0 }}>Maak een sleutel en volg de stappen in <code>tools/price-agent/README.md</code> (MT5-demo, Python, config).</p>
          <button type="button" className="btn-primary tr-btn" onClick={onRotate}><KeyRound size={14} /> Sleutel maken</button>
        </div>
      ) : (
        <details className="tr-agent-setup" open={!agent.last_seen}>
          <summary>Instellen / sleutel</summary>
          <p className="t-meta" style={{ margin: '6px 0' }}>Zet deze sleutel als <code>agent_key</code> in <code>tools/price-agent/config.json</code>. Stappen: <code>tools/price-agent/README.md</code>.</p>
          <div className="tr-key">
            <code className="tnum">{show ? agent.api_key : `${agent.api_key.slice(0, 6)}••••••••••••`}</code>
            <button type="button" className="btn-ghost tr-btn" onClick={() => setShow(!show)}>{show ? 'Verberg' : 'Toon'}</button>
            <button type="button" className="btn-ghost tr-btn" onClick={() => navigator.clipboard?.writeText(agent.api_key)}><Copy size={13} /> Kopieer</button>
            <button type="button" className="btn-ghost tr-btn" onClick={() => { if (window.confirm('Nieuwe sleutel maken? De oude werkt dan niet meer (ook in config.json vervangen).')) onRotate() }}>Nieuwe sleutel</button>
          </div>
          {agent.info?.server && <p className="t-meta" style={{ margin: '6px 0 0' }}>Bron: MT5-demo {agent.info.server} · agent v{agent.info.version}</p>}
        </details>
      )}
    </Card>
  )
}

function NewAlert({ prices, online, onAdd }) {
  const [f, setF] = useState({ symbol: 'DXY', kind: 'close_beyond', level: '', direction: 'auto', tf: 'M15', note: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const price = prices[f.symbol]?.b
  const level = num(f.level)
  const dir = f.direction !== 'auto' ? f.direction : level != null && price != null ? (level > price ? 'above' : 'below') : null
  const warn = useMemo(() => {
    if (level == null || price == null || !dir) return null
    if (dir === 'above' && price > level) return `Prijs (${fmtPrice(f.symbol, price)}) staat al boven dit level: de eerstvolgende ${f.kind === 'close_beyond' ? f.tf + '-close' : 'kruising omhoog'} telt.`
    if (dir === 'below' && price < level) return `Prijs (${fmtPrice(f.symbol, price)}) staat al onder dit level: de eerstvolgende ${f.kind === 'close_beyond' ? f.tf + '-close' : 'kruising omlaag'} telt.`
    return null
  }, [level, price, dir, f.symbol, f.kind, f.tf])
  const needDir = f.kind === 'close_beyond' && !dir
  const submit = async (e) => {
    e.preventDefault()
    if (level == null || needDir) return
    const ok = await onAdd({
      symbol: f.symbol, kind: f.kind, level,
      direction: f.kind === 'cross' && f.direction === 'auto' ? null : dir,
      tf: f.kind === 'close_beyond' ? f.tf : null, note: f.note.trim() || null,
    })
    if (ok) setF({ ...f, level: '', note: '' })
  }
  return (
    <Card>
      <CardHeader icon={Bell} title="Nieuwe alert" />
      <form className="tr-form" onSubmit={submit}>
        <label>Instrument
          <select value={f.symbol} onChange={set('symbol')}>{WATCH.map(s => <option key={s} value={s}>{symbolLabel(s)}</option>)}</select>
        </label>
        <label>Soort
          <select value={f.kind} onChange={set('kind')}>
            <option value="close_beyond">Candle-close voorbij</option>
            <option value="cross">Prijs kruist</option>
          </select>
        </label>
        <label>Level{price != null && <span className="tr-hint"> · nu {fmtPrice(f.symbol, price)}</span>}
          <input inputMode="decimal" value={f.level} onChange={set('level')} placeholder={price != null ? fmtPrice(f.symbol, price) : 'bv. 103,538'} required />
        </label>
        <label>Richting
          <select value={f.direction} onChange={set('direction')}>
            <option value="auto">{f.kind === 'cross' ? 'Beide kanten' : dir ? `Automatisch (${dir === 'above' ? 'boven' : 'onder'})` : 'Automatisch'}</option>
            <option value="above">Boven / omhoog</option>
            <option value="below">Onder / omlaag</option>
          </select>
        </label>
        {f.kind === 'close_beyond' && (
          <label>Timeframe
            <select value={f.tf} onChange={set('tf')}>{ALERT_TFS.map(t => <option key={t}>{t}</option>)}</select>
          </label>
        )}
        <label className="wide">Notitie (optioneel)
          <input value={f.note} onChange={set('note')} placeholder="bv. weekly high, sweep verwacht" maxLength={140} />
        </label>
        {warn && <p className="tr-warn wide">{warn}</p>}
        {needDir && level != null && <p className="tr-warn wide">Kies boven of onder (nog geen live prijs om het automatisch te bepalen).</p>}
        {!online && <p className="t-meta wide" style={{ margin: 0 }}>De agent is offline: de alert wordt bewaard en werkt zodra de agent draait.</p>}
        <div className="tr-detail-actions wide"><button type="submit" className="btn-primary" disabled={level == null || needDir}>Alert zetten</button></div>
      </form>
    </Card>
  )
}

function NotifyCard({ agent, events, onSave, onTest }) {
  const st = agent?.settings || {}
  return (
    <Card>
      <CardHeader icon={Send} title="Meldingen" action={<button type="button" className="btn-ghost tr-btn" onClick={onTest}>Testmelding</button>} />
      {agent ? (
        <div className="tr-toggles">
          {SETTINGS.map(x => (
            <label key={x.key} className="tr-toggle">
              <input type="checkbox" checked={st[x.key] !== false} onChange={(e) => onSave({ [x.key]: e.target.checked })} />
              <span><b>{x.label}</b><small>{x.sub}</small></span>
            </label>
          ))}
        </div>
      ) : <p className="t-meta" style={{ margin: 0 }}>Maak eerst een sleutel bij Prijs-agent; daarna komen ook de nieuws-, venster- en inactiviteitsmeldingen.</p>}
      <p className="t-meta" style={{ margin: '10px 0 0' }}>Meldingen komen als pushmelding van Hypex op elk apparaat waar je meldingen aan hebt staan (Instellingen → Meldingen).</p>
      {events.length > 0 && (
        <>
          <p className="tr-section">Laatst verstuurd</p>
          <div className="tr-events">
            {events.map(e => (
              <div key={e.id} className="tr-event">
                <span className="t-meta tnum">{when(e.created_at)}</span>
                <span className="tr-event-text"><b>{e.title}</b>{e.body && <small>{e.body.split('\n')[0]}</small>}</span>
                {!e.sent_at && <Pill tone="warning">wacht</Pill>}
              </div>
            ))}
          </div>
        </>
      )}
      {!events.length && agent && <EmptyState icon={Bell} title="Nog geen meldingen" text="Druk op Testmelding om te kijken of hij op je telefoon binnenkomt." />}
    </Card>
  )
}
