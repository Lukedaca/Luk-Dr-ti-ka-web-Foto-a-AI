export interface WorkflowOption {
    id: string;
    label: string;
    category: 'agents' | 'sports' | 'websites' | string;
    priceKc: number;
    monthlyKc?: number;
    features: string[];
    selector?: string;
}
export interface GoalConstraints {
    maxBudgetKc?: number;
    category?: string;
    requiredFeatures: string[];
    excludedFeatures: string[];
    wantsPrefill: boolean;
}
export interface ExcludedOption {
    option: WorkflowOption;
    reasons: string[];
}
export interface GoalPlanStep {
    id: string;
    kind: 'filter_options' | 'compare_options' | 'prefill_brief' | 'human_confirm';
    label: string;
    status: 'ready' | 'completed' | 'skipped';
}
export interface GoalPlan {
    constraints: GoalConstraints;
    matched: WorkflowOption[];
    excluded: ExcludedOption[];
    steps: GoalPlanStep[];
    summaryText: string;
    delta?: {
        added: string[];
        removed: string[];
    };
}
export interface GoalCardFeatureToggle {
    id: string;
    label: string;
    active: boolean;
    excluded: boolean;
}
export interface GoalCardBudgetPreset {
    label: string;
    maxBudgetKc: number | null;
    active: boolean;
}
export interface GoalCardAction {
    kind: 'compare' | 'prefill';
    label: string;
    targets?: string[];
    prefillNote?: string;
}
export interface GoalCardPayload {
    kind: 'goal-planner';
    summaryText: string;
    matched: WorkflowOption[];
    excluded: ExcludedOption[];
    constraints: GoalConstraints;
    delta?: {
        added: string[];
        removed: string[];
    };
    featureToggles: GoalCardFeatureToggle[];
    budgetPresets: GoalCardBudgetPreset[];
    actions: GoalCardAction[];
    plan: GoalPlan;
}
export interface GoalCardBuildOptions {
    budgetPresetsKc?: number[];
    locale?: 'cs' | 'en';
}
export interface GoalCardRevisionPatch {
    toggleFeature?: string;
    maxBudgetKc?: number | null;
    revisionQuery?: string;
}
/**
 * Detects whether a visitor message expresses a multi-constraint planning / recommendation
 * goal that benefits from the deterministic GoalWorkflowEngine planner & Micro-UI card.
 */
export declare function isGoalPlanningQuery(query: string): boolean;
export declare function extractGoalConstraints(query: string): GoalConstraints;
export declare class GoalWorkflowEngine {
    planGoal(query: string, catalog: WorkflowOption[]): GoalPlan;
    reviseConstraint(previousPlan: GoalPlan, revisionQuery: string, catalog: WorkflowOption[]): GoalPlan;
    /**
     * Builds a deterministic, zero-token Micro-UI card payload from a GoalPlan.
     */
    buildCardPayload(plan: GoalPlan, catalog: WorkflowOption[], options?: GoalCardBuildOptions): GoalCardPayload;
    /**
     * Recomputes a Micro-UI card after a 1-click toggle, budget preset click, or text revision.
     */
    reviseCard(previousCard: GoalCardPayload, patch: GoalCardRevisionPatch, catalog: WorkflowOption[], options?: GoalCardBuildOptions): GoalCardPayload;
}
export declare function buildGoalCardPayload(plan: GoalPlan, catalog: WorkflowOption[], options?: GoalCardBuildOptions): GoalCardPayload;
//# sourceMappingURL=GoalWorkflowEngine.d.ts.map