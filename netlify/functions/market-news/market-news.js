// Forex Factory-weeknieuws in de gedeelde cache (app_cache.ff_week) verversen voor de Trading-tab.
// De app roept dit alleen aan als de cache ouder is dan 6 uur; loadNews haalt pas echt op als hij verouderd is.
// Geen gebruikersdata: het nieuws is openbaar.
const { createClient } = require('@supabase/supabase-js')
const { loadNews } = require('../geld-mcp/trading')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

exports.handler = async () => {
  try {
    const list = await loadNews(supabase)
    return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ count: list.length }) }
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) }
  }
}
