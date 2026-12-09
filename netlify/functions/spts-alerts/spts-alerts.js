// SPTS-meldingen (main quest klaar / groeit niet / offline) als pushmelding versturen.
// Aangeroepen door Supabase pg_cron (add_spts_control.sql), alleen als er een onverzonden melding in spts_alerts staat.

const webpush = require('web-push')
const { createClient } = require('@supabase/supabase-js')

const rawEmail = process.env.VAPID_EMAIL || 'admin@example.com'
if (process.env.VAPID_PUBLIC_KEY) webpush.setVapidDetails(rawEmail.startsWith('mailto:') ? rawEmail : `mailto:${rawEmail}`, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

const STALE_MS = 30 * 60 * 1000 // ouder dan 30 min (cron lag stil) = niet meer sturen, wel afsluiten
const ICON = { quest: '✅', idle: '⚠️', offline: '🔌' }

async function run() {
  const { data: due, error } = await supabase.from('spts_alerts').select('*').is('sent_at', null).order('id').limit(30)
  if (error) { console.error('[spts-alerts]', error.message); return { statusCode: 500 } }
  if (!due?.length) return { statusCode: 200, body: '{"sent":[]}' }
  // Eerst afsluiten zodat een trage push nooit dubbel gaat
  await supabase.from('spts_alerts').update({ sent_at: new Date().toISOString() }).in('id', due.map(a => a.id))
  const subsByUser = {}
  const sent = []
  for (const a of due) {
    if (Date.now() - new Date(a.created_at).getTime() > STALE_MS) continue
    subsByUser[a.owner] ||= (await supabase.from('push_subscriptions').select('id, subscription').eq('user_id', a.owner)).data || []
    for (const sub of subsByUser[a.owner]) {
      try {
        await webpush.sendNotification(sub.subscription, JSON.stringify({
          title: `${ICON[a.kind] || '🎮'} ${a.title}`,
          body: a.body,
          tag: `spts-${a.roblox_user_id}-${a.kind}`,
          renotify: true,
          url: `/?page=spts&spts=${a.roblox_user_id}`,
        }))
      } catch (e) {
        console.error('[spts-alerts] push', sub.id, e.statusCode, e.message)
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
