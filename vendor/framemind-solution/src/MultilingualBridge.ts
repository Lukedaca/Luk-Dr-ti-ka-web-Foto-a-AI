import { normalizeText } from './text.js';

export type SupportedLanguageCode = 'cs' | 'sk' | 'en' | 'de' | 'pl' | 'uk' | 'fr' | 'es' | 'it';

export type TranslationMode = 'native-kb' | 'cross-lingual-local' | 'needs-verified-translation';

export interface LanguageDetectionResult {
  lang: SupportedLanguageCode;
  locale: string;
  confidence: number;
  isForeign: boolean;
}

const LOCALE_BY_LANG: Record<SupportedLanguageCode, string> = {
  cs: 'cs-CZ',
  sk: 'sk-SK',
  en: 'en-US',
  de: 'de-DE',
  pl: 'pl-PL',
  uk: 'uk-UA',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
};

const LANG_FUNCTION_WORDS: Record<SupportedLanguageCode, string[]> = {
  cs: ['jak', 'kolik', 'kde', 'kdy', 'chci', 'prosim', 'dekuji', 'jsou', 'jsem', 'mate', 'muzete', 'dobry', 'den', 'ahoj', 'cena', 'webu', 'kontakt', 'zapas', 'nabor', 'deti', 'skolicka', 'prispevky'],
  sk: ['kolko', 'dakujem', 'prosim', 'dobry', 'mate', 'mozete', 'chcem', 'ktory', 'ktora', 'ake', 'kde', 'kedy', 'cena', 'deti', 'zapas', 'cennik'],
  en: ['how', 'much', 'what', 'where', 'when', 'who', 'can', 'you', 'your', 'the', 'is', 'are', 'price', 'cost', 'pricing', 'website', 'contact', 'hello', 'hi', 'please', 'thanks', 'help', 'schedule', 'match', 'tickets', 'join', 'booking', 'meeting', 'photo', 'portrait'],
  de: ['wie', 'viel', 'was', 'wo', 'wann', 'wer', 'kann', 'konnen', 'sie', 'der', 'die', 'das', 'ist', 'sind', 'preis', 'kosten', 'webseite', 'kontakt', 'hallo', 'guten', 'tag', 'bitte', 'danke', 'hilfe', 'spiel', 'tickets', 'termin', 'foto', 'anmeldung'],
  pl: ['ile', 'kosztuje', 'gdzie', 'kiedy', 'jak', 'czy', 'mozna', 'prosze', 'dziekuje', 'czesc', 'dzien', 'dobry', 'cena', 'kontakt', 'strona', 'mecz', 'bilety', 'zdjecia'],
  uk: ['skilky', 'tsina', 'kontakt', 'dopomoha', 'pryvit', 'dyakuyu'],
  fr: ['combien', 'coute', 'bonjour', 'salut', 'merci', 'prix', 'contact', 'site', 'aide', 'ou', 'quand', 'comment', 'pouvez', 'vous'],
  es: ['cuanto', 'cuesta', 'hola', 'gracias', 'precio', 'contacto', 'sitio', 'ayuda', 'donde', 'cuando', 'como', 'puede', 'puedes'],
  it: ['quanto', 'costa', 'ciao', 'buongiorno', 'grazie', 'prezzo', 'contatto', 'sito', 'aiuto', 'dove', 'quando', 'come', 'puo'],
};

/**
 * Cross-lingual synonym map: maps foreign domain terms to Czech canonical stems
 * so the zero-cost deterministic IntentEngine can resolve foreign queries locally.
 */
