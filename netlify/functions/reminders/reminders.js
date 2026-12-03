// Herinneringen (Atlas set_reminder) als pushmelding versturen.
// Aangeroepen door Supabase pg_cron (add_reminders.sql), alleen als er een herinnering af moet.

const webpush = require('web-push')
const { createClient } = require('@supabase/supabase-js')

const rawEmail = process.env.VAPID_EMAIL || 'admin@example.com'
if (process.env.VAPID_PUBLIC_KEY) webpush.setVapidDetails(rawEmail.startsWith('mailto:') ? rawEmail : `mailto:${rawEmail}`, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

const PAGES = ['dashboard', 'taken', 'agenda', 'recap', 'focus', 'geld', 'notities', 'trading']
const STALE_MS = 6 * 3600 * 1000 // ouder dan 6 uur (bv. cron lag stil) = niet meer sturen, wel afsluiten

async function run() {
  const { data: due, error } = await supabase.from('reminders').select('*').is('sent_at', null).lte('at', new Date().toISOString()).order('at').limit(50)
  if (error) { console.error('[reminders]', error.message); return { statusCode: 500 } }
  const sent = []
  for (const r of due || []) {
    // Eerst afsluiten zodat een trage push nooit dubbel gaat
    await supabase.from('reminders').update({ sent_at: new Date().toISOString() }).eq('id', r.id)
    if (Date.now() - new Date(r.at).getTime() > STALE_MS) continue
    const page = r.task_id ? 'taken' : PAGES.includes(r.page) ? r.page : 'dashboard'
    const { data: subs } = await supabase.from('push_subscriptions').select('id, subscription').eq('user_id', r.user_id)
    for (const sub of subs || []) {
      try {
        await webpush.sendNotification(sub.subscription, JSON.stringify({ title: 'Herinnering ⏰', body: r.text, tag: `reminder-${r.id}`, renotify: true, url: `/?page=${page}${r.task_id ? `&task=${r.task_id}` : ''}` }))
      } catch (e) {
        console.error('[reminders] push', sub.id, e.statusCode, e.message)
        if (e.statusCode === 410 || e.statusCode === 404) await supabase.from('push_subscriptions').delete().eq('id', sub.id)
      }
    }
    sent.push(r.id)
  }
  return { statusCode: 200, body: JSON.stringify({ sent }) }
}

exports.handler = async (event) => {
  if (!process.env.CRON_SECRET || event.headers['x-cron-secret'] !== process.env.CRON_SECRET) return { statusCode: 401 }
  return run()
}
