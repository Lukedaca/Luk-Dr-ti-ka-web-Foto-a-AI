export type CzechRegister = 'formal' | 'informal' | 'concise' | 'neutral';
export interface NaturalCzechReplyOptions {
    coreText: string;
    register?: CzechRegister;
    afterInterrupt?: boolean;
    repeatedFacts?: boolean;
    seed?: string;
}
/**
 * Detects conversational register from Czech/Slovak visitor text (tykání / vykání / stručnost).
 */
export declare function detectCzechRegister(text: string, history?: string[]): CzechRegister;
/**
 * Converts written Czech text into natural spoken Czech for TTS engines
 * without mutating the visual chat bubble text.
 */
export declare function formatCzechSpeechProsody(text: string): string;
/**
 * Wraps a verified core reply with natural Czech conversational transitions
 * (interrupt acknowledgement or anti-repetition bridge) while keeping all facts intact.
 */
export declare function composeNaturalCzechReply(options: NaturalCzechReplyOptions): string;
//# sourceMappingURL=CzechConversationEngine.d.ts.map