const CROSS_LINGUAL_TO_CS: Record<string, string> = {
  // Pricing
  price: 'cena cenik kolik stoji',
  prices: 'cena cenik kolik stoji',
  pricing: 'cena cenik kolik stoji',
  cost: 'cena cenik kolik stoji',
  costs: 'cena cenik kolik stoji',
  much: 'kolik stoji',
  preis: 'cena cenik kolik stoji',
  preise: 'cena cenik kolik stoji',
  kosten: 'cena cenik kolik stoji',
  kostet: 'kolik stoji cena',
  kosztuje: 'kolik stoji cena',
  cennik: 'cenik cena',
  prix: 'cena cenik',
  precio: 'cena cenik',
  prezzo: 'cena cenik',
  // Contact / meeting
  contact: 'kontakt email telefon',
  email: 'kontakt email',
  phone: 'kontakt telefon',
  call: 'kontakt telefon schuzka',
  meeting: 'schuzka termin rezervace',
  book: 'rezervace schuzka termin',
  booking: 'rezervace schuzka termin',
  appointment: 'schuzka termin',
  termin: 'schuzka termin',
  contacto: 'kontakt',
  contatto: 'kontakt',
  // Websites / AI agents / Photo
  website: 'web tvorba webu stranky',
  websites: 'web tvorba webu stranky',
  webseite: 'web tvorba webu stranky',
  strona: 'web tvorba webu stranky',
  agent: 'hybridni agent ai',
  agents: 'hybridni agenti ai',
  chatbot: 'hybridni agent',
  voice: 'hlas hlasove ovladani',
  sprache: 'hlas hlasove ovladani',
  photo: 'fotografie foceni foto',
  photos: 'fotografie foceni foto',
  photography: 'fotografie foceni foto',
  portrait: 'portret atelier foceni',
  portraits: 'portret atelier foceni',
  zdjecia: 'fotografie foceni foto',
  // Sports / club
  match: 'zapas zapasy program',
  matches: 'zapas zapasy program',
  game: 'zapas zapasy program',
  schedule: 'program zapasy rozpis',
  spiel: 'zapas zapasy program',
  spiele: 'zapas zapasy program',
  mecz: 'zapas zapasy program',
  table: 'tabulka poradi',
  standings: 'tabulka poradi',
  tabelle: 'tabulka poradi',
  ticket: 'vstupne vstupenky listky',
  tickets: 'vstupne vstupenky listky',
  bilety: 'vstupne vstupenky listky',
  join: 'nabor prihlaska deti',
  recruitment: 'nabor prihlaska deti',
  youth: 'mladez deti nabor',
  kids: 'deti skolicka nabor',
  children: 'deti skolicka nabor',
  anmeldung: 'nabor prihlaska',
  kinder: 'deti skolicka nabor',
  training: 'trenink treninky',
  partner: 'partneri sponzoring',
  partners: 'partneri sponzoring',
  sponsor: 'partneri sponzoring',
  // Navigation & greeting
  hello: 'ahoj dobry den',
  hi: 'ahoj dobry den',
  hallo: 'ahoj dobry den',
  bonjour: 'dobry den',
  hola: 'dobry den',
  ciao: 'ahoj',
  thanks: 'dekuji',
  thank: 'dekuji',
  danke: 'dekuji',
  merci: 'dekuji',
  gracias: 'dekuji',
  grazie: 'dekuji',
  show: 'ukaz otevri',
  open: 'otevri ukaz',
  zeige: 'ukaz otevri',
  offne: 'otevri ukaz',
  help: 'pomoc co umis',
  hilfe: 'pomoc co umis',
};

const CYRILLIC_TO_CS: Array<[RegExp, string]> = [
  [/цін|скільки|кошту/gi, 'cena cenik kolik stoji'],
  [/контакт|телефон|пошт/gi, 'kontakt email telefon'],
  [/сайт|веб/gi, 'web tvorba webu'],
  [/агент/gi, 'hybridni agent'],
  [/матч|ігри|розклад/gi, 'zapas program'],
  [/набір|діт|тренув/gi, 'nabor deti trenink'],
  [/квитк/gi, 'vstupne vstupenky'],
  [/привіт|добрий/gi, 'dobry den'],
  [/дякую/gi, 'dekuji'],
  [/допомог/gi, 'pomoc'],
];

/**
 * Fast, deterministic zero-dependency language detector (< 0.5 ms).
 * Defaults to `cs` for ambiguous/short brand queries when baseLocale is Czech.
 */
