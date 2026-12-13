import React from 'react'
import { SMC_DEFAULT } from './lux'

// Instellingen van de SMC-indicator, ingedeeld zoals het instellingenvenster van de indicator.
const FILTERS = [['all', 'Alles'], ['bos', 'BOS'], ['choch', 'CHoCH']]

function Row({ label, k, s, set, children }) {
  return (
    <div className="smc-row">
      <label><input type="checkbox" checked={!!s[k]} onChange={e => set({ [k]: e.target.checked })} /> {label}</label>
      {children && <span className={s[k] ? '' : 'is-off'}>{children}</span>}
    </div>
  )
}
const Select = ({ value, options, onChange }) => (
  <select value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
)
const Count = ({ value, onChange }) => (
  <input type="number" min={1} max={20} value={value} onChange={e => onChange(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
)

export default function SmcSettings({ s, onChange }) {
  const set = (patch) => onChange({ ...s, ...patch })
  return (
    <div className="smc-pop" role="dialog" aria-label="Smart Money Concepts">
      <div className="smc-head">
        <label className="smc-main"><input type="checkbox" checked={s.on} onChange={e => set({ on: e.target.checked })} /> Smart Money Concepts</label>
        <button type="button" className="smc-reset" onClick={() => onChange({ ...SMC_DEFAULT })} title="Zet alles terug naar wat de cursus gebruikt">Standaard (cursus)</button>
      </div>
      <fieldset disabled={!s.on}>
        <h4>Algemeen</h4>
        <div className="smc-row"><span>Modus</span><Select value={s.mode} options={[['historical', 'Historisch'], ['present', 'Nu']]} onChange={v => set({ mode: v })} /></div>
        <div className="smc-row"><span>Stijl</span><Select value={s.style} options={[['colored', 'Kleur'], ['mono', 'Monochroom']]} onChange={v => set({ style: v })} /></div>

        <h4>Structuur</h4>
        <Row label="Interne structuur" k="internal" s={s} set={set}><Select value={s.internalFilter} options={FILTERS} onChange={v => set({ internalFilter: v })} /></Row>
        <Row label="Swing-structuur" k="swing" s={s} set={set}><Select value={s.swingFilter} options={FILTERS} onChange={v => set({ swingFilter: v })} /></Row>
        <Row label="Swing-punten (HH/HL/LH/LL)" k="swingLabels" s={s} set={set} />
        <Row label="Strong/Weak High/Low" k="strongWeak" s={s} set={set} />

        <h4>Order blocks</h4>
        <Row label="Interne order blocks" k="iob" s={s} set={set}><Count value={s.iobCount} onChange={v => set({ iobCount: v })} /></Row>
        <Row label="Swing order blocks" k="sob" s={s} set={set}><Count value={s.sobCount} onChange={v => set({ sobCount: v })} /></Row>

        <h4>Liquiditeit &amp; gaps</h4>
        <Row label="Gelijke toppen/bodems (EQH/EQL)" k="eq" s={s} set={set} />
        <Row label="Fair value gaps" k="fvg" s={s} set={set} />

        <h4>Hoogtes &amp; laagtes</h4>
        <Row label="Vorige dag (PDH/PDL)" k="pdl" s={s} set={set} />
        <Row label="Vorige week (PWH/PWL)" k="pwl" s={s} set={set} />
        <Row label="Vorige maand (PMH/PML)" k="pml" s={s} set={set} />

        <h4>Zones</h4>
        <Row label="Premium / Discount" k="pd" s={s} set={set} />

        <h4>Hypex</h4>
        <Row label="Mijn model 1–5" k="model" s={s} set={set} />
        <Row label="Sweeps (✕)" k="sweeps" s={s} set={set} />
        <Row label="Sessies (Asia/London)" k="sessions" s={s} set={set} />
        <Row label="Maandag high/low" k="monday" s={s} set={set} />
      </fieldset>
      <p className="t-meta">Berekend uit de candles van dit timeframe. Alleen markeringen, geen signalen: of iets een setup is, beslis jij. FVG's staan bewust aan (bij de indicator standaard uit); interne structuur, order blocks, Strong/Weak en Premium/Discount staan standaard uit.</p>
    </div>
  )
}
