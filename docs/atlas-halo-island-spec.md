# Atlas Halo Island — Design & Handoff Spec (voor Claude)

> [!NOTE]
> **Gekozen richting (definitief):** **Liquid Glass** · Accent **Hypex Terracotta** (`var(--accent, #D97757)`) · **Ambient Halo: Normaal** (`0.85`).  
> **Architectuur:** **Claude Chat via MCP-connector** (de directe Gemini Live API-belmodus staat uit). De HUD in Hypex is dus een pure, ultra-strakke **live companion display** aangestuurd via `useLiveStore` (Supabase live-kanaal) — **zonder** belknop, microfoon, speaker-mute, kostenmeter of tekstinvoerveld.  
> **Interactieve referentie:** [atlas-halo-island-prototype.html](./atlas-halo-island-prototype.html)  
> **Doelbestanden in `Dash`:** `src/live/LiveHud.jsx` + `src/live/live.css` (en optioneel `Live` → `Atlas` label + warme orb-kleur in `src/components/Sidebar.jsx`).

---

## 1. Visuele identiteit & Tokens

Vervang het oude koude cyaan (`#3fd0ff` op `#060c12`), de 4 hoekbeugels (`.hl-corner`) en de scanline volledig door warme **Hypex v3 Liquid Glass**-tokens die automatisch meestijgen met `var(--accent)`:

```css
.hl-root {
  --atlas: var(--accent, #D97757);
  --atlas-glass: rgba(20, 19, 17, 0.88);
  --atlas-glass-sub: rgba(22, 21, 19, 0.84);
  --atlas-border: rgba(255, 250, 240, 0.13);
  --atlas-border-active: color-mix(in srgb, var(--atlas) 42%, transparent);
  --atlas-soft: color-mix(in srgb, var(--atlas) 14%, transparent);
  --atlas-glow: color-mix(in srgb, var(--atlas) 34%, transparent);
  --atlas-halo-strength: 0.85; /* Normaal */
  --atlas-spring: cubic-bezier(0.32, 1.16, 0.44, 1);

  position: fixed;
  inset: 0;
  z-index: 9000;
  pointer-events: none;
  color: var(--c-text, #F3F1EA);
  font-family: inherit;
}
```

### Typografie binnen Atlas
- **Ondertitels van Atlas (`subs[0].say`) & Onderwerptitel (`topic.title`):** `var(--font-serif)` (`Source Serif 4`, `14.5px–16px`, `line-height: 1.4`) — voelt direct als onderdeel van Hypex.
- **Status, timestamps & actie-chips (`toasts`, `log`):** `ui-monospace, 'SFMono-Regular', Consolas, monospace`, `10px–10.5px`.
- **Wat jij zei in Claude (`subs[0].heard`):** `12px`, `italic`, `var(--c-text-3)`.

---

## 2. Ambient Halo (Schermrand-aura · Intensiteit: Normaal)

Geen hoekbeugels (`.hl-corner`) meer. In plaats daarvan 3 lichte, `pointer-events: none` lagen op de viewport:

1. **`.hl-halo-edge`** (`inset: 0`) — subtiele warme binnen-randgloed rond het scherm:
   ```css
   box-shadow:
     inset 0 0 0 1px color-mix(in srgb, var(--atlas) 19%, transparent),
     inset 0 14px 48px -12px color-mix(in srgb, var(--atlas) 36%, transparent),
     inset 0 0 90px -28px color-mix(in srgb, var(--atlas) 24%, transparent);
   ```
2. **`.hl-halo-aurora`** — zachte lichtvlek achter de Top-Center Island (`top: -54px; left: 50%; transform: translateX(-50%); width: 540px; height: 150px; filter: blur(18px)`), radial-gradient vanuit `color-mix(in srgb, var(--atlas) 31%, transparent)` naar `transparent`.
3. **`.hl-halo-scan`** — `2px` haarlijn bovenaan (`top: 0`), alleen zichtbaar tijdens een actieve MCP-actie / `pulse` of `remotePhase === 'thinking'` (zachte horizontale sweep van `1.6s`).