export function detectLanguage(text: string, baseLocale = 'cs-CZ'): LanguageDetectionResult {
  const baseLang = (baseLocale.slice(0, 2).toLowerCase() as SupportedLanguageCode) || 'cs';
  const raw = (text || '').trim();
  if (!raw) {
    return { lang: baseLang, locale: LOCALE_BY_LANG[baseLang] ?? 'cs-CZ', confidence: 0.5, isForeign: false };
  }

  // Cyrillic script -> Ukrainian
  if (/[\u0400-\u04FF]/.test(raw)) {
    return { lang: 'uk', locale: 'uk-UA', confidence: 0.96, isForeign: baseLang !== 'uk' };
  }

  const lower = raw.toLowerCase();
  const scores: Record<SupportedLanguageCode, number> = {
    cs: 0, sk: 0, en: 0, de: 0, pl: 0, uk: 0, fr: 0, es: 0, it: 0,
  };

  // Diacritic fingerprints
  if (/[ěěřů]/i.test(lower)) scores.cs += 3.0;
  if (/[ľĺŕôä]/i.test(lower)) scores.sk += 3.0;
  if (/[äöüß]/i.test(lower)) scores.de += 3.2;
  if (/[łńśźżąćę]/i.test(lower)) scores.pl += 3.2;
  if (/[àâçèêëîïùûœ]/i.test(lower)) scores.fr += 2.6;
  if (/[ñ¿¡]/i.test(lower)) scores.es += 3.2;

  const words = normalizeText(raw).split(' ').filter(Boolean);
  for (const word of words) {
    for (const lang of Object.keys(LANG_FUNCTION_WORDS) as SupportedLanguageCode[]) {
      if (LANG_FUNCTION_WORDS[lang].includes(word)) {
        scores[lang] += 1.5;
      }
    }
  }

  // Slight tie-breaker for base language
  scores[baseLang] += 0.35;

  let bestLang: SupportedLanguageCode = baseLang;
  let bestScore = scores[baseLang];
  let secondScore = 0;

  for (const lang of Object.keys(scores) as SupportedLanguageCode[]) {
    if (scores[lang] > bestScore) {
      secondScore = bestScore;
      bestScore = scores[lang];
      bestLang = lang;
    } else if (lang !== bestLang && scores[lang] > secondScore) {
      secondScore = scores[lang];
    }
  }

  const confidence = bestScore <= 0.4
    ? 0.5
    : Math.min(0.99, Math.round((0.55 + Math.min(0.44, (bestScore - secondScore) * 0.14)) * 100) / 100);

  return {
    lang: bestLang,
    locale: LOCALE_BY_LANG[bestLang] ?? 'cs-CZ',
    confidence,
    isForeign: bestLang !== baseLang,
  };
}

/**
 * Expands a foreign-language query with Czech canonical domain equivalents so the local
 * deterministic IntentEngine can match verified intents without spending cloud tokens.
 */
export function expandCrossLingualQuery(text: string, detectedLang: SupportedLanguageCode): string {
  if (detectedLang === 'cs' || !text.trim()) return text;

  const additions: string[] = [];

  if (detectedLang === 'uk') {
    for (const [pattern, csTerms] of CYRILLIC_TO_CS) {
      if (pattern.test(text)) additions.push(csTerms);
    }
  }

  const words = normalizeText(text).split(' ').filter(Boolean);
  for (const word of words) {
    const mapped = CROSS_LINGUAL_TO_CS[word];
    if (mapped) additions.push(mapped);
  }

  if (additions.length === 0) return text;
  return `${text} ${additions.join(' ')}`.trim();
}

/**
 * Resolves a localized template from `responsesByLang` if provided on an IntentResponseRule.
 */
export function resolveLocalizedTemplate(
  responsesByLang: Partial<Record<SupportedLanguageCode, string>> | undefined,
  lang: SupportedLanguageCode,
  baseLang: SupportedLanguageCode = 'cs',
): { template?: string; translationMode: TranslationMode } {
  if (lang === baseLang) {
    return { translationMode: 'native-kb' };
  }
  const localized = responsesByLang?.[lang];
  if (typeof localized === 'string' && localized.trim()) {
    return { template: localized.trim(), translationMode: 'cross-lingual-local' };
  }
  return { translationMode: 'needs-verified-translation' };
}
