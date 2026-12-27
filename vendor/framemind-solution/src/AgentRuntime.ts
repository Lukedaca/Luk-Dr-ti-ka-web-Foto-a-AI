import type { ActionTransactionRecord } from './ActionTransactionLog.js';
import type { FrameMindEngine } from './FrameMindEngine.js';
import {
  GhostPilotOverlay,
  type GhostPilotOverlayOptions,
} from './GhostPilotOverlay.js';
import {
  GoalWorkflowEngine,
  isGoalPlanningQuery,
  type GoalCardPayload,
  type GoalCardRevisionPatch,
  type WorkflowOption,
} from './GoalWorkflowEngine.js';
import { InPageActionDispatcher } from './InPageActionDispatcher.js';
import { PendingActionCoordinator } from './PendingActionCoordinator.js';
import {
  verifyAnswerAgainstLiveDom,
  type FactDriftResult,
} from './LiveDomKnowledgeSync.js';
import {
  PageContextSensor,
  resolveDeicticReference,
  type DeicticResolution,
  type PageContextSensorOptions,
} from './PageContextSensor.js';
import {
  TurnTakingController,
  evaluateEndOfUtterance,
  type EndOfUtteranceEvaluation,
  type InterruptedSpeechState,
  type TurnTakingDecision,
} from './TurnTakingController.js';
import type {
  FrameMindRequest,
  FrameMindResponse,
  ResolvedAction,
} from './types.js';
import {
  registerFrameMindWebMcpTools,
  type WebMcpRegistrationHandle,
} from './WebMcpBridge.js';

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
export class AgentRuntime {
  readonly engine: FrameMindEngine;
  readonly dispatcher: InPageActionDispatcher;
  readonly coordinator: PendingActionCoordinator;
  readonly turnTaking: TurnTakingController;
  readonly goalWorkflow: GoalWorkflowEngine;
  readonly overlay: GhostPilotOverlay | null;
  readonly contextSensor: PageContextSensor | null;

  private readonly goalCatalog: WorkflowOption[];
  private readonly budgetPresetsKc: number[] | undefined;
  private readonly scope: Record<string, any> | undefined;
  private readonly onMetric: ((type: string, name?: string) => void) | undefined;
  private locale: 'cs' | 'en';
  private activeGoalCard: GoalCardPayload | null = null;
  private webMcpHandle: WebMcpRegistrationHandle | null = null;

  constructor(options: AgentRuntimeOptions) {
    this.engine = options.engine;
    this.locale = options.locale ?? 'cs';
    this.scope = options.scope;
    this.onMetric = options.onMetric;
    this.goalCatalog = options.goalCatalog ? [...options.goalCatalog] : [];
    this.budgetPresetsKc = options.budgetPresetsKc ? [...options.budgetPresetsKc] : undefined;

    this.dispatcher = options.dispatcher ?? new InPageActionDispatcher();
    this.coordinator = options.coordinator ?? new PendingActionCoordinator();
    this.goalWorkflow = options.goalWorkflow ?? new GoalWorkflowEngine();

    if (options.overlay === false) {
      this.overlay = null;
    } else if (options.overlay) {
      this.overlay = options.overlay;
    } else {
      const overlayOpts: GhostPilotOverlayOptions = {
        locale: this.locale,
        onUndo: () => { void this.undoLastAction(); },
        onTakeover: () => {
          this.coordinator.cancel();
          this.dispatcher.cancelActionChain(this.scope);
          this.turnTaking.interruptNow();
        },
        ...(this.scope ? { scope: this.scope } : {}),
        ...(options.overlayOptions ?? {}),
      };
      this.overlay = new GhostPilotOverlay(overlayOpts);
    }

    if (options.contextSensor === false) {
      this.contextSensor = null;
    } else if (options.contextSensor) {
      this.contextSensor = options.contextSensor;
    } else {
      this.contextSensor = new PageContextSensor({
        ...(this.scope ? { scope: this.scope } : {}),
        ...(options.contextSensorOptions ?? {}),
      });
    }

    this.turnTaking = options.turnTaking ?? new TurnTakingController(
      this.coordinator,
      () => {
        this.overlay?.hideCursor();
        options.onStopSpeech?.();
      },
    );
  }

