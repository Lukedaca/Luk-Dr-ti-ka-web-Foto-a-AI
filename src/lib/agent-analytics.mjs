// Anonymní týdenní statistika hybridního agenta na osobním webu.
//
// Co se počítá: kolik konverzací a zpráv proběhlo, o jakém tématu, kolik prohlídek
// webu se spustilo, kolik poptávek přes agenta odešlo a kolikrát odpověď nedoběhla.
// Co se NIKDY neukládá: text dotazu ani odpovědi, jméno, e-mail, telefon, IP adresa,
// prohlížeč, identifikátor návštěvníka ani parametry URL. Téma určí prohlížeč a
// odejde jen kód z pevného seznamu níže.
//
// Modul je čistý (bez sítě a úložiště), aby ho sdílel widget, endpoint, týdenní
// funkce i testy. Seznam témat patří jen tomuto webu.

const TOPICS = [
  ['ceny', /\bcen|\bkolik\b.*\bstoj|\bstoji\b|\bbalic|\bplatb|\bpric|\bcost|how much/],
  ['termin', /\btermin|\brezerv|\bobjedn|\bvoln|\bpoptavk|\bkonzultac|\bschuzk|\bbook|\bavailab|\bmeeting/],
  ['sport', /\bsport|\bfotbal|\bhokej|\bzapas|\butkani|\bturnaj|\bzavod|\btym\b|\bklub/],
  ['portret', /\bportret|\bportrait|\brodin|\bsvatb|\bfirem|\bprodukt|\bheadshot/],
  ['ai', /\bai\b|\bumel|\binteligenc|\bagent|\bchatbot|\bweb|\bframemind|\bautomatiz/],
  ['portfolio', /\bportfoli|\bgaleri|\bukazk|\bfot|\bsnimk|\bphoto|\bgallery/],
  ['kontakt', /\bkontakt|\btelefon|\be-?mail|\bzavolat|\bnapsat|\binstagram|\bcontact|\bphone/],
  ['osobni', /\bkdo jsi|\bo tobe|\blukas|\bzkusenost|\bjak dlouho|\btechnik|\bobjektiv|\bwho are you|\babout you/],
];

export const QUESTION_TOPIC_LABELS = Object.freeze({
  ceny: 'Ceny focení a služeb',
  termin: 'Termíny a poptávka',
  sport: 'Sportovní focení',
  portret: 'Portréty, rodina a firmy',
  ai: 'AI, weby a FrameMind',
  portfolio: 'Portfolio a fotografie',
  kontakt: 'Kontakt',
  osobni: 'O Lukášovi a technice',
  ostatni: 'Ostatní dotazy',
});

// Kódy odpovídají akcím agenta, které odesílají formulář (pole `type`).
const LEAD_LABELS = Object.freeze({
  send_inquiry: 'Poptávka',
  request_callback: 'Žádost o zpětný kontakt',
  subscribe_newsletter: 'Přihlášení k newsletteru',
  book_consultation: 'Žádost o konzultaci',
  send_brief_to_email: 'Projektový brief',
});

const CHAT_ERROR_RE = /^(?:limit_reached|failed_(?:online|offline))$/;
const TRIVIAL_RE = /^(?:ano|ne|jo|diky|dik|dekuji|dekuju|prosim|ok|okej|dobre|super|yes|no|thanks|thank you|please)$/;

const ANSWER_SOURCE_LABELS = Object.freeze({
  local: 'Lokální jádro (0 Kč)',
  llm: 'Řízený LLM fallback',
  fallback: 'Lokální záloha',
});

const DOM_ACTION_LABELS = Object.freeze({
  navigate: 'Navigace na stránku',
  scroll_to: 'Posun na sekci',
  highlight_element: 'Zvýraznění prvku',
  highlight_range: 'Zvýraznění přesné věty',
  compare_elements: 'Porovnání položek',
  click_element: 'Kliknutí na prvek',
  switch_tab: 'Přepnutí záložky',
  open_accordion: 'Rozbalení sekce',
  fill_field: 'Předvyplnění pole',
  open_menu: 'Otevření nabídky',
  set_theme: 'Přepnutí motivu',
  ground_evidence: 'Deiktický důkaz v textu',
});

