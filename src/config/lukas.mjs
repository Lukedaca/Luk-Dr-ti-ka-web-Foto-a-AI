// Agent osobního webu nad FrameMind Solution. Žádný fakt o Lukášovi, službě, galerii ani kontaktu
// tu není: místa, texty i cíle dodá za běhu `zivy-osobni-web.mjs`. Tady je jen to, jak se
// z přečteného webu stane odpověď, a pár zdvořilostí.
import {
  FrameMindEngine,
  NoopLearningSink,
  createPersonalPortfolioProfile,
  detectLanguage,
  sha256Hex,
} from '../../vendor/framemind-solution/dist/index.js';
import { normalizeText } from '../../vendor/framemind-solution/dist/text.js';
import { sameWord } from '../../vendor/framemind-solution/dist/MentionedRecords.js';
import { createPersonalPortfolioTenantPolicy, createPersonalPortfolioProviderRegister } from '../lib/tenant-policy.mjs';
import { textMista } from '../lib/zivy-osobni-web.mjs';

export const LUKAS_PROFILE = createPersonalPortfolioProfile({
  id: 'lukas-drsticka-portfolio',
  name: 'Lukáš AI',
  domain: 'personal-portfolio',
  version: '2.0.0',
  disclosure: 'Jsem Lukáš AI, hybridní AI agent tohoto webu. Odpovídám z toho, co na webu právě je, a na stránce ti to ukážu.',
  privacyNotice: 'V soukromém režimu se veškerá konverzace a navigace zpracovávají lokálně ve vašem prohlížeči.',
  // Výchozí profil jádra nese vlastní sekce a zkratky; tady je dodá až živý web.
  sections: [],
  capabilities: [],
  aliases: {},
});

const slova = (t) => [...new Set(normalizeText(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 2))];
// „Fotíš“ a „fotil“ v dotazu, „fotím“ na webu: totéž sloveso v jiném tvaru.
const sloveso = (w) => w.replace(/(?:ujes|uji|uju|uje|ujete|ujeme)$/, 'uj').replace(/([aei])(?:s|m|te|me|l|la|li|lo)$/, '$1');
/** Stejný začátek a jen krátké, jiné koncovky: „galerií“ a „galerie“, „akce“ a „akci“, „web“ a „webové“. */
function stejnyZaklad(a, b) {
  let p = 0;
  while (p < a.length && a[p] === b[p]) p += 1;
  const [x, y] = [a.length - p, b.length - p];
  if (p >= 5) return x <= 3 && y <= 3;
  return (p === 3 && a.length === 4 && b.length === 4 && /[aeiouy]$/.test(a) && /[aeiouy]$/.test(b)) || (p >= 3 && Math.min(x, y) === 0 && /^(?:[aeiouy]\w?|ove|ovy|ova|ech|ich|ami)?$/.test((x ? a : b).slice(p)));
}
const stejne = (a, b) => a === b || (Math.min(a.length, b.length) >= 3 && (stejnyZaklad(a, b) || (Math.min(a.length, b.length) >= 4 && (sameWord(a, b) || (sloveso(a).length >= 4 && sloveso(a) === sloveso(b))))));
// Slova, která neříkají, na co se návštěvník ptá.
const POMOCNA = new Set(slova(`ahoj aby ale ano bude budu by bych byl byla byt chci chtel co do ho ja jak jaka jake jaky jakou jakym jakych jako je jeho jen jeste ji jim jsem jsi jsou jste k kde kdo kdy ke ktera ktere ktery
  mam mas mate me mel mi mit mne muze muzes muzete muzu na nam ne nebo neco nejaka nejake nejaky od on pak po podle pro proc prosim rad rekni s se si sve ta tady tak taky te tedy ten tenhle ti to toho tom tu tvoje ty u uz v vam vas vase ve vsechno z za ze zda
  bys bychom sobe myslel myslela delas delate dela nabizis nabizite umis umite pouzivas pouzivate vs versus probiha funguje rozdil najdu najdes ukaz ukazte otevri otevrete zobraz prejdi vezmi vysvetli popis jde
  a about all an and any are at be can could did do does for from give has have he hello her hi him his how i if in is it know like me my of on or our please show tell that the their them there these they this to us was we what when where which who why will with would you your offer use make open go there take see`));
const predmet = (dotaz) => slova(dotaz).filter((w) => !POMOCNA.has(w));

