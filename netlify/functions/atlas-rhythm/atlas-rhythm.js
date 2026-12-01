// Atlas-dagritme: ochtendbriefing en avondafsluiting als pushmelding (Hypex Motivation, fase 2).
// Aangeroepen door Supabase pg_cron (add_atlas_rhythm.sql), alleen als er een melding aan de beurt is.
// Tekst uit de Atlas-briefing (geld-mcp/atlas.js getContext) + vaste sjablonen: geen AI-aanroep, dus gratis.

const webpush = require('web-push')
const { createClient } = require('@supabase/supabase-js')
const atlas = require('../geld-mcp/atlas')
const { helpers: H } = require('../geld-mcp/planner')

const rawEmail = process.env.VAPID_EMAIL || 'admin@example.com'
if (process.env.VAPID_PUBLIC_KEY) webpush.setVapidDetails(rawEmail.startsWith('mailto:') ? rawEmail : `mailto:${rawEmail}`, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

const WINDOW_MIN = 180 // later ontdekt (bv. net ingesteld) → niet meer sturen, alleen als gedaan markeren
const hm = (t) => String(t || '').slice(0, 5)
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

const GENERIC = [
  'Kleine stappen, elke dag — zo komt die Porsche dichterbij.',
  'Amerika wacht niet. Maak er vandaag een goede dag van.',
  'Lock in. Jij bepaalt hoe deze dag gaat.',
  'Wat je vandaag doet, betaalt zich later uit.',
  'Eén goede dag tegelijk. Vandaag is er weer een.',
]

/** Eén motiverende zin uit de situatie (sjablonen, geen AI). */
function motivation(ctx, today) {
  const sig = (ctx.signalen || []).map(x => x.s)
  const y = sig.find(s => s.startsWith('Gisteren:')) || ''
  const m = y.match(/(\d+) taken af, routines (\d+)\/(\d+)/)
  const exam = sig.find(s => /^(Tentamen|Toets)/.test(s))
  const sport = sig.find(s => /niet gesport/.test(s))
  const postponed = sig.find(s => /verschoven/.test(s))
  if (postponed) return 'Wat je blijft verschuiven, wordt alleen maar zwaarder. Vandaag gewoon doen.'
  if (exam) return 'Nu een uur leren scheelt straks stampen. Focus.'
  if (m && Number(m[1]) === 0 && Number(m[2]) === 0) return 'Gisteren liep niet lekker — vandaag lock-in. Elke dag telt richting die Porsche.'
  if (sport) return 'Die fysiek bouwt zich niet vanzelf. Vandaag even trainen.'
  if (m && Number(m[1]) >= 5) return `Gisteren ${m[1]} taken af — lekker bezig. Zo doorgaan.`
  return GENERIC[Number(today.replace(/-/g, '')) % GENERIC.length]
}

function morningText(ctx, today) {
  const nu = ctx.nu || {}
  const parts = []
  const v = nu.volgende
  if (v && !String(v.start).startsWith('morgen') && /^\d/.test(String(v.start))) parts.push(`Eerst ${v.title} om ${v.start}${v.vertrek ? ` (vertrek ${v.vertrek})` : ''}.`)
  const m = String(nu.vandaag_nog || '').match(/(\d+) agenda-items, (\d+) open taken/)
  if (m) parts.push(`${m[1]} afspraken, ${m[2]} taken.`)
  const top = (ctx.signalen || []).map(x => x.s).find(s => !s.startsWith('Gisteren:') && !/^Recap van gisteren/.test(s))
  if (top) parts.push(cut(top.split(' — ')[0], 90) + '.')
  parts.push(motivation(ctx, today))
  return parts.join(' ')
}

async function send(uid, payload) {
  const { data: subs } = await supabase.from('push_subscriptions').select('id, subscription').eq('user_id', uid)
  for (const sub of subs || []) {
    try { await webpush.sendNotification(sub.subscription, JSON.stringify(payload)) } catch (e) {
      console.error('[atlas-rhythm] push', sub.id, e.statusCode, e.message)
      if (e.statusCode === 410 || e.statusCode === 404) await supabase.from('push_subscriptions').delete().eq('id', sub.id)
    }
  }
}

async function run() {
  const today = H.todayLocal(), nowHM = H.localHM(Date.now()), nowMin = H.hmToMin(nowHM)
  const { data: rows, error } = await supabase.from('atlas_settings').select('*')
  if (error) { console.error('[atlas-rhythm]', error.message); return { statusCode: 500 } }
  const sent = []
  for (const s of rows || []) {
    for (const kind of ['briefing', 'evening']) {
      const at = hm(s[`${kind}_time`])
      if (!s[`${kind}_on`] || s[`last_${kind}`] === today || nowHM < at) continue
      await supabase.from('atlas_settings').update({ [`last_${kind}`]: today }).eq('user_id', s.user_id) // eerst markeren: nooit dubbel
      if (nowMin - H.hmToMin(at) > WINDOW_MIN) continue
      if (kind === 'briefing') {
        const ctx = await atlas.getContext(supabase, s.user_id)
        await send(s.user_id, { title: 'Goedemorgen Fachri ☀️', body: morningText(ctx, today), tag: 'atlas-briefing', url: '/?page=dashboard' })
      } else {
        const { data: recap } = await supabase.from('recaps').select('id').eq('user_id', s.user_id).eq('kind', 'day').eq('day', today).maybeSingle()
        if (recap) continue // al ingevuld
        const { count } = await supabase.from('task_completions').select('id', { count: 'exact', head: true }).eq('user_id', s.user_id).eq('day', today).eq('recurring', false)
        const ctx = await atlas.getContext(supabase, s.user_id)
        const open = Number((String(ctx.nu?.vandaag_nog || '').match(/(\d+) open taken/) || [])[1] || 0)
        await send(s.user_id, { title: 'Dag afsluiten 🌙', body: `Tijd voor je dagrecap: ${count || 0} taken af${open ? `, ${open} nog open` : ''}. Even afsluiten en morgen klaarzetten?`, tag: 'atlas-evening', url: '/?page=recap' })
      }
      sent.push(`${kind}:${s.user_id}`)
    }
  }
  return { statusCode: 200, body: JSON.stringify({ sent }) }
}

exports.handler = async (event) => {
  if (!process.env.CRON_SECRET || event.headers['x-cron-secret'] !== process.env.CRON_SECRET) return { statusCode: 401 }
  return run()
}
exports._t = { morningText, motivation }