// Kód, který smí nést daný typ události. Typ bez záznamu žádný kód nenese.
const NAME_RULES = Object.freeze({
  question_topic: (name) => Object.hasOwn(QUESTION_TOPIC_LABELS, name),
  lead_sent: (name) => Object.hasOwn(LEAD_LABELS, name),
  chat_error: (name) => CHAT_ERROR_RE.test(name),
  answer_source: (name) => Object.hasOwn(ANSWER_SOURCE_LABELS, name),
  dom_action: (name) => Object.hasOwn(DOM_ACTION_LABELS, name),
});

const EVENT_TYPES = new Set([
  'conversation_started', 'user_message', 'question_topic', 'chat_error', 'tour_started', 'lead_sent',
  'answer_source', 'dom_action',
]);

// Jen veřejné stránky tohoto webu; libovolná cesta může obsahovat osobní údaj.
const PUBLIC_PAGES = new Set([
  '/', '/index.html', '/privacy.html', '/404.html', '/fotografovani/',
  ...['prerov-vs-brodek', 'prerov-vs-litovel', 'prerov-vs-mohelnice',
    'prerov-vs-postelmov', 'prerov-vs-prostejov-b', 'prerov-vs-unicov-b',
    'prerov-vs-velka-bystrice', 'prerov-vs-zelatovice', 'sigma-vs-mainz',
    'sigma-vs-mlada-boleslav', 'sigma-vs-slovacko', 'sigma-vs-sparta',
  ].map((slug) => `/galerie/${slug}/`),
]);
const TOP_PAGES = 8;
export const OWN_ANALYTICS_ENDPOINT = 'https://delivery.framemind.cz/v1/events/personal-web/personal';

function normalize(value) {
  return String(value || '')
    .toLocaleLowerCase('cs-CZ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Vrací jen kód tématu z pevného seznamu, nebo null u přitakání a prázdné zprávy. */
export function classifyQuestionTopic(value) {
  const text = normalize(value);
  if (!text || TRIVIAL_RE.test(text)) return null;
  for (const [topic, pattern] of TOPICS) {
    if (pattern.test(text)) return topic;
  }
  return 'ostatni';
}

/** Měření widgetu bez cookies, identifikátoru nebo zápisu do úložiště prohlížeče. */
export function createAgentTracker({
  fetch: send = globalThis.fetch,
  getPage = () => globalThis.location?.pathname || '/',
  endpoint = '/api/track',
} = {}) {
  let started = false;
  function track(type, name) {
    try {
      if (typeof send !== 'function') return;
      const event = buildAnalyticsEvent({ type, name, page: getPage() });
      if (!event) return;
      const { when, page, ...metric } = event;
      const payload = endpoint === OWN_ANALYTICS_ENDPOINT ? metric : { ...metric, page };
      void Promise.resolve(send(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        keepalive: true,
      })).catch(() => {});
    } catch { /* měření nesmí přerušit konverzaci */ }
  }
  return {
    track,
    message(text) {
      if (!text?.trim()) return;
      if (!started) {
        started = true;
        track('conversation_started');
      }
      track('user_message');
      const topic = classifyQuestionTopic(text);
      if (topic) track('question_topic', topic);
    },
  };
}

function sanitizePage(value) {
  const raw = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!raw) return '/';
  try {
    const url = new URL(raw, 'https://osobni-web.invalid');
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '/';
    const page = url.pathname;
    return PUBLIC_PAGES.has(page) ? page : '/';
  } catch {
    return '/';
  }
}

/**
 * Z požadavku udělá událost k uložení, nebo null. Cokoli mimo typ, povolený kód
 * a cestu stránky se zahodí; čas je vždy čas serveru.
 */
export function buildAnalyticsEvent(input, { now = () => new Date() } = {}) {
  if (!input || typeof input !== 'object') return null;
  const type = typeof input.type === 'string' ? input.type : '';
  if (!EVENT_TYPES.has(type)) return null;

  const event = { type };
  const rule = NAME_RULES[type];
  if (rule) {
    const name = typeof input.name === 'string' ? input.name : '';
    if (!rule(name)) return null;
    event.name = name;
  }
  event.page = sanitizePage(input.page);
  event.when = now().toISOString();
  return event;
}

/** Posledních N dokončených UTC dní; klíče úložiště začínají UTC dnem. */
export function lastNDays(n, now = new Date()) {
  const days = [];
  for (let i = 1; i <= n; i += 1) {
    days.push(new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10));
  }
  return days;
}