### Halo-gedrag gekoppeld aan `useLiveStore`
| Trigger vanuit Claude Connector | Halo opacity | Visueel gedrag |
|---|---|---|
| **Stand-by (`connected`, geen recente activiteit)** | `0.10` (rustig, nauwelijks zichtbaar) | Geen animatie |
| **MCP-actie / `pulse` / `thinking`** | `1.0` | `.hl-halo-scan` veegt subtiel over de bovenrand (`1.6s`) + Atlas Core draait sneller |
| **Nieuwe ondertitel (`subs` update) / `speaking`** | `1.0` | Aurora breder (`640px`) + zachte adem-puls (`2.4s`), zakt na ~8s rustig terug naar stand-by |
| **`error` (geen live-kanaal)** | `0.35` (gedempt) | Geen puls; foutmelding zichtbaar in uitgeklapt paneel |

---

## 3. Positie & Layout-gedrag (Top-Center Anchor)

De Island zweeft los bovenaan in het midden (**Liquid Glass** floating pill):

- **Desktop (verticale zijbalk links):** `top: 12px`, gecentreerd over het hoofdvenster (`left: calc(50% + var(--sidebar-half, 108px)); transform: translateX(-50%)`).
- **Desktop (horizontale bovenbalk):** `top: calc(var(--topbar-h, 52px) + 8px); left: 50%; transform: translateX(-50%)`.
- **Mobiel / iPad (`isMobile`):** `top: max(10px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); max-width: calc(100vw - 24px)`.

---

## 4. De 3 Morph-niveaus van de Dynamic Island

Door het wegvallen van de bel-/API-knoppen is de Island nog compacter en rustiger. Alle overgangen gebruiken `--atlas-spring`:

### Niveau A — Compact Pill (Stand-by)
- **Afmeting:** `~178px × 40px` in stand-by (`160px` mobiel), rekt elastisch uit naar `~300px–340px × 42px` zodra Claude een actie uitvoert of een nieuwe subtitle/topic pusht.
- **Border-radius:** `999px`.
- **Inhoud van links naar rechts:**
  1. **Atlas Core Orb (`26px`):** Warme terracotta/crème versie van `LiveOrb` (2 contraroterende gestippelde/gesegmenteerde ringen + ademende kern; licht op bij elke `pulse`).
  2. **Naam + Status:** `Atlas` · `•` · `Verbonden` / `Verbinden…` / `Voert uit…` / `Spreekt` (of de korte `topic.title` als die actief is).
  3. **Subtiele activiteits-pulse (3–5 mini bars):** Alleen actief tijdens `pulse` / `thinking` / `speaking`; in stand-by ingetogen (laag) of verborgen voor maximale rust.
  4. **2 mini-knoppen (`24px × 24px` rond):** Uitklap-chevron en (op hover of bij openen) sluiten (`Ctrl+J`).
- **Interactie:** Klikken op de pill zelf schakelt direct naar **Uitgeklapt** (en weer terug).

### Niveau B — Whisper Subtitles (Standaard zodra Claude praat of acties uitvoert)
- De bovenste pill blijft slank (`~320px × 42px`), zodat de volledige Agenda/Hypex-pagina vrij blijft.
- Direct **8px onder de pill** zweeft de `.hl-whisper-strip`:
  - **Whisper-bubble** (wanneer `subs[0]` recent is): `rgba(22, 21, 19, 0.84)` met `backdrop-filter: blur(20px)`, `border-radius: 16px`, `max-width: 470px`:
    - Bovenste regel (optioneel, klein cursief): `Jij: “{subs[0].heard}”`
    - Hoofdtekst (`Source Serif 4`, `14.5px`): `{subs[0].say}`
  - **Toast-chips eronder (`useLiveStore.toasts`):** Compacte terracotta-omrande pills (bijv. `✦ 4 Jumbo-diensten gemarkeerd · Week 50`) — vervangt de losse `.hl-toasts` onderin het scherm, zodat alle Atlas-feedback op één rustige plek zit.
  - **Auto-fade:** Zodra er ~8 seconden geen nieuwe `subs` of `pulse` binnenkomt, fade-out de whisper-bubble rustig terug naar de Compact Pill (de geschiedenis blijft direct terug te lezen door op de Island te klikken).

