import { normalizeText } from './text.js';
import { selectVariant } from './ConversationalCadence.js';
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
export function detectCzechRegister(text, history) {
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
    // Carry over register from recent user history if current turn is neutral
    if (Array.isArray(history) && history.length > 0) {
        for (let i = history.length - 1; i >= Math.max(0, history.length - 3); i -= 1) {
            const prev = detectCzechRegister(history[i] || '');
            if (prev === 'formal' || prev === 'informal')
                return prev;
        }
    }
    return words.length > 0 && words.length <= 3 && !text.includes('?') ? 'concise' : 'neutral';
}
// Inflect the entire amount, never the trailing digit of a grouped number.
function spokenQuantity(whole, number, unit) {
    const n = Number(number.replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(n))
        return whole;
    const forms = unit === 'Kč' ? ['koruna', 'koruny', 'korun'] :
        unit === '%' ? ['procento', 'procenta', 'procent'] :
            unit === 'EUR' ? ['euro', 'eura', 'eur'] : ['dolar', 'dolary', 'dolarů'];
    if (number.includes(','))
        return number + ' ' + (unit === 'Kč' ? 'koruny' :
            unit === '%' ? 'procenta' : unit === 'EUR' ? 'eura' : 'dolaru');
    const index = n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2;
    return number + ' ' + forms[index];
}
/**
 * Converts written Czech text into natural spoken Czech for TTS engines
 * without mutating the visual chat bubble text.
 */
export function formatCzechSpeechProsody(text) {
    if (!text || !text.trim())
        return '';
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
        .replace(/(?<![\p{L}\d])(\d+(?:[ \u00a0\u202f]\d{3})*(?:,\d+)?)\s*(Kč|EUR|USD|%)(?![\p{L}\d])/gu, spokenQuantity)
        .replace(/\b([01]?\d|2[0-3]):00(?![:\d])/g, (time, hour, offset, source) => {
        if (!/\bv(?:e)?\s+$/i.test(source.slice(0, offset)))
            return time;
        const h = Number(hour);
        return h + (h === 1 ? ' hodinu' : h >= 2 && h <= 4 ? ' hodiny' : ' hodin');
    });
    return out.replace(/\s+/g, ' ').replace(/\s+([,.;?!])/g, '$1').trim();
}
const INTERRUPT_OPENERS = {
    formal: ['Rozumím, přecházím rovnou k tomu.', 'Jasně, pojďme rovnou na to.'],
    informal: ['Jasně, jdeme rovnou k tomu.', 'V pohodě, přepínám na to.'],
    concise: ['Jasně:'],
    neutral: ['Jasně, pojďme rovnou k tomu.'],
};
const REPEAT_BRIDGES = {
    formal: ['Jak už jsem zmiňovala,', 'Připomenu stručně:'],
    informal: ['Jak už jsem říkala,', 'Jen pro připomenutí:'],
    concise: ['Stručně znovu:'],
    neutral: ['Jak jsem zmiňovala,'],
};
/**
 * Wraps a verified core reply with natural Czech conversational transitions
 * (interrupt acknowledgement or anti-repetition bridge) while keeping all facts intact.
 */
export function composeNaturalCzechReply(options) {
    var _a, _b;
    const core = (options.coreText || '').trim();
    if (!core)
        return '';
    const register = (_a = options.register) !== null && _a !== void 0 ? _a : 'neutral';
    const seed = (_b = options.seed) !== null && _b !== void 0 ? _b : core;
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
//# sourceMappingURL=CzechConversationEngine.js.map