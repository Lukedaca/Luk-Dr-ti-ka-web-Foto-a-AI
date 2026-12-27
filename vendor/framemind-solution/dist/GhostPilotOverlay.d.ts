import type { InPageActionDispatcher } from './InPageActionDispatcher.js';
export interface GhostPilotOverlayOptions {
    scope?: Record<string, any>;
    locale?: 'cs' | 'en';
    reducedMotion?: boolean;
    onUndo?: () => void | Promise<void>;
    onTakeover?: () => void;
}
export interface SpotlightOptions {
    durationMs?: number;
    paddingPx?: number;
    label?: string;
}
export interface MissionBarState {
    label: string;
    stepIndex?: number;
    totalSteps?: number;
    canUndo?: boolean;
    showTakeover?: boolean;
    autoHideMs?: number;
}
export interface CursorMoveOptions {
    durationMs?: number;
    frameIntervalMs?: number;
    clickOnLock?: boolean;
    calloutLabel?: string;
    scroll?: boolean;
    autoUnfold?: boolean;
}
/**
 * GhostPilot 4.0 Visual Overlay Kit.
 * Zero-dependency Shadow DOM visual layer providing:
 * 1) Spotlight Curtain around evidence/targets
 * 2) Minimum-Jerk Cursor with spectral trail
 * 3) Live Mission Bar with 1-click Undo & Takeover
 */
export declare class GhostPilotOverlay {
    private readonly scope;
    private locale;
    private readonly explicitReducedMotion;
    private readonly onUndo;
    private readonly onTakeover;
    private host;
    private root;
    private veils;
    private ringEl;
    private ringLabelEl;
    private cursorEl;
    private trailEls;
    private trailHistory;
    private missionEl;
    private stepEl;
    private labelEl;
    private undoBtn;
    private takeoverBtn;
    private spotlightTarget;
    private spotlightPadding;
    private spotlightTimer;
    private missionTimer;
    private tapTimer;
    private activeMotion;
    private repositionListener;
    constructor(options?: GhostPilotOverlayOptions);
    private getDocument;
    private getWindow;
    private prefersReducedMotion;
    setLocale(locale: 'cs' | 'en'): void;
    ensureMounted(): boolean;
    getShadowRoot(): ShadowRoot | HTMLElement | null;
    private layoutSpotlight;
    showSpotlight(target: Element | null, options?: SpotlightOptions): boolean;
    clearSpotlight(): void;
    moveToPoint(x: number, y: number, tap?: boolean): void;
    moveToElement(dispatcher: Pick<InPageActionDispatcher, 'homingLockToElement'>, target: string | Element, options?: CursorMoveOptions): {
        cancel: () => void;
    };
    hideCursor(): void;
    showMission(state: MissionBarState): boolean;
    clearMission(): void;
    hideAll(): void;
    destroy(): void;
}
//# sourceMappingURL=GhostPilotOverlay.d.ts.map