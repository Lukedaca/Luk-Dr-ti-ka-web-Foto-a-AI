import { normalizeText } from './text.js';
const BACKCHANNEL_TOKENS = new Set([
    // Czech & Slovak
    'jo', 'jasne', 'aha', 'ok', 'okej', 'okay', 'dobre', 'fajn', 'super', 'ano', 'hm', 'hmm', 'mm', 'mmm', 'mm-hmm', 'mmhmm', 'uh', 'uhm', 'huh', 'mhmm', 'chapu', 'rozumim', 'hej', 'presne',
    // English
    'yes', 'yeah', 'yep', 'uh-huh', 'uhhuh', 'right', 'gotcha', 'sure', 'cool', 'nice',
    // German
    'ja', 'genau', 'klar', 'gut', 'verstehe',
    // Polish & Ukrainian (transliterated/basic)
    'tak', 'dobrze', 'jasne',
]);
const HARD_STOP_PHRASES = [
    'stop', 'pockej', 'pockejte', 'moment', 'vterinu', 'zastav', 'dost', 'ticho', 'pauza',
    'wait', 'hold on', 'pause', 'quiet', 'enough',
    'halt', 'warte', 'stopp',
];
const RESUME_PHRASES = [
    'pokracuj', 'pokracujte', 'dal', 'dalsi', 'co jsi rikala', 'co jste rikala', 'co jsi rikal', 'docist', 'dořekni', 'dorekni',
    'continue', 'go on', 'keep going', 'resume',
    'weiter', 'mach weiter', 'fortfahren',
];
const DANGLING_END_WORDS = new Set([
    // Czech & Slovak prepositions / conjunctions / fillers
    'a', 'ale', 'ze', 'protoze', 'nebo', 'ani', 'aby', 'kdyz', 'pokud', 'jestli',
    'na', 'do', 'pro', 'od', 'u', 'v', 've', 'z', 'ze', 'k', 'ke', 's', 'se', 'o', 'po', 'za', 'pred', 'mezi', 'pres', 'pod', 'nad', 'bez', 'kvuli',
    'takze', 'treba', 'jako', 'jeste', 'ted', 'vlastne',
    // English
    'and', 'but', 'because', 'or', 'if', 'that', 'to', 'for', 'with', 'about', 'from', 'in', 'on', 'at', 'of', 'the', 'a', 'an', 'so', 'like',
    // German
    'und', 'aber', 'weil', 'oder', 'wenn', 'dass', 'fur', 'mit', 'uber', 'von', 'zu', 'in', 'an', 'auf',
]);
/**
 * Classifies an incoming user utterance while the agent is speaking (or right after).
 * Distinguishes casual backchannels ("jo", "aha", "yeah") from real interruptions and resume requests.
 */
export function classifyBargeIn(text) {
    const norm = normalizeText(text);
    if (!norm)
        return 'backchannel';
    for (const phrase of HARD_STOP_PHRASES) {
        if (norm === phrase || norm.startsWith(`${phrase} `)) {
            return 'interrupt';
        }
    }
    // Only a standalone request can resume speech. Never infer consent from
    // an acknowledgement, a negation or a command embedded in another turn.
    const command = norm.replace(/^(?:prosim|please) /, '').replace(/ (?:prosim|please)$/, '');
    if (RESUME_PHRASES.some(phrase => normalizeText(phrase) === command))
        return 'resume';
    const words = norm.split(' ').filter(Boolean);
    if (words.length <= 2 && words.every((w) => BACKCHANNEL_TOKENS.has(w))) {
        return 'backchannel';
    }
    return 'interrupt';
}
/**
 * Semantic End-of-Utterance (EOU) heuristic for natural "thought pauses".
 * Prevents cutting off a visitor who pauses mid-sentence ("Chci se zeptat na...").
 */
export function evaluateEndOfUtterance(text, recentPauseMs) {
    var _a;
    // One local timing sample, no voiceprint or stored speaker profile.
    const wait = Number.isFinite(recentPauseMs)
        ? Math.max(300, Math.min(800, Math.round(recentPauseMs * 1.25))) : 420;
    const trimmed = (text || '').trim();
    if (!trimmed) {
        return { complete: false, recommendedWaitMs: 1200, reason: 'short-fragment' };
    }
    if (/[…]$|\.\.\.$|[,;:\-–—]$/.test(trimmed)) {
        return { complete: false, recommendedWaitMs: 1350, reason: 'ellipsis' };
    }
    if (/[?!.]$/.test(trimmed)) {
        return { complete: true, recommendedWaitMs: 250, reason: 'complete' };
    }
    const norm = normalizeText(trimmed);
    const words = norm.split(' ').filter(Boolean);
    if (words.length === 0) {
        return { complete: false, recommendedWaitMs: 1200, reason: 'short-fragment' };
    }
    const lastWord = (_a = words[words.length - 1]) !== null && _a !== void 0 ? _a : '';
    if (HARD_STOP_PHRASES.includes(norm) || /^(ano|ne|jo|stop|stuj|nepokracuj)$/.test(norm)) {
        return { complete: true, recommendedWaitMs: 0, reason: 'complete' };
    }
    if (DANGLING_END_WORDS.has(lastWord) || /(?:^| )(?:chtel bych|chtela bych|zajima me|potrebuji|hledam|chci se zeptat)$/.test(norm)) {
        return { complete: false, recommendedWaitMs: Math.max(1400, wait * 2), reason: 'dangling-connector' };
    }
    if (words.length === 1 && !BACKCHANNEL_TOKENS.has(lastWord) && lastWord.length <= 3) {
        return { complete: false, recommendedWaitMs: 900, reason: 'short-fragment' };
    }
    return { complete: true, recommendedWaitMs: wait, reason: 'complete' };
}
/**
 * Coordinates adaptive barge-in, interrupted turn memory, and pending DOM action cancellation.
 */
