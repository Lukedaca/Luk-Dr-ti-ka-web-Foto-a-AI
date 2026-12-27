export interface VisibleSectionInfo {
    id?: string;
    heading: string;
    selector: string;
    ratio: number;
    role?: string;
}
export interface ActiveControlInfo {
    kind: 'tab' | 'accordion';
    label: string;
    selector: string;
}
export interface PageContextSnapshot {
    pathname: string;
    visibleSections: VisibleSectionInfo[];
    primarySection: VisibleSectionInfo | null;
    activeControls: ActiveControlInfo[];
    selectedText?: string;
}
export interface DeicticResolution {
    resolved: boolean;
    enrichedQuery: string;
    anchorLabel?: string;
    source: 'selection' | 'primary-section' | 'active-control' | 'none';
}
export interface PageContextSensorOptions {
    scope?: Record<string, any>;
    sectionSelector?: string;
    maxSelectionChars?: number;
}
/**
 * 100% local, PII-free Viewport & Attention Observer (GhostPilot 4.0 / G1).
 * Observes visible sections, active tabs/accordions, and safe non-PII text selections
 * so the agent understands spatial references like "A kolik stojí tohle?".
 */
export declare class PageContextSensor {
    private readonly scope;
    private readonly sectionSelector;
    private readonly maxSelectionChars;
    private observer;
    private observedRatios;
    private running;
    constructor(options?: PageContextSensorOptions);
    private getDocument;
    private getWindow;
    start(): boolean;
    stop(): void;
    private readSafeSelection;
    private collectActiveControls;
    snapshot(): PageContextSnapshot;
}
/**
 * Resolves a deictic visitor reference ("A kolik stojí tohle?", "Vysvětli tento úsek")
 * against the live local viewport snapshot without sending DOM text to any cloud model.
 */
export declare function resolveDeicticReference(query: string, context: PageContextSnapshot | null | undefined): DeicticResolution;
//# sourceMappingURL=PageContextSensor.d.ts.map