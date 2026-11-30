// Hypex Live: onderdelen op het scherm aanwijzen op hun zichtbare naam (kaarttitel, label, tab), zonder dat elk
// onderdeel een eigen code nodig heeft. Claude geeft bv. "De dag in uren", "Prognose" of "Werkuren" mee.

const SKIP = '.hx-sidebar, .hx-topbar, .hx-nav-wrap, .hl-root, [role="dialog"]'
const norm = (s) => (s || '').toLowerCase().replace(/[·•]/g, ' ').replace(/\s+/g, ' ').trim()
const visible = (el) => {
  if (!el || !el.getClientRects().length) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}
const wait = (ms) => new Promise(r => setTimeout(r, ms))

/** Elementen waarvan de eigen tekst bij het label past (exact eerst, dan "begint met", dan "bevat"). */
function findByText(label, selector = null) {
  const want = norm(label)
  if (!want) return []
  const root = document.getElementById('root') || document.body
  const hits = []
  if (selector) {
    for (const el of root.querySelectorAll(selector)) {
      if (el.closest(SKIP) || !visible(el)) continue
      const t = norm(el.textContent)
      if (t === want) hits.push([0, el])
      else if (t.startsWith(want) && t.length <= want.length + 12) hits.push([1, el])
    }
  } else {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = norm(n.nodeValue)
      if (!t || !t.includes(want)) continue
      const el = n.parentElement
      if (!el || el.closest(SKIP) || !visible(el)) continue
      const own = norm(el.textContent)
      if (own.length > want.length + 40) continue // lange lap tekst: geen titel
      hits.push([own === want ? 0 : own.startsWith(want) ? 1 : 2, el])
    }
  }
  return hits.sort((a, b) => a[0] - b[0]).map(h => h[1])
}

/** Dichtstbijzijnde "kaart" rond een titel: element met afgeronde hoeken en achtergrond/rand, niet het hele scherm. */
function boxFor(el) {
  const area = window.innerWidth * window.innerHeight
  for (let cur = el, i = 0; cur && cur !== document.body && i < 12; cur = cur.parentElement, i++) {
    if (cur.classList?.contains('card') || cur.classList?.contains('ing-card')) return cur
    const r = cur.getBoundingClientRect()
    if (r.width < 70 || r.height < 36 || r.width * r.height > area * 0.6) continue
    const cs = getComputedStyle(cur)
    const bg = cs.backgroundColor
    const hasBg = bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)
    const hasBorder = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none'
    if (parseFloat(cs.borderTopLeftRadius) > 0 && (hasBg || hasBorder)) return cur
  }
  return el
}

let clearTimer = null
export function clearSpotlight() {
  clearTimeout(clearTimer)
  document.querySelectorAll('.hl-focus').forEach(e => e.classList.remove('hl-focus'))
}

/** Onderdelen oplichten (en de eerste in beeld scrollen). Probeert even opnieuw zolang een pagina nog laadt. */
export async function spotlight(labels, { duration = 6000, tries = 16 } = {}) {
  const list = (Array.isArray(labels) ? labels : [labels]).filter(Boolean)
  if (!list.length) return 0
  clearSpotlight()
  let boxes = []
  for (let i = 0; i < tries; i++) {
    boxes = list.map(l => findByText(l)[0]).filter(Boolean).map(boxFor)
    if (boxes.length === list.length) break
    await wait(200)
  }
  boxes = [...new Set(boxes)]
  boxes.forEach(b => { b.classList.remove('hl-focus'); void b.offsetWidth; b.classList.add('hl-focus') })
  boxes[0]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  clearTimer = setTimeout(clearSpotlight, duration)
  return boxes.length
}

/** Een tab/knop met deze tekst aanklikken (bv. "Enveloppen", "Jaar", "Week", "Geschiedenis"). */
export async function clickTab(label, { tries = 16 } = {}) {
  for (let i = 0; i < tries; i++) {
    const el = findByText(label, '[role="tab"], button, a')[0]
    if (el) { el.click(); return true }
    await wait(200)
  }
  return false
}
