import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X, Pause, Play, RotateCcw } from 'lucide-react'
import LionMark from '../../components/dashboard/LionMark'
import { useWrapped } from '../hooks/useWrapped'
import { MONTHS_LONG, DAYS_LONG, type Wrapped, type WrapCat } from '../lib/wrapped'
import './wrapped.css'

// ING Wrapped: je jaar bij ING als verhaal, zoals Spotify Wrapped.
// Tik rechts = volgende, links = terug, vasthouden = pauze, ←/→/spatie/Esc op de pc.

const SLIDE_MS = 7000
const eur = (n: number, dec = false) => new Intl.NumberFormat('nl-NL', {
  style: 'currency', currency: 'EUR', minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: dec ? 2 : 0,
}).format(n)
const dayLabel = (iso: string) => {
  const d = new Date(iso + 'T12:00')
  return `${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`
}
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Telt op van 0 naar `to` zodra de slide in beeld komt. */
function Count({ to, format = (n: number) => String(Math.round(n)), ms = 1400 }: { to: number; format?: (n: number) => string; ms?: number }) {
  const [v, setV] = useState(reduced() ? to : 0)
  useEffect(() => {
    if (reduced()) { setV(to); return }
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms)
      setV(to * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to, ms])
  return <>{format(v)}</>
}

interface Slide { id: string; tone: string; body: ReactNode }

