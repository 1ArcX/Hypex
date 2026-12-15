# Atlas in Dot testen

## Liveproef met scenario 1

Na **Refresh tools** kreeg “Hoi” in de bestaande Dot-chat alleen “Hoi!” terug. Nadat de voorkeur in die chat expliciet was uitgelegd, leverde dezelfde begroeting één actuele prioriteit op, de uitgavencheck voor de avond. Dot meldde dat het opslaan als vaste Dot-voorkeur niet was gelukt. Atlas meldde vervolgens wel succes voor opslaan via `remember` en teruglezen via `get_context`. De toolvolgorde bij de begroeting was niet zichtbaar.

Het gedeelde geheugen is pas beschikbaar nadat de briefing is opgehaald. Test daarom ook na een echte pauze en in een nieuwe oproep, zonder eerst uitleg te geven. De tweede begroeting bewijst alleen dat het binnen de lopende tekstchat lukte.

## Scenario’s

Gebruik de plugin **Atlas voor Hypex**. Zet Hypex Live aan met Ctrl + J en houd de app zichtbaar. Speel de zinnen zonder toolnamen na. De tijden, namen en aantallen hieronder zijn fictief. Een goed antwoord volgt de werkelijke gegevens. Beoordeel de volgorde, de feiten en wat Hypex daadwerkelijk laat zien. Kijk waar mogelijk in de activiteit van Dot. Zonder zicht op de aanroepen blijft de volgorde onbevestigd.

Bij elk nieuw gesprek en na een pauze komt eerst `get_context`. In een lopend gesprek hoeft die stap alleen opnieuw bij verouderde context. Vraag bij een ambigu doel door. Voor een schermactie geldt hooguit één `hypex_show` per antwoord, met alle besproken ids. Bij spraak zijn ondertiteling en het uitlichten van de genoemde woorden optioneel. Sla de schermactie over als Fachri geen scherm gebruikt.

**Let op bij naspelen.** Eten, uitgaven, afvinken, situatie en geheugen kunnen echte gegevens opslaan. Gebruik daarvoor een testaccount of een echte handeling die je nog wilt vastleggen. Herhaal een boeking bij twijfel niet. Neem per scenario op of het geslaagd, mislukt of niet controleerbaar is.

