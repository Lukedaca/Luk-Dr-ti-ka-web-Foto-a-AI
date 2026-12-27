import type { ElementFingerprint, ResolvedAction } from './types.js';
import { ActionTransactionLog, type ActionTransactionRecord } from './ActionTransactionLog.js';
export interface HighlightOptions {
    pulseClass?: string;
    durationMs?: number;
    scroll?: boolean;
    scrollBehavior?: ScrollBehavior;
    scrollBlock?: ScrollLogicalPosition;
    autoUnfold?: boolean;
    calloutLabel?: string;
}
export interface ScrollOptions {
    behavior?: ScrollBehavior;
    offset?: number;
}
export interface ClickOptions {
    expected?: 'open_accordion' | 'switch_tab' | 'click_element';
    scroll?: boolean;
    highlight?: boolean;
    pulseClass?: string;
    durationMs?: number;
    autoUnfold?: boolean;
    calloutLabel?: string;
    /** Jen clickElementAsync: jak dlouho čekat na změnu stavu stránky. */
    verifyTimeoutMs?: number;
}
export interface FillFieldOptions {
    scroll?: boolean;
    highlight?: boolean;
    pulseClass?: string;
    durationMs?: number;
    autoUnfold?: boolean;
}
export interface UnfoldStep {
    kind: 'details' | 'tabpanel' | 'accordion';
    container: Element;
    trigger: Element;
}
export interface UnfoldResult {
    unfolded: boolean;
    steps: UnfoldStep[];
}
export interface DeicticCharPosition {
    node: Node;
    start: number;
    end: number;
    element: Element;
}
export interface DeicticTextMap {
    text: string;
    positions: DeicticCharPosition[];
}
export interface DeicticMatchResult {
    range: Range | null;
    excerpt: string;
    foldedExcerpt: string;
    subElement: Element;
    containerElement: Element;
    score: number;
    unfoldedSteps: UnfoldStep[];
}
export interface DeicticSearchOptions {
    root?: Element | string;
    includeHidden?: boolean;
    minScore?: number;
    /** Hledá se doklad k odpovědi: samotná částka nebo čas na více místech stránky nestačí. */
    evidence?: boolean;
}
export interface DeicticHighlightOptions extends DeicticSearchOptions {
    highlightName?: string;
    subElementClass?: string;
    containerClass?: string;
    durationMs?: number;
    scroll?: boolean;
    autoUnfold?: boolean;
    calloutLabel?: string;
}
export interface MinimumJerkPoint {
    x: number;
    y: number;
    progress: number;
    velocityFactor: number;
}
export interface HomingCursorOptions {
    from?: {
        x: number;
        y: number;
    };
    startX?: number;
    startY?: number;
    durationMs?: number;
    frameIntervalMs?: number;
    maxWaitMs?: number;
    stabilityThresholdPx?: number;
    maxArcPx?: number;
    autoUnfold?: boolean;
    scroll?: boolean;
    clickOnLock?: boolean;
    calloutLabel?: string;
    onFrame?: (point: MinimumJerkPoint & {
        settled: boolean;
        targetRect: DOMRect | {
            left: number;
            top: number;
            width: number;
            height: number;
        };
    }) => void;
    onLocked?: (lock: {
        x: number;
        y: number;
        element: Element;
        rect: DOMRect | {
            left: number;
            top: number;
            width: number;
            height: number;
        };
    }) => void;
    onLock?: (lock: {
        x: number;
        y: number;
        element: Element;
        rect: DOMRect | {
            left: number;
            top: number;
            width: number;
            height: number;
        };
    }) => void;
}
export interface FovealCalloutOptions {
    label?: string;
    durationMs?: number;
    badgePrefix?: string;
    preferredPlacement?: 'top' | 'bottom';
}
export interface ComparativeItemInput {
    target?: string | Element;
    selector?: string;
    label?: string;
    badge?: string;
}
export interface ComparativeHighlightOptions {
    durationMs?: number;
    autoUnfold?: boolean;
    scrollFirst?: boolean;
}
export interface ComparativeResolvedItem {
    element: Element;
    badge: string;
    label: string;
}
export interface ComparativeHandle {
    items: ComparativeResolvedItem[];
    focus: (index: number) => boolean;
    focusItem: (index: number) => boolean;
    clear: () => void;
}
export declare function foldDeicticText(value: unknown): string;
export declare function minimumJerkProgress(t: number): number;
export declare function minimumJerkVelocityFactor(t: number): number;
export declare function computeMinimumJerkTrajectoryPoint(fromOrX0: {
    x: number;
    y: number;
} | number, toOrY0: {
    x: number;
    y: number;
} | number, tOrX1: number, maxArcOrY1?: number, maybeT?: number, maybeMaxArcPx?: number): MinimumJerkPoint;
export interface ActionChainStep {
    action: ResolvedAction;
    delayMs?: number;
    settleMs?: number;
    caption?: string;
}
export interface ActionChainOptions {
    onFailed?: (index: number) => void;
    defaultStepDelayMs?: number;
    defaultSettleMs?: number;
    scope?: Record<string, any>;
    ignoreInterruptSelector?: string;
    onStep?: (step: ActionChainStep, target: Element | null, index: number) => void;
    onPointTarget?: (target: Element, step: ActionChainStep, index: number) => void;
    onInterrupted?: () => void;
}
export interface CrossPageActionPayload {
    targetPath?: string;
    action: ResolvedAction;
    /** Optional bounded multi-step visual mission (max 3 safe visual steps, no PII/forms). */
    steps?: ResolvedAction[];
    caption?: string;
    createdAt: number;
    ttlMs?: number;
}
export declare const CROSS_PAGE_ACTION_STORAGE_KEY = "framemind:pending_dom_action:v1";
export declare class InterruptWatcher {
    private active;
    private listeners;
    arm(onInterrupt: (event?: Event) => void, options?: {
        ignoreSelector?: string;
        scope?: Record<string, any>;
    }): void;
    disarm(scope?: Record<string, any>): void;
    isArmed(): boolean;
}
export declare class InPageActionDispatcher {
    readonly transactions: ActionTransactionLog;
    private activeTimers;
    private chainTimers;
    private homingTimers;
    private calloutTimer;
    private deicticTimer;
    private activeDeicticElements;
    private activeComparison;
    private compareTimer;
    private interruptWatcher;
    private chainId;
    private epoch;
    private getDocument;
    private getWindow;
    private getSessionStorage;
    findTargetElement(target: string | Element, scope?: Record<string, any>): Element | null;
    /**
     * Resolves a target element by selector first, then automatically falls back to
     * self-healing A11y fingerprint lookup (G4) if the host DOM structure drifted.
     */
    findTargetWithHealing(target: string | Element, fingerprint?: ElementFingerprint, scope?: Record<string, any>): {
        element: Element | null;
        healed: boolean;
    };
    unfoldAncestors(target: Element | null, scope?: Record<string, any>): UnfoldResult;
    /** Obsah rozbalený kliknutím se může objevit až po překreslení; teprve potom jde k němu posunout. */
    private scrollOnceVisible;
    highlightElement(target: string | Element, options?: HighlightOptions, scope?: Record<string, any>): boolean;
    scrollTo(target: string | number | Element, options?: ScrollOptions, scope?: Record<string, any>): boolean;
    /**
     * Klikne a výsledek ověří hned. Stačí jen tam, kde stránka mění stav synchronně;
     * na webech v Reactu nebo s animací vrátí false i po úspěchu. Agenti proto používají
     * clickElementAsync.
     */
    clickElement(target: string | Element, options?: ClickOptions, scope?: Record<string, any>): boolean;
    /** Klikne a počká, až stránka změnu opravdu ukáže. true = ověřeno na stránce. */
    clickElementAsync(target: string | Element, options?: ClickOptions, scope?: Record<string, any>): Promise<boolean>;
    private clickAndVerify;
    /** Ostatní záložky nebo filtry ze stejné skupiny. */
    private tabGroup;
    /** false = nekliknuto, true = už je v požadovaném stavu. */
    private beginClick;
    fillField(target: string | Element, value: string, options?: FillFieldOptions, scope?: Record<string, any>): boolean;
    private collectTextNodes;
    buildDeicticTextMap(root: Element, options?: {
        includeHidden?: boolean;
        scope?: Record<string, any>;
    }): DeicticTextMap;
    private createDeicticMatch;
    findDeicticTextMatch(queryOrQuote: string, options?: DeicticSearchOptions, scope?: Record<string, any>): DeicticMatchResult | null;
    clearDeicticHighlights(highlightName?: string, scope?: Record<string, any>): void;
    highlightTextRange(queryOrQuote: string, options?: DeicticHighlightOptions, scope?: Record<string, any>): DeicticMatchResult | null;
    groundEvidenceInDom(answerText: string, options?: DeicticHighlightOptions, scope?: Record<string, any>): DeicticMatchResult | null;
    homingLockToElement(target: string | Element, options?: HomingCursorOptions, scope?: Record<string, any>): {
        cancel: () => void;
    };
    showFovealCallout(target: Element | Range, labelOrOptions: string | FovealCalloutOptions, optionsOrScope?: FovealCalloutOptions | Record<string, any>, maybeScope?: Record<string, any>): HTMLElement | null;
    clearFovealCallout(scope?: Record<string, any>): void;
    compareElements(inputs: Array<string | Element | ComparativeItemInput>, options?: ComparativeHighlightOptions, scope?: Record<string, any>): ComparativeHandle;
    activateComparativeFocus(index: number, _scope?: Record<string, any>): boolean;
    clearComparison(scope?: Record<string, any>): void;
    dispatchCustomEvent(eventName: string, detail?: unknown, target?: EventTarget, scope?: Record<string, any>): boolean;
    resolveActionTarget(action: ResolvedAction, scope?: Record<string, any>): Element | null;
    dispatchAction(action: ResolvedAction, scope?: Record<string, any>): boolean;
    /** Jako dispatchAction, ale u kliknutí počká, až stránka změnu ukáže. */
    dispatchActionAsync(action: ResolvedAction, scope?: Record<string, any>): Promise<boolean>;
    /** Čeká se jen u kliknutí, na které stránka ještě nezareagovala. */
    private dispatchStep;
    runActionChain(stepsInput: Array<ResolvedAction | ActionChainStep>, options?: ActionChainOptions): {
        cancel: () => void;
    };
    cancelActionChain(scope?: Record<string, any>): void;
    scheduleCrossPageAction(payload: Omit<CrossPageActionPayload, 'createdAt'> & {
        createdAt?: number;
    }, scope?: Record<string, any>): boolean;
    /**
     * Schedules a bounded, allowlisted multi-step visual mission across page navigation (G3).
     */
    scheduleCrossPageMission(targetPath: string, steps: ResolvedAction[], options?: {
        createdAt?: number;
        ttlMs?: number;
    }, scope?: Record<string, any>): boolean;
    consumeCrossPageAction(currentPathname?: string, scope?: Record<string, any>, now?: number): CrossPageActionPayload | null;
    undoLastAction(): {
        undone: boolean;
        entry?: ActionTransactionRecord;
    };
    /** Vrátí poslední akci a počká, až to stránka ukáže. */
    undoLastActionAsync(): Promise<{
        undone: boolean;
        entry?: ActionTransactionRecord;
    }>;
    undoAllActions(): {
        count: number;
        failed: number;
    };
    canUndo(): boolean;
    getActionHistory(): ActionTransactionRecord[];
    cleanup(scope?: Record<string, any>): void;
}
//# sourceMappingURL=InPageActionDispatcher.d.ts.map