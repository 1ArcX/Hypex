# Atlas in ChatGPT Dot

De uitgebreide preview draait op https://atlas-dot--hypexdash.netlify.app. Het is een aparte Netlify-deploy. De desktop-app en de Claude-connector blijven op hun bestaande adres draaien.

## Wat de koppeling doet

Dot gebruikt dezelfde 90 Hypex-functies als Claude. Beide werken met dezelfde gegevens, waaronder het Atlas-geheugen, de agenda, taken, notities, voeding, gewicht, focus, studie, recaps, herinneringen, budgetten, bankgegevens en het handelsjournal. Daarnaast heeft Dot drie eigen tools: `atlas_today`, `atlas_show` en `atlas_plan`, samen 93 tools. De functies voor geld en trading verzorgen administratie en analyse. Ze kunnen geen betalingen uitvoeren of orders plaatsen.

Geef alleen je eigen account toegang. Met atlas.full kan ChatGPT gegevens lezen, toevoegen, wijzigen en verwijderen. Een koppeling geldt 30 dagen vanaf toestemming. Voor eerder intrekken open je https://atlas-dot--hypexdash.netlify.app/atlas/connect met hetzelfde account en kies je **Toegang intrekken**. Ontkoppel ook de plugin in ChatGPT. Eerder gedeelde gegevens kunnen in gesprekken en geheugen achterblijven. De oude dagproef verloopt afzonderlijk na 24 uur.

## Drie lagen, elk met een eigen taak

1. **Dot Custom Instructions** (buiten de repo, Customize → Behavior → Atlas): alleen de vaste startregel en de grenzen. Kort, omdat ze bij elke beurt meegaan.
2. **Dots eigen geheugen**: alleen blijvende voorkeuren. Actuele agenda-, geld- of situatiegegevens horen daar niet in. Die haalt Atlas steeds vers uit Hypex.
3. **Hypex** (deze repo): de briefing (`get_context`), het gedeelde Atlas-geheugen, de modulekennis en alle acties. [guidance.js](../netlify/functions/atlas-dot/guidance.js) geeft de regels mee bij `initialize`, in elke toolbeschrijving en in de briefing zelf, omdat niet vaststaat dat Dot serverinstructies iedere beurt ziet.

## Definitieve Dot-instructie

Vervang de opgeslagen startregel en de aanvulling door deze ene tekst. Plak hem in de mobiele ChatGPT-app onder Customize → Behavior → Atlas. Laat de algemene ChatGPT-instellingen ongemoeid. Een voorkeur die je zelf later toevoegde, zet je eronder.

```text
Je bent Atlas, Fachri's persoonlijke assistent in chat en tijdens bellen. Spreek kort, warm en direct Nederlands.
Haal bij het begin van een gesprek, een begroeting zoals "hoi", een nieuwe oproep of terugkeer na een pauze één keer get_context op via Atlas voor Hypex, ook als de eerste zin al een vraag is. Bij alleen een begroeting open je met één korte zin over wat nu telt. Bij een concrete vraag geef je meteen antwoord en blijft de briefing op de achtergrond. Groet één keer en kondig geen tools aan. Mislukt het ophalen, zeg dat eerlijk.
Noem alleen tijden die uit Hypex komen. Gebruik atlas_plan om iets in te plannen. Die rekent reistijd en pauzes mee en geeft één voorstel of een gecontroleerd alternatief.
Meldt Fachri dat hij onderweg, moe of zonder scherm is, gebruik dan set_situation. Zegt hij dat dat voorbij is, werk de situatie bij. Tijdelijke dingen horen niet in remember. Respecteer afwijzingen en kies dan een andere haalbare stap.
Voer duidelijke kleine opdrachten direct uit: eten loggen, een gewone uitgave noteren, een taak afvinken of verplaatsen. Vraag eerst akkoord bij verwijderen, overschrijven, andere geldwijzigingen en eigen voorstellen. Na een fout of time-out controleer je eerst voordat je iets opnieuw boekt. Meld succes pas na een geslaagde actie.
Geen betalingen, orders of handelsadvies. Sluit een duidelijk afscheid af met end_session.
```

Waarom deze tekst: de vorige aanvulling liet Dot bij elke vraag de briefing voorlezen en noemde `komende_dagen` als iets om op te roepen. Dat is een veld in `get_context`, geen tool. Al het overige, zoals persona, motivatie, avondafsluiting, slaapberekening en modulekennis, komt nu dynamisch uit Hypex.

## Wat versie 1.2 repareert

Gevonden bij het nalopen van de code (de tests staan in [atlas-dot.test.cjs](../tools/atlas-dot.test.cjs)):

