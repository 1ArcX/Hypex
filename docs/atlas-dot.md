# Atlas in ChatGPT Dot

De uitgebreide preview draait op https://atlas-dot--hypexdash.netlify.app. Het is een aparte Netlify-deploy. De desktop-app en de Claude-connector blijven op hun bestaande adres draaien.

## Wat de koppeling doet

Dot gebruikt dezelfde 90 Hypex-functies als Claude. Beide werken met dezelfde gegevens, waaronder het Atlas-geheugen, de agenda, taken, notities, voeding, gewicht, focus, studie, recaps, herinneringen, budgetten, bankgegevens en het handelsjournal. De twee snelkoppelingen atlas_today en atlas_show blijven beschikbaar. De functies voor geld en trading verzorgen administratie en analyse. Ze kunnen geen betalingen uitvoeren of orders plaatsen.

Geef alleen je eigen account toegang. Met atlas.full kan ChatGPT gegevens lezen, toevoegen, wijzigen en verwijderen. Een koppeling geldt 30 dagen vanaf toestemming. Voor eerder intrekken open je https://atlas-dot--hypexdash.netlify.app/atlas/connect met hetzelfde account en kies je **Toegang intrekken**. Ontkoppel ook de plugin in ChatGPT. Eerder gedeelde gegevens kunnen in gesprekken en geheugen achterblijven. De oude dagproef verloopt afzonderlijk na 24 uur.

## Koppelen en testen

1. Open op desktop ChatGPT → Plugins → + → Add custom MCP server. Gebruik https://atlas-dot--hypexdash.netlify.app/mcp/atlas met OAuth, CIMD, PKCE en de scope atlas.full.
2. Meld je bij Hypex aan als eigenaar en kies **30 dagen toestaan**. Controleer bij de eerste koppeling of ChatGPT de juiste preview toont.
3. Zet Hypex Live aan met Ctrl + J als het nog uitstaat. De bestaande desktopversie kan nog de tekst Claude MCP tonen. Het kanaal werkt voor beide assistenten.
4. Vraag Atlas “Wat staat er vandaag op mijn planning? Open mijn agenda.” Test daarna “Open mijn takenlijst.” Controleer de navigatie in Hypex. Een verzonden signaal bevestigt op zich geen ontvangst.
5. Vraag voor een briefing naar je belangrijkste aandachtspunten. De functie get_context gebruikt het gedeelde geheugen en kan in de avond de bankgegevens synchroniseren. Gebruik set_rhythm alleen met de gewenste tijden voor Hypex-pushmeldingen. Deze connector maakt geen eigen audioberichten.

## Onderhoud

Voer vanuit Dash eerst node --test tools/atlas-dot.test.cjs uit. De tests werken met fictieve gegevens. Voer daarna node tools/build-atlas-preview.cjs uit. Het script maakt een afzonderlijke map onder scratch met alleen het aanmeldscherm, toestemming en één Netlify-functie als publiek toegangspunt. Gebruik de getoonde map voor een Netlify-draft met --no-build --dir dist --functions functions --alias atlas-dot en de bestaande site-id. Gebruik geen productieoptie.

Voor de functie zijn Netlify Blobs en de bestaande Supabase-serverconfiguratie nodig. De eigenaar wordt gecontroleerd via het bevestigde e-mailadres en de gebruikers-id van de Hypex-connector. Gebruik nooit de Claude-sleutel als onderdeel van de Dot-URL.
