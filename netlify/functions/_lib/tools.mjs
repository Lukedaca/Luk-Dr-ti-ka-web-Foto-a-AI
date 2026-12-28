// Nástroje, které smí model navrhnout. Cíle (sekce, stránky) tu nejsou: dodá je za běhu živý web
// v `buildActionsPrompt` a server ověří, že na webu opravdu jsou.

const TOOLS = [
  {
    type: "function",
    function: {
      name: "scroll_to",
      description: "Plynule scrolluje na danou sekci stránky.",
      parameters: {
        type: "object",
        properties: {
          section: { type: "string", minLength: 1, maxLength: 80 },
        },
        required: ["section"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "highlight_element",
      description: "Krátce zvýrazní sekci stránky.",
      parameters: {
        type: "object",
        properties: { target: { type: "string", minLength: 1, maxLength: 80 } },
        required: ["target"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "navigate",
      description: "Otevře stránku tohoto webu.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", minLength: 1, maxLength: 160 } },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "toggle_theme",
      description: "Přepne světlý/tmavý režim webu.",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["light", "dark", "toggle"] },
        },
        required: [],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "prefill_contact_form",
      description: "Vyplní pole v kontaktním formuláři na základě konverzace. NEODESÍLÁ formulář.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", maxLength: 80 },
          email: { type: "string", maxLength: 120 },
          message: { type: "string", maxLength: 500 },
          service: { type: "string", maxLength: 80 },
        },
        required: [],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "send_inquiry",
      description: "Odešle poptávku přímo Lukášovi přes Formspree. Volej až po explicitním souhlasu uživatele.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 80 },
          email: { type: "string", minLength: 5, maxLength: 120 },
          message: { type: "string", minLength: 5, maxLength: 1500 },
          service: { type: "string", maxLength: 80 },
          phone: { type: "string", maxLength: 30 },
        },
        required: ["name", "email", "message"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "request_callback",
      description: "Odešle žádost o zpětný telefonát přes Formspree.",
      parameters: {
        type: "object",
        properties: {
          phone: { type: "string", minLength: 5, maxLength: 30 },
          name: { type: "string", maxLength: 80 },
          time_window: { type: "string", maxLength: 80, description: "Např. 'dnes odpoledne', 'zítra dopoledne'" },
          topic: { type: "string", maxLength: 200 },
        },
        required: ["phone"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "subscribe_newsletter",
      description: "Přihlásí email k newsletteru přes Formspree.",
      parameters: {
        type: "object",
        properties: {
          email: { type: "string", minLength: 5, maxLength: 120 },
        },
        required: ["email"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "book_consultation",
      description: "Odešle žádost o konzultaci v daný den/čas přes Formspree. Lukáš termín potvrdí ručně.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 80 },
          email: { type: "string", minLength: 5, maxLength: 120 },
          date: { type: "string", maxLength: 30, description: "Např. '2026-05-12' nebo 'příští pondělí'" },
          time: { type: "string", maxLength: 30 },
          topic: { type: "string", maxLength: 300 },
        },
        required: ["name", "email", "topic"],
        additionalProperties: false,
      },
    },
  },

  {
    type: "function",
    function: {
      name: "send_brief_to_email",
      description: "Pošle hotový brief přímo Lukášovi přes Formspree. Volej až po souhlasu uživatele.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 80 },
          email: { type: "string", minLength: 5, maxLength: 120 },
          brief: { type: "object", description: "Strukturovaný brief object." },
        },
        required: ["name", "email", "brief"],
        additionalProperties: false,
      },
    },
  },
];

const TOOL_NAMES = TOOLS.map((t) => t.function.name);
const TOOL_NAME_SET = new Set(TOOL_NAMES);

function getToolByName(name) {
  return TOOLS.find((t) => t.function.name === name) || null;
}

function isWhitelistedTool(name) {
  return TOOL_NAME_SET.has(name);
}

const MAX_ACTIONS_PER_RESPONSE = 3;

/** Pokyny k akcím jen s cíli, které má živý web právě teď. */
function buildActionsPrompt(web) {
  const sekce = [...new Map(web.mista.filter((m) => m.kotva && m.uroven === 1).map((m) => [m.kotva, m.nadpis])).entries()];
  const stranky = [...web.polozky.map((p) => [p.cesta, p.nazev]), ...web.odkazy.filter((o) => !o.ven && o.cesta.startsWith("/")).map((o) => [o.cesta, o.nazev])];
  return `AKCE NA STRÁNCE
- Akci proveď jen při výslovném záměru přesunout se nebo něco otevřít: "ukaž", "otevři", "přejdi", "vezmi mě na". Když se uživatel jen ptá, odpověz textem.
- Nejvýš ${MAX_ACTIONS_PER_RESPONSE} akce, vždy spolu s textovou odpovědí. Zápis akce: <function=JMÉNO>{"argument":"hodnota"}</function>
- scroll_to {"section"} smí mít jen tyto hodnoty: ${sekce.map(([id, nadpis]) => `${id} (${nadpis})`).join(", ")}
- navigate {"path"} smí mít jen tyto hodnoty: ${stranky.map(([cesta, nazev]) => `${cesta} (${nazev})`).join(", ")}
- toggle_theme {"mode": "light" | "dark" | "toggle"} jen když si uživatel řekne o změnu vzhledu.
- Kontaktní formulář nikdy nevyplňuj ani neodesílej.`;
}

export {
  TOOLS,
  TOOL_NAMES,
  getToolByName,
  isWhitelistedTool,
  MAX_ACTIONS_PER_RESPONSE,
  buildActionsPrompt,
};
