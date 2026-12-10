import { useId, useState } from 'react'

// Porsche 911 GT3 (zijaanzicht, neus naar links), zelf getekend in SVG: mat donkere lak met lichtranden, getinte ramen,
// velgen met rode remklauwen, zwanenhals-vleugel. De voortgang "spuit" de auto van voor naar achter in de accentkleur.
// Ligt er een eigen foto in public/brand/porsche.webp, dan wordt die gebruikt (grijs → kleur met de voortgang).

const GROUND = 262
const FW = { x: 190, y: 205, r: 56 } // voorwiel
const RW = { x: 578, y: 205, r: 57 } // achterwiel

const BODY = [
  'M60 240 C44 236 37 222 40 207 C42 196 50 190 64 186',
  'C92 178 120 160 152 152 C172 147 188 146 206 147 C232 148 258 145 282 138',
  'C304 131 332 104 370 81 C396 67 426 61 456 62 C520 65 578 90 628 118',
  'C652 132 674 140 702 144 C730 148 749 157 755 170 L761 201 C763 218 761 232 753 240',
  'L640 240 A62 62 0 1 0 516 240 L252 240 A62 62 0 1 0 128 240 Z',
].join(' ')
const TOPLINE = 'M64 186 C92 178 120 160 152 152 C172 147 188 146 206 147 C232 148 258 145 282 138 C304 131 332 104 370 81 C396 67 426 61 456 62 C520 65 578 90 628 118 C652 132 674 140 702 144 C730 148 749 157 755 170'
const GLASS = 'M306 137 C330 113 354 94 380 82 C402 72 428 68 456 69 C505 72 548 88 586 108 C594 113 591 121 580 123 L318 141 C306 142 302 140 306 137 Z'
const WING = 'M636 93 L766 85 C772 85 774 90 769 93 L642 102 Z'

const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  const p = (a: number) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)]
  const [x0, y0] = p(a0), [x1, y1] = p(a1)
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

function Wheel({ x, y, r, rimId }: { x: number; y: number; r: number; rimId: string }) {
  const rim = r * 0.74
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#0a0a0b" />
      <circle cx={x} cy={y} r={r - 3} fill="none" stroke="#1d1d20" strokeWidth="2" />
      <circle cx={x} cy={y} r={rim} fill={`url(#${rimId})`} />
      {/* remschijf + rode remklauw */}
      <circle cx={x} cy={y} r={rim * 0.78} fill="none" stroke="#2a2a2e" strokeWidth={rim * 0.3} />
      <path d={arc(x, y, rim * 0.74, 200, 255)} fill="none" stroke="#c4242c" strokeWidth={rim * 0.24} strokeLinecap="round" />
      {[0, 72, 144, 216, 288].map(a => (
        <g key={a} transform={`rotate(${a + 18} ${x} ${y})`}>
          <path d={`M${x - 2.6} ${y - rim * 0.18} L${x - 5.5} ${y - rim * 0.97} L${x - 0.6} ${y - rim * 0.97} L${x - 0.2} ${y - rim * 0.18} Z`} fill="#3a3a40" />
          <path d={`M${x + 2.6} ${y - rim * 0.18} L${x + 5.5} ${y - rim * 0.97} L${x + 0.6} ${y - rim * 0.97} L${x + 0.2} ${y - rim * 0.18} Z`} fill="#2c2c31" />
        </g>
      ))}
      <circle cx={x} cy={y} r={rim} fill="none" stroke="#45454c" strokeWidth="1.5" />
      <circle cx={x} cy={y} r={rim * 0.2} fill="#1a1a1d" stroke="#55555c" strokeWidth="1.2" />
      <circle cx={x} cy={y} r={rim * 0.07} fill="#c4242c" />
    </g>
  )
}

