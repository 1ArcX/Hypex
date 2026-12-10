# Hypex prijs-agent

Klein programma op je pc. Het leest koersen uit een **MT5-demo** en stuurt ze naar Hypex:
- live prijzen en candles;
- DXY, berekend;
- prijsalerts, die als pushmelding op je telefoon komen.

**Alleen-lezen:** het plaatst nooit orders, logt nergens in en slaat geen wachtwoorden of accountnummers op. Op je Funding Pips-account of een echt account draait het niet; dan weigert het.

> Je pc moet aanstaan, met MT5 open en ingelogd, anders werken de prijsalerts niet. Valt de agent uit, dan krijg je op werkdagen tussen 09:00 en 18:00 binnen ~2 min de melding "Prijs-agent offline".
>
> Nieuws, het handelsvenster en de 30-dagenregel werken ook als de pc uit staat.

## Eenmalig instellen

1. **Demo-account.** Open bij een broker naar keuze een gratis MT5-demo. Die broker moet EURUSD, GBPUSD, EURGBP, USDJPY, USDCAD, USDSEK, USDCHF, goud en NAS100 hebben.
   - Installeer de MT5 van die broker in een **eigen map**, bijvoorbeeld `C:\Program Files\MT5 Demo`, los van je Funding Pips-MT5.
   - Log daar in met de demogegevens. Het wachtwoord blijft in MT5.
2. **Python 3** van python.org. Vink "Add python.exe to PATH" aan. Daarna:
   ```powershell
   pip install MetaTrader5
   ```
3. **Sleutel.** Ga in Hypex naar Trading → Alerts → Prijs-agent → "Sleutel maken" en kopieer de sleutel.
4. **Config.** Kopieer `config.example.json` naar `config.json` en vul in:
   - `agent_key`: de sleutel uit stap 3.
   - `mt5_path`: het pad naar `terminal64.exe` van de demo-MT5.
   - `symbols`: alleen aanpassen als je broker andere namen gebruikt. Bijvoorbeeld `"NAS100": "USTEC"`, `"XAUUSD": "GOLD"` of `"EURUSD": "EURUSD.m"`.
5. **Controle:**
   ```powershell
   python agent.py --once
   ```
   Je ziet alle prijzen en de berekende DXY. Staat er "GEEN PRIJS", pas dan dat symbool aan in `config.json`.
6. **Testmelding:**
   ```powershell
   python agent.py --test
   ```
   Komt de melding niet binnen? Zet dan op je telefoon in Hypex → Instellingen de meldingen aan.
7. **Automatisch starten bij het inloggen:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-task.ps1
   ```

## Goed om te weten
- **DXY (berekend)** wordt berekend met de ICE-formule uit de zes paren. Hij kan een paar punten afwijken van TVC:DXY op TradingView.
- **Tijden** komen van de broker en worden automatisch naar NL-tijd omgezet. Klopt het uur niet, zet dan `server_utc_offset_hours` vast, bijvoorbeeld `2`.
- **Logboek:** `agent.log` in deze map.
- **Stoppen:** Taakbeheer → `pythonw.exe` beëindigen. Weghalen uit de Taakplanner:
  ```powershell
  Unregister-ScheduledTask -TaskName "Hypex prijs-agent" -Confirm:$false
  ```
- **Tests (zonder MT5):**
  ```powershell
  python -m unittest test_logic
  ```
