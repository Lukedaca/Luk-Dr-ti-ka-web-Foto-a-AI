export interface ActionTransactionRecord {
    id: string;
    tool: string;
    timestamp: number;
    verified: boolean;
    reason?: string;
}
export interface ActionTransactionEntry extends ActionTransactionRecord {
    undo: () => boolean;
}
export interface ActionVerificationResult {
    verified: boolean;
    reason: string;
}
/**
 * Bounded, PII-free transaction stack for reversible GhostPilot 3.0 DOM actions.
 * Never stores visitor text or secret values in history summaries.
 */
export declare class ActionTransactionLog {
    private readonly entries;
    private readonly maxEntries;
    private seq;
    constructor(maxEntries?: number);
    record(input: {
        tool: string;
        verified: boolean;
        reason?: string;
        undo: () => boolean;
    }): ActionTransactionRecord;
    canUndo(): boolean;
    size(): number;
    rollbackLast(): {
        undone: boolean;
        entry?: ActionTransactionRecord;
    };
    rollbackAll(): {
        count: number;
        failed: number;
    };
    getHistory(): ActionTransactionRecord[];
    clear(): void;
    private toPublicRecord;
}
/**
 * Sets input/textarea values via native prototype descriptors so React/Vue/Next
 * controlled inputs observe the update, then dispatches input/change events.
 */
export declare function setFormFieldValueSafe(elem: HTMLInputElement | HTMLTextAreaElement, value: string, scope?: Record<string, any>): ActionVerificationResult;
/**
 * Post-action DOM verification: checks whether an autonomous UI action produced
 * an observable DOM state transition instead of blindly claiming success.
 */
export declare function verifyDomActionOutcome(tool: string, elem: Element | null, expected?: {
    value?: string;
    open?: boolean;
    selected?: boolean;
}): ActionVerificationResult;
/**
 * Queries a CSS selector across the document and any open Shadow DOM roots.
 */
export declare function querySelectorDeep(root: Document | Element | ShadowRoot | null, selector: string): Element | null;
//# sourceMappingURL=ActionTransactionLog.d.ts.map