// Update-log: wat er nieuw is per update. Nieuwste bovenaan, `id` loopt op.
// Na elke update die de gebruiker merkt een nieuw item bovenaan toevoegen (id + 1);
// de app toont bij de eerstvolgende keer openen een popup met alle nog niet geziene updates.
//
// area: 'dashboard' | 'agenda' | 'taken' | 'spotify' | 'notities' | 'focus' | 'recap' | 'geld' | 'app'

export const RELEASES = [
  {
    id: 111,
    date: '2026-12-15',
    title: 'Atlas in Dot: betrouwbaarder plannen en boeken',
    items: [
      { area: 'app', text: 'Vraag je Atlas in Dot wanneer iets past, dan krijg je één gecontroleerd voorstel met reistijd en een korte pauze rond je afspraken. Past het niet, dan noemt hij een gecontroleerd alternatief op een andere dag.' },
      { area: 'app', text: 'Een shake of uitgave wordt niet dubbel geboekt als Dot een opdracht na een storing herhaalt. Lukt iets niet, dan zegt Atlas dat eerlijk en noemt hij geen verzonnen tijden.' },
      { area: 'app', text: 'Bij een concrete eerste vraag antwoordt Atlas meteen. Zeg je dat je op de fiets zit, dan houdt hij daar rekening mee tot je meldt dat je thuis bent.' },
    ],
  },
  {
    id: 109,
    date: '2026-12-15',
    title: 'Atlas in ChatGPT Dot',
    items: [
      { area: 'app', text: 'Atlas gebruikt je briefing, geheugen en actuele planning om met één concrete prioriteit te beginnen.' },
      { area: 'app', text: 'Atlas houdt rekening met reistijd en met wat je onderweg kunt doen. Bij een dagrecap doet hij per vraag een voorstel op basis van je gegevens.' },
      { area: 'app', text: 'Je kunt Hypex Live bedienen via Dot en Claude. Een verzonden schermopdracht zegt nog niet of je app die heeft ontvangen.' },
    ],
  },
  {
    id: 108,
    date: '2026-12-14',
    title: 'Geld: ING Wrapped',
    items: [
      { area: 'geld', text: 'Nieuw: ING Wrapped, je jaar in geld als verhaal zoals Spotify Wrapped. Open hem in Geld → Jaar, of in december en januari bovenaan Home.' },
      { area: 'geld', text: 'Je ziet wat je uitgaf en wat binnenkwam, je duurste maand, waar je het vaakst kwam, je top 5, je grootste categorie, je grootste betaling, de kleintjes onder €5, je vaste betalingen, je favoriete betaaldag, je langste reeks zonder uitgaven, wat je spaarde en je geld-type.' },
      { area: 'geld', text: 'Tik rechts voor verder, links voor terug en houd vast om te pauzeren. Op de pc werken de pijltjes en Esc. Overboekingen naar je spaarrekeningen tellen niet als uitgave.' },
    ],
  },
  {
    id: 107,
    date: '2026-12-13',
    title: 'Grafiek: geen dubbele candles meer',
    items: [
      { area: 'app', text: 'Na het weekend stond er op H4 (en andere timeframes) een blok gelijke, verschoven candles. De grafiek laat zulke dubbele candles nu weg.' },
    ],
  },
  {
    id: 106,
    date: '2026-12-13',
    title: 'Trading: nieuws op zondag',
    items: [
      { area: 'app', text: 'Op zondag bleef de Nieuws-tab leeg of oud: de nieuwskalender heeft dan al de komende week. Op zondag zie je nu het nieuws van de week die eraan komt.' },
    ],
  },
  {
    id: 105,
    date: '2026-12-13',
    title: 'Grafiek: Smart Money Concepts-indicator',
    items: [
      { area: 'app', text: "Nieuwe knop SMC in de Hypex-grafiek, opgebouwd zoals de bekende Smart Money Concepts-indicator: interne structuur (gestippeld) en swing-structuur met BOS en CHoCH, Strong/Weak High en Low, interne en swing order blocks, EQH/EQL, fair value gaps, vorige dag/week/maand high-low en Premium/Equilibrium/Discount." },
      { area: 'app', text: 'Instellingen zoals in de indicator: modus Historisch of Nu, kleur of monochroom, per onderdeel aan/uit, BOS/CHoCH-filter en het aantal order blocks. Je keuze wordt onthouden.' },
      { area: 'app', text: 'Extra in Hypex: je model als paarse cijfers (1 sweep, 2 close terug, 3 displacement, 4 MSS, 5 FVG) en sweeps als ✕. Alleen markeringen, geen signalen of advies.' },
      { area: 'app', text: 'Het model volgt de cursus: je eigen lijnen en alerts tellen als liquiditeit, net als Asia/London-sessie, maandag high/low, vorige dag/week en gelijke toppen/bodems. Een sweep telt alleen als dezelfde candle terug sluit (bij rood nieuws mag het binnen 2 candles), en de volgorde close terug → displacement → MSS → FVG wordt afgedwongen.' },
      { area: 'app', text: "Eén keten per beweging met het belangrijkste level als label. Buiten je venster (09:00–12:00 en 14:00–17:30) of zonder FVG wordt hij grijs; op EURUSD/GBPUSD staat 'DXY ✓' als DXY op hetzelfde moment de andere kant op breekt. Knop 'Standaard (cursus)' zet de instellingen terug." },
    ],
  },
  {
    id: 104,
    date: '2026-12-13',
    title: 'Grafiek: geen nep-candles meer in het weekend',
    items: [
      { area: 'app', text: 'In het weekend verschenen er in de Hypex-grafiek rijen identieke candles na vrijdag. De prijs-agent dacht dat de tijdzone van de broker verschoof omdat er geen nieuwe koersen kwamen; dat is opgelost, de tijdzone blijft nu vast.' },
    ],
  },
  {
    id: 102,
    date: '2026-12-11',
    title: 'Geld op de pc: alles in één overzicht',
    items: [
      { area: 'geld', text: 'Op een breed scherm staat Geld nu in drie kolommen: links je overzicht, rekeningen en de Porsche-meter, in het midden de analyse (per week, per dag, categorieën en saldo) en rechts je laatste transacties.' },
      { area: 'geld', text: 'De tabs Home, Enveloppen en Jaar en de knop Nieuw staan bovenaan in plaats van onderin; enveloppen en maanden staan naast elkaar.' },
      { area: 'geld', text: 'Uitgaven, inkomsten, enveloppen en zoeken openen als paneel rechts, zodat je het overzicht blijft zien. Esc sluit het paneel. Op je telefoon blijft alles hetzelfde.' },
    ],
  },
  {
    id: 101,
    date: '2026-12-11',
    title: 'Grafiek: alerts op de grafiek, ongedaan maken en bewerkmodus',
    items: [
      { area: 'trading', text: 'Al je alerts staan nu op de grafiek als gestippelde gele lijn, ook die je in Alerts of via Atlas hebt gezet. Tik er een aan om het soort te wisselen of hem uit te zetten, en versleep hem om het level te verplaatsen.' },
      { area: 'trading', text: 'Nieuwe 🔔-knop in de tekenbalk: tik op een prijs en kies Kruisen, M15-, H1- of H4-close.' },
      { area: 'trading', text: 'Knop Ongedaan maken (ook Ctrl+Z) voor tekenen, verslepen, verwijderen, kleur en alerts.' },
      { area: 'trading', text: 'Op je telefoon staan tekeningen en alerts vast tot je op Bewerken tikt, zodat je niets per ongeluk verschuift.' },
    ],
  },
  {
    id: 100,
    date: '2026-12-11',
    title: 'Porsche-meter met je 911 GT3',
    items: [
      { area: 'geld', text: 'De Porsche-meter op Geld Home heeft nu een echte foto van een 911 GT3 RS op de achtergrond: eerst vaag, en van voor naar achter steeds feller naarmate je dichter bij je doel komt.' },
    ],
  },
  {
    id: 99,
    date: '2026-12-10',
    title: 'Trading: nieuw overzicht',
    items: [
      { area: 'trading', text: 'Het Overzicht is opnieuw ontworpen: rustige kaarten met accountgrootte, resultaat van vandaag, startdatum en inactiviteit, en een balanscurve met start, doel en grens.' },
      { area: 'trading', text: 'Nieuw: gemiddelde winst, winratio, gemiddeld verlies en profit factor van deze fase.' },
      { area: 'trading', text: 'Doelen met dunne balken: max. dagverlies (met de grens van vandaag), max. verlies, winstdoel en handelsdagen. De balk kleurt oranje en rood als je dichter bij een limiet komt.' },
      { area: 'trading', text: 'Dagoverzicht: een maandkalender met per dag je posities en resultaat, en rechts een samenvatting per week.' },
    ],
  },
  {
    id: 98,
    date: '2026-12-10',
    title: 'Atlas leest je grafiek mee',
    items: [
      { area: 'trading', text: 'Atlas kan nu je live koersen zien en wat je in de grafiek hebt getekend: long/short-posities met instap, stop, target, RR en lots, en of instap, stop of target al geraakt is.' },
      { area: 'trading', text: 'Hij weet ook hoe ver de prijs van je lijnen en zones af zit, welke lijnen een alert hebben, en de hoog/laag van vandaag, gisteren en deze week.' },
      { area: 'trading', text: 'Nieuws dat dicht op elkaar valt (bijvoorbeeld rentebesluit + persconferentie) overlapt niet meer in de grafiek.' },
      { area: 'trading', text: 'Lots bij een ronde stop kloppen nu precies (10 pips = 0,50 lots in plaats van 0,49).' },
    ],
  },
  {
    id: 97,
    date: '2026-12-10',
    title: 'Trading: eigen grafiek met tekentools',
    items: [
      { area: 'app', text: 'De tab Grafiek is nu een eigen Hypex-grafiek met live koersen van je MT5-demo, ook DXY (berekend), op M15 tot en met maand, in NL-tijd.' },
      { area: 'app', text: 'Tekenen: trendlijn, horizontale lijn en ray, parallel kanaal, zone (FVG/OB), long/short met stop/target in pips, RR en lots bij 1%, meten en tekst, in je eigen kleuren. Alles wordt per instrument bewaard en staat op elke timeframe.' },
      { area: 'app', text: 'Tik een lijn aan voor een alert (kruisen of M15/H1/H4-close). De lijn wordt gestippeld met een 🔔, en verschuif je hem, dan schuift de alert mee.' },
      { area: 'app', text: 'Je handelsvenster staat als lichte band in de grafiek en rood nieuws als rode streep. De TradingView-grafiek blijft als reserve.' },
    ],
  },
  {
    id: 96,
    date: '2026-12-10',
    title: 'Trading: prijsalerts en meldingen op je telefoon',
    items: [
      { area: 'app', text: 'Nieuwe tab Alerts: zet een alert op een level ("prijs kruist" of "M15/H1-close voorbij"). Je krijgt een pushmelding met de prijs, de tijd, of je in je venster zit en het volgende rode nieuws.' },
      { area: 'app', text: 'Ook vanzelf een melding om 14:30 als je handelsvenster opent, 15 minuten vóór rood nieuws (USD/EUR/GBP), en vanaf 10 dagen vóór je 30-dagengrens.' },
      { area: 'app', text: 'De prijzen komen van een kleine prijs-agent op je pc (MT5-demo, alleen lezen). Valt die op een werkdag uit, dan krijg je meteen de melding "Prijs-agent offline".' },
      { area: 'app', text: 'Nieuwe tab Grafiek met je zes instrumenten en timeframes M15 t/m maand (tijdelijk, tekeningen worden nog niet bewaard). Atlas kan ook alerts voor je zetten.' },
    ],
  },
  {
    id: 95,
    date: '2026-12-09',
    title: 'SPTS: accounts bedienen en meldingen op je telefoon',
    items: [
      { area: 'app', text: 'Nieuwe kaart Bediening bij elk account: zet training, Auto Main Quest, mob farm en andere opties aan of uit, claim quests, hop van server, rejoin of stop alles. Het script voert het binnen een paar seconden uit en je ziet of het gelukt is.' },
      { area: 'app', text: 'Meldingen op je telefoon als een main quest klaar is, als een account traint maar niet groeit, of als een account offline gaat. Aan of uit te zetten bij Koppeling, met de bel per account te dempen.' },
    ],
  },
  {
    id: 94,
    date: '2026-12-09',
    title: 'SPTS-planner: juiste chain-plekken en kalibratie resetten',
    items: [
      { area: 'app', text: 'BT met chains rekent nu met dezelfde Give als je script (per zone ×2), dus na Chains II • Zone #8 komt Chains III • Zone #1 netjes als volgende plek.' },
      { area: 'app', text: 'De huidige plek houdt rekening met je chain en dumbbell, en geen onterechte "Upgrade klaar" meer.' },
      { area: 'app', text: 'Foute metingen (passieve ticks, uitschieters) worden niet meer opgeslagen, en per stat kun je een kalibratie wissen met Reset.' },
    ],
  },
  {
    id: 93,
    date: '2026-12-09',
    title: 'Nieuw: SPTS Live Dashboard & Planner',
    items: [
      { area: 'app', text: 'Nieuwe pagina SPTS: al je draaiende Roblox-accounts live, met hoeveel er online zijn, wie er samen in één server zit, wat elk account nu doet, gear, HP, stats met multipliers en live gain/sec.' },
      { area: 'app', text: 'Main Quest met voortgang per doel en een ETA tot de hele quest klaar is, plus je openstaande Daily/Weekly/Grim quests.' },
      { area: 'app', text: 'Planner: volgende trainingsplek per stat (FS, BT Death/Safe, PP) met sprong en ETA, en een doel-calculator die alle upgrades onderweg meerekent. Snelheden worden per account opgeslagen zodra je een stat traint, dus de ETA klopt ook voor stats die je even niet traint.' },
    ],
  },
  {
    id: 92,
    date: '2026-12-08',
    title: 'Geld: één weekindeling',
    items: [
      { area: 'geld', text: '"Deze week" loopt nu van maandag t/m zondag, net als de weken in Analyse (en de rest van Dash). Onder het bedrag zie je welke dagen erbij horen.' },
      { area: 'geld', text: 'Analyse → Uitgaven per week toont dezelfde ma–zo-weken met de data erbij (bv. "Week 1 · 1–6 dec").' },
      { area: 'geld', text: 'Het weekbudget telt eerlijker: wat je deze week al uitgaf wordt niet meer dubbel afgetrokken, en een korte laatste week krijgt naar verhouding minder budget.' },
    ],
  },
  {
    id: 91,
    date: '2026-12-06',
    title: 'Nieuw: Voeding',
    items: [
      { area: 'voeding', text: "Nieuwe pagina Voeding: je dagdoelen voor kcal, eiwit, koolhydraten en vet worden uitgerekend uit je lengte, gewicht en leeftijd (bulk = onderhoud + 400 kcal)." },
      { area: 'voeding', text: "Per dag zie je een kcal-ring en macro-balken, of je op schema ligt en wat je nog moet eten; per maaltijdmoment je gelogde eten, tik om aan te passen." },
      { area: 'voeding', text: "Vaste maaltijden zoals je shake: bij het loggen pas je per ingrediënt de grammen aan, het totaal rekent live mee. Je shake staat er al in." },
      { area: 'app', text: "Vertel Atlas wat je at (\"mijn shake met 150 g kwark\"), dan logt hij het met macro's en zegt hij wat je nog nodig hebt. 's Avonds begint hij erover als je ver onder je doel zit." },
      { area: 'dashboard', text: "Voedingskaart op het dashboard en je dagtotaal tegenover je doel in Recap." },
    ],
  },
  {
    id: 90,
    date: '2026-12-03',
    title: 'Atlas: herinneringen, briefing in de app en items die meelopen met de spraak',
    items: [
      { area: 'app', text: "Vraag Atlas om een herinnering (\"om 01:00 checken of ik nog op TikTok zit\"): je krijgt een melding van Hypex zelf; bij een taak opent tikken die taak." },
      { area: 'dashboard', text: "De ochtendbriefing staat nu ook bovenaan je dashboard (met je bericht van gisteren en de quote), dus tikken op de melding laat echt iets zien." },
      { area: 'agenda', text: "Bij \"wat heb ik vandaag\" licht elk item op op het moment dat Atlas het noemt, in plaats van alles tegelijk." },
      { area: 'recap', text: "Sport & eten staat altijd in Recap en ververst meteen als Atlas iets logt; dezelfde maaltijd wordt bijgewerkt in plaats van dubbel gezet." },
      { area: 'app', text: "Atlas doet bij je recap zelf een voorzet uit je dag, leest 's ochtends je bericht aan jezelf voor, rekent bij slaapadvies je wekker en bedtijd uit en motiveert met één wisselend thema per dag." },
      { area: 'app', text: "De avondmelding wacht tot je werk of les voorbij is, en Atlas haalt zelf je nieuwste ING-transacties op." },
      { area: 'focus', text: "Stopt Atlas je focus, dan verdwijnt de timer-balk bovenin meteen, ook op andere pagina's." },
    ],
  },
  {
    id: 89,
    date: '2026-12-03',
    title: 'Atlas als echte assistent',
    items: [
      { area: 'app', text: "Atlas kent nu je hele week: per dag de complete agenda (ook werk, school, reizen en rijles) en je taken. Hij noemt of plant geen dag meer zonder die echt te kennen." },
      { area: 'app', text: "'s Avonds begint Atlas zelf over je avondafsluiting: eerst je uitgaven (nieuwe ING-transacties en de routine \"Uitgaven beren\"), dan je dagrecap. Pratend kan ook zonder scherm." },
      { area: 'app', text: "Zeg je waar je bent of wat je niet kunt (onderweg, op de fiets, geen scherm), of wijs je iets af, dan onthoudt Atlas dat de rest van het gesprek en stelt hij alleen nog dingen voor die passen." },
    ],
  },
  {
    id: 88,
    date: '2026-12-02',
    title: 'Trading: inactiviteit, juiste handelsdagen en je challenge-geschiedenis',
    items: [
      { area: 'trading', text: "Overzicht telt handelsdagen en je laatste trade nu uit de journal (gesloten trades) en toont een vinkje als het minimum gehaald is." },
      { area: 'trading', text: "Nieuw: de inactiviteitsteller van Funding Pips (elke 30 dagen een trade sluiten), oranje onder 10 dagen en rood onder 5." },
      { area: 'trading', text: "Je trades van november (C1–C4), de overgeslagen GBPUSD-setup en het plan van 16 nov staan in de journal; per week zie je geplande posities en het resultaat in dollars." },
      { area: 'trading', text: "Nieuws op hetzelfde moment wordt samengevoegd met het belangrijkste voorop (NFP, CPI, FOMC…), het label heet overal \"in venster\" en na afloop zie je de werkelijke waarde als de kalender die geeft." },
      { area: 'trading', text: "Kleine dingen: 0R is grijs in plaats van groen, \"Outlook maken\" past op de tegel en de tabs wisselen meteen." },
    ],
  },
  {
    id: 87,
    date: '2026-12-02',
    title: 'Atlas-island iets breder',
    items: [
      { area: 'app', text: "De Atlas-island is in rust iets breder, zodat \"Verbonden\" helemaal te lezen is." },
    ],
  },
  {
    id: 86,
    date: '2026-12-02',
    title: 'Atlas opent agenda-items, quote van de dag en betere ondertitels',
    items: [
      { area: 'agenda', text: "Zeg je \"open de rijles\", dan opent Atlas het agenda-item nu echt (het detailvenster), in plaats van het alleen op te lichten." },
      { area: 'app', text: "In je eerste gesprek van de dag geeft Atlas een motivatiequote, gekoppeld aan wat er die dag telt." },
      { area: 'app', text: "Atlas vraagt niet meer \"zal ik kijken of er ruimte is?\" maar kijkt meteen en komt met een voorstel, of met een andere oplossing als het niet past." },
      { area: 'app', text: "De ondertitels in de Atlas-island wachten nu ook bij de tweede en volgende zin op de pauze van de stem, zodat ze niet meer voorlopen." },
    ],
  },
  {
    id: 85,
    date: '2026-12-01',
    title: 'Atlas: alleen "Oké." en eerst checken voor hij verplaatst',
    items: [
      { area: 'app', text: "Atlas zegt vóór iets op je scherm alleen nog \"Oké.\", ook midden in een gesprek, en meldt pas dat iets gelukt is als het echt gelukt is." },
      { area: 'taken', text: "Vraag je Atlas iets te verplaatsen, dan kijkt hij eerst of er die dag ruimte is en verandert hij alleen wat jij noemt; anders stelt hij een moment voor dat past." },
    ],
  },
  {
    id: 84,
    date: '2026-12-01',
    title: 'Atlas motiveert bij elk advies',
    items: [
      { area: 'app', text: "Atlas koppelt nu elk advies aan je doelen, ook als je er niet om vraagt: niet alleen \"ga slapen\", maar \"ga slapen, morgen Pull na 12 dagen is stap één richting je fysiek en de Porsche\". Een nieuwe chat begint hij zelf met wat nu telt en een motiverende zin." },
    ],
  },
  {
    id: 83,
    date: '2026-12-01',
    title: 'Atlas: kort "Oké." en dan meteen laten zien',
    items: [
      { area: 'app', text: "Vóór hij iets op je scherm zet zegt Atlas hooguit \"Oké.\" en springt Dash meteen mee; hij vertelt niet meer tussendoor wat hij doet, de uitleg komt pas als alles klaar is. Vraagt hij een notitie zonder te zeggen welke, dan opent Dash je notities in plaats van een fout te geven." },
    ],
  },
  {
    id: 82,
    date: '2026-12-01',
    title: 'Atlas: eerst tonen en uit zichzelf motiveren',
    items: [
      { area: 'app', text: "Atlas zegt niets meer voordat hij iets op je scherm laat zien: eerst springt Dash mee, dan praat hij." },
      { area: 'app', text: "Heb je geen zin in sporten, slapen of school, dan motiveert Atlas je meteen uit zichzelf, gekoppeld aan je doelen (Porsche, fysiek), in plaats van alleen begrip te tonen. Alleen als je echt ziek of overbelast bent blijft hij zacht." },
    ],
  },
  {
    id: 81,
    date: '2026-12-01',
    title: 'Atlas: eerst laten zien, één keer zeggen, slimmer als assistent',
    items: [
      { area: 'app', text: "Atlas laat eerst op je scherm zien waar het over gaat en praat daarna, en zegt zijn antwoord nog maar één keer. De ondertitel loopt niet meer achter: hij toont steeds de hele zin die Atlas uitspreekt." },
      { area: 'app', text: "Atlas gedraagt zich meer als assistent: hij kijkt eerst naar tijd en energie (is het laat, dan stelt hij voor te gaan slapen), noemt eerst wat nu telt zonder belangrijke dingen te vergeten (ook urgente taken zonder datum) en gaat stap voor stap in plaats van alles op te sommen." },
    ],
  },
  {
    id: 80,
    date: '2026-12-01',
    title: 'Atlas: echte ondertitels',
    items: [
      { area: 'app', text: "De ondertitels in de Atlas Island tonen nu Claude's volledige antwoord in plaats van een samenvatting. De woorden verschijnen ongeveer in zijn spreektempo; klik op het eilandje voor de hele tekst." },
    ],
  },
  {
    id: 79,
    date: '2026-12-01',
    title: 'Atlas-ondertitels blijven staan zolang hij praat',
    items: [
      { area: 'app', text: "De ondertitel in de Atlas Island verdwijnt niet meer halverwege: Claude geeft door hoe lang zijn antwoord ongeveer duurt, en zolang hij nog dingen doet blijft hij in de praat-stand." },
    ],
  },
  {
    id: 78,
    date: '2026-12-01',
    title: 'Atlas Halo Island',
    items: [
      { area: 'app', text: "Het Live-paneel is opnieuw ontworpen: Atlas staat nu als een rustig glazen eilandje bovenaan in het midden, met een warme gloed rond het scherm als hij iets doet. Zijn antwoorden en acties verschijnen kort als ondertitel eronder; klik op het eilandje voor het onderwerp, de punten en het logboek." },
      { area: 'app', text: "\"Live\" en \"Jarvis\" heten nu overal Atlas; de belknop voor de oude Jarvis-spraak is van de site gehaald." },
    ],
  },
  {
    id: 77,
    date: '2026-12-01',
    title: 'Hypex Trading, Porsche-meter en weekscore',
    items: [
      { area: 'app', text: "Nieuwe tab Trading: je challenge-voortgang (balans, doel van de fase, ruimte tot dag- en maxverlies, handelsdagen), je journal, de weekly outlook met raak/mis per scenario en het rode nieuws van de week voor USD, EUR en GBP." },
      { area: 'app', text: "Vertel Atlas je trade: hij rekent de lots uit (1% = $50), zet hem in de journal en zegt het meteen als iets tegen je regels ingaat (buiten het venster, onder M15, rood nieuws, twee paren tegelijk, overtraden). Je outlook leg je vooraf vast en scoor je achteraf." },
      { area: 'geld', text: "Porsche-meter op Home: hoe dichtbij de 911 GT3 komt, uit trading-payouts en online business. Challenge-winst staat er los onder, want funded halen is de eerste echte stap." },
      { area: 'recap', text: "Weekscore in Recap → Week: één cijfer voor hoe locked-in je week was (taken, studie, sport, trading-discipline, recap), met het verschil met vorige week." },
    ],
  },
  {
    id: 76,
    date: '2026-12-01',
    title: 'Atlas: dagritme, focus via spraak en ondertitels',
    items: [
      { area: 'app', text: "Elke ochtend een korte briefing als melding (eerste afspraak met vertrektijd, aantal taken, waar je op moet letten en een motiverende zin) en 's avonds een herinnering voor je dagrecap als die nog open is. Tijden stel je in bij Instellingen → Atlas." },
      { area: 'focus', text: "Zeg tegen Atlas \"focus, een uur school\": Dash springt naar Focus en start de timer met dat vak. Je krijgt een melding als hij klaar is, ook als Dash dicht is." },
      { area: 'recap', text: "Sport en eten kun je in een paar woorden aan Atlas doorgeven; je ziet ze terug in de nieuwe kaart Sport & eten in Recap. Sporten vinkt ook je sportroutine af." },
      { area: 'app', text: "Bel je met Atlas via je telefoon, dan zie je in het Live-paneel op Dash zijn antwoorden als ondertitels meelopen." },
    ],
  },
  {
    id: 75,
    date: '2026-12-01',
    title: 'Atlas: Claude als je persoonlijke assistent',
    items: [
      { area: 'app', text: "Claude heet nu Atlas en begint elk gesprek met een korte briefing: waar je nu bent en wat er komt, je doelen, wat hij over je onthouden heeft, het vorige gesprek, en waar hij zelf over begint (toetsen en deadlines, uitgestelde taken, sporten, recap, hoe gisteren ging)." },
      { area: 'app', text: "In Instellingen → Atlas zie en bewerk je je doelen en wat Atlas over je onthoudt." },
      { area: 'taken', text: "Taken die je twee keer of vaker naar later hebt geschoven krijgen een label \"3× verschoven\"; Atlas begint daar dan zelf over." },
    ],
  },
  {
    id: 74,
    date: '2026-12-01',
    title: 'Claude: bank bijwerken, winkelregels en alles oplichten',
    items: [
      { area: 'geld', text: "Claude kan zelf nieuwe ING-afschrijvingen ophalen, ook als de app dicht is; bij het opvragen van saldo of afschriften gebeurt dat vanzelf als de laatste keer meer dan 3 uur geleden is." },
      { area: 'geld', text: "Je kunt via Claude een vaste categorie per winkel instellen (bijv. PLUS, Albert Heijn, Jumbo en Lidl naar Boodschappen). Zo'n regel geldt voor elk filiaal en kan ook je bestaande uitgaven omzetten." },
      { area: 'agenda', text: "Bespreekt Claude je dag, dan lichten alle genoemde onderdelen op, ook je taken (eerder alleen lessen en afspraken)." },
      { area: 'notities', text: "Laat Claude een notitie zien, dan gaat die nu echt open, ook als hij net is aangemaakt." },
      { area: 'app', text: "Claude en Jarvis spreken je naam nu goed uit." },
    ],
  },
  {
    id: 73,
    date: '2026-12-01',
    title: 'Hypex Live: Focus, Analyse en notities inplannen',
    items: [
      { area: 'focus', text: "Bespreekt Claude een vak, dan opent Focus dat vak en lichten de genoemde onderwerpen, datums of sessies op. Past Claude iets aan in Focus (bijv. een onderwerp verwijderen), dan zie je het vak en het onderdeel live oplichten." },
      { area: 'geld', text: "Claude kan nu ook de Analyse openen." },
      { area: 'notities', text: "Claude kan een notitie inplannen op een dag (met dagdeel of elke week), bijv. je boodschappenlijst voor zaterdag, net als de kalenderknop in de notitie." },
    ],
  },
  {
    id: 72,
    date: '2026-12-01',
    title: 'Hypex Live: deze maand en werkuren',
    items: [
      { area: 'geld', text: "Vraag je Claude naar deze maand, dan opent Geld weer de huidige maand, ook als Claude net een eerdere dag liet zien." },
      { area: 'dashboard', text: "Claude kan je werkuren per week of per maand laten zien: de Werkuren-kaart springt naar Week of Periode en licht op." },
    ],
  },
  {
    id: 71,
    date: '2026-12-01',
    title: 'Hypex Live: afvinken en periodes',
    items: [
      { area: 'taken', text: "Vinkt Claude een taak af, dan zie je hem: staat hij in je agenda (met tijd of dagdeel), dan in de agenda op die dag, anders in je takenlijst. Opgelichte items worden nu ook even groter en weer kleiner, zodat je meteen ziet welke Claude bedoelt." },
      { area: 'geld', text: "Claude kan je uitgaven van een hele periode laten zien, zoals vorige week, met die uitgaven opgelicht. Een dag in een eerdere maand, zoals 30 november, werkt nu ook: Geld springt eerst naar die maand." },
    ],
  },
  {
    id: 70,
    date: '2026-12-01',
    title: 'Hypex Live laat meer zien',
    items: [
      { area: 'taken', text: "Claude kan taken in je takenlijst laten oplichten. Hypex scrollt dan meteen naar de eerste." },
      { area: 'geld', text: "Claude kan in Geld een envelop openen, zoals Eten & drinken, of de uitgaven van een dag tonen met de besproken uitgaven opgelicht. Noteert Claude een uitgave, dan zie je die meteen." },
      { area: 'recap', text: "Vult Claude je recap in, dan springt Hypex naar Recap. Je ziet de scores en teksten direct verschijnen en de ingevulde velden lichten op. Na middernacht gaat hij naar de dag die Claude invulde, en zie je ook je stemming." },
      { area: 'notities', text: "Past Claude een notitie aan, dan opent die notitie en lichten de veranderde punten op, zoals een afgevinkt of nieuw item. Claude kan ook zelf regels aanwijzen." },
      { area: 'agenda', text: "De LIVE-scan loopt nu over elke dag met een opgelicht item, bijvoorbeeld rijles op zaterdag én zondag. Als Claude iets afvinkt, blijft je scherm staan waar het was." },
    ],
  },
  {
    id: 69,
    date: '2026-12-01',
    title: 'Claude-spraak laat het zien op je scherm',
    items: [
      { area: 'app', text: "Praat je met Claude via de spraakversie van de connector, dan laat hij nu bij elke vraag over je agenda, taken, notities of geld meteen het juiste scherm zien in Hypex Live. Hij praat ook altijd Nederlands." },
    ],
  },
  {
    id: 68,
    date: '2026-11-30',
    title: 'Claude-spraak veel zuiniger',
    items: [
      { area: 'app', text: "Er is een spraakversie van de Hypex-connector voor Claude. Die kan alles wat de gewone versie kan, maar kost per zin ongeveer vier keer minder van je limiet, zodat je veel langer met Claude kunt praten." },
      { area: 'app', text: "In de spraakversie doet Claude kleine dingen waar je duidelijk om vraagt meteen, zoals een taak toevoegen of afvinken. Alleen bij verwijderen of geldzaken vraagt hij eerst of het goed is." },
    ],
  },
  {
    id: 67,
    date: '2026-11-30',
    title: 'Jarvis kent je hele planning',
    items: [
      { area: 'app', text: "Jarvis weet bij het bellen per dag alles wat je hebt: lessen, werk, taken en routines, op volgorde van tijd, voor vandaag en de komende 6 dagen. Vraag je \"wat heb ik daarna?\", dan noemt hij ook koken, boodschappen of de was." },
      { area: 'app', text: "Lessen noemt Jarvis bij de vaknaam, zoals Embedded Systems Project, en hij verzint geen betekenis meer bij codes als LTC of TUT." },
    ],
  },
  {
    id: 66,
    date: '2026-11-30',
    title: 'Jarvis verstaat Nederlands',
    items: [
      { area: 'app', text: "Jarvis weet nu dat je Nederlands praat. Zijn spraakherkenning gokte eerst de taal en maakte van \"ga eens naar taken\" iets Russisch." },
      { area: 'app', text: "Jarvis herhaalt zijn antwoord niet meer nadat hij iets op het scherm heeft gezet, en hij reageert niet meer op ruis of halve woorden." },
      { area: 'app', text: "In de Log van het Live-paneel zie je nu per beurt wat Jarvis verstond (Jij) en wat hij antwoordde." },
    ],
  },
  {
    id: 65,
    date: '2026-11-30',
    title: 'Jarvis hoort zichzelf niet meer',
    items: [
      { area: 'app', text: "Jarvis herhaalt zichzelf niet meer. De microfoon blijft nu dicht tot hij echt uitgesproken is, ook als je speakers wat achterlopen, en daarna nog even tegen nagalm." },
      { area: 'app', text: "Je stem gaat in betere kwaliteit naar Jarvis, zodat hij je beter verstaat." },
    ],
  },
  {
    id: 64,
    date: '2026-11-30',
    title: 'Zien wat Jarvis verstaat',
    items: [
      { area: 'app', text: "In het Live-paneel staat nu onder \"Jij · verstaan\" wat Jarvis van je spraak heeft verstaan, live terwijl je praat. Zo zie je meteen of hij je verkeerd hoorde. Het verschijnt ook op je andere scherm." },
    ],
  },
  {
    id: 63,
    date: '2026-11-30',
    title: 'Jarvis blijft Nederlands praten',
    items: [
      { area: 'app', text: "Jarvis schakelt niet meer zomaar over naar Spaans of een andere taal: hij praat nu altijd Nederlands, ook als hij je even slecht verstaat." },
      { area: 'app', text: "Jarvis noemt aan het begin van een gesprek het juiste aantal open taken en de tijd van je volgende afspraak (met vertrektijd)." },
      { area: 'focus', text: "Jarvis kan nu ook je Focus-overzicht opvragen: studietijd, streak en vakken." },
    ],
  },
  {
    id: 62,
    date: '2026-11-30',
    title: 'Jarvis zuiniger, gesynchroniseerd verbruik en werkuren',
    items: [
      { area: 'app', text: "Jarvis verbruikt flink minder credits: veel compactere live-snapshot en tool-beschrijvingen, plus een slimme stilte-gate (met 200ms pre-roll) zodat lege kamerstilte niet meer wordt verstuurd." },
      { area: 'app', text: "Je maandelijkse Jarvis-verbruik synchroniseert nu live tussen al je apparaten (telefoon en pc tonen direct exact hetzelfde bedrag)." },
      { area: 'agenda', text: "Jarvis kent nu je werkuren van deze én volgende week direct, springt betrouwbaar naar volgende week als je daarom vraagt, licht werkdagen netjes op zonder naar 00:00 te schieten bij nachtdiensten, en kan op verzoek naar een tijdstip scrollen." },
    ],
  },
  {
    id: 61,
    date: '2026-11-30',
    title: 'Jarvis Live: realtime bellen in Hypex',
    items: [
      { area: 'app', text: "In Hypex Live (Ctrl + J op pc, of via de nieuwe Jarvis-knop linksboven op mobiel) kun je nu rechtstreeks bellen met Jarvis via de realtime Gemini Live API — direct antwoord (<1s) en je kunt er gewoon doorheen praten." },
      { area: 'app', text: "Bij het starten laadt Jarvis meteen een actuele snapshot van je week, open taken en maandbudget in. Vragen daarover beantwoordt hij direct terwijl je pc-monitor live meespringt (inclusief oplichtende items en voorstel-blokken)." },
      { area: 'app', text: "De HUD toont de gesprekstijd, live kosten van het gesprek en je maandteller met een veilige automatische stop bij $8,50 binnen je gratis Google AI Pro credits." },
    ],
  },
  {
    id: 60,
    date: '2026-11-30',
    title: 'Claude bewerkt notities zuiniger',
    items: [
      { area: 'notities', text: "Claude kan nu één checklistpunt afvinken of weer open zetten, een stukje tekst vervangen of een regel verwijderen. De hele notitie hoeft niet meer opnieuw verstuurd te worden." },
      { area: 'notities', text: "Na een wijziging krijgt Claude alleen een korte bevestiging terug, en voor een checklist kan Claude alleen de open punten opvragen. Dat scheelt veel van je limiet." },
    ],
  },
  {
    id: 59,
    date: '2026-11-30',
    title: 'Hypex Live: slimmer meekijken',
    items: [
      { area: 'app', text: "Claude kan nu meerdere items tegelijk oplichten, bijvoorbeeld beide rijlessen in een week, of alles van één type, zoals al je werk volgende week." },
      { area: 'agenda', text: "Op de pc toont Live altijd de weekweergave en licht de dag daarbinnen op. Hypex scrollt vanzelf naar het juiste tijdstip, ook 's avonds. Het scan-effect is korter." },
      { area: 'agenda', text: "Claude kan een tijdvak aanwijzen en er een voorstel neerzetten, zoals \"witte was 17:45–19:45\". Met Accepteren wordt het een taak, met Weigeren verdwijnt het." },
      { area: 'app', text: "Claude kan losse onderdelen aanwijzen, zoals De dag in uren, de Geld-kaart, Werkuren of Prognose, en tabs openen zoals Enveloppen of Jaar. In Notities kan Claude een map openen." },
      { area: 'notities', text: "Past Claude een notitie aan die open staat, dan verschijnt de nieuwe tekst meteen in de notitie zelf. Ben je net aan het typen, dan gaat jouw tekst voor." },
      { area: 'app', text: "Een taakvenster dat Claude opende gaat dicht zodra Claude iets anders laat zien. De connector stuurt veel kortere antwoorden, zodat Claude minder van je limiet verbruikt." },
    ],
  },
  {
    id: 58,
    date: '2026-11-30',
    title: 'Hypex Live',
    items: [
      { area: 'app', text: "Nieuw: Hypex Live. Zet het aan met Ctrl + J of de knop Live in de navigatie. Er komt een futuristische laag over Hypex: een orb, een paneel met het onderwerp, de belangrijkste punten en een logboek, en meldingen." },
      { area: 'app', text: "Praat je in de Claude-app met Claude, dan laat Hypex live zien waar jullie het over hebben. Hypex springt naar de dag in de agenda en licht die op, of opent de taak, notitie of het geld-overzicht." },
      { area: 'app', text: "Wat Claude toevoegt of aanpast staat binnen een seconde op je scherm, ook als Live-modus uit staat. Je hoeft niet meer tot 5 minuten te wachten." },
    ],
  },
  {
    id: 57,
    date: '2026-11-30',
    title: 'Geld verbergen, Pomodoro-kaart weg',
    items: [
      { area: 'dashboard', text: "Op de Geld-kaart staat een oogje. Daarmee verberg je alle bedragen, handig voor screenshots of foto's. Tik nog een keer om ze weer te tonen. Elk apparaat onthoudt dit apart." },
      { area: 'dashboard', text: "De Pomodoro-kaart staat niet meer op het dashboard. Loopt er een timer uit Focus, dan zie je die nog steeds in de balk bovenaan." },
    ],
  },
  {
    id: 56,
    date: '2026-11-30',
    title: 'Schaal per scherm',
    items: [
      { area: 'app', text: "In de desktop-app kun je bij Instellingen → Navigatie de schaal kiezen: 100%, 90%, 80% of 75%. Dat geldt alleen voor dat apparaat. 75% op een 1080p-scherm ziet eruit als 100% op 1440p. Installeer eerst de nieuwe desktop-app via Instellingen in de browser. In een browser zoom je met Ctrl + − (en Ctrl + 0 om terug te gaan)." },
    ],
  },
  {
    id: 55,
    date: '2026-11-29',
    title: 'Zuiniger met data',
    items: [
      { area: 'app', text: "De app haalt je gegevens niet meer elke 30 seconden op. Dat gebeurt nu elke 5 minuten zolang de app open staat, en meteen als je terugkomt in de app. Op de achtergrond gebeurt er niets. Wat je zelf aanpast zie je nog steeds direct; wijzigingen van een ander apparaat of via Claude kunnen tot 5 minuten duren (of tik op de sync-knop)." },
      { area: 'agenda', text: "Geïmporteerde agenda's (MijnX/Google) worden alleen opnieuw verwerkt als de feed echt veranderd is, en de agenda laadt het laatste jaar in plaats van alles. Je ziet hetzelfde, maar het verbruikt veel minder data." },
      { area: 'focus', text: "Een lopende timer stuurt zijn stand minder vaak naar je andere apparaten. Starten, pauzeren en stoppen gaat nog steeds meteen." },
    ],
  },
  {
    id: 54,
    date: '2026-11-27',
    title: 'ING: spaarpotjes en reserveringen kloppen',
    items: [
      { area: 'geld', text: "Spaarpotjes tellen nu ook de overboekingen mee van de dag waarop je het saldo invulde of aanpaste. Van de spaarrekening trekt af, naar de spaarrekening telt op. Overboekingen die er bij het invullen al waren, worden niet dubbel geteld." },
      { area: 'geld', text: "Wordt een reservering definitief geboekt, dan blijft je uitgave gewoon staan, met dezelfde categorie en je eigen omschrijving. Er komt geen tweede uitgave bij en de boeking komt niet terug in de inbox, ook niet bij terugbetalingen of genegeerde reserveringen. Een reservering die verdwijnt wordt pas na 10 dagen zonder boeking opgeruimd." },
    ],
  },
  {
    id: 53,
    date: '2026-11-25',
    title: 'Te laat afvinken: taak blijft op zijn dag',
    items: [
      { area: 'taken', text: "Vink je een taak een dag later af, dan blijft hij doorgestreept op de dag waarop hij gepland stond. Hij schuift niet meer door naar vandaag. Bij Gedaan en in Afgerond vandaag zie je hem nog wel op de dag van afvinken." },
    ],
  },
  {
    id: 52,
    date: '2026-11-24',
    title: 'Desktop-app: volledig scherm',
    items: [
      { area: 'app', text: "In de Windows-app zet F11 het venster op volledig scherm (en weer terug). De app onthoudt de stand bij de volgende start. Installeer de nieuwe versie via Instellingen in de browser." },
    ],
  },
  {
    id: 51,
    date: '2026-11-20',
    title: 'Vaste inkomsten: ingevuld per maand',
    items: [
      { area: 'geld', text: "Bij Inkomsten & sparen → Terugkerend zie je nu per bron of hij deze maand al is ingevuld (✓ Ingevuld), en 'volgende' schuift dan door naar de volgende betaaldag. De betaaldag-popup komt niet meer voor een bron die al is ingevuld." },
      { area: 'geld', text: "Claude kan een vaste inkomstenbron (zoals zorgtoeslag of studiefinanciering) invullen zoals de knop Invullen, en koppelt dan de banktransactie of de boeking die er al stond, zodat er geen dubbel inkomen ontstaat." },
    ],
  },
  {
    id: 50,
    date: '2026-11-20',
    title: 'Taken scrollt weer',
    items: [
      { area: 'taken', text: "In het Overzicht scrollt de linkerkolom (Vandaag en Nog in te plannen) weer zelf als hij niet op je scherm past, in plaats van dat de kaarten worden afgeknipt." },
    ],
  },
  {
    id: 49,
    date: '2026-11-20',
    title: 'Reistijd per lesdag',
    items: [
      { area: 'agenda', text: "De standaard reistijd voor je rooster telt nu per lesdag: heen alleen vóór de eerste les en terug alleen na de laatste. Lessen met een pauze ertussen (zoals lunch) horen bij hetzelfde blok, tenzij er meer dan 2 uur tussen zit." },
    ],
  },
  {
    id: 48,
    date: '2026-11-19',
    title: 'Recap kijkt naar de klok',
    items: [
      { area: 'recap', text: "Wat later vandaag nog gepland staat telt niet meer als 'blijven liggen' maar staat onder 'Nog te gaan vandaag', en de dag in uren telt tot nu (met apart wat nog gepland staat)." },
      { area: 'recap', text: "Agenda-items die voorbij zijn, ook vaste blokken zoals sport, staan onder 'gedaan of overgeslagen?'. Taken die al te laat waren tellen mee bij 'blijven liggen'; Claude ziet precies dezelfde lijst bij de recap en bij dag afsluiten." },
    ],
  },
  {
    id: 47,
    date: '2026-11-19',
    title: 'Recap laat je hele dag zien',
    items: [
      { area: 'recap', text: "Nieuw in je dagrecap: wat gepland stond tegenover wat je deed, met 'naar morgen' voor wat bleef liggen, je dag in uren (school, werk, persoonlijk, slaap apart, vrij), deadlines van de komende 3 dagen en een aftelling naar je volgende toets." },
      { area: 'recap', text: "Doelen voor morgen kun je aan een taak koppelen: zodra die taak klaar is, vinkt het doel zichzelf af." },
      { area: 'recap', text: "Studeren per vak in plaats van één totaal, en (bij Geld) vandaag uitgegeven tegenover je dagbudget, wat er deze week nog over is en je geen-uitgaven-dagen." },
      { area: 'recap', text: "De weekrecap opent nu de huidige week en laat per dag je taken en focustijd zien, ook als je geen dagrecaps hebt ingevuld." },
    ],
  },
  {
    id: 46,
    date: '2026-11-19',
    title: 'Claude plant slimmer',
    items: [
      { area: 'app', text: "Claude ziet nu na het aanmaken het hele item (type, duur, reistijd, vertrektijd), kiest zelf een passend type zoals Sport als je er geen noemt, weet wat je vandaag al hebt afgerond en kan je dag afsluiten (open taken naar morgen, na jouw akkoord)." },
      { area: 'agenda', text: "Standaard reistijd per locatie voor je rooster (bijv. R29 = 15 minuten): stel het in via Claude, dan krijgen alle lessen op die locatie automatisch een vertrektijd. Een eigen reistijd op een les gaat altijd voor." },
    ],
  },
  {
    id: 45,
    date: '2026-11-19',
    title: 'Routines en streaks kloppen weer',
    items: [
      { area: 'recap', text: "Routines tellen in Recap goed mee: afgevinkte routines vallen niet meer weg (geen 0/4 meer) en ook gisteren laat zien wat je hebt gedaan in plaats van '–'." },
      { area: 'app', text: "Streaks hebben nu een naam: Recap-streak (dagen op rij een recap), Studie-streak (dagen op rij gestudeerd). De badges op Statistieken heten 'Gewoontes 7d' enz.: behaalde badges, geen lopende streak." },
      { area: 'geld', text: "Negatieve bedragen staan er netjes als −€41 in plaats van €-41." },
      { area: 'dashboard', text: "Het weer staat standaard op Arnhem. Een andere plaats kies je door op het weer te tikken." },
    ],
  },
  {
    id: 44,
    date: '2026-11-19',
    title: 'Focus past nu bij de rest van Hypex',
    items: [
      { area: 'focus', text: "Focus heeft nu dezelfde kop en tabs als Taken (Overzicht · Vakken · Kalender · Inzichten) met '+ Vak' / '+ Sessie' en een timerknop rechtsboven; de zwevende balk en het rode kruisje zijn weg, de gewone navigatie blijft zichtbaar." },
      { area: 'focus', text: "Vakken zijn kaarten in plaats van een boekenplank: per vak de toets die eraan komt, je uren deze week en de voortgang van je onderwerpen. Gesorteerd op de eerstvolgende toets, en een waarschuwing als je een vak meer dan een week hebt laten liggen." },
      { area: 'focus', text: "Bij een nieuwe sessie of de timer staat het vak van je geplande taak (of je laatst gebruikte vak) al klaar, en kun je meteen een onderwerp kiezen dat meetelt voor de doeluren." },
    ],
  },
  {
    id: 43,
    date: '2026-11-19',
    title: 'Taken via Claude krijgen de juiste lengte',
    items: [
      { area: 'agenda', text: "Een taak met een tijd die Claude inplant (bijv. 15 minuten) staat nu ook zo lang in de agenda, in plaats van standaard een uur." },
    ],
  },
  {
    id: 42,
    date: '2026-11-18',
    title: 'Claude als studiecoach',
    items: [
      { area: 'focus', text: "Claude ziet je vakken, toetsdatums, onderwerpen, cijfers en studiesessies, en kan (na jouw akkoord) sessies loggen, vakken, toetsen en onderwerpen aanmaken en cijfers invullen." },
      { area: 'recap', text: "Claude kan je dag- en weekrecap voorbereiden met wat je echt deed (taken, studietijd, agenda, werk, uitgaven) en hem na jouw akkoord opslaan, inclusief doelen voor morgen." },
    ],
  },
  {
    id: 41,
    date: '2026-11-17',
    title: 'Geld via Claude: meer kunnen en duidelijker',
    items: [
      { area: 'geld', text: "Verwijder je een uitgave die van ING kwam, dan wordt die banktransactie genegeerd en komt hij niet terug bij de volgende sync. Hoorde hij bij je eigen invoer, dan staat hij weer in de inbox." },
      { area: 'geld', text: "Opnames en stortingen bij de geldautomaat heten nu 'Geldautomaat (opname)' of 'Geldautomaat (storting)' in plaats van een lege naam." },
      { area: 'app', text: "Claude kan een al toegevoegde banktransactie opnieuw verwerken (bijv. inkomen → Tikkie-terugbetaling), zoeken op bedrag, vaste inkomsten en eigen categorieën beheren, spaarrekeningen hernoemen, en laat zien welke uitgaven van spaargeld of tijdens een vakantie waren." },
    ],
  },
  {
    id: 40,
    date: '2026-11-17',
    title: 'Claude kent nu je hele planning',
    items: [
      { area: 'app', text: "De Claude-connector heet nu Hypex: naast je geld kan Claude je agenda (ook MijnX en WDK, met jouw aanpassingen), je werkuren, taken, afgeronde taken en notities zien." },
      { area: 'agenda', text: "Claude kan vrije momenten zoeken en (na jouw akkoord) taken en agenda-items inplannen, verplaatsen, afvinken of feed-items aanpassen. Wijzigingen verschijnen vanzelf in de app." },
      { area: 'notities', text: "Claude kan notities lezen, maken en aanvullen, bijvoorbeeld iets op je boodschappenlijst zetten." },
    ],
  },
  {
    id: 39,
    date: '2026-11-17',
    title: 'Reserveringen tellen mee in je budget',
    items: [
      { area: 'geld', text: "Reserveringen bij ING staan nu meteen als uitgave in je budget, met het label 'Reservering'. Zodra ING ze boekt wordt het dezelfde uitgave met het definitieve bedrag en de datum; vervalt een reservering, dan verdwijnt de uitgave." },
    ],
  },
  {
    id: 38,
    date: '2026-11-17',
    title: 'Bank: reserveringen zien',
    items: [
      { area: 'geld', text: "Betalingen die bij ING nog in verwerking zijn (reserveringen) staan nu meteen in de bank-inbox, in een grijs lijstje. Ze tellen nog niet mee; zodra ING ze boekt komen ze als gewone transactie binnen." },
    ],
  },
  {
    id: 37,
    date: '2026-11-17',
    title: 'Geld: overschrijdingen spreiden vanaf november',
    items: [
      { area: 'geld', text: "Te veel uitgegeven vóór november wordt niet meer van je budget afgetrokken; vanaf november wordt een overschrijding weer over de maanden erna gespreid." },
    ],
  },
  {
    id: 36,
    date: '2026-11-17',
    title: 'Bank: echte betaaldatum (ook voor je vakantie)',
    items: [
      { area: 'geld', text: "Uitgaven van ING krijgen nu de dag waarop je betaalde in plaats van de boekdatum (die is vaak 1–3 dagen later, zeker in het buitenland). Zo vallen vakantie-uitgaven in je vakantieperiode en uitgaven aan het eind van de maand in de juiste maand." },
      { area: 'geld', text: "'Opschonen' in de bank-inbox zet de datum van eerder toegevoegde ING-uitgaven ook goed." },
    ],
  },
  {
    id: 35,
    date: '2026-11-17',
    title: 'Spaarrekeningen: overboekingen zien',
    items: [
      { area: 'geld', text: "Tik bij Rekeningen op een spaarrekening om de overboekingen erheen en ervandaan te zien. Nog niet gekoppeld? Kies dan met één tik het spaarnummer (bv. F12156498) dat erbij hoort; vanaf dan loopt het saldo mee." },
    ],
  },
  {
    id: 34,
    date: '2026-11-17',
    title: 'Bank: spaaroverboekingen en Tikkies goed geteld',
    items: [
      { area: 'geld', text: "Overboekingen met je Oranje spaarrekeningen tellen niet meer als uitgave of inkomen — het is alleen geld verschuiven. Daardoor waren je uitgaven (en inkomsten) veel te hoog." },
      { area: 'geld', text: "Tikkies en terugbetalingen van vrienden worden een 'Terugbetaling': die verlaagt de uitgave waarvoor je voorschoot (zelfde categorie) in plaats van als inkomen te tellen." },
      { area: 'geld', text: "Met 'Opschonen' in de bank-inbox zet je eerder verkeerd geïmporteerde regels in één keer recht." },
    ],
  },
  {
    id: 33,
    date: '2026-11-17',
    title: 'Alleen ING vervangt nu echt alles',
    items: [
      { area: 'geld', text: "'Alleen ING' vervangt nu ook je invoer die al aan een ING-transactie gekoppeld was, zodat je overal de omschrijving van ING ziet. Je categorie en 'van spaargeld' blijven daarbij behouden; spaaropnames, stortingen en leningen blijven van jou." },
      { area: 'geld', text: "De knop 'Oudere maanden ophalen' laat zien dat hij bezig is." },
    ],
  },
  {
    id: 32,
    date: '2026-11-17',
    title: 'Bank: oudere maanden ophalen',
    items: [
      { area: 'geld', text: "Bij 'Alleen ING' in de bank-inbox kun je nu oudere maanden ophalen (tot 12 maanden terug). ING geeft dat meestal alleen vlak na opnieuw inloggen; lukt het niet, dan zie je een knop om opnieuw te koppelen." },
    ],
  },
  {
    id: 31,
    date: '2026-11-17',
    title: 'Geld: Alleen ING per maand en snel categorie kiezen',
    items: [
      { area: 'geld', text: "'Alleen ING' werkt nu voor elke maand waarvan ING gegevens heeft: kies de maand, bekijk wat er verandert en bevestig. Eerder genegeerde transacties gaan ook mee." },
      { area: 'geld', text: "Tik in een transactie op het icoontje om meteen een andere categorie te kiezen. Bij uitgaven van de bank onthoudt Hypex die keuze voor die winkel." },
    ],
  },
  {
    id: 30,
    date: '2026-11-17',
    title: 'Bank-inbox: slim vergelijken met je eigen invoer',
    items: [
      { area: 'geld', text: "De inbox vergelijkt je eigen invoer met je ING-afschrift, ook als je meerdere betalingen onder één kopje zette (bv. 'Eten €15,70' = twee pinbetalingen min een Tikkie). Kies Klopt om te koppelen of Gebruik ING om je invoer te vervangen door de losse transacties." },
      { area: 'geld', text: "Per dag zie je je eigen invoer naast de transacties en kun je een transactie zelf koppelen. Eigen invoer zonder bijpassende transactie staat onder 'Niet op je afschrift' (Klopt of Verwijderen)." },
      { area: 'geld', text: "Nieuw: 'Alleen ING' — vervang je losse eigen invoer van deze maand in één keer door de transacties van ING (je ziet eerst wat er verwijderd wordt)." },
    ],
  },
  {
    id: 29,
    date: '2026-11-17',
    title: 'Geld: spaarrekeningen en ING-details',
    items: [
      { area: 'geld', text: "ING deelt spaarrekeningen niet met apps, dus je voegt ze zelf toe bij Rekeningen (saldo + optioneel doel met voortgangsbalk). Hypex werkt het saldo daarna bij met elke overboeking van of naar die rekening." },
      { area: 'geld', text: "Bij uitgaven die van de bank komen zie je een ING-label; tik erop voor de tegenpartij, omschrijving, boekdatum en IBAN zoals op je afschrift." },
      { area: 'geld', text: "Je Geldcoach in Claude kan nu je afschriften doorzoeken (bv. alles bij de PLUS) en totalen per winkel maken, en ziet je spaarrekeningen met doelen." },
    ],
  },
  {
    id: 28,
    date: '2026-11-17',
    title: 'Bank-inbox: oude transacties in één keer negeren',
    items: [
      { area: 'geld', text: "Na het koppelen staan de transacties van de afgelopen 90 dagen in de inbox. Met één knop negeer je alles van vóór deze maand, zodat je alleen nieuwe transacties hoeft te verwerken." },
    ],
  },
  {
    id: 27,
    date: '2026-11-17',
    title: 'Geld: ING automatisch gekoppeld',
    items: [
      { area: 'geld', text: "Koppel je ING-rekeningen (alleen-lezen) in Geld: je ziet het saldo van je betaal- en spaarrekeningen en hoeveel je in totaal hebt gespaard. Bijwerken gebeurt bij openen en elke ochtend." },
      { area: 'geld', text: "Nieuwe banktransacties komen in een inbox met een voorgestelde categorie: tik Toevoegen of Negeren. Kies je een andere categorie, dan onthoudt Hypex dat voor die winkel. Wat je al zelf had ingevoerd, wordt herkend." },
      { area: 'geld', text: "Bij inkomstendag staat je saldo al ingevuld, en Claude kan via de connector ook je saldo's en de inbox bekijken." },
    ],
  },
  {
    id: 26,
    date: '2026-11-17',
    title: 'Geld: praat met Claude over je financiën',
    items: [
      { area: 'geld', text: "Je Geld-app is nu als connector aan Claude te koppelen: Claude kan je budget en uitgaven bekijken, feedback geven en transacties of budgetten voor je toevoegen, aanpassen of verwijderen." },
    ],
  },
  {
    id: 25,
    date: '2026-11-13',
    title: 'Nieuw uiterlijk',
    items: [
      { area: 'app', text: "Dash heeft een rustiger, warmer uiterlijk in de stijl van Claude en Zen browser: warme grijstinten en effen kaarten in plaats van zwart met neon." },
      { area: 'app', text: "Op de computer loopt de zijbalk over in de achtergrond en staat de pagina als één afgerond paneel ernaast. Grote titels en de klok staan in een serif-letter." },
      { area: 'app', text: "Kies bij Instellingen → Stijl tussen Claude (warm oranje), Eigen kleur (je eigen accentkleur) en Zen (neutraal wit/grijs)." },
    ],
  },
  {
    id: 24,
    date: '2026-11-13',
    title: 'Dashboard: compactere kaarten naast Spotify',
    items: [
      { area: 'dashboard', text: "Op een liggend scherm zijn de Pomodoro- en Geld-kaart niet meer uitgerekt tot de hoogte van Spotify, maar zo hoog als hun inhoud." },
      { area: 'dashboard', text: "Werkuren staat nu in dezelfde kolom eronder en vult de rest van de ruimte; de staafjes groeien mee." },
    ],
  },
  {
    id: 23,
    date: '2026-11-13',
    title: 'Geld: tekort-aftrek telt vanaf september',
    items: [
      { area: 'geld', text: "Overschrijdingen van vóór september 2026 worden niet meer van je budget afgetrokken; vanaf september telt alleen wat je vanaf dan te veel uitgeeft." },
    ],
  },
  {
    id: 22,
    date: '2026-11-02',
    title: 'Werkuren per kalendermaand',
    items: [
      { area: 'dashboard', text: "De periode bij Werkuren loopt nu van de 1e t/m de laatste dag van de maand, in plaats van de 25e t/m de 24e." },
    ],
  },
  {
    id: 21,
    date: '2026-10-21',
    title: 'Werkuren: vanaf je start bij WDK',
    items: [
      { area: 'dashboard', text: "Werkuren telt nu pas vanaf 12 oktober (je eerste dag bij WDK); oude Jumbo-diensten tellen niet meer mee in de week- en periodetotalen." },
      { area: 'dashboard', text: "De kaart pakt automatisch je WDK-feed als rooster. Onder 'Bekijk diensten' zie je precies welke diensten meetellen, met de bron, en kun je de bron wijzigen." },
    ],
  },
  {
    id: 20,
    date: '2026-10-21',
    title: 'Werkuren op het dashboard',
    items: [
      { area: 'dashboard', text: "Nieuwe kaart Werkuren: zie hoeveel uur je werkt per week (ma–zo) en per periode van de 25e t/m de 24e, met wat al gewerkt is en wat nog gepland staat." },
      { area: 'dashboard', text: "Vergelijk met de vorige week of periode, blader met ‹ › en tik op een staafje om die dag of week in de agenda te openen." },
      { area: 'dashboard', text: "De uren komen uit je rooster in de agenda (alles van het type Werk, bv. je WDK-feed). Staat er niets? Zet het standaardtype van die feed op Werk of kies de feed in de kaart." },
    ],
  },
  {
    id: 19,
    date: '2026-10-20',
    title: 'Recap: bericht aan jezelf',
    items: [
      { area: 'recap', text: "In je dagrecap kun je nu een bericht voor morgen schrijven, als motivatie voor jezelf. De volgende dag staat het bovenaan Recap, boven je doelen." },
      { area: 'recap', text: "In de weekrecap kan dat ook: je bericht voor volgende week staat dan bovenaan de Week-weergave." },
    ],
  },
  {
    id: 18,
    date: '2026-10-19',
    title: 'Spotify betrouwbaarder op meerdere apparaten',
    items: [
      { area: 'spotify', text: "Luister je op een ander apparaat (bv. je telefoon), dan haalt Dash eerst de echte stand op voordat play/pauze iets stuurt, zodat de knop niet meer het omgekeerde doet." },
      { area: 'spotify', text: "Dash laat niet meer zien dat er iets speelt als er niets afspeelt, en meldt het als het apparaat niet reageert." },
      { area: 'spotify', text: "Was je apparaat even inactief, dan speelt Dash weer af op het apparaat waarop je luisterde in plaats van op een willekeurig ander apparaat." },
      { area: 'spotify', text: "Een vastgelopen verzoek blokkeert de knoppen niet meer, en wat je op een ander apparaat verandert zie je sneller in Dash." },
    ],
  },
  {
    id: 17,
    date: '2026-10-18',
    title: 'Nieuw: Recap',
    items: [
      { area: 'recap', text: "Nieuwe tab Recap: sluit je dag af met scores voor energie, focus en stemming, wat ging goed, wat kan beter, je hoogtepunt en je top 3 doelen voor morgen." },
      { area: 'recap', text: "Bovenaan zie je automatisch wat je die dag gedaan hebt (taken, focustijd, routines) en de doelen die je gisteren voor vandaag koos, om af te vinken. Gisteren vergeten? Dan kun je die eerst nog invullen." },
      { area: 'recap', text: "Op zondag de weekrecap: gemiddelde scores, gehaalde doelen, focustijd en taken vergeleken met vorige week, plus je grootste winst, lessen en 3 doelen voor volgende week." },
      { area: 'recap', text: "Geschiedenis: kalender met je dagscores en een grafiek van energie, focus en stemming. Na 20:00 zie je een stip bij Recap als je hem nog niet hebt ingevuld." },
    ],
  },
  {
    id: 16,
    date: '2026-10-14',
    title: 'Agenda: tijden rond de wintertijd',
    items: [
      { area: 'agenda', text: "Op zondag 25 oktober (de klok gaat een uur terug) stonden items een uur te laat in de agenda, bv. 07:00–17:00 als 08:00–18:00. Ze staan nu weer op de juiste tijd." },
    ],
  },
  {
    id: 15,
    date: '2026-10-14',
    title: 'Tijden tot na middernacht',
    items: [
      { area: 'agenda', text: "Items die tot na middernacht lopen (bv. 15:30–01:00) staan nu goed in de agenda: op de eerste dag tot 24:00 en op de volgende dag van 00:00 tot de eindtijd. Dat geldt ook voor gekoppelde agenda's en werkdiensten." },
      { area: 'agenda', text: "Bij een nieuw event of taak kun je gewoon 15:30–01:00 invullen: de eindtijd telt dan als de volgende dag (je ziet '+1 dag'). Eerder werd dat stilletjes 15:30–16:30." },
      { area: 'agenda', text: "In de maandweergave staat zo'n avond-item op de begindag in plaats van als balk over twee dagen, en in de lijst staat het op de volgende dag als 'tot 01:00'." },
    ],
  },
  {
    id: 14,
    date: '2026-10-12',
    title: 'Zuiniger met de server',
    items: [
      { area: 'app', text: "Achtergrondtaken (pomodoro-, regen- en toetsherinneringen) draaien nu alleen als er echt iets te melden is, zodat Hypex niet meer tegen de serverlimiet aanloopt en offline gaat." },
      { area: 'agenda', text: "Gekoppelde agenda's (Google/MijnX) worden elk kwartier bijgewerkt. Meteen nodig? Gebruik de vernieuwknop bij Agenda's koppelen." },
      { area: 'app', text: "Vrachttijden: de pushmeldingen bij vertraging of aankomst zijn uitgezet. De vrachttijden zelf zie je nog gewoon in de Jumbo-tab." },
    ],
  },
  {
    id: 13,
    date: '2026-10-11',
    title: 'Afgeronde taken blijven bewaard',
    items: [
      { area: 'taken', text: "Nieuw filter Gedaan: per dag zie je wat je hebt afgerond (ook routines), met je voortgang van de laatste 14 dagen, deze week tegenover vorige week en je reeks dagen op rij." },
      { area: 'taken', text: "Per taak de knop Terugzetten: hij staat dan weer open op de dag waar hij gepland stond, ook als je hem dagen geleden afrondde." },
      { area: 'taken', text: "Een taak die je te laat of juist eerder afrondt, wordt bewaard bij de dag waarop je hem deed." },
      { area: 'agenda', text: "Afgeronde taken blijven in de agenda staan (doorgestreept) in plaats van te verdwijnen." },
    ],
  },
  {
    id: 12,
    date: '2026-10-11',
    title: 'Notities inplannen als taak',
    items: [
      { area: 'notities', text: "Plan een notitie in op een dag (bv. Boodschappen op zaterdag middag, eventueel elke week) met de kalenderknop in de notitie. Je ziet dan bovenaan: Gepland, met Verplaats en Uit planning." },
      { area: 'taken', text: "De taak staat in Taken, de agenda en op je dashboard met de voortgang van de lijst (bv. 2/7). Open de taak om de lijst meteen af te vinken; de vinkjes gaan ook in de notitie." },
      { area: 'taken', text: "Alles afgevinkt? Dan is de taak automatisch klaar. Bij een wekelijkse taak of opnieuw inplannen staan de vinkjes daarna weer uit." },
    ],
  },
  {
    id: 11,
    date: '2026-10-11',
    title: 'Agenda: routines verbergen',
    items: [
      { area: 'agenda', text: "Met de knop Routines bovenin de agenda verberg of toon je al je routines, zodat je de rest van je dag beter ziet. Werkt in elke weergave en wordt per apparaat onthouden." },
    ],
  },
  {
    id: 10,
    date: '2026-10-08',
    title: 'Focus op de computer',
    items: [
      { area: 'focus', text: 'Focus heeft op de computer een eigen indeling: een zijbalk met Overzicht, Vakken, Kalender en Inzichten, en "Terug naar Dash" onderaan.' },
      { area: 'focus', text: "Pagina's gebruiken de breedte: bijvoorbeeld de grafiek links en je recente sessies rechts, of de kalender naast het weekoverzicht." },
      { area: 'focus', text: 'Op brede schermen staat de timer vast rechts in beeld; op kleinere schermen start en pauzeer je hem vanuit de zijbalk.' },
      { area: 'focus', text: 'Op je telefoon blijft Focus zoals het was.' },
    ],
  },
  {
    id: 9,
    date: '2026-10-08',
    title: 'Focus: altijd een weg terug',
    items: [
      { area: 'focus', text: 'De rode ✕ naast de onderbalk van Focus staat nu ook op de computer, zodat je altijd terug kunt naar het dashboard (ook met een ingeklapte zijbalk).' },
    ],
  },
  {
    id: 8,
    date: '2026-10-08',
    title: 'Agenda: lessen van vorige dagen blijven echt staan',
    items: [
      { area: 'agenda', text: 'MijnX-lessen van gisteren werden elke nacht rond 00:05 toch nog gewist (tijdzonefout). Dat is opgelost: wat al begonnen of voorbij is, blijft altijd staan.' },
      { area: 'agenda', text: 'De lessen die zo zijn verdwenen (5 t/m 7 oktober) worden bij de volgende synchronisatie teruggezet.' },
    ],
  },
  {
    id: 7,
    date: '2026-10-08',
    title: 'Kleine verbeteringen',
    items: [
      { area: 'notities', text: 'Het menu bij rechtsklikken verschijnt nu bij je muis in plaats van ergens in het midden.' },
      { area: 'spotify', text: 'Afspelen vanuit zoeken begint nu altijd met het nummer dat je zocht, ook als shuffle aan staat; daarna volgt de radio.' },
    ],
  },
  {
    id: 6,
    date: '2026-10-07',
    title: 'Spotify: recent gezocht en radio',
    items: [
      { area: 'spotify', text: 'Onder de zoekbalk zie je wat je eerder zocht: nummers die je afspeelde en artiesten, albums en playlists die je opende. Tik om ze meteen weer te openen of af te spelen.' },
      { area: 'spotify', text: 'Speel je een nummer af vanuit zoeken, dan gaat de muziek daarna door met aanbevolen nummers: andere nummers van de artiest en vergelijkbare nummers uit hetzelfde genre.' },
    ],
  },
  {
    id: 5,
    date: '2026-10-07',
    title: 'Notities: links, mappen ordenen en sneller typen',
    items: [
      { area: 'notities', text: 'Links in notities zijn klikbaar en openen in je browser.' },
      { area: 'notities', text: 'Sleep mappen in de volgorde die jij wilt. Op je telefoon via Wijzig bij Mappen.' },
      { area: 'notities', text: 'Voeg scheidingslijnen tussen mappen toe, eventueel met een label, om ze te groeperen.' },
      { area: 'notities', text: 'Op je telefoon gaat bij een nieuwe notitie meteen het toetsenbord open.' },
      { area: 'app', text: 'Hypex AI is uit het menu gehaald.' },
    ],
  },
  {
    id: 4,
    date: '2026-10-07',
    title: 'Focus in Dash-stijl en beter selecteren',
    items: [
      { area: 'focus', text: 'Focus gebruikt nu je themakleur en dezelfde stijl als de rest van Dash. De indeling blijft hetzelfde.' },
      { area: 'notities', text: 'Selecteer tekst over meerdere regels met de muis, of alles met Ctrl+A. Kopiëren, verwijderen en Ctrl+Z werken over de hele notitie.' },
      { area: 'notities', text: 'Rechtsklik in de mappenkolom om een nieuwe map te maken.' },
      { area: 'app', text: 'Nieuw: dit update-log. Na een update zie je meteen wat er veranderd is, ook als je een paar updates hebt gemist.' },
    ],
  },
  {
    id: 3,
    date: '2026-10-07',
    title: 'Notities in Apple-stijl',
    items: [
      { area: 'notities', text: 'Notities ziet eruit en werkt als Apple Notities: mappen, lijst en notitie, met dezelfde animaties op je telefoon.' },
      { area: 'notities', text: 'Afvinklijsten (bijvoorbeeld voor boodschappen), koppen, opsommingen en genummerde lijsten.' },
      { area: 'notities', text: 'Zet notities vast en veeg op je telefoon naar links om vast te zetten of te verwijderen, met Herstel.' },
      { area: 'notities', text: 'Maak een map afvinkbaar (zoals Updates) om hele notities af te vinken; ze gaan naar Afgerond.' },
      { area: 'notities', text: 'In je eigen themakleur, met een rode ✕ terug naar Home op de telefoon.' },
    ],
  },
  {
    id: 2,
    date: '2026-10-07',
    title: 'Mini Spotify op je dashboard',
    items: [
      { area: 'spotify', text: 'Grote Spotify-kaart naast Pomodoro en Geld, op elk scherm. Op een verticaal scherm staat hij groot eronder.' },
      { area: 'spotify', text: 'Zoeken, je bibliotheek (playlists, albums, gelikte nummers) en een hartje om nummers te liken.' },
      { area: 'spotify', text: 'Meelopende songtekst naast de speler; klik op een regel om erheen te spoelen. Sleep de scheidingslijn om hem breder of smaller te maken.' },
      { area: 'spotify', text: 'Skippen en pauzeren reageren direct en lopen beter synchroon met je telefoon.' },
    ],
  },
  {
    id: 1,
    date: '2026-10-07',
    title: 'Timer op elke tab en agenda-geschiedenis',
    items: [
      { area: 'dashboard', text: 'Loopt je focus-timer, dan staat de timerbalk nu bovenaan elke tab; op de telefoon compact op één regel.' },
      { area: 'agenda', text: 'Lessen van MijnX van vorige dagen blijven bewaard, ook al levert de feed alleen vanaf vandaag.' },
    ],
  },
]

export const LATEST_ID = RELEASES[0]?.id || 0
const SEEN_KEY = 'changelog_seen'

/** Updates die op dit apparaat nog niet gezien zijn (nieuwste eerst). */
export function unseenReleases() {
  let seen = null
  try { seen = localStorage.getItem(SEEN_KEY) } catch { return [] }
  if (seen === null) {
    // Eerste keer: alleen de updates van de laatste paar dagen, niet de hele geschiedenis
    const cutoff = Date.now() - 3 * 86400000
    return RELEASES.filter(r => new Date(r.date + 'T23:59:59').getTime() >= cutoff).slice(0, 5)
  }
  return RELEASES.filter(r => r.id > Number(seen))
}

export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, String(LATEST_ID)) } catch {}
}
