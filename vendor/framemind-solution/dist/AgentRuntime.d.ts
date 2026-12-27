import type { ActionTransactionRecord } from './ActionTransactionLog.js';
import type { FrameMindEngine } from './FrameMindEngine.js';
import { GhostPilotOverlay, type GhostPilotOverlayOptions } from './GhostPilotOverlay.js';
import { GoalWorkflowEngine, type GoalCardPayload, type GoalCardRevisionPatch, type WorkflowOption } from './GoalWorkflowEngine.js';
import { InPageActionDispatcher } from './InPageActionDispatcher.js';
import { PendingActionCoordinator } from './PendingActionCoordinator.js';
import { type FactDriftResult } from './LiveDomKnowledgeSync.js';
import { PageContextSensor, type DeicticResolution, type PageContextSensorOptions } from './PageContextSensor.js';
import { TurnTakingController, type EndOfUtteranceEvaluation, type InterruptedSpeechState, type TurnTakingDecision } from './TurnTakingController.js';
import type { FrameMindRequest, FrameMindResponse, ResolvedAction } from './types.js';
import { type WebMcpRegistrationHandle } from './WebMcpBridge.js';
export interface AgentRuntimeOptions {
    engine: FrameMindEngine;
    dispatcher?: InPageActionDispatcher;
    coordinator?: PendingActionCoordinator;
    turnTaking?: TurnTakingController;
    goalWorkflow?: GoalWorkflowEngine;
    goalCatalog?: WorkflowOption[];
    budgetPresetsKc?: number[];
    overlay?: GhostPilotOverlay | false;
    overlayOptions?: GhostPilotOverlayOptions;
    contextSensor?: PageContextSensor | false;
    contextSensorOptions?: PageContextSensorOptions;
    locale?: 'cs' | 'en';
    scope?: Record<string, any>;
    onStopSpeech?: () => void;
    onMetric?: (type: string, name?: string) => void;
}
export interface AgentRuntimeTurnRequest extends FrameMindRequest {
    nowMs?: number;
}
export interface AgentRuntimeTurnResult {
    kind: 'answered' | 'goal-plan' | 'resume-speech' | 'ignored-backchannel';
    response?: FrameMindResponse;
    goalCard?: GoalCardPayload;
    resumeText?: string;
    deictic?: DeicticResolution;
    driftCheck?: FactDriftResult;
    interrupted: boolean;
    turnDecision: TurnTakingDecision;
}
export interface OverlayActionOptions {
    label?: string;
    stepIndex?: number;
    totalSteps?: number;
    spotlightDurationMs?: number;
    scope?: Record<string, any>;
}
/**
 * Unified FrameMind 4.2 runtime orchestrator.
 * Connects FrameMindEngine, GoalWorkflowEngine, InPageActionDispatcher,
 * PendingActionCoordinator, TurnTakingController, GhostPilotOverlay, and WebMCP
 * behind a single lifecycle facade shared across all deployments.
 */
export declare class AgentRuntime {
    readonly engine: FrameMindEngine;
    readonly dispatcher: InPageActionDispatcher;
    readonly coordinator: PendingActionCoordinator;
    readonly turnTaking: TurnTakingController;
    readonly goalWorkflow: GoalWorkflowEngine;
    readonly overlay: GhostPilotOverlay | null;
    readonly contextSensor: PageContextSensor | null;
    private readonly goalCatalog;
    private readonly budgetPresetsKc;
    private readonly scope;
    private readonly onMetric;
    private locale;
    private activeGoalCard;
    private webMcpHandle;
    constructor(options: AgentRuntimeOptions);
    setLocale(locale: 'cs' | 'en'): void;
    getActiveGoalCard(): GoalCardPayload | null;
    evaluateUserPause(transcript: string, recentPauseMs?: number): EndOfUtteranceEvaluation;
    beginSpeech(sentences: string[]): void;
    notifySentenceSpoken(index: number): void;
    finishSpeech(): void;
    interruptSpeech(nowMs?: number): InterruptedSpeechState | null;
    handleTurn(request: AgentRuntimeTurnRequest): Promise<AgentRuntimeTurnResult>;
    reviseGoalCard(patch: GoalCardRevisionPatch): GoalCardPayload | null;
    executeOverlayAction(action: ResolvedAction, options?: OverlayActionOptions): Promise<boolean>;
    undoLastAction(): Promise<{
        undone: boolean;
        entry?: ActionTransactionRecord;
    }>;
    registerWebMcp(prefix?: string): WebMcpRegistrationHandle;
    reset(sessionId?: string): void;
    dispose(): void;
}
export declare function createAgentRuntime(options: AgentRuntimeOptions): AgentRuntime;
//# sourceMappingURL=AgentRuntime.d.ts.map