function countBy(events, type, isValid) {
  const per = new Map();
  for (const event of events) {
    if (event?.type !== type) continue;
    const key = type === 'conversation_started' ? event.page : event.name;
    if (typeof key !== 'string' || !isValid(key)) continue;
    per.set(key, (per.get(key) || 0) + 1);
  }
  return [...per.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

const total = (rows) => rows.reduce((sum, [, n]) => sum + n, 0);

/** Týdenní čísla z event logu. Neznámé typy a kódy mimo seznam se nepočítají. */
export function aggregateWeek(events) {
  const list = Array.isArray(events) ? events.filter(Boolean) : [];
  const count = (type) => list.filter((event) => event.type === type).length;
  const leads = countBy(list, 'lead_sent', NAME_RULES.lead_sent);
  const chatErrors = countBy(list, 'chat_error', NAME_RULES.chat_error);
  return {
    conversations: count('conversation_started'),
    userMessages: count('user_message'),
    toursStarted: count('tour_started'),
    leadCount: total(leads),
    chatErrorCount: total(chatErrors),
    topics: countBy(list, 'question_topic', NAME_RULES.question_topic),
    leads,
    chatErrors,
    pages: countBy(list, 'conversation_started', (page) => page.length > 0).slice(0, TOP_PAGES),
  };
}

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const CELL = 'padding:4px 10px 4px 0;border-bottom:1px solid #e2e8f0';
const CELL_NUM = 'padding:4px 0 4px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700';

function table(rows, emptyText) {
  if (!rows.length) return `<p style="font:13px sans-serif;color:#64748b;margin:8px 0">${esc(emptyText)}</p>`;
  return `<table style="font:13px sans-serif;color:#111;border-collapse:collapse;width:100%">${
    rows.map(([label, value]) => `<tr><td style="${CELL}">${esc(label)}</td><td style="${CELL_NUM}">${esc(value)}</td></tr>`).join('')
  }</table>`;
}

/** HTML týdenního přehledu. Vstupem jsou jen čísla a kódy z aggregateWeek. */
export function buildDigestHtml({ range, week }) {
  const h2 = (text) => `<div style="font:700 14px sans-serif;color:#111;margin:20px 0 8px;text-transform:uppercase;letter-spacing:0.04em">${esc(text)}</div>`;
  const perConversation = week.conversations > 0
    ? (week.userMessages / week.conversations).toFixed(1).replace('.', ',')
    : '—';

  return `<div style="max-width:640px;margin:0 auto;font-family:sans-serif">` +
    `<div style="padding:16px 0;border-bottom:2px solid #111">` +
    `<div style="font:700 18px sans-serif;color:#111">Lukáš AI – týdenní přehled agenta</div>` +
    `<div style="font:13px sans-serif;color:#64748b;margin-top:2px">${esc(range)}</div></div>` +
    h2('Čísla týdne') +
    table([
      ['Konverzace', week.conversations],
      ['Zprávy návštěvníků', week.userMessages],
      ['Zpráv na konverzaci', perConversation],
      ['Spuštěné prohlídky webu', week.toursStarted],
      ['Poptávky a žádosti přes agenta', week.leadCount],
      ['Nedokončené odpovědi', week.chatErrorCount],
    ], '') +
    h2('Co se lidé ptali (anonymní témata)') +
    table(
      week.topics.map(([topic, n]) => [QUESTION_TOPIC_LABELS[topic], n]),
      'Tento týden nebyla zaznamenána žádná témata dotazů.',
    ) +
    h2('Poptávky a žádosti přes agenta') +
    table(
      week.leads.map(([kind, n]) => [LEAD_LABELS[kind], n]),
      'Tento týden přes agenta nic neodešlo.',
    ) +
    h2('Nedokončené odpovědi') +
    table(week.chatErrors, 'Všechny odpovědi tento týden doběhly.') +
    (week.chatErrors.length
      ? `<p style="font:12px sans-serif;color:#64748b;margin:6px 0 0">limit_reached = návštěvník vyčerpal limit zpráv; failed_… = požadavek nedoběhl (online/offline je stav sítě v prohlížeči) a agent odpověděl záložní větou.</p>`
      : '') +
    h2('Kde konverzace začínaly') +
    table(week.pages, 'Tento týden nezačala žádná konverzace.') +
    `<div style="margin-top:24px;font:12px sans-serif;color:#94a3b8">Automatický přehled hybridního agenta Lukáš AI. ` +
    `Statistika je anonymní: bez textu dotazů, bez IP adres a bez identifikace návštěvníků.</div></div>`;
}