  setLocale(locale: 'cs' | 'en'): void {
    this.locale = locale;
    this.overlay?.setLocale(locale);
  }

  getActiveGoalCard(): GoalCardPayload | null {
    return this.activeGoalCard;
  }

  evaluateUserPause(transcript: string, recentPauseMs?: number): EndOfUtteranceEvaluation {
    return evaluateEndOfUtterance(transcript, recentPauseMs);
  }

  beginSpeech(sentences: string[]): void {
    this.turnTaking.startSpeaking(sentences);
    this.coordinator.notifySpeakStart();
  }

  notifySentenceSpoken(index: number): void {
    this.turnTaking.markSentenceSpoken(index);
    this.coordinator.notifyCuePoint(index);
  }

  finishSpeech(): void {
    this.turnTaking.finishSpeaking();
    this.coordinator.notifySpeakEnd();
  }

  interruptSpeech(nowMs = Date.now()): InterruptedSpeechState | null {
    this.overlay?.hideAll();
    return this.turnTaking.interruptNow(nowMs);
  }

  async handleTurn(request: AgentRuntimeTurnRequest): Promise<AgentRuntimeTurnResult> {
    const turnDecision = this.turnTaking.handleUserUtterance(request.text, request.nowMs ?? Date.now());

    if (turnDecision.action === 'ignore-backchannel') {
      return {
        kind: 'ignored-backchannel',
        interrupted: false,
        turnDecision,
      };
    }

    if (turnDecision.action === 'resume-previous' && turnDecision.resumeText) {
      return {
        kind: 'resume-speech',
        resumeText: turnDecision.resumeText,
        interrupted: false,
        turnDecision,
      };
    }

    const deictic = this.contextSensor
      ? resolveDeicticReference(request.text, this.contextSensor.snapshot())
      : undefined;
    const effectiveText = deictic?.resolved ? deictic.enrichedQuery : request.text;

    if (this.goalCatalog.length > 0 && isGoalPlanningQuery(effectiveText)) {
      const cardOpts = {
        locale: this.locale,
        ...(this.budgetPresetsKc ? { budgetPresetsKc: this.budgetPresetsKc } : {}),
      };
      const goalCard = this.activeGoalCard
        ? this.goalWorkflow.reviseCard(this.activeGoalCard, { revisionQuery: effectiveText }, this.goalCatalog, cardOpts)
        : this.goalWorkflow.buildCardPayload(
            this.goalWorkflow.planGoal(effectiveText, this.goalCatalog),
            this.goalCatalog,
            cardOpts,
          );
      this.activeGoalCard = goalCard;
      this.onMetric?.('answer_source', 'local');
      this.onMetric?.('goal_planned');
      return {
        kind: 'goal-plan',
        goalCard,
        ...(deictic?.resolved ? { deictic } : {}),
        interrupted: turnDecision.interrupted,
        turnDecision,
      };
    }

    const afterInterrupt = Boolean(request.afterInterrupt || turnDecision.interrupted);
    const response = await this.engine.respond({
      ...request,
      text: effectiveText,
      ...(afterInterrupt ? { afterInterrupt: true } : {}),
    });

    if (afterInterrupt && response.decisionTrace) {
      response.decisionTrace = {
        ...response.decisionTrace,
        interrupted: true,
      };
    }

    let driftCheck: FactDriftResult | undefined;
    if (response.reason === 'known' && response.local && response.text) {
      driftCheck = verifyAnswerAgainstLiveDom(
        response.text,
        { locale: this.locale },
        this.scope,
      );
      if (driftCheck.status === 'drifted' && driftCheck.disclaimerText) {
        response.text = `${response.text} ${driftCheck.disclaimerText}`.trim();
        this.onMetric?.('fact_drift_detected', driftCheck.kind ?? 'price');
      }
    }

    return {
      kind: 'answered',
      response,
      ...(deictic?.resolved ? { deictic } : {}),
      ...(driftCheck && driftCheck.status !== 'not-on-page' ? { driftCheck } : {}),
      interrupted: turnDecision.interrupted,
      turnDecision,
    };
  }