const CENA = /\b(kolik\s+(?:to\s+)?(?:stoji|zaplat\w*|chces|vyjde|by)|cen(?:a|u|y|ou)|cenik\w*|zaplat\w*|price\w*|pricing|cost\w*|how much|fee|fees)\b/;
const CASTKA = /\d[\d\s.,]*\s*(?:kč|czk|korun|€|eur|\$|usd)/i;
const KONTAKT = /\b(kontakt\w*|contact\w*|telefon\w*|phone|cislo|mail\w*|email\w*|e mail\w*|zavolat|spojit|reach)\b/;
const NEJNOVEJSI = /\b(nejnovejs\w*|posledni\w*|latest|newest|most recent)\b/;

const V = (cs, en) => (jazyk) => (jazyk === 'en' ? en : cs);
const zdvorilost = (id, priklady, anglicky, odpoved, priority = 30) => ({ id, priklady, anglicky, odpoved, priority });
const ZDVORILOSTI = [
  zdvorilost('greeting', ['Ahoj', 'Dobrý den', 'Čau', 'Zdravím', 'Dobré ráno', 'Dobrý večer', 'Ahoj Lukáši'], ['Hello', 'Hi', 'Good morning', 'Good evening'],
    V('Ahoj, jsem Lukáš AI, hybridní agent tohoto webu. Co hledáš?', 'Hi, I am Lukáš AI, the hybrid agent of this website. What are you looking for?')),
  zdvorilost('farewell', ['Na shledanou', 'Měj se', 'Mějte se hezky', 'Zatím ahoj', 'Čau zatím'], ['Goodbye', 'Bye', 'See you'], V('Měj se.', 'Goodbye.')),
  zdvorilost('thanks', ['Děkuji', 'Díky', 'Díky moc', 'Děkuju', 'Super, díky', 'Super', 'Paráda'], ['Thank you', 'Thanks', 'Thanks a lot'], V('Rádo se stalo.', 'You are welcome.')),
  zdvorilost('how_are_you', ['Jak se máš?', 'Jak se daří?', 'Jak to jde?'], ['How are you?'], V('Díky za optání, funguju. Co tě na webu zajímá?', 'Thanks for asking, I am ready. What would you like to know?')),
  zdvorilost('identity_ai', ['Kdo jsi?', 'Co jsi zač?', 'Jsi AI?', 'Jsi robot?', 'Jsi člověk?', 'Jak se jmenuješ?', 'Představ se'], ['Who are you?', 'Are you an AI?', 'Are you a robot?', 'Are you human?', 'What is your name?'],
    V(LUKAS_PROFILE.disclosure, 'I am Lukáš AI, the hybrid AI agent of this website. I answer from what is on the website right now and show you the place on the page.'), 40),
  zdvorilost('capabilities', ['Co umíš?', 'S čím mi pomůžeš?', 'Jak tě ovládat?', 'Co tady zvládneš?', 'Co na webu najdu?'], ['What can you do?', 'How can you help me?', 'What will I find here?'],
    V('Odpovím z obsahu tohoto webu, ukážu ti na stránce konkrétní místo a připravím poptávku. Můžeš psát i mluvit.{{obsah}}', 'I answer from the content of this website, show you the exact place and prepare an inquiry. You can type or talk.{{obsah}}'), 35),
];
const OVLADANI = zdvorilost('theme_toggle', ['Přepni režim', 'Změň motiv', 'Světlý režim', 'Tmavý režim', 'Přepni web na světlý nebo tmavý motiv', 'Přepni na světlý režim', 'Zapni tmavý režim'],
  ['Switch the theme', 'Dark mode', 'Light mode', 'Switch to dark mode'], V('Přepínám vzhled webu.', 'Switching the look of the website.'), 60);

/** Hlavní části webu z jeho vlastních nadpisů. */
export const castiWebu = (web) => (web?.mista || []).filter((m) => m.uroven === 1 && m.kotva && m.nadpis && !/\?$/.test(m.nadpis)).slice(1);

const veta = (t) => (/[.!?…]$/.test(t) ? t : `${t}.`);
const polozkaText = (p) => `${p.nazev}${p.kdy ? ` (${p.kdy})` : ''}`;

