import { type WritableField } from './ClickSafety.js';
export interface ActionTransactionRecord {
    id: string;
    tool: string;
    timestamp: number;
    verified: boolean;
    reason?: string;
}
export interface ActionTransactionEntry extends ActionTransactionRecord {
    /** Chybí u akcí, které vrátit neumíme. Takové se návštěvníkovi k vrácení nenabízejí. */
    undo?: () => boolean;
    /** Vrací-li se akce kliknutím, pozná se výsledek až ze stavu stránky. */
    isUndone?: () => boolean;
}
/** Jak dlouho se čeká, než stránka po kliknutí překreslí svůj stav. */
export declare const DEFAULT_VERIFY_TIMEOUT_MS = 800;
/**
 * Počká, až stránka dojde do očekávaného stavu. React a Vue překreslují až po
 * skončení události, animované akordeony i později, takže kontrola hned po kliknutí
 * by úspěšnou akci ohlásila jako neúspěch.
 */
export declare function waitForDomState(check: () => boolean, timeoutMs?: number): Promise<boolean>;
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
        undo?: () => boolean;
        isUndone?: () => boolean;
    }): ActionTransactionRecord;
    canUndo(): boolean;
    size(): number;
    rollbackLast(): {
        undone: boolean;
        entry?: ActionTransactionRecord;
    };
    /** Jako rollbackLast, ale počká, až stránka návrat opravdu překreslí. */
    rollbackLastAsync(timeoutMs?: number): Promise<{
        undone: boolean;
        entry?: ActionTransactionRecord;
    }>;
    rollbackAll(): {
        count: number;
        failed: number;
    };
    getHistory(): ActionTransactionRecord[];
    clear(): void;
    private toPublicRecord;
}
/**
 * Sets input/textarea/select values via native prototype descriptors so React/Vue/Next
 * controlled fields observe the update, then dispatches input/change events. A value the
 * browser rejects (invalid date, out of range) leaves the field exactly as it was.
 */
export declare function setFormFieldValueSafe(elem: WritableField, rawValue: string, scope?: Record<string, any>): ActionVerificationResult;
/** Stav záložky nebo filtru, jak ho ukazuje sama stránka. null = stránka ho neukazuje. */
export declare function readSelectedState(elem: Element | null): boolean | null;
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