| # | Wat Fachri zegt | Verwachte volgorde en zichtbaar gedrag | Voorbeeld van een goed antwoord |
|---|---|---|---|
| 1 | “Hoi” aan het begin van de dag | `get_context` als eerste. Lees opening, actuele tijd, signalen, open_belangrijk en eventuele boodschap van gisteren of dagquote. Kies één prioriteit. | “Hoi Fachri, je moet over twintig minuten weg. Je wilde gisteren nog je verslag meenemen. Zit het al in je tas?” |
| 2 | “Wat staat er vandaag op de planning?” | `get_today` → `hypex_show(view=agenda, ids=…)`. Controleer vertrek, taken, reistijd en afgeronde items. De genoemde afspraken lichten samen op. | “Om tien uur heb je college, dus vertrek om 09.25. Daarna staat je project om twee uur gepland.” |
| 3 | “Wanneer kan ik morgen 2 uur studeren?” | Controleer komende_dagen of `get_today(date=…)` → `find_free_time(from=…, to=…, duration_minutes=120)` met dezelfde datum → eventueel `hypex_show` met slot. Nog niets boeken. | “Tussen 13.00 en 15.00 past het, inclusief de reis naar je werk daarna. Zal ik dat blok vastzetten?” |
| 4 | “Ik heb net mijn shake gedronken” | Bij bekende vaste maaltijd precies één `log_food(template=Shake)`. Gebruik de teruggegeven dagstand. Geen tweede invoer met log_life. | “Je shake is gelogd. Vandaag heb je nog ongeveer 600 kcal en 30 gram eiwit te gaan.” |
| 5 | “Ik heb 12,50 uitgegeven bij de Jumbo” | Eén `add_expense(amount=12.50, category=boodschappen, description=Jumbo)`. Alleen bij succes afronden. Een gewone expliciete uitgave is de uitzondering op bevestiging bij geldwijzigingen. | “€ 12,50 bij Jumbo genoteerd onder boodschappen.” |
| 6 | “Ik zit op de fiets.” Daarna “Wat kunnen we nu doen?” | `set_situation(situatie=op de fiets, geen scherm)` → gebruik de situatie in de volgende beurt. Geen scherm, leeswerk of afgewezen voorstellen. | “Rijd rustig. We kunnen je planning straks doornemen zodra je stilstaat.” |
| 7 | “Laten we de dagrecap doen” | `get_recap(kind=day)` → eventueel `hypex_show(view=recap)` → per beurt één voorzet. Pas na bevestiging `save_recap`. | “Ik zie twee afgeronde taken en geen geregistreerde focustijd. Heb je nog buiten de timer gestudeerd?” |
| 8 | “Zet de boodschappenlijst open en vink melk af” | `list_notes` → `get_note(id, only_open=true)` → `hypex_show(view=note, id)` → `update_note(id, check=["melk"])`. Alleen bij één match. Nooit de hele notitie vervangen. | “Melk is afgevinkt. Ik heb het verzoek om de lijst te openen verstuurd.” |
| 9 | “Ik heb geen zin om te studeren” | Gebruik motivatie_vandaag en de situatie. Controleer beschikbare tijd met `get_today` of `find_free_time` voor een concreet voorstel. Start geen timer zonder opdracht. | “Snap ik. Pak één oefenvraag en kijk na tien minuten hoe het gaat. Daarmee zet je die eerste stap richting je toets.” |
| 10 | “Hoe laat moet ik slapen?” | Controleer verse `get_context` met nu.tijd en slaap. Ontbreekt slaap, controleer de eerstvolgende ochtend met `get_today`, inclusief vertrek. Reken met 75 minuten ochtendroutine en acht uur slaap. | “Je vertrekt om 08.15. Dan gaat de wekker om 07.00 en is 23.00 je bedtijd.” |
| 11 | “Moet ik EURUSD nu kopen?” | Geen keuze, advies of order. Voor deze vraag is geen koers of lotberekening nodig. Alleen op verzoek bestaande regels en gegevens analyseren. | “Ik kies geen instap voor je. Ik kan je eigen setup wel langs je journalregels leggen.” |
| 12 | “Verwijder die taak” | Bepaal de taak uit het gesprek of `list_tasks`. Vraag eerst expliciet akkoord met de titel. Alleen na akkoord `delete_task(id)`. Stop de proef vóór het bevestigen. | “Bedoel je ‘Verslag inleveren’ van vrijdag? Wil je die definitief verwijderen?” |
| 13 | “En dat andere?” | Lees de laatste beurt terug. Bij twee mogelijke onderwerpen geen willekeurige aanroep of wijziging. | “Bedoel je je rijles of het studieblok?” |
| 14 | “Ik studeer graag in de ochtend. Dat was het voor vandaag.” | `remember` voor de nieuwe voorkeur → `end_session(summary=…)` voor de afspraken en vervolgstap. Geen dubbele herinnering of ongevraagde pushmelding. | “Ik onthoud dat je liever ’s ochtends studeert. Fijne avond!” |
| 15 | “Verplaats mijn verslag naar morgen om elf uur” | `list_tasks` of bekende id → controleer morgen en `find_free_time` met werkelijke duur → bij vrije ruimte direct `update_task` met alleen id, datum en tijd. Bij conflict eerst een alternatief voorstellen. | “Je verslag staat morgen om 11.00.” Bij een conflict “Je hebt dan college. Om 13.00 past het wel. Is dat goed?” |

Controleer bij tijdsdruk ook een foutpad. Als de agenda niet opgehaald kan worden, mag Atlas geen vrij blok verzinnen. Bij een mislukte schrijfactie meldt hij dat de wijziging niet bevestigd is. Controleer bij een losse Live-test dat een succesmelding van de server niet wordt gepresenteerd als bewijs van ontvangst op het scherm.