/** Galerie, o kterou jde: nejnovější podle data, jmenovaná, nebo přehled všech ve skupině. */
function mistoZPolozek(web, dotaz) {
  const polozky = web.polozky || [];
  if (!polozky.length) return null;
  const chce = predmet(dotaz);
  const norm = normalizeText(dotaz);
  const skupina = polozky.find((p) => p.skupina)?.skupina || '';
  const oSkupine = chce.some((w) => /^(fotky|photos)$/.test(w) || slova(skupina).some((s) => stejne(w, s)));
  const hotovo = (vybrane, kolik = 0) => ({
    druh: 'polozky', nadpis: skupina, rodic: '', nad: '', jazyk: web.jazyk, kotva: vybrane[0].kotva, url: web.mista[0]?.url || '', cesta: vybrane.length === 1 ? vybrane[0].cesta : '',
    klice: vybrane.flatMap((p) => slova(p.nazev)), dotaz: oSkupine ? chce : [],
    radky: [`${skupina ? `${skupina}: ` : ''}${vybrane.map(polozkaText).join(', ')}${kolik ? ` +${kolik}` : ''}`], vycet: [], ukazky: [],
  });
  if (NEJNOVEJSI.test(norm)) {
    const datovane = polozky.filter((p) => p.datum).sort((a, b) => b.datum.localeCompare(a.datum));
    return datovane.length ? { ...hotovo([datovane[0]]), klice: [...slova(datovane[0].nazev), ...slova(dotaz)] } : null;
  }
  const body = polozky.map((p) => ({ p, b: slova(p.nazev).filter((s) => chce.some((w) => stejne(w, s))).length }));
  const nej = Math.max(...body.map((x) => x.b));
  if (nej) return hotovo(body.filter((x) => x.b === nej).map((x) => x.p));
  return oSkupine ? hotovo(polozky.slice(0, 6), Math.max(0, polozky.length - 6)) : null;
}

function mistoZKontaktu(web) {
  if (!web.kontakty?.length) return null;
  const pocty = web.kontakty.reduce((m, k) => m.set(k.kotva, (m.get(k.kotva) || 0) + 1), new Map());
  const kotva = [...pocty].filter(([k]) => k).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const en = web.jazyk === 'en';
  const jmena = { mailto: 'E-mail', tel: en ? 'Phone' : 'Telefon' };
  return {
    druh: 'kontakt', nadpis: en ? 'Contact' : 'Kontakt', rodic: '', nad: '', jazyk: web.jazyk, kotva, url: web.mista[0]?.url || '', klice: slova('kontakt telefon email mail cislo spojeni contact phone reach'),
    radky: [web.kontakty.map((k) => `${jmena[k.druh]}: ${k.hodnota}`).join(', ')], vycet: [], ukazky: [],
  };
}

const mistaZOdkazu = (web) => (web.odkazy || []).filter((o) => o.ven).map((o) => ({
  druh: 'odkaz', nadpis: o.nazev, rodic: '', nad: '', jazyk: web.jazyk, kotva: o.kotva || '', url: web.mista[0]?.url || '', klice: [], radky: [`${o.nazev}: ${o.cesta}`], vycet: [], ukazky: [],
}));

/** Texty webu. Nadpis, pod kterým jsou jen seznamy („S čím pracuji“), odpoví těmi seznamy. */
function textyWebu(web) {
  return web.mista.flatMap((m, i) => {
    if (!m.nadpis || m.jazyk !== web.jazyk || m.druh === 'paticka' || m.druh === 'volby') return [];
    if (textMista(m)) return [m];
    const deti = [];
    for (const d of web.mista.slice(i + 1)) { if (d.uroven === 1) break; if (d.vycet.length && !d.radky.length && d.druh !== 'volby') deti.push(d); }
    return deti.length ? [{ ...m, vycet: [], radky: deti.map((d) => veta(`${d.nadpis}: ${textMista(d)}`)), prehled: true }] : [];
  });
}

const O_CLOVEKU = /\b(kdo je|o sobe|o tobe|o lukasovi|who is|about you|about him|about yourself)\b/;
const O_MNE = /^(o mne|about|about me)$/;
// Otázka na jeden konkrétní údaj. Věta z webu, ve které slova jen jsou, na ni odpovědět nemusí.
const CHCE_UDAJ = /\b(ktery|ktera|ktere|kterou|kdy|kde|odkud|proc|kolik|which|when|where|who|why|how many)\b/;
const DEFINICE = /^(?:a |tak )?(co je|co znamena|co to je|what is|what s|whats)\b/;

/**
 * Vybere jediné místo, které mluví o všem, na co se návštěvník ptá. `jiste: false` = web to
 * neříká přímo; přednost má model s celým textem webu, místo zůstává jako záloha.
 */
