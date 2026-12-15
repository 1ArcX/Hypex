import { useState } from 'react'

export default function AtlasConnect({ session }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const params = new URLSearchParams(location.search)
  const connecting = params.has('client_id')

  async function submit(action) {
    setBusy(true)
    setMessage('')
    try {
      params.set('action', action)
      const res = await fetch('/atlas/oauth/consent', {
        method: 'POST', headers: { authorization: 'Bearer ' + session.access_token }, body: params,
      })
      const data = await res.json()
      if (res.ok && data.revoked) return setMessage('De toegang is ingetrokken.')
      if (res.ok && data.url && new URL(data.url).origin === 'https://chatgpt.com') return location.replace(data.url)
      setMessage(res.status === 403 ? 'Log in met het Hypex-account van de eigenaar.' : 'Koppelen lukt niet. Start de koppeling opnieuw vanuit ChatGPT.')
    } catch {
      setMessage('Geen verbinding met Hypex. Probeer het opnieuw.')
    } finally { setBusy(false) }
  }

  return (
    <main className="flex items-center justify-center p-6 overflow-y-auto" style={{ height: 'var(--app-height, 100dvh)', background: 'var(--bg-base)', color: 'var(--c-text)' }}>
      <section className="max-w-md space-y-5 my-auto">
        <p className="text-sm font-bold tracking-widest" style={{ color: 'var(--accent)' }}>HYPEX · ATLAS</p>
        <h1 className="text-2xl font-bold">{connecting ? 'ChatGPT toegang geven?' : 'Toegang van ChatGPT beheren'}</h1>
        <p className="break-all">{session.user.email}</p>
        <p>ChatGPT en Dot kunnen 30 dagen lang je agenda, taken, notities, Atlas-geheugen, herinneringen, studie, voeding, gewicht en dagrecaps lezen en wijzigen. Ook verwijderen en Hypex Live bedienen zijn mogelijk.</p>
        <p>Atlas kan banksaldi en transacties ophalen en je budget, uitgaven, handelsjournal en prijsalerts beheren. De koppeling kan geen geld overmaken of beursorders plaatsen.</p>
        <p>Je kunt de toegang eerder intrekken via /atlas/connect. Eerder gedeelde gegevens kunnen in ChatGPT blijven staan.</p>
        {connecting && <p>Geef alleen toestemming als je deze koppeling zelf vanuit ChatGPT bent gestart. Een eerdere koppeling op dit adres vervalt.</p>}
        <div className="flex flex-wrap gap-3">
          {connecting && <button disabled={busy} className="rounded-xl bg-indigo-600 text-white px-5 py-3" onClick={() => submit('approve')}>30 dagen toestaan</button>}
          <button disabled={busy} className="rounded-xl border px-5 py-3" onClick={() => submit(connecting ? 'deny' : 'revoke')}>{connecting ? 'Weigeren' : 'Toegang intrekken'}</button>
        </div>
        <p role="status">{busy ? 'Even geduld…' : message}</p>
      </section>
    </main>
  )
}
