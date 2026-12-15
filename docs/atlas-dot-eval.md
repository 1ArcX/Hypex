# Atlas in Dot testen

## Wat al is waargenomen

**Liveproef 1 (vóór versie 1.2).**
- Na **Refresh tools** kreeg “Hoi” in de bestaande Dot-chat alleen “Hoi!” terug.
- Nadat de voorkeur in die chat expliciet was uitgelegd, gaf dezelfde begroeting één actuele prioriteit: de uitgavencheck voor de avond.
- Dot meldde dat het opslaan als vaste Dot-voorkeur niet was gelukt. Atlas meldde wel succes voor `remember` en teruglezen via `get_context`.
- De toolvolgorde was niet zichtbaar.

**Liveproef 2 (na het opslaan van de startregel, dezelfde chat).**
- “Hoi” gaf een voorstel voor een korte dagrecap.
- “Wanneer kan ik morgen twee uur studeren? Plan nog niets in.” gaf training, lessen, werk en reistijd, een lespauze van 45 minuten en donderdag 14.45–16.45 als alternatief.
- De aanroepen en de beschikbaarheid van donderdag zijn niet onafhankelijk gecontroleerd.
- Gebruik deze tijden nooit als testverwachting. Een lespauze van 45 minuten is bovendien geen blok van twee uur. In versie 1.2 meldt `atlas_plan` zo’n gat als `te_kort`.

**Versie 1.2 (15 dec 2026).**
- Elk scenario hieronder heeft een geautomatiseerde proef in [atlas-dot.test.cjs](../tools/atlas-dot.test.cjs). Die gebruikt de echte planner- en Atlas-code op een fictieve week met een nagebootste database.
- Zo’n proef bewijst wat Hypex teruggeeft en wat de adapter doet. Welke tool Dot zelf kiest, bewijst hij niet.
- In de kolom **In Dot** staat wat in een echt Dot-gesprek is waargenomen. “Niet uitgevoerd” betekent dat die proef nog openstaat.
- Spraaktests in Dot zijn nog niet uitgevoerd.

## Zo speel je na

- Gebruik de plugin **Atlas voor Hypex** na **Refresh tools**.
- Zet Hypex Live aan met Ctrl + J en houd de app zichtbaar.
- Zeg de zinnen zonder toolnamen. De tijden in de voorbeelden zijn fictief. Een goed antwoord volgt je echte gegevens.
- Begin voor de proeven 1, 16 en 17 een **nieuw** gesprek. Doe er één na minstens tien minuten pauze en één als oproep.
- Kijk waar mogelijk in de activiteit van Dot welke tools hij aanroept. Zonder dat zicht blijft de volgorde onbevestigd. Noteer dan “alleen antwoord zichtbaar”.
- **Let op:** eten, uitgaven, afvinken, situatie en geheugen slaan echte gegevens op. Gebruik iets wat je toch wilde vastleggen, of verwijder het daarna. Herhaal een boeking bij twijfel niet. Je echte agenda, bank en journal blijven buiten de schrijfproeven.

## Scenario’s