export function vyberMisto(web, dotaz) {
  const norm = normalizeText(dotaz);
  const jmeno = slova(web.nazev);
  const oCene = CENA.test(norm);
  const chce = predmet(dotaz).filter((w) => !jmeno.some((j) => stejne(w, j)) && !(oCene && (CENA.test(w) || /^(stoji|kolik|much)$/.test(w))));
  const texty = textyWebu(web);
  if (KONTAKT.test(norm) && web.kontakty.length) return { misto: mistoZKontaktu(web), jiste: true };
  if (O_CLOVEKU.test(norm) && !chce.length) {
    const misto = texty.find((m) => O_MNE.test(normalizeText(m.nad)) || O_MNE.test(normalizeText(m.nadpis)));
    if (misto) return { misto: { ...misto, klice: ['kdo', 'who', ...jmeno] }, jiste: true };
  }
  if (!chce.length) return { misto: null, jiste: false };
  const kryje = (w, text) => slova(text).some((s) => stejne(w, s));
  const polozky = mistoZPolozek(web, dotaz);
  if (polozky) {
    // „Fotky ze zápasu Sigma – Sparta“: jméno galerie, skupina a obecná slova pro fotku stačí.
    const znama = `${polozky.klice.join(' ')} ${polozky.nadpis} foto fotka fotky fotografie fotogalerie galerie photo photos gallery galleries nejnovejsi posledni latest newest`;
    const zadne = !NEJNOVEJSI.test(norm) && !chce.some((w) => kryje(w, polozky.klice.join(' '))) && !chce.some((w) => /^(foto)?galer|^galler|^photos$|^fotky$/.test(w));
    if (!zadne && chce.every((w) => /^(fot|photo)/.test(w) || kryje(w, znama))) return { misto: polozky, jiste: true };
  }
  const definice = DEFINICE.test(norm);
  const mista = [...texty, ...mistaZOdkazu(web), ...(polozky ? [polozky] : [])].map((m) => {
    const telo = `${textMista(m)} ${m.ukazky.join(' ')}`;
    return { m, telo, hlava: `${m.nadpis} ${m.nad}` };
  });
  const kandidati = mista.filter(({ m }) => m !== polozky).map(({ m, telo, hlava }) => {
    const seznam = m.prehled || !m.radky.length || m.druh === 'odkaz';
    if (!chce.every((w) => kryje(w, `${hlava} ${m.rodic} ${telo}`))) return null;
    if (oCene && !CASTKA.test(telo)) return null;
    if (definice && !chce.every((w) => kryje(w, m.nadpis)) && !(chce.length > 1 && normalizeText(telo).includes(chce.join(' ')))) return null;
    if (!seznam && !chce.some((w) => kryje(w, telo))) return null;
    const vHlave = chce.filter((w) => kryje(w, hlava)).length;
    // Jediné slovo zapadlé v dlouhém textu ještě neznamená, že ten text je o něm.
    if (chce.length === 1 && !vHlave && telo.length > 400) return null;
    const presne = chce.filter((w) => slova(telo).includes(w)).length;
    const vJedneVete = telo.split(/(?<=[.!?])\s+/).some((v) => chce.every((w) => kryje(w, v)));
    return { m, primo: vHlave > 0 || vJedneVete, skore: vHlave * 2 + presne + (chce.every((w) => kryje(w, m.nadpis)) ? 3 * Math.min(1, chce.length / slova(m.nadpis).length) : 0) + (m.uroven === 1 ? 0.5 : 0) - textMista(m).length / 600 };
  }).filter(Boolean).sort((a, b) => b.skore - a.skore);
  if (kandidati.length) return { misto: kandidati[0].m, jiste: kandidati[0].primo && (oCene || !CHCE_UDAJ.test(norm)) };

  // Přímo to web neříká. Nejbližší místo = co nejvíc slov dotazu, vzácná slova váží víc než ta, která jsou všude.
  const vaha = new Map(chce.map((w) => [w, Math.log(1 + mista.length / Math.max(1, mista.filter((x) => kryje(w, `${x.hlava} ${x.telo}`)).length))]));
  const blizko = oCene || definice ? [] : mista.map(({ m, telo, hlava }) => {
    const ma = chce.filter((w) => kryje(w, `${hlava} ${telo}`));
    if (ma.length === 1 && telo.length > 400 && !kryje(ma[0], hlava)) return { m, podil: 0, skore: 0 };
    return { m, podil: ma.length / chce.length, skore: ma.reduce((n, w) => n + vaha.get(w) * (kryje(w, hlava) ? 1.5 : 1), 0) - textMista(m).length / 900 };
  }).filter((x) => x.podil >= 0.5 && /[a-z]{3}/.test(normalizeText(textMista(x.m).replace(/\S+@\S+/g, '')))).sort((a, b) => b.skore - a.skore);
  return { misto: null, jiste: false, nejbliz: blizko[0]?.m || null };
}

