import type { PendingActionCoordinator } from './PendingActionCoordinator.js';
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
/**
 * Classifies an incoming user utterance while the agent is speaking (or right after).
 * Distinguishes casual backchannels ("jo", "aha", "yeah") from real interruptions and resume requests.
 */
export declare function classifyBargeIn(text: string): BargeInClassification;
/**
 * Semantic End-of-Utterance (EOU) heuristic for natural "thought pauses".
 * Prevents cutting off a visitor who pauses mid-sentence ("Chci se zeptat na...").
 */
export declare function evaluateEndOfUtterance(text: string, recentPauseMs?: number): EndOfUtteranceEvaluation;
/**
 * Coordinates adaptive barge-in, interrupted turn memory, and pending DOM action cancellation.
 */
export declare class TurnTakingController {
    private readonly coordinator?;
    private readonly onStopSpeech?;
    private speaking;
    private sentences;
    private spokenIndex;
    private interruptedState;
    private expiry?;
    constructor(coordinator?: Pick<PendingActionCoordinator, "cancel"> | undefined, onStopSpeech?: (() => void) | undefined);
    startSpeaking(sentences: string[]): void;
    markSentenceSpoken(index: number): void;
    finishSpeaking(): void;
    isSpeaking(): boolean;
    getInterruptedState(): InterruptedSpeechState | null;
    clearInterruptedState(): void;
    /**
     * Immediately interrupts active speech (e.g., when visitor starts typing or hits stop)
     * and preserves remaining unspoken sentences so the agent can resume on request.
     */
    interruptNow(nowMs?: number): InterruptedSpeechState | null;
    /**
     * Evaluates a visitor utterance against current speaking / interrupted state.
     */
    handleUserUtterance(text: string, nowMs?: number): TurnTakingDecision;
}
//# sourceMappingURL=TurnTakingController.d.ts.map