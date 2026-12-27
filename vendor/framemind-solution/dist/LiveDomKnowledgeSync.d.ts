import type { KnowledgeRecord } from './types.js';
export type FactAnchorKind = 'price' | 'time';
export interface FactAnchor {
    kind: FactAnchorKind;
    raw: string;
    normalized: string;
    numericValue: number;
}
export interface FactDriftResult {
    status: 'verified' | 'drifted' | 'not-on-page';
    kind?: FactAnchorKind;
    snapshotValue?: string;
    liveValue?: string;
    containerLabel?: string;
    disclaimerText?: string;
}
export interface SnapshotAuditReport {
    totalChecked: number;
    verified: number;
    drifted: number;
    notOnPage: number;
    findings: Array<{
        recordId: string;
        result: FactDriftResult;
    }>;
}
export interface FactDriftOptions {
    root?: Element | null;
    locale?: 'cs' | 'en';
    /** Minimum shared topic words between answer and DOM container to link them. */
    minTopicOverlap?: number;
}
/**
 * Extracts normalized price and time anchors from text for zero-PII fact verification.
 */
export declare function extractFactAnchors(text: string): FactAnchor[];
/**
 * Live Fact Drift Guard (S2): verifies price & time facts from a local snapshot answer
 * against the live host DOM. Prevents an agent from silently stating outdated figures
 * when a website owner updates prices or schedules before regenerating the snapshot.
 */
export declare function verifyAnswerAgainstLiveDom(answerText: string, options?: FactDriftOptions, scope?: Record<string, any>): FactDriftResult;
/**
 * Batch-audits an array of knowledge records against the live DOM.
 */
export declare function auditSnapshotAgainstDom(records: KnowledgeRecord[], options?: FactDriftOptions, scope?: Record<string, any>): SnapshotAuditReport;
//# sourceMappingURL=LiveDomKnowledgeSync.d.ts.map