import type { FrameMindResponse } from './types.js';
import type { SemanticIntentDecision } from './SemanticIntents.js';
export type DecisionResolutionPath = 'safety-shield' | 'local-deterministic' | 'ngram-semantic' | 'managed-provider' | 'deferred';
export interface DecisionTraceSource {
    label: string;
    url: string;
    lastVerifiedAt: string;
    contentHash?: string;
}
/**
 * Audit-ready, PII-free decision trace attached to every FrameMindResponse (v3.5.0).
 * Proves why the agent answered, where facts came from, and whether any cloud tokens were spent.
 */
export interface DecisionTrace {
    version: '3.5.0';
    resolutionPath: DecisionResolutionPath;
    intent: string;
    reason: FrameMindResponse['reason'];
    confidence: number;
    latencyMs: number;
    cloudTokensUsed: number;
    piiFreeGuaranteed: true;
    actionsCount: number;
    deferred?: string;
    source?: DecisionTraceSource;
}
export declare function buildDecisionTrace(response: FrameMindResponse, latencyMs: number, semantic?: SemanticIntentDecision, contentHash?: string): DecisionTrace;
//# sourceMappingURL=DecisionTrace.d.ts.map