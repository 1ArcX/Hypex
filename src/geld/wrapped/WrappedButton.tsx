import { ChevronRight } from 'lucide-react'
import LionMark from '../../components/dashboard/LionMark'
import './wrapped.css'

/** Knop die ING Wrapped opent (Jaar-tab, en op Home in december/januari). */
export function WrappedButton({ year, onOpen, className = '' }: { year: number; onOpen: () => void; className?: string }) {
  return (
    <button className={`wr-entry ${className}`} onClick={onOpen}>
      <LionMark className="wr-lion-sm" style={undefined} />
      <div>
        <b>ING Wrapped {year}</b>
        <span>Je jaar in geld, zoals Spotify Wrapped</span>
      </div>
      <span className="wr-entry-go"><ChevronRight size={18} /></span>
    </button>
  )
}

/** Welk jaar Home laat zien: in december het lopende jaar, in januari het vorige. Anders geen knop. */
export function homeWrappedYear(d = new Date()): number | null {
  if (d.getMonth() === 11) return d.getFullYear()
  if (d.getMonth() === 0) return d.getFullYear() - 1
  return null
}