### Niveau C — Uitgeklapt Paneel (Klik op Island, of bij `topic.points` / `error`)
- De pill morpht vloeiend omlaag naar `width: 440px` (`min(360px, calc(100vw - 24px))` op mobiel) met `border-radius: 26px` en `max-height: calc(100vh - 96px); overflow-y: auto`.
- **Klikken buiten de Island of `Esc`** klapt hem terug naar Whisper/Pill.
- **Secties van boven naar beneden (100% Claude MCP-data):**
  1. **Top Pill Row** (blijft op exact dezelfde plek staan als header — geen layout-jump).
  2. **Status & Acties-strip:** Connector-badge (`CLAUDE MCP · LIVE`) + subtiele icon-knoppen rechts: `Wissen` (leegt topic/subs/log lokaal) en `Live-modus uit (Ctrl+J)`.
  3. **Verbindingswaarschuwing** (alleen bij `status === 'error'`).
  4. **Onderwerp & Punten (`topic.title` + `topic.points`):** Warme sub-kaart (`background: color-mix(in srgb, var(--atlas) 8%, transparent)`, `border: 1px solid color-mix(in srgb, var(--atlas) 24%, transparent)`, `border-radius: 14px`) met serif titel en nette bullet-lijst.
  5. **Laatste ondertitels (`subs`):**
     - `subs[0].heard` (klein cursief) + `subs[0].say` (`Source Serif 4`, `15px`).
     - Eerdere regels (`subs.slice(1, 5)`) compact daaronder in `12px`, `var(--c-text-2)`.
  6. **Activiteitenlog (`log`):** Compacte lijst (`max 6` regels) met monospace tijd (`17:02`) + actieomschrijving.
  7. **Lege stand-by staat** (als `subs`, `topic` en `log` leeg zijn): Rustige 2-regelige uitleg: *"Verbonden met Claude · Praat of typ in Claude Chat — Hypex navigeert, markeert en vat live mee samen."*

---

## 5. Belangrijkste CSS-blokken voor `src/live/live.css`

```css
/* Liquid Glass Island Shell */
.hl-island {
  pointer-events: auto;
  position: relative;
  width: 178px;
  background: var(--atlas-glass);
  backdrop-filter: blur(26px) saturate(140%);
  -webkit-backdrop-filter: blur(26px) saturate(140%);
  border: 1px solid var(--atlas-border);
  border-radius: 999px;
  box-shadow:
    0 14px 36px rgba(0, 0, 0, 0.52),
    0 0 0 1px color-mix(in srgb, var(--atlas) 10%, transparent),
    inset 0 1px 0 rgba(255, 250, 240, 0.09);
  overflow: hidden;
  transition:
    width 0.46s var(--atlas-spring),
    border-radius 0.42s var(--atlas-spring),
    border-color 0.35s ease,
    box-shadow 0.4s ease;
}

.hl-root.is-active .hl-island {
  width: 332px;
  border-color: var(--atlas-border-active);
  box-shadow:
    0 18px 46px rgba(0, 0, 0, 0.62),
    0 0 28px -4px var(--atlas-glow),
    inset 0 1px 0 rgba(255, 250, 240, 0.14);
}

.hl-island.is-expanded {
  width: 440px;
  border-radius: 26px;
}

/* Smooth Drawer Morph (geen max-height hacks) */
.hl-drawer {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 0.42s var(--atlas-spring), opacity 0.26s ease;
}
.hl-island.is-expanded .hl-drawer {
  grid-template-rows: 1fr;
  opacity: 1;
}
.hl-drawer-inner { overflow: hidden; }
```

---

## 6. Checklist voor Claude bij implementatie

- [ ] **API/bel-UI eruit laten:** Geen `useJarvisLive` call-knoppen, geen mic/speaker mute, geen kostenmeter en geen typ-balk in `LiveHud.jsx` — puur aangestuurd door `useLiveStore` (`status`, `topic`, `subs`, `log`, `toasts`, `pulse`).
- [ ] **Naamgeving in UI:** Overal `Atlas` in plaats van `Jarvis`.
- [ ] **Sidebar `LiveOrb` (`Sidebar.jsx`):** Warme `var(--accent, #D97757)` styling i.p.v. `#3fd0ff`.
- [ ] **Hoekbeugels (`.hl-corner`), `.hl-status` en losse `.hl-toasts` verwijderen:** Alles komt samen in de ene Top-Center Liquid Glass Island + Whisper-strip + Ambient Halo.
- [ ] **Pointer-events:** `.hl-root`, `.hl-halo` en `.hl-anchor` blijven `pointer-events: none`; alleen `.hl-island` en `.hl-whisper-bubble` krijgen `pointer-events: auto`.
- [ ] **Reduced motion:** Respecteer `@media (prefers-reduced-motion: reduce)` door de aurora-puls en orb-rotatie uit te schakelen.