function buildSlides(w: Wrapped): Slide[] {
  const s: Slide[] = []
  const per = w.untilLabel ? ` (${w.untilLabel})` : ''

  s.push({ id: 'intro', tone: 'orange', body: (
    <div className="wr-center">
      <LionMark className="wr-lion" style={undefined} />
      <p className="wr-kicker wr-in">ING Wrapped</p>
      <h1 className="wr-huge wr-in d1">{w.year}</h1>
      <p className="wr-lead wr-in d2">Jouw jaar in geld. <Count to={w.txCount} /> betalingen en bijschrijvingen{per}, samengevat.</p>
      <p className="wr-hint wr-in d3">Tik om verder te gaan</p>
    </div>
  ) })

  s.push({ id: 'totaal', tone: 'navy', body: (
    <div>
      <p className="wr-kicker wr-in">Dit jaar gaf je uit</p>
      <h1 className="wr-big wr-in d1"><Count to={w.out} format={n => eur(n)} /></h1>
      <p className="wr-lead wr-in d2">En er kwam <b className="wr-hl">{eur(w.inn)}</b> binnen.</p>
      <div className="wr-pill wr-in d3">{w.net >= 0 ? `Je hield ${eur(w.net)} over` : `${eur(-w.net)} meer uit dan binnen`}</div>
      {w.cash > 0 && <p className="wr-small wr-in d4">Waarvan {eur(w.cash)} contant gepind.</p>}
    </div>
  ) })

  if (w.busiest) {
    const max = Math.max(...w.months.map(m => m.out), 1)
    s.push({ id: 'maanden', tone: 'plum', body: (
      <div>
        <p className="wr-kicker wr-in">Je duurste maand</p>
        <h1 className="wr-big wr-in d1" style={{ textTransform: 'capitalize' }}>{MONTHS_LONG[w.busiest.m]}</h1>
        <p className="wr-lead wr-in d2">Toen ging er <b className="wr-hl">{eur(w.busiest.out)}</b> van je rekening af.</p>
        <div className="wr-bars wr-in d3">
          {w.months.map(m => (
            <div key={m.m} className="wr-barcol">
              <div className={`wr-bar ${m.m === w.busiest!.m ? 'is-top' : ''} ${w.calmest && m.m === w.calmest.m ? 'is-low' : ''}`}
                style={{ height: `${Math.max(2, m.out / max * 100)}%`, animationDelay: `${0.5 + m.m * 0.05}s` }} />
              <span>{MONTHS_LONG[m.m][0].toUpperCase()}</span>
            </div>
          ))}
        </div>
        {w.calmest && <p className="wr-small wr-in d4">Zuinigst was {MONTHS_LONG[w.calmest.m]}: maar {eur(w.calmest.out)}.</p>}
      </div>
    ) })
  }

  const fav = w.topVisits[0]
  if (fav) {
    s.push({ id: 'vaste-klant', tone: 'orange', body: (
      <div>
        <p className="wr-kicker wr-in">Je was het vaakst bij</p>
        <h1 className="wr-big wr-in d1">{fav.name}</h1>
        <p className="wr-lead wr-in d2"><b className="wr-hl"><Count to={fav.count} />×</b> dit jaar, gemiddeld {eur(fav.avg, true)} per keer.</p>
        <ol className="wr-list wr-in d3">
          {w.topVisits.map((p, i) => (
            <li key={p.name}><span className="wr-rank">{i + 1}</span><span className="wr-name">{p.name}</span><span className="wr-val">{p.count}×</span></li>
          ))}
        </ol>
      </div>
    ) })
  }

  if (w.topAmount.length) {
    const max = w.topAmount[0].total
    s.push({ id: 'top-geld', tone: 'teal', body: (
      <div>
        <p className="wr-kicker wr-in">Hier ging je geld heen</p>
        <h1 className="wr-mid wr-in d1">Je top 5</h1>
        <div className="wr-hbars">
          {w.topAmount.map((p, i) => (
            <div key={p.name} className="wr-hbar wr-in" style={{ animationDelay: `${0.4 + i * 0.15}s` }}>
              <div className="wr-hbar-top"><span>{i + 1}. {p.name}</span><b>{eur(p.total)}</b></div>
              <div className="wr-hbar-track"><div className="wr-hbar-fill" style={{ width: `${p.total / max * 100}%`, animationDelay: `${0.6 + i * 0.15}s` }} /></div>
            </div>
          ))}
        </div>
      </div>
    ) })
  }

  if (w.categories.length) {
    const top = w.categories[0]
    s.push({ id: 'categorie', tone: 'navy', body: (
      <div>
        <p className="wr-kicker wr-in">Je grootste categorie</p>
        <h1 className="wr-big wr-in d1">{top.cat.emoji} {top.cat.label}</h1>
        <p className="wr-lead wr-in d2"><b className="wr-hl"><Count to={top.pct * 100} />%</b> van alles wat je uitgaf.</p>
        <div className="wr-stack wr-in d3">
          {w.categories.map(c => <div key={c.cat.id} style={{ flex: c.pct, background: c.cat.color }} title={c.cat.label} />)}
        </div>
        <ul className="wr-legend wr-in d4">
          {w.categories.map(c => (
            <li key={c.cat.id}><i style={{ background: c.cat.color }} />{c.cat.label}<span>{eur(c.total)}</span></li>
          ))}
        </ul>
      </div>
    ) })
  }

  if (w.biggest) {
    s.push({ id: 'grootste', tone: 'plum', body: (
      <div className="wr-center">
        <p className="wr-kicker wr-in">Je grootste betaling</p>
        <h1 className="wr-big wr-in d1"><Count to={w.biggest.amount} format={n => eur(n)} /></h1>
        <p className="wr-lead wr-in d2">bij <b className="wr-hl">{w.biggest.name}</b> op {dayLabel(w.biggest.date)}.</p>
      </div>
    ) })
  }

  if (w.small.count > 0) {
    s.push({ id: 'kleintjes', tone: 'teal', body: (
      <div className="wr-center">
        <p className="wr-kicker wr-in">De kleintjes</p>
        <h1 className="wr-huge wr-in d1"><Count to={w.small.count} /></h1>
        <p className="wr-lead wr-in d2">betalingen onder de €5.</p>
        <div className="wr-pill wr-in d3">Samen {eur(w.small.total)}</div>
        <p className="wr-small wr-in d4">Kleine bedragen tellen ook op.</p>
      </div>
    ) })
  }

  if (w.subs.length) {
    const total = w.subs.reduce((a, b) => a + b.total, 0)
    s.push({ id: 'abonnementen', tone: 'orange', body: (
      <div>
        <p className="wr-kicker wr-in">Steeds terug</p>
        <h1 className="wr-mid wr-in d1">Je vaste betalingen</h1>
        <ul className="wr-list wr-in d2">
          {w.subs.slice(0, 6).map(x => (
            <li key={x.name}><span className="wr-name">{x.name}</span><span className="wr-val">±{eur(x.monthly)}/mnd</span></li>
          ))}
        </ul>
        <div className="wr-pill wr-in d3">Samen {eur(total)} dit jaar</div>
      </div>
    ) })
  }

  {
    const max = Math.max(...w.weekdays, 1)
    s.push({ id: 'dag', tone: 'navy', body: (
      <div>
        <p className="wr-kicker wr-in">Je favoriete betaaldag</p>
        <h1 className="wr-big wr-in d1" style={{ textTransform: 'capitalize' }}>{DAYS_LONG[w.favDay]}</h1>
        <p className="wr-lead wr-in d2">Op {DAYS_LONG[w.favDay]} pinde je het vaakst: {w.weekdays[w.favDay]} keer.</p>
        <div className="wr-bars wr-bars-7 wr-in d3">
          {w.weekdays.map((n, i) => (
            <div key={i} className="wr-barcol">
              <div className={`wr-bar ${i === w.favDay ? 'is-top' : ''}`} style={{ height: `${Math.max(3, n / max * 100)}%`, animationDelay: `${0.5 + i * 0.06}s` }} />
              <span>{DAYS_LONG[i].slice(0, 2)}</span>
            </div>
          ))}
        </div>
      </div>
    ) })
  }

  if (w.streak && w.streak.days >= 2) {
    s.push({ id: 'streak', tone: 'teal', body: (
      <div className="wr-center">
        <p className="wr-kicker wr-in">Langste reeks zonder uitgaven</p>
        <h1 className="wr-huge wr-in d1"><Count to={w.streak.days} /></h1>
        <p className="wr-lead wr-in d2">dagen op rij geen cent uitgegeven,</p>
        <p className="wr-small wr-in d3">van {dayLabel(w.streak.from)} t/m {dayLabel(w.streak.to)}.</p>
      </div>
    ) })
  }

  if (w.saved > 0) {
    s.push({ id: 'gespaard', tone: 'plum', body: (
      <div className="wr-center">
        <p className="wr-kicker wr-in">Opzij gezet</p>
        <h1 className="wr-big wr-in d1"><Count to={w.saved} format={n => eur(n)} /></h1>
        <p className="wr-lead wr-in d2">ging naar je spaarrekeningen.</p>
        {w.inn > 0 && <div className="wr-pill wr-in d3">{Math.round(w.saved / w.inn * 100)}% van wat binnenkwam</div>}
      </div>
    ) })
  }

  s.push({ id: 'persona', tone: 'orange', body: (
    <div className="wr-center">
      <p className="wr-kicker wr-in">Jouw geld-type van {w.year}</p>
      <div className="wr-emoji wr-pop d1">{w.persona.emoji}</div>
      <h1 className="wr-big wr-in d2">{w.persona.title}</h1>
      <p className="wr-lead wr-in d3">{w.persona.text}</p>
    </div>
  ) })

  s.push({ id: 'samenvatting', tone: 'card', body: (
    <div className="wr-summary wr-in">
      <div className="wr-summary-head">
        <LionMark className="wr-lion-sm" style={undefined} />
        <div><b>ING Wrapped {w.year}</b><span>{w.untilLabel || 'heel het jaar'}</span></div>
      </div>
      <div className="wr-grid">
        <div><span>Uitgegeven</span><b>{eur(w.out)}</b></div>
        <div><span>Binnen</span><b>{eur(w.inn)}</b></div>
        <div><span>Gespaard</span><b>{eur(Math.max(0, w.saved))}</b></div>
        <div><span>Betalingen</span><b>{w.txCount}</b></div>
      </div>
      <div className="wr-summary-cols">
        <div><span>Top plekken</span><ol>{w.topVisits.slice(0, 5).map(p => <li key={p.name}>{p.name}</li>)}</ol></div>
        <div><span>Top categorieën</span><ol>{w.categories.slice(0, 5).map(c => <li key={c.cat.id}>{c.cat.emoji} {c.cat.label}</li>)}</ol></div>
      </div>
      <div className="wr-summary-foot">{w.persona.emoji} {w.persona.title}{w.busiest ? ` · duurste maand ${MONTHS_LONG[w.busiest.m]}` : ''}</div>
    </div>
  ) })

  return s
}

