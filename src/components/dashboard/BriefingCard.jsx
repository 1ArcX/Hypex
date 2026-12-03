import { useEffect, useState } from 'react'
import { Sun, X } from 'lucide-react'
import { supabase } from '../../supabaseClient'
import { Card, CardHeader, IconButton } from '../ui'
import { todayISO } from '../../utils/recurrence'

// Ochtendbriefing van Atlas (atlas-rhythm schrijft hem in app_cache `atlas_briefing:<uid>`):
// bovenaan het dashboard tot je hem wegklikt, zodat tikken op de melding ook iets laat zien.
const DISMISS_KEY = 'briefing_dismissed'

export default function BriefingCard({ userId }) {
  const [b, setB] = useState(null)
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(DISMISS_KEY) === todayISO() } catch { return false } })
  useEffect(() => {
    if (!userId || hidden) return
    let off = false
    supabase.from('app_cache').select('data').eq('key', `atlas_briefing:${userId}`).maybeSingle()
      .then(({ data }) => { if (!off && data?.data?.day === todayISO()) setB(data.data) })
    return () => { off = true }
  }, [userId, hidden])
  if (!b || hidden) return null
  const close = () => { setHidden(true); try { localStorage.setItem(DISMISS_KEY, todayISO()) } catch { /* */ } }
  return (
    <Card glow="accent" className="briefing-card">
      <CardHeader icon={Sun} title={b.title || 'Ochtendbriefing'} action={<IconButton label="Briefing verbergen" onClick={close}><X size={15} /></IconButton>} />
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{b.body}</p>
      {b.bericht && (
        <blockquote className="briefing-quote">
          <span className="t-meta">Van jezelf, gisteren</span>
          “{b.bericht}”
        </blockquote>
      )}
      {b.quote?.text && (
        <blockquote className="briefing-quote">
          “{b.quote.text}” <span className="t-meta">— {b.quote.door}</span>
        </blockquote>
      )}
    </Card>
  )
}
