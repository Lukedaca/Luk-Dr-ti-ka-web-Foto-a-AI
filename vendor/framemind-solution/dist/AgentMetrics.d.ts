export interface RoiMetricsSummary {
    totalAnswers: number;
    localAnswers: number;
    llmAnswers: number;
    fallbackAnswers: number;
    localCoveragePct: number;
    estimatedCloudCallsSaved: number;
    ghostPilotActions: number;
    undoneActions: number;
    selfHealedActions: number;
    missionsCompleted: number;
    goalsPlanned: number;
    driftAlerts: number;
    confirmedLeads: number;
}
export declare function validateAgentMetric(value: unknown): {
    type: string;
    name: string;
} | null;
/**
 * Deterministic B2B ROI aggregator over bounded, PII-free AgentMetrics events (S5).
 */
export declare function summarizeRoiMetrics(events: ReadonlyArray<unknown>): RoiMetricsSummary;
//# sourceMappingURL=AgentMetrics.d.ts.map