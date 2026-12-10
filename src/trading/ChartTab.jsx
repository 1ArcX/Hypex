import React, { useState } from 'react'
import { WATCH, fmtPrice, symbolLabel } from './useTradingLive'

// Trading → Grafiek (fase 5a): tijdelijk de gratis TradingView-embed (live data, eigen tekentools, maar tekeningen
// worden niet bewaard en er zijn geen alerts). Fase 5b vervangt dit door een eigen grafiek met bewaarde tekeningen.

const TV_SYMBOL = { DXY: 'TVC:DXY', EURUSD: 'FX:EURUSD', GBPUSD: 'FX:GBPUSD', EURGBP: 'FX:EURGBP', XAUUSD: 'OANDA:XAUUSD', NAS100: 'OANDA:NAS100USD' }
const TFS = [['M15', '15'], ['M30', '30'], ['H1', '60'], ['H4', '240'], ['D', 'D'], ['W', 'W'], ['M', 'M']]
const SYM_KEY = 'trading_chart_symbol'
const TF_KEY = 'trading_chart_tf'
const read = (k, d) => { try { return localStorage.getItem(k) || d } catch { return d } }
const write = (k, v) => { try { localStorage.setItem(k, v) } catch { /* */ } }

export default function ChartTab({ live }) {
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
        Tijdelijke grafiek: tekeningen worden hier niet bewaard. Zet je levels als alert in de tab Alerts.
        {sym === 'DXY' && ' Hier is DXY de echte index (TVC); je alerts gebruiken DXY berekend uit MT5, die kan een paar punten afwijken.'}
      </p>
    </div>
  )
}