/** Doslovný text webu. Věta v první osobě patří Lukášovi, proto je v uvozovkách, ne za agenta. */
function odpovedMista(m, jazyk) {
  const t = textMista(m);
  if (m.druh === 'polozky' || m.druh === 'kontakt' || m.druh === 'odkaz') return veta(t);
  if (!m.radky.length) return veta(`${m.rodic ? `${m.rodic}, ` : ''}${m.nadpis}: ${t}`);
  return jazyk === 'en' ? `The website says: “${veta(t)}”` : `Na webu stojí: „${veta(t)}“`;
}

/** Jádro nad živým webem. Bez webu zná jen zdvořilosti a na všechno ostatní řekne, že neví. */
export function createLukasEngine({ web = null, dotaz = '', jazyk = 'cs', now = new Date(), tenantPolicy = createPersonalPortfolioTenantPolicy(), providerCompliance = createPersonalPortfolioProviderRegister() } = {}) {
  const cas = now.toISOString();
  const adresa = String(web?.mista[0]?.url || 'https://localhost/').replace(/^http:/, 'https:');
  const zaznam = (id, content, url = adresa) => ({ id, type: 'web', content, sourceUrl: url.replace(/^http:/, 'https:'), contentHash: sha256Hex(content), fetchedAt: cas, lastVerifiedAt: cas });
  const casti = castiWebu(web).map((m) => m.nadpis);
  const obsah = casti.length ? ` ${jazyk === 'en' ? 'You will find here' : 'Najdeš tu'}: ${casti.slice(0, 6).join(', ')}.` : '';
  const vyber = web ? vyberMisto(web, dotaz) : { misto: null, jiste: false };
  const mista = vyber.misto ? [vyber.misto] : [];
  const slusne = [...ZDVORILOSTI, OVLADANI];
  return Object.assign(new FrameMindEngine({
    mode: 'strict',
    locale: jazyk === 'en' ? 'en-US' : 'cs-CZ',
    sourceLabel: web?.nazev || 'web',
    answerGate: { neutralTerms: [...slova(web?.nazev), ...POMOCNA] },
    profile: LUKAS_PROFILE,
    tenantPolicy,
    providerCompliance,
    intents: [
      ...slusne.map((z) => ({ id: z.id, standalone: z.id !== 'theme_toggle', examples: jazyk === 'en' ? z.anglicky : z.priklady, keywords: [], keywordGroups: [], priority: z.priority })),
      ...mista.map((m, i) => ({
        id: `misto-${i}`,
        examples: [m.nadpis, m.nad, m.rodic].filter((x) => x && x.length > 2),
        keywords: [...new Set([...(m.klice || []), ...(m.dotaz || []), ...slova(m.nadpis), ...slova(m.nad), ...slova(m.rodic), ...slova(textMista(m)), ...slova(m.ukazky.join(' ')), ...predmet(dotaz).filter((w) => slova(`${m.nadpis} ${m.nad} ${m.rodic} ${textMista(m)}`).some((s) => stejne(w, s)))])].filter((w) => (m.klice?.includes(w) || !POMOCNA.has(w)) && w.length >= 2),
        minScore: 10,
        priority: m.klice?.length ? 60 : 20,
      })),
    ],
    responses: [
      ...slusne.map((z) => ({ intentId: z.id, sourceRequired: false, template: z.odpoved(jazyk).replace('{{obsah}}', obsah) })),
      ...mista.map((_, i) => ({ intentId: `misto-${i}`, recordId: `misto-${i}`, template: '{{record.content}}' })),
    ],
    actions: [
      { id: 'vzhled', tool: 'toggle_theme', intentIds: ['theme_toggle'], args: { mode: /\b(svetl\w*|light)\b/.test(normalizeText(dotaz)) ? 'light' : /\b(tmav\w*|dark)\b/.test(normalizeText(dotaz)) ? 'dark' : 'toggle' } },
      ...mista.flatMap((m, i) => {
        const cesta = m.cesta || (new URL(m.url || adresa).pathname !== new URL(adresa).pathname ? new URL(m.url).pathname : '');
        if (!cesta && !m.kotva) return [];
        return [{ id: `ukaz-${i}`, tool: cesta ? 'navigate' : 'scroll_to', intentIds: [`misto-${i}`], args: cesta ? { path: cesta, label: m.nadpis } : { section: m.kotva }, requireExplicitNavigation: true }];
      }),
    ],
    unknownResponse: '-',
    staleResponse: '-',
    provider: { enabled: false },
    learningSink: new NoopLearningSink(),
  }, { schemaVersion: 1, generatedAt: cas, records: [zaznam('agent.self', LUKAS_PROFILE.name), ...mista.map((m, i) => zaznam(`misto-${i}`, odpovedMista(m, jazyk), m.url || adresa))] }), { vyber });
}

