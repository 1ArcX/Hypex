import React, { Suspense, lazy, useState } from 'react'
import { WATCH, fmtPrice, symbolLabel } from './useTradingLive'

// Trading → Grafiek: de eigen Hypex-grafiek (chart/ChartView, candles van de prijs-agent, bewaarde tekeningen,
// lijn → alert). De gratis TradingView-embed blijft als reserve (geen tekeningen bewaard; TVC:DXY mag daar niet).
const ChartView = lazy(() => import('./chart/ChartView'))

export default function ChartTab({ live, riskBase, riskPct, window, news }) {
  const [tv, setTv] = useState(() => { try { return localStorage.getItem('trading_chart_tv') === '1' } catch { return false } })
  const toggle = (v) => { setTv(v); try { localStorage.setItem('trading_chart_tv', v ? '1' : '0') } catch { /* */ } }
  return (
    <>
      <div className="hc-switch">
        <button type="button" className={!tv ? 'is-on' : ''} onClick={() => toggle(false)}>Hypex-grafiek</button>
        <button type="button" className={tv ? 'is-on' : ''} onClick={() => toggle(true)}>TradingView</button>
      </div>
      {tv ? <TvEmbed live={live} />
        : <Suspense fallback={<p className="t-meta">Grafiek laden…</p>}><ChartView live={live} riskBase={riskBase} riskPct={riskPct} window={window} news={news} onFallback={() => toggle(true)} /></Suspense>}
    </>
  )
}

const TV_SYMBOL = { DXY: 'CAPITALCOM:DXY', EURUSD: 'FX:EURUSD', GBPUSD: 'FX:GBPUSD', EURGBP: 'FX:EURGBP', XAUUSD: 'OANDA:XAUUSD', NAS100: 'OANDA:NAS100USD' }
const TFS = [['M15', '15'], ['M30', '30'], ['H1', '60'], ['H4', '240'], ['D', 'D'], ['W', 'W'], ['M', 'M']]
const SYM_KEY = 'trading_tv_symbol'
const TF_KEY = 'trading_tv_tf'
const read = (k, d) => { try { return localStorage.getItem(k) || d } catch { return d } }
const write = (k, v) => { try { localStorage.setItem(k, v) } catch { /* */ } }

function TvEmbed({ live }) {
  const [sym, setSym] = useState(() => read(SYM_KEY, 'DXY'))
  const [tf, setTf] = useState(() => read(TF_KEY, '15'))
  const src = `https://s.tradingview.com/widgetembed/?symbol=${encodeURIComponent(TV_SYMBOL[sym] || sym)}&interval=${tf}`
    + '&hidesidetoolbar=0&symboledit=1&saveimage=0&toolbarbg=1a1a1a&theme=dark&style=1&withdateranges=1'
    + `&timezone=${encodeURIComponent('Europe/Amsterdam')}&locale=nl_NL`
  return (
    <div className="tr-chart">
      <div className="tr-chart-bar">
        <div className="tr-seg" role="tablist" aria-label="Instrument">
          {WATCH.map(s => (
            <button key={s} type="button" role="tab" aria-selected={sym === s} className={sym === s ? 'is-on' : ''} onClick={() => { setSym(s); write(SYM_KEY, s) }}>
              {s}{live.online && live.prices[s]?.b != null && <small className="tnum">{fmtPrice(s, live.prices[s].b)}</small>}
            </button>
          ))}
        </div>
        <div className="tr-seg" role="tablist" aria-label="Timeframe">
          {TFS.map(([label, v]) => (
            <button key={v} type="button" role="tab" aria-selected={tf === v} className={tf === v ? 'is-on' : ''} onClick={() => { setTf(v); write(TF_KEY, v) }}>{label}</button>
          ))}
        </div>
      </div>
      <iframe key={src} className="tr-chart-frame" src={src} title={`Grafiek ${symbolLabel(sym)}`} allowFullScreen />
      <p className="t-meta" style={{ margin: 0 }}>
        Reserve-grafiek van TradingView: tekeningen worden hier niet bewaard en alerts zet je in de Hypex-grafiek of de tab Alerts.
        {sym === 'DXY' && ' DXY komt hier van Capital.com (TVC:DXY mag niet in een embed); je alerts gebruiken DXY berekend uit MT5.'}
      </p>
    </div>
  )
}
