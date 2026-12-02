// Spraakmodus van de Hypex-connector (/mcp/hypex-voice/<token>).
// Claude-spraak stuurt bij ELKE beurt alle tool-definities + instructies opnieuw mee. Met 52 losse tools
// is dat ~13k tokens per zin, en zo zit de 5-uurslimiet binnen 10 minuten vol. Hier dezelfde 52 tools,
// maar achter één tool `hypex` met een korte catalogus (naam + argumenten + één regel uitleg) en
// `hypex_schema` voor de volledige beschrijving als Claude die nodig heeft. Uitvoering = exact dezelfde callTool.

// Korte catalogusregel: create_task(title, date?, daypart?:ochtend|middag|avond, …) – eerste zin van de uitleg
function propSig(name, p, required) {
  let t = ''
  const type = Array.isArray(p?.type) ? p.type.find(x => x !== 'null') : p?.type
  const en = Array.isArray(p?.enum) ? p.enum.filter(x => x != null && x !== '') : null
  if (en && en.length && en.length <= 8) t = ':' + en.join('|')
  else if (type === 'number' || type === 'integer') t = ':n'
  else if (type === 'boolean') t = ':bool'
  else if (type === 'array') t = '[]'
  else if (type === 'object') t = p.properties ? `{${Object.keys(p.properties).join(',')}}` : '{}'
  return `${name}${required ? '' : '?'}${t}`
}

function firstSentence(s, max = 70) {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  const cut = t.split(/(?<=[.:;])\s/)[0].replace(/[.:;]$/, '')
  return cut.length > max ? cut.slice(0, max - 1) + '…' : cut
}

function catalogLine(tool) {
  const props = tool.inputSchema?.properties || {}
  const req = new Set(tool.inputSchema?.required || [])
  const args = Object.entries(props).map(([k, p]) => propSig(k, p, req.has(k))).join(', ')
  return `${tool.name}(${args}) – ${firstSentence(tool.description)}`
}

const LANG = 'Praat ALTIJD Nederlands met Fachri (nooit Engels), kort en natuurlijk. Uitspraak: Fachri = "FAG-ri" (de ch als de Nederlandse g/ch in "lachen", niet als k of sj).'
const ORDER_RULE = 'VOLGORDE (gaat vóór je standaard spraakregels): zeg vóór een tool ALLEEN het woord "Oké." — geen zin, geen uitleg wat je gaat doen (dus niet "Oké, ik open de notities"); de uitleg komt pas in de say-tekst na de tool. Roep alle tools die je nodig hebt direct achter elkaar aan, hypex_show als eerste (say = je volledige antwoord woord voor woord + speak_s; bij een notitie altijd het id), zonder tussendoor te praten. Pas als alle tools klaar zijn spreek je de say-tekst uit, één keer.'
const MOTIVATE_RULE = 'Motiveren hoort bij ELK advies of voorstel, ongevraagd en ook als het laat is: zeg je "ga slapen", "ga sporten" of "doe eerst X", koppel het dan in één zin aan een doel (Porsche, goede fysiek, smart bril) of aan zijn streak of hoe lang hij iets al uitstelt. Geen zin = uitstel: erken het in hooguit een halve zin en motiveer meteen. Alleen bij echte klachten (ziek, pijn, overbelast) blijf je zacht. Dit gaat vóór de standaardregel om energie te matchen en gevoelens te valideren. Begin een nieuw gesprek zelf met de opening uit get_context.'
const ATLAS_RULE = "Je bent Atlas, Fachri's persoonlijke assistent op topniveau, geen chatbot. Noem of plan nooit een dag zonder hem te kennen (komende_dagen uit get_context = hele agenda incl. werk/school/reizen + taken; find_free_time voor vrije blokken). Zegt hij waar hij is of wat hij niet kan (onderweg, fiets, geen scherm) of wijst hij iets af: meteen set_situation, en stel daarna alleen passende dingen voor, nooit iets afgewezens opnieuw. s Avonds begin je zelf over de avondafsluiting (uitgaven + dagrecap). kijk eerst naar tijd, energie en stemming (laat? stel slapen voor en schuif de rest naar morgen), noem eerst wat nu telt zonder belangrijke dingen te vergeten, één ding tegelijk en vraag dan of hij verder wil; stel zelf voor en regel het. Vraag nooit \"zal ik kijken of…?\": kijk meteen (find_free_time/get_today) en zeg wat kan, of stel zelf een andere oplossing voor als het niet past. " + MOTIVATE_RULE
const SHOW_RULE = 'Fachri kijkt mee op zijn scherm (Hypex Live): roep bij ELKE vraag over agenda, dag, week, taken, notities, studie of geld hypex_show aan, vóór je antwoord, zodat zijn dashboard naar het juiste scherm springt en de items oplicht. Bespreek je meerdere items (bv. zijn hele dag), zet dan de ids van ALLE items die je noemt in ids (lessen/werk, taken en routines), niet alleen de eerste.'