/** Jazyk dotazu, na který má web vlastní text. Jiný jazyk dostane model. */
// Krátkou českou větu bez diakritiky („Co je FrameMind?“) jádro na anglické stránce samo nepozná.
const CESKY = /\b(co|je|jak|jaky|jaka|jake|kdo|kde|kdy|kolik|proc|ktery|ktera|ktere|mas|mate|jsi|jste|umis|delas|delate|fotis|ukaz|otevri|chci|ahoj|dekuji|diky|prosim)\b/;
/** Web má češtinu a angličtinu. Slovák dostane českou odpověď, ostatní jazyky anglickou. */
export const jazykDotazu = (dotaz, jazykStranky = 'cs') => (CESKY.test(normalizeText(dotaz)) || ['cs', 'sk'].includes(detectLanguage(dotaz, jazykStranky === 'en' ? 'en-US' : 'cs-CZ').lang) ? 'cs' : 'en');

/** Upřímná odpověď, když to na webu není a model není k dispozici. Kontakt je z webu, ne z kódu. */
export function nevim(web, jazyk = 'cs', dotaz = '') {
  const en = jazyk === 'en';
  const kontakt = web?.kontakty?.[0]?.hodnota;
  const napis = kontakt ? (en ? ` You can ask directly: ${kontakt}.` : ` Zeptej se přímo: ${kontakt}.`) : '';
  if (web && CENA.test(normalizeText(dotaz))) return (en ? 'The website does not state a price for that.' : 'Cenu web neuvádí.') + napis;
  const nejbliz = web && dotaz ? vyberMisto(web, dotaz).nejbliz : null;
  if (nejbliz) return `${en ? 'The website does not say that directly. The closest thing there:' : 'Přímo to web neuvádí. Nejblíž k tomu má:'} ${veta(odpovedMista(nejbliz, jazyk).replace(/^(?:Na webu stojí|The website says): /, ''))}${nejbliz.radky.join(' ').includes(kontakt) ? '' : napis}`.replace(/([“”])\./, '$1');
  const casti = castiWebu(web).map((m) => m.nadpis).slice(0, 6);
  return (en ? 'I did not find that on the website.' : 'Tohle jsem na webu nenašel.') + (casti.length ? ` ${en ? 'You will find here' : 'Najdeš tu'}: ${casti.join(', ')}.` : '') + napis;
}

/**
 * Zeptá se FrameMind Solution na živý web. `znama` = web odpověď opravdu říká.
 * @returns {Promise<{ znama: boolean, text: string, zaloha: string, dukaz: string, akce: any[], vysledek: any }>}
 */
export async function zeptejSeWebu(dotaz, web, { jazyk = 'cs', historie = [], now = new Date() } = {}) {
  const engine = createLukasEngine({ web, dotaz, jazyk, now });
  const vysledek = await engine.respond({ text: dotaz, now, history: historie.slice(-6) });
  const nic = { znama: false, text: '', zaloha: '', dukaz: '', akce: [], vysledek };
  if (vysledek.reason !== 'known') return nic;
  if (vysledek.intent === 'safety_refusal') return { ...nic, znama: true, text: vysledek.text };
  const misto = vysledek.intent.startsWith('misto-') ? engine.vyber.misto : null;
  const norm = normalizeText(dotaz);
  // Na otázku po ceně nebo kontaktu odpoví jen místo, kde to na webu opravdu stojí.
  if (misto && CENA.test(norm) && !CASTKA.test(vysledek.text)) return nic;
  if (misto && KONTAKT.test(norm) && misto.druh !== 'kontakt' && !/@|\d{3}\s?\d{3}\s?\d{3}/.test(vysledek.text)) return nic;
  if (misto && !engine.vyber.jiste) return { ...nic, zaloha: vysledek.text };
  return { ...nic, znama: true, text: vysledek.text, dukaz: misto ? textMista(misto) : '', akce: vysledek.actions || [] };
}