  reviseGoalCard(patch: GoalCardRevisionPatch): GoalCardPayload | null {
    if (!this.activeGoalCard || this.goalCatalog.length === 0) return null;
    const cardOpts = {
      locale: this.locale,
      ...(this.budgetPresetsKc ? { budgetPresetsKc: this.budgetPresetsKc } : {}),
    };
    this.activeGoalCard = this.goalWorkflow.reviseCard(
      this.activeGoalCard,
      patch,
      this.goalCatalog,
      cardOpts,
    );
    return this.activeGoalCard;
  }

  async executeOverlayAction(
    action: ResolvedAction,
    options: OverlayActionOptions = {},
  ): Promise<boolean> {
    const scope = options.scope ?? this.scope;
    const target = this.dispatcher.resolveActionTarget(action, scope);
    if (target && this.overlay) {
      this.overlay.moveToElement(this.dispatcher, target, { scroll: false, autoUnfold: false });
    }

    const ok = await this.dispatcher.dispatchActionAsync(action, scope);
    if (ok && this.overlay) {
      const liveTarget = target && target.isConnected !== false
        ? target
        : this.dispatcher.resolveActionTarget(action, scope);
      if (liveTarget) {
        this.overlay.showSpotlight(liveTarget, {
          durationMs: options.spotlightDurationMs ?? 4200,
          ...(options.label ? { label: options.label } : {}),
        });
      }
      if (options.label) {
        this.overlay.showMission({
          label: options.label,
          canUndo: this.dispatcher.canUndo(),
          ...(options.stepIndex !== undefined ? { stepIndex: options.stepIndex } : {}),
          ...(options.totalSteps !== undefined ? { totalSteps: options.totalSteps } : {}),
        });
      }
    }
    return ok;
  }

  async undoLastAction(): Promise<{ undone: boolean; entry?: ActionTransactionRecord }> {
    const res = await this.dispatcher.undoLastActionAsync();
    if (res.undone) {
      this.onMetric?.('dom_action', 'undo');
      if (this.overlay) {
        if (this.dispatcher.canUndo()) {
          this.overlay.showMission({
            label: this.locale === 'en' ? 'Last action undone' : 'Poslední akce vrácena',
            canUndo: true,
            autoHideMs: 3200,
          });
        } else {
          this.overlay.clearMission();
          this.overlay.clearSpotlight();
        }
      }
    }
    return res;
  }

  registerWebMcp(prefix?: string): WebMcpRegistrationHandle {
    this.webMcpHandle?.unregister();
    this.webMcpHandle = registerFrameMindWebMcpTools({
      engine: this.engine,
      dispatcher: this.dispatcher,
      locale: this.locale,
      ...(this.goalCatalog.length > 0 ? { goalCatalog: this.goalCatalog } : {}),
      ...(this.budgetPresetsKc ? { budgetPresetsKc: this.budgetPresetsKc } : {}),
      ...(this.scope ? { scope: this.scope } : {}),
      ...(prefix ? { prefix } : {}),
    });
    return this.webMcpHandle;
  }

  reset(sessionId?: string): void {
    this.engine.reset(sessionId);
    this.activeGoalCard = null;
    this.turnTaking.finishSpeaking();
    this.coordinator.cancel();
    this.overlay?.hideAll();
  }

  dispose(): void {
    this.webMcpHandle?.unregister();
    this.webMcpHandle = null;
    this.turnTaking.finishSpeaking();
    this.coordinator.cancel();
    this.dispatcher.cleanup(this.scope);
    this.overlay?.destroy();
    this.contextSensor?.stop();
    this.activeGoalCard = null;
  }
}

export function createAgentRuntime(options: AgentRuntimeOptions): AgentRuntime {
  return new AgentRuntime(options);
}
