import React, { useEffect, useState } from 'react'

// Kleine orb (Sidebar "Atlas", mobiele header, oude Jarvis-HUD). Kleur = accent buiten de Jarvis-HUD (live.css .hl-orb).
export function LiveOrb({ size = 44, pulse = 0, status, phase = 'idle', level = 0 }) {
  const [hit, setHit] = useState(false)
  useEffect(() => {
    if (!pulse) return
    setHit(true)
    const t = setTimeout(() => setHit(false), 900)
    return () => clearTimeout(t)
  }, [pulse])
  const coreScale = phase === 'listening' || phase === 'speaking' ? (1 + level * 0.55).toFixed(3) : undefined
  return (
    <span
      className={`hl-orb${hit ? ' is-hit' : ''}${status === 'connected' || phase !== 'idle' ? '' : ' is-idle'} is-p-${phase}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100">
        <circle className="hl-orb-r1" cx="50" cy="50" r="46" />
        <circle className="hl-orb-r2" cx="50" cy="50" r="36" />
        <circle className="hl-orb-r3" cx="50" cy="50" r="27" />
        <circle
          className="hl-orb-core"
          cx="50"
          cy="50"
          r="15"
          style={coreScale ? { transform: `scale(${coreScale})` } : undefined}
        />
      </svg>
    </span>
  )
}