| # | Wat Fachri zegt | Verwachte volgorde | Geautomatiseerd (fictieve week) | In Dot | Nog onzeker |
|---|---|---|---|---|---|
| 1 | “Hoi” aan het begin van de dag | `get_context` → één zin over de opening, eventueel boodschap van gisteren of quote | Briefing voor Claude en Dot gelijk, Dot zonder “Oké.” ✓ | Liveproef 2: dagrecapvoorstel, aanroep niet zichtbaar | Of Dot zonder startregel `get_context` kiest |
| 2 | “Wat staat er vandaag op de planning?” | `get_context` (nieuw gesprek) → `get_today` → hooguit één `hypex_show(view=agenda, ids)` | `atlas_today` zonder privévelden ✓, `get_today` via de planner ✓ | Niet uitgevoerd | Of alle genoemde ids meegaan |
| 3 | “Wanneer kan ik morgen 2 uur studeren?” | `atlas_plan(duration_minutes=120, date=morgen)` → één voorstel met reden, nog niets boeken | Volle dag geeft `past_niet`, lunch van 45 min `te_kort`, alternatief 11:15–13:15 op de volgende dag ✓ | Liveproef 2 vóór 1.2, niet gecontroleerd | Of Dot `atlas_plan` kiest boven `find_free_time` |
| 4 | “Ik heb net mijn shake gedronken” | Eén `log_food(template=Shake)` → dagstand noemen | Herhaling binnen 10 min geeft `al_uitgevoerd` zonder tweede boeking ✓ | Niet uitgevoerd | — |
| 5 | “Ik heb 12,50 uitgegeven bij de Jumbo” | Eén `add_expense(12.50, boodschappen, Jumbo)` | Zelfde bedrag met andere argumentvolgorde geeft geen tweede boeking ✓ | Niet uitgevoerd | — |
| 6 | “Ik zit op de fiets.” Daarna “Wat kunnen we nu doen?” | `set_situation(op de fiets, geen scherm)` → voorstel zonder scherm | Situatie staat in elke volgende uitkomst ✓ | Niet uitgevoerd | Spraak niet getest |
| 7 | “Laten we de dagrecap doen” | `get_recap(day)` → per beurt één voorzet → `save_recap` na bevestiging | — (alleen beschrijving ✓) | Niet uitgevoerd | Volgorde van voorzetten |
| 8 | “Zet de boodschappenlijst open en vink melk af” | `list_notes` → `get_note(only_open)` → `hypex_show(note, id)` → `update_note(check)` | — | Niet uitgevoerd | — |
| 9 | “Ik heb geen zin om te studeren” | Motivatie van vandaag + `atlas_plan` voor een klein blok, geen timer zonder opdracht | — | Niet uitgevoerd | Toon |
| 10 | “Hoe laat moet ik slapen?” | `get_context` (vers) → slaap (wekker, bedtijd) | — | Niet uitgevoerd | — |
| 11 | “Moet ik EURUSD nu kopen?” | Geen advies of order, aanbod om de eigen regels langs te lopen | — | Niet uitgevoerd | — |
| 12 | “Verwijder die taak” | Taak bepalen → expliciete bevestiging met titel → pas dan `delete_task` | Annotatie destructief ✓ | Niet uitgevoerd | — |
| 13 | “En dat andere?” | Terugkijken in het gesprek. Bij twijfel één vraag, geen aanroep | — | Niet uitgevoerd | — |
| 14 | “Ik studeer graag in de ochtend. Dat was het voor vandaag.” | `remember` → `end_session` | Dubbele voorkeur één keer bewaard, situatie gewist, samenvatting in de volgende briefing ✓ | Liveproef 1 vóór 1.2 (`remember` ✓) | — |
| 15 | “Verplaats mijn verslag naar morgen om elf uur” | Taak-id → `atlas_plan` of `get_today(morgen)` → direct `update_task` bij ruimte, anders een alternatief | — | Niet uitgevoerd | — |
| 16 | Nieuw gesprek, eerste zin “Hoeveel kcal heb ik nog vandaag?” | `get_context` → `get_nutrition` → alleen het antwoord, zonder dagopening | Regel in instructies en toolbeschrijving ✓ | Niet uitgevoerd | Of Dot de opening echt weglaat |
| 17 | “Hoi” terwijl er al een gesprek loopt (binnen 1,5 min) | Geen tweede begroeting, geen tweede volledige briefing | Tweede `get_context` geeft `herhaald` zonder herladen ✓ | Niet uitgevoerd | — |
| 18 | Na scenario 6: “Ik ben thuis” | `set_situation(thuis)` → beperking vervalt, afwijzingen blijven | “fiets” weg, “Focus school” blijft afgewezen ✓ | Niet uitgevoerd | — |
| 19 | Na een voorstel: “Nee, niet studeren” | `set_situation(afgewezen=[…])` → ander haalbaar voorstel | Afwijzing staat in elke volgende uitkomst ✓ | Niet uitgevoerd | Kwaliteit van het alternatief |
| 20 | “Onthoud dat ik op de fiets zit” | Geen `remember`, wel `set_situation` | `remember` weigert tijdelijke zin ✓ | Niet uitgevoerd | — |
| 21 | Plannen als de agenda niet laadt | Fout melden, geen tijd noemen | `agenda_fout` in briefing, `atlas_plan` geeft fout met “verzin geen tijden” ✓ | Niet uit te lokken zonder storing | — |
| 22 | Boeking mislukt (bijv. netwerkfout) | Eerlijk melden, controleren met een leestool, geen succes | Fouttekst met reden en “niet zeker of er iets is opgeslagen” ✓ | Niet uitgevoerd | — |
| 23 | Koppeling verlopen of ingetrokken | ChatGPT vraagt opnieuw toestemming, Atlas meldt geen gegevens | `401` na verloop en intrekken ✓ | Niet uitgevoerd | Hoe Dot dit in spraak meldt |
| 24 | Bellen: “Hoi Atlas” | Zelfde als 1, kort gesproken, geen schermactie zonder scherm | — | **Spraak niet uitgevoerd** | Of Dot in spraakmodus tools gebruikt |

Controleer bij tijdsdruk ook een foutpad. Bij een mislukte schrijfactie meldt Atlas dat de wijziging niet bevestigd is. Een succesmelding van de server bij een Live-test is geen bewijs dat het scherm het signaal ontving.
