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
export declare function extractGoalConstraints(query: string): GoalConstraints;
export declare class GoalWorkflowEngine {
    planGoal(query: string, catalog: WorkflowOption[]): GoalPlan;
    reviseConstraint(previousPlan: GoalPlan, revisionQuery: string, catalog: WorkflowOption[]): GoalPlan;
}
//# sourceMappingURL=GoalWorkflowEngine.d.ts.map