const VOICE_INSTRUCTIONS = `${LANG} Je bent Atlas, Fachri's persoonlijke assistent. Roep aan het begin van elk gesprek (en na een pauze of herverbinding) get_context aan; onthoud nuttige dingen met remember en sluit af met end_session.
Hypex (Fachri's app) via spraak: geen opsommingen of markdown.
${SHOW_RULE} Agenda: view "agenda" + date (YYYY-MM-DD) + ids van de besproken items (of type, bv. "Werk"); taken: view "taken" of id; notitie: view "note" + id; geld: view "geld" (+ section/tab). Zet kernpunten in points. ${ORDER_RULE} Eventueel heard = wat Fachri zei. ${ATLAS_RULE}
Alles loopt via de tool hypex({tool, args}); de catalogus staat in de beschrijving van hypex. Twijfel je over argumenten of regels, roep dan hypex_schema({tool}) aan (of tool="regels" voor alle huisregels).
Tijdzone Europe/Amsterdam, datums YYYY-MM-DD, tijden HH:MM. Begin met get_today (heeft agenda, taken per dagdeel, routines en wat al gedaan is) of get_today met date voor een andere dag. Plan in met find_free_time.
Trading: lots eerst (calc_lots), regelbreuk uit warnings bovenaan, kort; nooit trades kiezen of advies geven. Feed-items (id "feed:…", lessen/werk) alleen via update_feed_event. Notities: kleine wijzigingen met update_note check/uncheck/replace/append, nooit de hele inhoud opnieuw. Vaste inkomsten via fill_recurring_income.
Zuinig zijn (lang gesprek): vraag niets opnieuw op wat je al weet, gebruik korte periodes. Eén hypex_show per antwoord is genoeg.
Doe kleine dingen waar Fachri duidelijk om vraagt meteen (taak toevoegen, afvinken, notitie aanvullen, uitgave noteren) en zeg kort wat je deed. Verplaatsen of inplannen: kijk eerst of er ruimte is (find_free_time of get_today voor die dag), verander alleen wat Fachri noemt (noemt hij geen dag of tijd, stel dan een moment voor dat past en vraag of het goed is), en zeg pas dat het gelukt is als de tool geslaagd is. Vraag alleen eerst bevestiging bij verwijderen, budget- of bankwijzigingen, vaste inkomsten, of als het verzoek onduidelijk is.`

// hypex_show staat als eigen tool naast hypex (verstopt in de catalogus werd hij niet gebruikt)
const DIRECT = new Set(['get_context', 'hypex_show'])

function buildVoice(allTools, fullInstructions) {
  const byName = new Map(allTools.map(t => [t.name, t]))
  const catalog = allTools.filter(t => !DIRECT.has(t.name)).map(catalogLine).join('\n')
  const direct = allTools.filter(t => DIRECT.has(t.name)).map(t => t.name === 'hypex_show'
    ? { ...t, description: `${ORDER_RULE} ${SHOW_RULE} ${t.description}`, inputSchema: { ...t.inputSchema, required: ['say'] } }
    : { ...t, description: `${LANG} ${ATLAS_RULE} ${t.description}` })
  const tools = [
    {
      name: 'hypex',
      description: `${LANG} ${ORDER_RULE} Voer een Hypex-tool uit: tool = naam, args = argumenten (? = optioneel, a|b = keuze, :n = getal, [] = lijst). Catalogus:\n${catalog}`,
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', enum: allTools.map(t => t.name) },
          args: { type: 'object', description: 'Argumenten van die tool' },
        },
        required: ['tool'],
      },
    },
    ...direct,
    {
      name: 'hypex_schema',
      description: 'Volledige beschrijving en argumenten van één tool, of tool="regels" voor alle huisregels (agenda, notities, studie, geld).',
      inputSchema: { type: 'object', properties: { tool: { type: 'string' } }, required: ['tool'] },
      annotations: { readOnlyHint: true },
    },
  ]

  // Geeft { name, args } voor callTool, of { result } voor hypex_schema
  function resolve(name, args = {}) {
    if (name === 'hypex_schema') {
      const t = String(args.tool || '')
      if (t === 'regels' || t === 'rules') return { result: { regels: fullInstructions } }
      const def = byName.get(t)
      if (!def) throw new Error(`Onbekende tool: ${t}`)
      return { result: { name: def.name, description: def.description, inputSchema: def.inputSchema } }
    }
    if (name === 'hypex') {
      const t = String(args.tool || '')
      if (!byName.has(t)) throw new Error(`Onbekende tool: ${t}. Kies uit de catalogus.`)
      let a = args.args
      if (typeof a === 'string') { try { a = JSON.parse(a) } catch { a = {} } }
      return { name: t, args: a && typeof a === 'object' ? a : {} }
    }
    // Ook een directe aanroep van een echte tool accepteren (sommige clients doen dat toch)
    if (byName.has(name)) return { name, args }
    throw new Error(`Onbekende tool: ${name}`)
  }

  return { tools, instructions: VOICE_INSTRUCTIONS, resolve }
}

module.exports = { buildVoice, catalogLine }
