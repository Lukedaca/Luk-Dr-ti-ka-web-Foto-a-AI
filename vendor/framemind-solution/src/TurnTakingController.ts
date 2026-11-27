import type { PendingActionCoordinator } from './PendingActionCoordinator.js';
import { normalizeText } from './text.js';

export type BargeInClassification = 'backchannel' | 'interrupt' | 'resume';

export interface EndOfUtteranceEvaluation {
  complete: boolean;
  recommendedWaitMs: number;
  reason: 'complete' | 'dangling-connector' | 'ellipsis' | 'short-fragment';
}

export interface InterruptedSpeechState {
  sentences: string[];
  spokenIndex: number;
  remainingText: string;
  interruptedAt: number;
}

export interface TurnTakingDecision {
  action: 'ignore-backchannel' | 'interrupt-and-process' | 'resume-previous' | 'process-normal';
  classification: BargeInClassification;
  interrupted: boolean;
  resumeText?: string;
}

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
export function classifyBargeIn(text: string): BargeInClassification {
  const norm = normalizeText(text);
  if (!norm) return 'backchannel';

  for (const phrase of RESUME_PHRASES) {
    const normPhrase = normalizeText(phrase);
    if (norm === normPhrase || norm.startsWith(`${normPhrase} `) || norm.endsWith(` ${normPhrase}`)) {
      return 'resume';
    }
  }

  for (const phrase of HARD_STOP_PHRASES) {
    if (norm === phrase || norm.startsWith(`${phrase} `)) {
      return 'interrupt';
    }
  }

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
export function evaluateEndOfUtterance(text: string): EndOfUtteranceEvaluation {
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

  const lastWord = words[words.length - 1] ?? '';
  if (DANGLING_END_WORDS.has(lastWord)) {
    return { complete: false, recommendedWaitMs: 1400, reason: 'dangling-connector' };
  }

  if (words.length === 1 && !BACKCHANNEL_TOKENS.has(lastWord) && lastWord.length <= 3) {
    return { complete: false, recommendedWaitMs: 900, reason: 'short-fragment' };
  }

  return { complete: true, recommendedWaitMs: 420, reason: 'complete' };
}

/**
 * Coordinates adaptive barge-in, interrupted turn memory, and pending DOM action cancellation.
 */
export class TurnTakingController {
  private speaking = false;
  private sentences: string[] = [];
  private spokenIndex = 0;
  private interruptedState: InterruptedSpeechState | null = null;

  constructor(
    private readonly coordinator?: Pick<PendingActionCoordinator, 'cancel'>,
    private readonly onStopSpeech?: () => void,
  ) {}

  startSpeaking(sentences: string[]): void {
    this.sentences = sentences.filter((s) => typeof s === 'string' && s.trim().length > 0);
    this.spokenIndex = 0;
    this.speaking = this.sentences.length > 0;
  }

  markSentenceSpoken(index: number): void {
    if (!this.speaking) return;
    this.spokenIndex = Math.max(this.spokenIndex, index + 1);
    if (this.spokenIndex >= this.sentences.length) {
      this.speaking = false;
      this.sentences = [];
      this.spokenIndex = 0;
    }
  }

  finishSpeaking(): void {
    this.speaking = false;
    this.sentences = [];
    this.spokenIndex = 0;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  getInterruptedState(): InterruptedSpeechState | null {
    return this.interruptedState ? { ...this.interruptedState, sentences: [...this.interruptedState.sentences] } : null;
  }

  clearInterruptedState(): void {
    this.interruptedState = null;
  }

  /**
   * Immediately interrupts active speech (e.g., when visitor starts typing or hits stop)
   * and preserves remaining unspoken sentences so the agent can resume on request.
   */
  interruptNow(nowMs = Date.now()): InterruptedSpeechState | null {
    if (!this.speaking) return null;
    const remaining = this.sentences.slice(this.spokenIndex);
    this.speaking = false;
    this.coordinator?.cancel();
    this.onStopSpeech?.();

    if (remaining.length > 0) {
      this.interruptedState = {
        sentences: [...this.sentences],
        spokenIndex: this.spokenIndex,
        remainingText: remaining.join(' ').trim(),
        interruptedAt: nowMs,
      };
    }
    this.sentences = [];
    this.spokenIndex = 0;
    return this.getInterruptedState();
  }

  /**
   * Evaluates a visitor utterance against current speaking / interrupted state.
   */
  handleUserUtterance(text: string, nowMs = Date.now()): TurnTakingDecision {
    const classification = classifyBargeIn(text);

    if (this.speaking) {
      if (classification === 'backchannel') {
        return {
          action: 'ignore-backchannel',
          classification,
          interrupted: false,
        };
      }
      this.interruptNow(nowMs);
      return {
        action: 'interrupt-and-process',
        classification,
        interrupted: true,
      };
    }

    if (classification === 'resume' && this.interruptedState?.remainingText) {
      const resumeText = this.interruptedState.remainingText;
      this.interruptedState = null;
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
