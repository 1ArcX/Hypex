# Atlas in ChatGPT Dot

De uitgebreide preview draait op https://atlas-dot--hypexdash.netlify.app. Het is een aparte Netlify-deploy. De desktop-app en de Claude-connector blijven op hun bestaande adres draaien.

## Wat de koppeling doet

Dot gebruikt dezelfde 90 Hypex-functies als Claude. Beide werken met dezelfde gegevens, waaronder het Atlas-geheugen, de agenda, taken, notities, voeding, gewicht, focus, studie, recaps, herinneringen, budgetten, bankgegevens en het handelsjournal. De twee snelkoppelingen atlas_today en atlas_show blijven beschikbaar. De functies voor geld en trading verzorgen administratie en analyse. Ze kunnen geen betalingen uitvoeren of orders plaatsen.

Geef alleen je eigen account toegang. Met atlas.full kan ChatGPT gegevens lezen, toevoegen, wijzigen en verwijderen. Een koppeling geldt 30 dagen vanaf toestemming. Voor eerder intrekken open je https://atlas-dot--hypexdash.netlify.app/atlas/connect met hetzelfde account en kies je **Toegang intrekken**. Ontkoppel ook de plugin in ChatGPT. Eerder gedeelde gegevens kunnen in gesprekken en geheugen achterblijven. De oude dagproef verloopt afzonderlijk na 24 uur.

## Diagnose en gedrag in versie 1.1

De eerste uitgebreide Dot-versie gaf bij `initialize` 490 tekens mee. De Claude-versie leverde 8.872 tekens. In `atlasApi.run` verving Dot bovendien de volledige persona van `get_context` door dezelfde korte instructie. De briefing had dus wel de planning, maar miste de regels voor prioriteit, actuele tijd, afgewezen voorstellen en motivatie. De planner vroeg ook bij expliciete kleine opdrachten opnieuw toestemming.

De [MCP-specificatie in de officiële SDK](https://kotlin.sdk.modelcontextprotocol.io/kotlin-sdk-core/io.modelcontextprotocol.kotlin.sdk.types/-initialize-result/index.html) laat het aan de client over om serverinstructies aan het model te geven. Er is geen bevestiging dat Dot ze iedere beurt ontvangt. [OpenAI beschrijft wel hoe metadata de toolkeuze beïnvloedt](https://developers.openai.com/plugins/guides/optimize-metadata). Daarom geeft [guidance.js](../netlify/functions/atlas-dot/guidance.js) de zes regels door bij het starten en in de briefing zelf. De instructies van de afzonderlijke onderdelen komen uit de bestaande Claude-connector. Beschrijvingen benoemen wanneer een tool past en welk alternatief er is.

De 92 afzonderlijke tools hebben al eigen invoerschema’s. Er was geen bewijs dat het aantal op zichzelf verkeerde keuzes veroorzaakte. De simulatie controleert onder meer dat `log_food` het veld `template` accepteert en een bedacht veld `meal` afwijst vóór uitvoering. Deze test meet de interface, niet de keuzes van het model. De korte daglijst bevat geen ids. Gebruik voor planning met markeringen `get_today` en voor vrije blokken `find_free_time`.

Bij spraak hoeft Dot niet verplicht “Oké” te zeggen. Ondertitels via `say`, `speak_s` en `steps` blijven optioneel. Een expliciete gewone uitgave mag direct worden genoteerd. Bij andere financiële wijzigingen, verwijderen en overschrijven vraagt Atlas eerst akkoord. Dit zijn gedragsregels voor het model, geen extra technische blokkades.

Na een update kies je bij de plugin **Atlas voor Hypex** in Settings de knop **Refresh tools** om de beschrijvingen bij te werken. Gebruik de [15 gesprekstests](atlas-dot-eval.md) om het gedrag in tekst en spraak te beoordelen. Een begroeting in een nieuw gesprek is de belangrijkste controle op automatische toolkeuze.

## Koppelen en testen

1. Open op desktop ChatGPT → Plugins → + → Add custom MCP server. Gebruik https://atlas-dot--hypexdash.netlify.app/mcp/atlas met OAuth, CIMD, PKCE en de scope atlas.full.
2. Meld je bij Hypex aan als eigenaar en kies **30 dagen toestaan**. Controleer bij de eerste koppeling of ChatGPT de juiste preview toont.
3. Zet Hypex Live aan met Ctrl + J als het nog uitstaat. De bestaande desktopversie kan nog de tekst Claude MCP tonen. Het kanaal werkt voor beide assistenten.
4. Vraag Atlas “Wat staat er vandaag op mijn planning? Open mijn agenda.” Test daarna “Open mijn takenlijst.” Controleer de navigatie in Hypex. Een verzonden signaal bevestigt op zich geen ontvangst.
5. Vraag voor een briefing naar je belangrijkste aandachtspunten. De functie get_context gebruikt het gedeelde geheugen en kan in de avond de bankgegevens synchroniseren. Gebruik set_rhythm alleen met de gewenste tijden voor Hypex-pushmeldingen. Deze connector maakt geen eigen audioberichten.

## Onderhoud

Voer vanuit Dash eerst node --test tools/atlas-dot.test.cjs uit. De tests werken met fictieve gegevens. Voer daarna node tools/build-atlas-preview.cjs uit. Het script maakt een afzonderlijke map onder scratch met alleen het aanmeldscherm, toestemming en één Netlify-functie als publiek toegangspunt. Gebruik de getoonde map voor een Netlify-draft met --no-build --dir dist --functions functions --alias atlas-dot en de bestaande site-id. Gebruik geen productieoptie.

Voor de functie zijn Netlify Blobs en de bestaande Supabase-serverconfiguratie nodig. De eigenaar wordt gecontroleerd via het bevestigde e-mailadres en de gebruikers-id van de Hypex-connector. Gebruik nooit de Claude-sleutel als onderdeel van de Dot-URL.
