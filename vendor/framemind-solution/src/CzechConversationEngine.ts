import { normalizeText } from './text.js';
import { selectVariant } from './ConversationalCadence.js';

export type CzechRegister = 'formal' | 'informal' | 'concise' | 'neutral';

export interface NaturalCzechReplyOptions {
  coreText: string;
  register?: CzechRegister;
  afterInterrupt?: boolean;
  repeatedFacts?: boolean;
  seed?: string;
}

const INFORMAL_MARKERS = [
  'ahoj', 'cau', 'cus', 'nazdar', 'zdar', 'serus', 'hele', 'prosim te', 'prosimte',
  'rekni', 'ukaz', 'najdi', 'otevri', 'mas', 'umis', 'beres', 'delas', 'vis', 'muzes',
];

const FORMAL_MARKERS = [
  'dobry den', 'dobre rano', 'dobry vecer', 'prosim vas', 'muzete', 'mohli byste',
  'mohl bych', 'mohla bych', 'mate', 'umite', 'delate', 'reknete', 'ukazte', 'otevrete',
  'dekuji vam', 'dekuju vam', 's pozdravem',
];

/**
 * Detects conversational register from Czech/Slovak visitor text (tykání / vykání / stručnost).
 */
export function detectCzechRegister(text: string, history?: string[]): CzechRegister {
  const norm = normalizeText(text);
  const words = norm.split(' ').filter(Boolean);

  for (const marker of FORMAL_MARKERS) {
    if (norm === marker || norm.includes(` ${marker} `) || norm.startsWith(`${marker} `) || norm.endsWith(` ${marker}`)) {
      return 'formal';
    }
  }
  for (const marker of INFORMAL_MARKERS) {
    if (norm === marker || norm.includes(` ${marker} `) || norm.startsWith(`${marker} `) || norm.endsWith(` ${marker}`)) {
      return 'informal';
    }
  }

  // Check short telegraphic queries ("cena webu", "kontakt", "zápasy")
  if (words.length > 0 && words.length <= 3 && !text.includes('?')) {
    return 'concise';
  }

  // Carry over register from recent user history if current turn is neutral
  if (Array.isArray(history) && history.length > 0) {
    for (let i = history.length - 1; i >= Math.max(0, history.length - 3); i -= 1) {
      const prev = detectCzechRegister(history[i] || '');
      if (prev === 'formal' || prev === 'informal') return prev;
    }
  }

  return 'neutral';
}

const DAY_RANGE_MAP: Record<string, string> = {
  'po–pa': 'od pondělí do pátku',
  'po-pa': 'od pondělí do pátku',
  'po–ne': 'od pondělí do neděle',
  'po-ne': 'od pondělí do neděle',
  'so–ne': 'o víkendu',
  'so-ne': 'o víkendu',
};

/**
 * Converts written Czech text into natural spoken Czech for TTS engines
 * without mutating the visual chat bubble text.
 */
export function formatCzechSpeechProsody(text: string): string {
  if (!text || !text.trim()) return '';

  let out = text
    // Strip markdown formatting and raw URLs
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>]+/g, ' ')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s*·\s*/g, ', ');

  // Expand common Czech day ranges ("Po–Pá", "Po-Pá")
  out = out.replace(/(?<![\p{L}\p{N}])Po\s*[–-]\s*(?:Pá|Pa)(?![\p{L}\p{N}])/giu, 'od pondělí do pátku');
  out = out.replace(/(?<![\p{L}\p{N}])Po\s*[–-]\s*Ne(?![\p{L}\p{N}])/giu, 'od pondělí do neděle');
  out = out.replace(/(?<![\p{L}\p{N}])So\s*[–-]\s*Ne(?![\p{L}\p{N}])/giu, 'o víkendu');

  // Expand time ranges ("8:00–16:00" -> "od 8:00 do 16:00")
  out = out.replace(/\b(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})\b/g, 'od $1 do $2');

  // Expand common Czech abbreviations
  out = out
    .replace(/(?<![\p{L}])např\./giu, 'například')
    .replace(/(?<![\p{L}])tj\./giu, 'to je')
    .replace(/(?<![\p{L}])tzn\./giu, 'to znamená')
    .replace(/(?<![\p{L}])apod\./giu, 'a podobně')
    .replace(/(?<![\p{L}])atd\./giu, 'a tak dále')
    .replace(/(?<![\p{L}])cca(?![\p{L}])/giu, 'zhruba')
    .replace(/(?<![\p{L}])Kč(?![\p{L}])/gu, 'korun')
    .replace(/(?<![\p{L}])EUR(?![\p{L}])/gu, 'eur')
    .replace(/(?<![\p{L}])USD(?![\p{L}])/gu, 'dolarů')
    .replace(/(\d+)\s*%/g, '$1 procent');

  return out.replace(/\s+/g, ' ').replace(/\s+([,.;?!])/g, '$1').trim();
}

const INTERRUPT_OPENERS: Record<CzechRegister, string[]> = {
  formal: ['Rozumím, přecházím rovnou k tomu.', 'Jasně, pojďme rovnou na to.'],
  informal: ['Jasně, jdeme rovnou k tomu.', 'V pohodě, přepínám na to.'],
  concise: ['Jasně:'],
  neutral: ['Jasně, pojďme rovnou k tomu.'],
};

const REPEAT_BRIDGES: Record<CzechRegister, string[]> = {
  formal: ['Jak už jsem zmiňovala,', 'Připomenu stručně:'],
  informal: ['Jak už jsem říkala,', 'Jen pro připomenutí:'],
  concise: ['Stručně znovu:'],
  neutral: ['Jak jsem zmiňovala,'],
};

/**
 * Wraps a verified core reply with natural Czech conversational transitions
 * (interrupt acknowledgement or anti-repetition bridge) while keeping all facts intact.
 */
export function composeNaturalCzechReply(options: NaturalCzechReplyOptions): string {
  const core = (options.coreText || '').trim();
  if (!core) return '';

  const register = options.register ?? 'neutral';
  const seed = options.seed ?? core;

  if (options.afterInterrupt) {
    const opener = selectVariant(INTERRUPT_OPENERS[register], seed);
    if (opener && !core.toLowerCase().startsWith(opener.toLowerCase().slice(0, 6))) {
      return `${opener} ${core}`;
    }
  }

  if (options.repeatedFacts) {
    const bridge = selectVariant(REPEAT_BRIDGES[register], seed);
    if (bridge && !core.toLowerCase().startsWith(bridge.toLowerCase().slice(0, 6))) {
      return `${bridge} ${core}`;
    }
  }

  return core;
}