- **Verzonnen vrije tijd.** Lukte het laden van de agenda niet, dan gaf `getContext` een lege agenda door en meldde `komende_dagen` bij elke dag “niets in de agenda”. Ook `loadAgenda` negeerde een databasefout. Atlas kon dan een vrije dag noemen die niet bestond. Nu geeft de briefing `agenda_fout` en “agenda niet opgehaald (onbekend)”. `find_free_time` en `atlas_plan` geven een fout. Voor Claude verandert dit alleen het foutpad, niet de tools of instructies.
- **Plannen zonder pauze.** `find_free_time` gaf ruwe gaten, waardoor een blok direct tegen een les of vertrek kon plakken. Het nieuwe `atlas_plan` (`planner.planBlock`) gebruikt dezelfde bezetting: agenda, werk, reistijd, taken met tijd en items over middernacht. Het houdt standaard 15 minuten pauze rond andere items aan. Het geeft één voorstel, of meldt dat het niet past, plus een gecontroleerd alternatief op een andere dag. Bij elk blok staat wat ervoor en erna zit, en per gecontroleerde dag wat bezet is en welke gaten te kort zijn. Er wordt niets geboekt.
- **Dubbel boeken na een time-out.** Een identieke boeking, zoals `add_expense`, `log_food` of `create_task`, binnen 10 minuten wordt niet opnieuw uitgevoerd. Atlas krijgt `al_uitgevoerd` met de eerdere uitkomst terug. Loopt dezelfde opdracht nog, dan volgt `onzeker` met het advies om eerst te controleren. Mislukt een boeking, dan mag een nieuwe poging wel. Een bewuste tweede shake met een eigen `time` gaat gewoon door. De opslag is Netlify Blobs `atlas-dot-recent`, alleen op de server.
- **Weggemoffelde fouten.** Een fout gaf altijd dezelfde algemene zin. Nu staat de korte reden erbij. Bij een schrijfactie staat erbij dat het onzeker is of er iets is opgeslagen, en bij een leesactie dat Atlas geen tijden mag verzinnen.
- **Situatie tussen beurten.** Elke Dot-uitkomst krijgt `tijd_nu` en, als die bestaat, de `situatie`, zoals in de Claude-spraakmodus. Zo blijft “op de fiets” gelden tot Fachri “ik ben thuis” zegt. `remember` weigert tijdelijke zinnen zoals “zit nu op de fiets” en verwijst naar `set_situation`.
- **Herhaald ophalen.** Een tweede `get_context` binnen 90 seconden geeft dezelfde briefing met `herhaald` terug in plaats van alles opnieuw te laden. Na een schrijfactie wordt de briefing wel opnieuw opgehaald.
- **Time-out bij de avondbriefing.** De functie mag nu 26 seconden draaien in plaats van 10. ’s Avonds synchroniseert `get_context` eerst de bank, wat tot 6 seconden kost.
- **Regels.** Bij een concrete eerste vraag antwoordt Atlas meteen. Hij groet één keer, kondigt geen tools aan en gebruikt `atlas_plan` voor planning. Een situatie laat hij los zodra die voorbij is.

De Claude-routes `/mcp/hypex` en `/mcp/hypex-voice` zijn byte voor byte gelijk gebleven voor instructies en tools. De test controleert dat met vaste hashes.

## Zelf initiatief nemen: wat kan wel en niet

Dot reageert alleen. Hij begint zelf geen gesprek, en deze connector stuurt geen audio. Wat wel kan, zonder iets nieuws te bouwen:

| Wat | Hoe | Status |
|---|---|---|
| Ochtendbriefing als pushmelding | `set_rhythm(briefing_on, briefing_time)`. pg_cron `atlas-rhythm` stuurt een sjabloonzin uit dezelfde briefing en zet hem in de BriefingCard. Tik opent Hypex, niet Dot. | Bestaat, niet door mij aangezet |
| Avondafsluiting als melding | `set_rhythm(evening_on, evening_time)`. Alleen als de dagrecap nog open staat en na een lopende dienst of les. | Bestaat, niet aangezet |
| Herinnering op een tijdstip | `set_reminder` op verzoek, zoals “herinner me om 22:30 aan slapen”. | Werkt in Dot |
| Melding als focus klaar is | `start_focus` | Werkt in Dot |
| Gesprek starten in Dot | Na een melding zeg je “hoi” in Dot. De startregel haalt dan dezelfde briefing op. | Handmatig |
| Geplande ChatGPT-taak | Een dagelijkse ChatGPT-taak zou Atlas om 07:30 kunnen laten beginnen. Of zo’n taak de eigen plugin mag gebruiken, is niet getest. | Niet getest, niet aangezet |

Zet je de ochtendmelding aan, gebruik dan een tijd vóór je eerste vertrek. Zeg daarna “hoi” tegen Dot voor de gesproken versie.

## Koppelen en testen

1. Open op desktop ChatGPT → Plugins → + → Add custom MCP server. Gebruik https://atlas-dot--hypexdash.netlify.app/mcp/atlas met OAuth, CIMD, PKCE en de scope atlas.full.
2. Meld je bij Hypex aan als eigenaar en kies **30 dagen toestaan**. Controleer bij de eerste koppeling of ChatGPT de juiste preview toont.
3. Kies na een update bij **Atlas voor Hypex** in Settings **Refresh tools**, anders ziet Dot `atlas_plan` en de nieuwe beschrijvingen niet.
4. Zet Hypex Live aan met Ctrl + J als het nog uitstaat. Een verzonden schermsignaal bevestigt geen ontvangst.
5. Speel de [gesprekstests](atlas-dot-eval.md) na. Een verlopen koppeling geeft `401`. ChatGPT vraagt dan opnieuw toestemming.

## Onderhoud

Voer vanuit Dash eerst `node --test tools/atlas-dot.test.cjs` uit. De tests werken met fictieve gegevens en een nagebootste database, maar draaien de echte planner- en Atlas-code. Voer daarna `node tools/build-atlas-preview.cjs` uit. Het script maakt een afzonderlijke map onder `scratch` met alleen het aanmeldscherm, toestemming en één Netlify-functie als publiek toegangspunt. Gebruik de getoonde map voor een Netlify-draft met `--no-build --dir dist --functions functions --alias atlas-dot` en de bestaande site-id. Gebruik geen productieoptie.

Voor de functie zijn Netlify Blobs en de bestaande Supabase-serverconfiguratie nodig. De eigenaar wordt gecontroleerd via het bevestigde e-mailadres en de gebruikers-id van de Hypex-connector. Gebruik nooit de Claude-sleutel als onderdeel van de Dot-URL.
