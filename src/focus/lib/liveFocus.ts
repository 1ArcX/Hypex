// Hypex Live in Focus: Claude noemt een vak (id, naam of code) en onderdelen (onderwerp, datum, sessie) om op te lichten.
import type { Course } from '../types'

const norm = (x: unknown) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Vak bij id, naam of code (ook "MIC2" in "Microcontrollers 2 [MIC2]"). */
export function findLiveCourse(courses: Course[], v: unknown): Course | null {
  const w = norm(v)
  if (!w) return null
  return courses.find(c => c.id === v)
    || courses.find(c => norm(c.name) === w || norm(c.code) === w)
    || courses.find(c => (c.code && w.includes(norm(c.code))) || norm(c.name).includes(w) || w.includes(norm(c.name)))
    || null
}

export const FOCUS_FLASH_MS = 12000

/** Licht `keys` (id of naam) op in het Focus-vlak voor dit vak? */
export function focusHot(flash: any, course: Course | undefined, ...keys: unknown[]): boolean {
  if (!flash || flash.area !== 'focus' || Date.now() - flash.at > FOCUS_FLASH_MS) return false
  if (flash.course && course && findLiveCourse([course], flash.course) !== course) return false
  const want = new Set((flash.keys || []).map(norm))
  return keys.some(k => k != null && k !== '' && want.has(norm(k)))
}
