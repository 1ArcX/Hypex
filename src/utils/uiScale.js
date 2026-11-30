// Interfaceschaal per apparaat (Instellingen → Navigatie → Schaal). Alleen in de desktop-app: die zoomt
// de hele webview zoals Ctrl + − in een browser (viewport en vh schalen mee). 75% op een 1080p-scherm
// geeft dezelfde indeling als 100% op 1440p. In een browser gebruik je gewoon Ctrl + − / Ctrl + 0.
const KEY = 'ui_scale'
export const UI_SCALES = [1, 0.9, 0.8, 0.75]

export const canNativeZoom = () => typeof window !== 'undefined' && typeof window.__hypexSetZoom === 'function'

export function getUiScale() {
  try { const v = Number(localStorage.getItem(KEY)); return UI_SCALES.includes(v) ? v : 1 } catch { return 1 }
}

export function applyUiScale(v = getUiScale()) {
  if (!canNativeZoom()) return
  Promise.resolve(window.__hypexSetZoom(v)).catch(e => console.warn('[schaal]', e))
}

export function setUiScale(v) {
  try { localStorage.setItem(KEY, String(v)) } catch {}
  applyUiScale(v)
}