export function PorscheCar({ pct = 0, className = '' }: { pct?: number; className?: string }) {
  const id = useId().replace(/:/g, '')
  const p = Math.max(0, Math.min(100, pct))
  const paintX = 36 + (728 * p) / 100
  return (
    <svg viewBox="0 0 800 290" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`body-${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#3b3b41" /><stop offset=".35" stopColor="#24242a" /><stop offset=".7" stopColor="#17171b" /><stop offset="1" stopColor="#0d0d10" />
        </linearGradient>
        <linearGradient id={`paint-${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity=".95" /><stop offset=".45" stopColor="var(--accent)" stopOpacity=".75" /><stop offset="1" stopColor="var(--accent)" stopOpacity=".35" />
        </linearGradient>
        <linearGradient id={`sheen-${id}`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".45" stopColor="#fff" stopOpacity=".07" /><stop offset=".6" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`glass-${id}`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#4a4f58" /><stop offset=".4" stopColor="#1a1c21" /><stop offset=".55" stopColor="#2b2f37" /><stop offset="1" stopColor="#0c0d10" />
        </linearGradient>
        <radialGradient id={`rim-${id}`} cx=".45" cy=".4" r=".7"><stop offset="0" stopColor="#2e2e33" /><stop offset="1" stopColor="#101012" /></radialGradient>
        <radialGradient id={`shadow-${id}`} cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#000" stopOpacity=".75" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        <clipPath id={`clip-${id}`}><rect x="0" y="0" width={p > 0 ? paintX : 0} height="290" /></clipPath>
      </defs>

      {/* schaduw + wielkasten */}
      <ellipse cx="400" cy={GROUND} rx="390" ry="16" fill={`url(#shadow-${id})`} />
      <circle cx={FW.x} cy={FW.y} r="62" fill="#050506" />
      <circle cx={RW.x} cy={RW.y} r="62" fill="#050506" />

      {/* carrosserie: mat donker, dan de accentlak tot de voortgang */}
      <path d={BODY} fill={`url(#body-${id})`} />
      <g clipPath={`url(#clip-${id})`}><path d={BODY} fill={`url(#paint-${id})`} /></g>
      <path d={BODY} fill={`url(#sheen-${id})`} />
      <path d="M228 184 C300 178 420 172 520 168 C580 166 640 164 700 160" fill="none" stroke="#fff" strokeOpacity=".09" strokeWidth="1.4" />
      <path d={TOPLINE} fill="none" stroke="#fff" strokeOpacity=".32" strokeWidth="1.6" />

      {/* ramen */}
      <path d={GLASS} fill={`url(#glass-${id})`} stroke="#000" strokeOpacity=".6" strokeWidth="2" />
      <path d="M470 70 L462 132 L478 131 L486 72 Z" fill="#141418" />
      <path d="M330 128 C350 110 370 96 392 86" fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth="2" strokeLinecap="round" />

      {/* deur, greep, dorpel, spiegel */}
      <path d="M318 142 C312 170 310 205 314 236 M462 132 C470 160 478 200 482 236" fill="none" stroke="#000" strokeOpacity=".55" strokeWidth="1.6" />
      <path d="M436 158 L466 157" stroke="#000" strokeOpacity=".6" strokeWidth="3" strokeLinecap="round" />
      <path d="M252 238 L516 238" stroke="#000" strokeOpacity=".8" strokeWidth="5" />
      <path d="M256 232 L512 232" stroke="#fff" strokeOpacity=".08" strokeWidth="1.2" />
      <path d="M296 134 C300 124 314 120 326 122 C330 126 328 134 320 137 Z" fill="#1c1c21" stroke="#fff" strokeOpacity=".2" strokeWidth="1" />

      {/* voorkant: koplamp, bumper-inlaat, splitter */}
      <ellipse cx="104" cy="168" rx="20" ry="10" transform="rotate(-14 104 168)" fill="#0e0f12" stroke="#fff" strokeOpacity=".35" strokeWidth="1.2" />
      <ellipse cx="100" cy="169" rx="9" ry="5" transform="rotate(-14 100 169)" fill="#dfe7ef" fillOpacity=".9" />
      <path d="M48 214 L92 208 L96 226 L52 230 Z" fill="#08080a" />
      <path d="M42 241 L126 239" stroke="#050506" strokeWidth="4" strokeLinecap="round" />

      {/* achterkant: lichtstreep, diffuser */}
      <path d="M704 145 C728 149 746 157 752 166" fill="none" stroke="#e0262f" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M690 236 L752 236 L756 244 L686 244 Z" fill="#08080a" />

      {/* GT3-vleugel met zwanenhals-steunen */}
      <path d="M684 94 C688 108 694 124 700 144" fill="none" stroke="#141418" strokeWidth="7" strokeLinecap="round" />
      <path d="M730 91 C734 106 738 124 740 150" fill="none" stroke="#141418" strokeWidth="7" strokeLinecap="round" />
      <path d={WING} fill="#1b1b20" stroke="#fff" strokeOpacity=".28" strokeWidth="1.2" />
      <path d="M764 82 L770 104" stroke="#1b1b20" strokeWidth="4" strokeLinecap="round" />

      <Wheel x={FW.x} y={FW.y} r={FW.r} rimId={`rim-${id}`} />
      <Wheel x={RW.x} y={RW.y} r={RW.r} rimId={`rim-${id}`} />
    </svg>
  )
}

export const PorscheSilhouette = PorscheCar

const PHOTO = '/brand/porsche.webp'
// Foto: Daniel Lu, "Black Porsche 992 GT3 RS in Los Gatos" (Wikimedia Commons, CC BY-SA 4.0), achtergrond verwijderd.
export const PHOTO_CREDIT = { text: 'Foto: Daniel Lu · CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Black_Porsche_992_GT3_RS_in_Los_Gatos_dllu.jpg' }
export function PorscheArt({ pct = 0 }: { pct?: number }) {
  const [photo, setPhoto] = useState(true)
  const p = Math.max(0, Math.min(100, pct))
  if (!photo) return <PorscheCar pct={p} className="absolute pointer-events-none select-none porsche-mark" />
  return (
    <div className="porsche-photo" aria-hidden="true">
      <img src={PHOTO} alt="" className="is-base" onError={() => setPhoto(false)} draggable={false} />
      {p > 0 && <img src={PHOTO} alt="" className="is-fill" style={{ clipPath: `inset(0 ${100 - Math.max(p, 4)}% 0 0)` }} draggable={false} />}
    </div>
  )
}
