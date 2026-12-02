// Vaste lijst met motivatiequotes (Atlas noemt er één per dag, zie atlas.getContext)
const QUOTES = [
  ['Discipline is kiezen tussen wat je nu wilt en wat je het meest wilt.', 'Abraham Lincoln (toegeschreven)'],
  ['We zijn wat we herhaaldelijk doen. Uitmuntendheid is dus geen daad, maar een gewoonte.', 'Will Durant over Aristoteles'],
  ['Het geheim om vooruit te komen is beginnen.', 'Mark Twain (toegeschreven)'],
  ['Het lijkt altijd onmogelijk, totdat het gedaan is.', 'Nelson Mandela'],
  ['Wacht niet. De tijd zal nooit precies goed zijn.', 'Napoleon Hill'],
  ['Succes is de som van kleine inspanningen, dag in dag uit herhaald.', 'Robert Collier'],
  ['Je hoeft niet geweldig te zijn om te beginnen, maar je moet beginnen om geweldig te worden.', 'Zig Ziglar'],
  ['Motivatie zet je in beweging, gewoonte houdt je gaande.', 'Jim Ryun'],
  ['Het beste moment om een boom te planten was twintig jaar geleden. Het op één na beste moment is nu.', 'Chinees spreekwoord'],
  ['Hard werken verslaat talent als talent niet hard werkt.', 'Tim Notke'],
  ['Doe vandaag wat anderen niet willen, dan heb je morgen wat anderen niet hebben.', 'Jerry Rice (toegeschreven)'],
  ['Pijn van discipline weegt ons, pijn van spijt weegt tonnen.', 'Jim Rohn (vrij vertaald)'],
  ['Kwaliteit is geen daad, het is een gewoonte.', 'Aristoteles (toegeschreven)'],
  ['Wie ophoudt beter te worden, houdt op goed te zijn.', 'Oliver Cromwell (toegeschreven)'],
  ['Focus op het proces, het resultaat volgt vanzelf.', 'Hypex'],
  ['Kleine stappen elke dag worden grote resultaten.', 'Hypex'],
  ['Je toekomst wordt gemaakt door wat je vandaag doet, niet morgen.', 'Robert Kiyosaki'],
  ['Geduld en doorzetten hebben een magisch effect: moeilijkheden verdwijnen en obstakels lossen op.', 'John Quincy Adams'],
  ['Het verschil tussen gewoon en buitengewoon is dat beetje extra.', 'Jimmy Johnson'],
  ['Durf te beginnen, durf door te gaan.', 'Hypex'],
  ['Elke expert was ooit een beginner.', 'Helen Hayes (toegeschreven)'],
  ['Wat je uitstelt, wordt alleen maar zwaarder.', 'Hypex'],
  ['Zorg dat je zo goed wordt dat ze je niet kunnen negeren.', 'Steve Martin'],
  ['Succes is niet definitief, falen is niet fataal: de moed om door te gaan telt.', 'Winston Churchill (toegeschreven)'],
  ['Je lichaam kan bijna alles; het is je hoofd dat je moet overtuigen.', 'Onbekend'],
  ['Discipline is de brug tussen doelen en resultaten.', 'Jim Rohn'],
  ['Werk in stilte, laat je succes het lawaai maken.', 'Frank Ocean (toegeschreven)'],
  ['Een jaar vanaf nu zul je wensen dat je vandaag begonnen was.', 'Karen Lamb'],
  ['Geluk is wat er gebeurt als voorbereiding en kans elkaar ontmoeten.', 'Seneca (toegeschreven)'],
  ['Het enige slechte trainingsmoment is het moment dat je overslaat.', 'Onbekend'],
  ['Vergelijk jezelf met wie je gisteren was, niet met iemand anders.', 'Jordan Peterson (vrij vertaald)'],
  ['Dromen worden werkelijkheid met een plan en elke dag een stap.', 'Hypex'],
  ['Wees sterker dan je smoesjes.', 'Onbekend'],
  ['Comfort is de vijand van vooruitgang.', 'P.T. Barnum (toegeschreven)'],
  ['Ga door: grote dingen kosten tijd.', 'Onbekend'],
  ['Wie het doel wil, moet ook de weg willen.', 'Onbekend'],
  ['Het is niet dat we weinig tijd hebben, maar dat we er veel verspillen.', 'Seneca'],
  ['Moeilijke wegen leiden vaak naar mooie bestemmingen.', 'Onbekend'],
  ['Consistentie verslaat intensiteit.', 'Onbekend'],
  ['Maak van vandaag een dag waar je morgen trots op bent.', 'Hypex'],
]
const quoteOf = (day) => {
  const d = new Date(day + 'T12:00:00Z')
  const n = Math.floor(d.getTime() / 86400000)
  const [text, by] = QUOTES[((n % QUOTES.length) + QUOTES.length) % QUOTES.length]
  return { text, door: by }
}
module.exports = { QUOTES, quoteOf }
