// Trading-meldingen (prijsalert, handelsvenster, rood nieuws, inactiviteit, prijs-agent offline) als pushmelding.
// Aangeroepen door Supabase (add_trading_live.sql): direct door een trigger op trading_alert_events, met pg_cron als vangnet.
// Dus alleen als er echt iets te melden is.

const webpush = require('web-push')
const { createClient } = require('@supabase/supabase-js')

const rawEmail = process.env.VAPID_EMAIL || 'admin@example.com'
if (process.env.VAPID_PUBLIC_KEY) webpush.setVapidDetails(rawEmail.startsWith('mailto:') ? rawEmail : `mailto:${rawEmail}`, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

const STALE_MS = 30 * 60 * 1000 // ouder dan 30 min = niet meer sturen (een oude prijsalert is misleidend), wel afsluiten
const STICKY = new Set(['price', 'news', 'offline']) // blijft staan tot je hem wegtikt

async function askDecision(eventId) {
  const { data, error } = await supabase.from('decisions').select('duplicate_of, choice').eq('alert_event_id', eventId).maybeSingle()
  return !error && !!data && data.duplicate_of == null && data.choice == null
}

async function run() {
  const { data: due, error } = await supabase.from('trading_alert_events').select('*').is('sent_at', null).order('id').limit(30)
  if (error) { console.error('[trading-alerts]', error.message); return { statusCode: 500 } }
  if (!due?.length) return { statusCode: 200, body: '{"sent":[]}' }
  // Eerst afsluiten (alleen rijen die nog open zijn) zodat een gelijktijdige aanroep niets dubbel stuurt
  const { data: claimed } = await supabase.from('trading_alert_events').update({ sent_at: new Date().toISOString() })
    .in('id', due.map(a => a.id)).is('sent_at', null).select('id')
  const mine = new Set((claimed || []).map(c => c.id))
  const subsByUser = {}
  const sent = []
  for (const a of due) {
    if (!mine.has(a.id)) continue
    if (Date.now() - new Date(a.created_at).getTime() > STALE_MS) continue
    subsByUser[a.user_id] ||= (await supabase.from('push_subscriptions').select('id, subscription').eq('user_id', a.user_id)).data || []
    // Prijsalert met een open beslissing (add_trading_decisions.sql) → melding opent /beslissing/<id>; zelfde idee vandaag = niet opnieuw vragen
    const ask = a.kind === 'price' ? await askDecision(a.id) : false
    for (const sub of subsByUser[a.user_id]) {
      try {
        await webpush.sendNotification(sub.subscription, JSON.stringify({
          title: a.title,
          body: ask ? `${a.body}\nTik om je beslissing vast te leggen` : a.body,
          tag: a.kind === 'price' ? `trade-${a.alert_id || a.id}` : `trade-${a.kind}`,
          renotify: true,
          sticky: STICKY.has(a.kind),
          url: ask ? `/beslissing/${a.id}` : '/?page=trading&tab=alerts',
          ...(ask ? { actions: [{ action: 'take', title: 'Neem' }, { action: 'pass', title: 'Pass' }] } : {}),
        }), { urgency: 'high', TTL: 15 * 60 })
      } catch (e) {
        console.error('[trading-alerts] push', sub.id, e.statusCode, e.message)
        if (e.statusCode === 410 || e.statusCode === 404) await supabase.from('push_subscriptions').delete().eq('id', sub.id)
      }
    }
    sent.push(a.id)
  }
  return { statusCode: 200, body: JSON.stringify({ sent }) }
}

exports.handler = async (event) => {
  if (!process.env.CRON_SECRET || event.headers['x-cron-secret'] !== process.env.CRON_SECRET) return { statusCode: 401 }
  return run()
}