export function WrappedStory({ userId, year, categories, onClose, preview }: {
  userId: string; year: number; categories: WrapCat[]; onClose: () => void
  preview?: Wrapped   // vaste data (test-pagina), dan wordt er niets geladen
}) {
  const loaded = useWrapped(userId, year, categories, !preview)
  const data = preview || loaded.data, error = preview ? null : loaded.error
  const slides = useMemo(() => data ? buildSlides(data) : [], [data])
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const held = useRef<{ t: number; x: number } | null>(null)
  const last = slides.length - 1

  const go = useCallback((d: number) => {
    setI(v => Math.max(0, Math.min(last, v + d)))
    setElapsed(0)
  }, [last])

  // Automatisch door, behalve op de laatste slide of in pauze
  useEffect(() => {
    if (!slides.length || paused || i >= last) return
    let raf = 0, prev = performance.now()
    const tick = (t: number) => {
      setElapsed(e => {
        const n = e + (t - prev)
        if (n >= SLIDE_MS) { setI(v => Math.min(last, v + 1)); return 0 }
        return n
      })
      prev = t
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [slides.length, paused, i, last])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(1) }
      else if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow }
  }, [go, onClose])

  const onDown = (e: React.PointerEvent) => { held.current = { t: Date.now(), x: e.clientX }; setPaused(true) }
  const onUp = (e: React.PointerEvent) => {
    const h = held.current; held.current = null
    setPaused(false)
    if (!h || Date.now() - h.t > 350) return // vasthouden = alleen pauze
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    go(e.clientX - r.left < r.width * 0.3 ? -1 : 1)
  }

  const slide = slides[i]
  return createPortal(
    <div className="wr-root" role="dialog" aria-label={`ING Wrapped ${year}`}>
      <div className={`wr-phone tone-${slide?.tone || 'orange'}`}>
        <div className="wr-progress">
          {slides.map((_, k) => (
            <div key={k} className="wr-seg"><div style={{ width: k < i ? '100%' : k === i ? `${Math.min(100, elapsed / SLIDE_MS * 100)}%` : '0%' }} /></div>
          ))}
        </div>
        <div className="wr-top">
          <span>ING Wrapped {year}</span>
          {slides.length > 0 && i < last && (
            <button onClick={() => setPaused(p => !p)} aria-label={paused ? 'Verder' : 'Pauze'}>{paused ? <Play size={16} /> : <Pause size={16} />}</button>
          )}
          <button onClick={onClose} aria-label="Sluiten"><X size={18} /></button>
        </div>

        {!data && !error && <div className="wr-body wr-center"><div className="wr-spin" /><p className="wr-lead">Je jaar wordt opgeteld…</p></div>}
        {error && <div className="wr-body wr-center"><p className="wr-lead">Kon je ING-gegevens niet laden.</p><p className="wr-small">{error}</p></div>}
        {data && data.txCount === 0 && <div className="wr-body wr-center"><p className="wr-lead">Nog geen ING-transacties in {year}.</p></div>}

        {slide && data && data.txCount > 0 && (
          <>
            <div key={slide.id} className="wr-body" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { held.current = null; setPaused(false) }}>
              {slide.body}
            </div>
            {i === last && (
              <div className="wr-actions">
                <button onClick={() => { setI(0); setElapsed(0) }}><RotateCcw size={15} /> Opnieuw</button>
                <button className="is-primary" onClick={onClose}>Klaar</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
