# Lukas Drsticka Web

Portfolio web pro fotografii, AI projekty a automatizace. Web je pripraveny pro deploy na Netlify a obsahuje prepinani jazyka `CZ / EN`.

## Co je soucasti

- staticky frontend v rootu projektu
- buildovane assety v `dist/`
- Netlify Functions v `netlify/functions/`
- hybridni agent „Lukas AI" (chat + hlas) napojeny pres Netlify Functions
- jazykovy prepinac `CZ / EN` s ulozenim volby a podporou `?lang=cs|en`

## Lokalni spusteni

### 1. Instalace

```bash
npm install
```

### 2. Development

```bash
npm run dev
```

To spusti:

- Tailwind watch
- lokalni staticky server

### 3. Produkcni build

```bash
npm run build
```

Build udela:

- `dist/css/styles.min.css`
- `dist/js/*.min.js`
- optimalizaci obrazku

## Netlify deploy

Projekt je pripraveny pro Netlify z GitHub repozitare.

- build command: `npm run build`
- publish directory: `.`
- functions directory: `netlify/functions`

Konfigurace je v [netlify.toml](./netlify.toml).

## Agent „Lukas AI" (stav 28. 12. 2026)

- **Nic neni ulozene predem.** Poradi odpovedi: zivy web -> FrameMind Solution -> Gemini jen jako zaloha s textem webu -> priznani, ze to web neuvadi. Web cte `src/lib/zivy-osobni-web.mjs` (v prohlizeci otevrenou stranku, na serveru stazenou), odpoved z nej sklada `src/config/lukas.mjs`. Zmena textu, galerie nebo kontaktu na webu se v odpovedich projevi sama, do 5 minut i na serveru. Fakta, sekce ani cesty do kodu agenta nepatri; hlida to `tests/lukas-zivy-web.test.mjs`.
- Lokalni jadro **FrameMind Solution 5.0.1** ve `vendor/framemind-solution` (GhostPilot 4.0 s `AgentRuntime`, izolovaným Shadow-DOM `GhostPilotOverlay` se Spotlight Curtain a Live Mission Bar Undo/Takeover, `ActionTransactionLog` Undo/Verify, samoopravným A11y DOM Graph, lokálním `PageContextSensor`, bezpečnou `Cross-Page Mission Recipe`, tvrdší `ClickSafety`, deiktickým označováním přes `CSS.highlights`, kauzálním rozbalováním `unfoldAncestors`, Minimum-Jerk Homing kurzorem, `LiveDomKnowledgeSync` Fact Drift Guard, rozšířeným `WebMcpBridge`, `DecisionTrace` „Jak agent rozhodl“, `TurnTakingController`, `CzechConversationEngine`, `MultilingualBridge`, `GoalWorkflowEngine`, opt-in WebGPU/LiveKit adaptéry a podepsanou aktivací hlasu přes `FRAMEMIND_VOICE_CONSENT_SECRET`). Bezi v prohlizeci (`src/js/chatbot.js`) i na serveru (`netlify/functions/chat.mjs` vytvari engine pres `createLukasEngine`); konfigurace je v `src/config/lukas.mjs`. Na Gemini jde dotaz jen kdyz ho jadro nezna, je nastaveny klic a projde `SafetyShield.isSafeForProvider`.
- Nove funkce jadra 1.3.0 (facets, slotDependencies, listConjunction, upsertRecords) jsou opt-in a osobni web je nezapina.
- Co jadro nezna, odpovi Google Gemini: `gemini-3.8-flash`, zalozni `gemini-3.7-flash` (env `GEMINI_CHAT_MODEL` v produkci nenastavena). Prohlidka (`tour.mjs`) take `gemini-3.8-flash`.
- Hlas: Nativni Web Speech API v prohlizeci (STT) a Google Gemini 3.8 Flash Lite TTS (Sulafat) pres Netlify funkci vyzadujici podepsane potvrzeni souhlasu (`/api/voice-consent` + `FRAMEMIND_VOICE_CONSENT_SECRET`), jen na zadost navstevnika. Microsoft Azure byl kompletne vyrazen.
- Kompletni seznam poskytovatelu a dat: `docs/compliance/PROCESSOR_REGISTER.md`.

## Týdenní analytika agenta

Widget posílá provozní kódy přímo vlastnímu příjmu FrameMind. Server uchovává denní součty 90 dní a týdenní e-mail doručí do oddělené vlastní schránky správce. Kontaktní formuláře dále zpracovává Netlify Forms.

Počítají se konverzace, zprávy, témata, prohlídky, chyby a úspěšně odeslané formuláře přes agenta. Nejde o počet unikátních lidí ani o potvrzené zakázky. Přehled běží v pondělí v 05:00 UTC (6:00/7:00 Praha), za sedm dokončených UTC dnů.

Konfigurace, omezení, retence a ověření: [docs/AGENT-ANALYTICS.md](docs/AGENT-ANALYTICS.md).

## AI a voice konfigurace

Environment variables se nastavuji jen v Netlify (nikdy do repozitare). Nazvy, ktere kod cte, najdes prikazem `grep -rhoE "process\.env\.[A-Z_]+" netlify/functions | sort -u` — hodnoty z dashboardu nevypisuj.

## Jazykove verze

Web umi:

- prepnout mezi `CZ` a `EN`
- ulozit vybranou verzi do localStorage
- otevrit primo konkretni jazyk pres URL:

```text
/?lang=cs
/?lang=en
```

## Testy

```bash
npm test   # testy webu (tests/*.test.mjs) + testy vendorizovaneho jadra
```

## Doporuceny release postup

```bash
npm test
npm run build
git add <zmenene soubory>
git commit -m "..."
git push
```

Netlify site `lukasdrsticka` je napojeny na GitHub (`main`), push spusti deploy automaticky a build (`npm run build`) bezi na Netlify — `dist/js` se necommituje.