export class TurnTakingController {
    constructor(coordinator, onStopSpeech) {
        this.coordinator = coordinator;
        this.onStopSpeech = onStopSpeech;
        this.speaking = false;
        this.sentences = [];
        this.spokenIndex = 0;
        this.interruptedState = null;
    }
    startSpeaking(sentences) {
        this.clearInterruptedState();
        this.sentences = sentences.filter((s) => typeof s === 'string' && s.trim().length > 0);
        this.spokenIndex = 0;
        this.speaking = this.sentences.length > 0;
    }
    markSentenceSpoken(index) {
        if (!this.speaking)
            return;
        this.spokenIndex = Math.max(this.spokenIndex, index + 1);
        if (this.spokenIndex >= this.sentences.length) {
            this.speaking = false;
            this.sentences = [];
            this.spokenIndex = 0;
        }
    }
    finishSpeaking() {
        this.clearInterruptedState();
        this.speaking = false;
        this.sentences = [];
        this.spokenIndex = 0;
    }
    isSpeaking() {
        return this.speaking;
    }
    getInterruptedState() {
        return this.interruptedState ? { ...this.interruptedState, sentences: [...this.interruptedState.sentences] } : null;
    }
    clearInterruptedState() {
        if (this.expiry !== undefined)
            clearTimeout(this.expiry);
        this.expiry = undefined;
        this.interruptedState = null;
    }
    /**
     * Immediately interrupts active speech (e.g., when visitor starts typing or hits stop)
     * and preserves remaining unspoken sentences so the agent can resume on request.
     */
    interruptNow(nowMs = Date.now()) {
        var _a, _b, _c, _d;
        if (!this.speaking)
            return null;
        const remaining = this.sentences.slice(this.spokenIndex);
        this.speaking = false;
        (_a = this.coordinator) === null || _a === void 0 ? void 0 : _a.cancel();
        (_b = this.onStopSpeech) === null || _b === void 0 ? void 0 : _b.call(this);
        if (remaining.length > 0) {
            this.interruptedState = {
                sentences: [...remaining],
                spokenIndex: this.spokenIndex,
                remainingText: remaining.join(' ').trim(),
                interruptedAt: nowMs,
            };
            this.expiry = setTimeout(() => this.clearInterruptedState(), 30000);
            (_d = (_c = this.expiry).unref) === null || _d === void 0 ? void 0 : _d.call(_c);
        }
        this.sentences = [];
        this.spokenIndex = 0;
        return this.getInterruptedState();
    }
    /**
     * Evaluates a visitor utterance against current speaking / interrupted state.
     */
    handleUserUtterance(text, nowMs = Date.now()) {
        var _a, _b;
        const classification = classifyBargeIn(text);
        const stop = /^(?:stop|dost|ticho|nepokracuj|zastav|nepokracujte|quiet|halt|stopp)(?: |$)/.test(normalizeText(text));
        if (this.interruptedState && (nowMs < this.interruptedState.interruptedAt ||
            nowMs - this.interruptedState.interruptedAt >= 30000))
            this.clearInterruptedState();
        if (this.speaking) {
            if (classification === 'backchannel') {
                return {
                    action: 'ignore-backchannel',
                    classification,
                    interrupted: false,
                };
            }
            this.interruptNow(nowMs);
            if (stop)
                this.clearInterruptedState();
            return {
                action: 'interrupt-and-process',
                classification,
                interrupted: true,
            };
        }
        if (stop)
            (_a = this.coordinator) === null || _a === void 0 ? void 0 : _a.cancel();
        if (classification === 'interrupt')
            this.clearInterruptedState();
        if (classification === 'resume' && ((_b = this.interruptedState) === null || _b === void 0 ? void 0 : _b.remainingText)) {
            const resumeText = this.interruptedState.remainingText;
            this.clearInterruptedState();
            return {
                action: 'resume-previous',
                classification,
                interrupted: false,
                resumeText,
            };
        }
        return {
            action: 'process-normal',
            classification,
            interrupted: false,
        };
    }
}
//# sourceMappingURL=TurnTakingController.js.map