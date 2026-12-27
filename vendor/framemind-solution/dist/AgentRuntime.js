import { GhostPilotOverlay, } from './GhostPilotOverlay.js';
import { GoalWorkflowEngine, isGoalPlanningQuery, } from './GoalWorkflowEngine.js';
import { InPageActionDispatcher } from './InPageActionDispatcher.js';
import { PendingActionCoordinator } from './PendingActionCoordinator.js';
import { verifyAnswerAgainstLiveDom, } from './LiveDomKnowledgeSync.js';
import { PageContextSensor, resolveDeicticReference, } from './PageContextSensor.js';
import { TurnTakingController, evaluateEndOfUtterance, } from './TurnTakingController.js';
import { registerFrameMindWebMcpTools, } from './WebMcpBridge.js';
/**
 * Unified FrameMind 4.2 runtime orchestrator.
 * Connects FrameMindEngine, GoalWorkflowEngine, InPageActionDispatcher,
 * PendingActionCoordinator, TurnTakingController, GhostPilotOverlay, and WebMCP
 * behind a single lifecycle facade shared across all deployments.
 */
export class AgentRuntime {
    constructor(options) {
        var _a, _b, _c, _d, _e, _f, _g;
        this.activeGoalCard = null;
        this.webMcpHandle = null;
        this.engine = options.engine;
        this.locale = (_a = options.locale) !== null && _a !== void 0 ? _a : 'cs';
        this.scope = options.scope;
        this.onMetric = options.onMetric;
        this.goalCatalog = options.goalCatalog ? [...options.goalCatalog] : [];
        this.budgetPresetsKc = options.budgetPresetsKc ? [...options.budgetPresetsKc] : undefined;
        this.dispatcher = (_b = options.dispatcher) !== null && _b !== void 0 ? _b : new InPageActionDispatcher();
        this.coordinator = (_c = options.coordinator) !== null && _c !== void 0 ? _c : new PendingActionCoordinator();
        this.goalWorkflow = (_d = options.goalWorkflow) !== null && _d !== void 0 ? _d : new GoalWorkflowEngine();
        if (options.overlay === false) {
            this.overlay = null;
        }
        else if (options.overlay) {
            this.overlay = options.overlay;
        }
        else {
            const overlayOpts = {
                locale: this.locale,
                onUndo: () => { void this.undoLastAction(); },
                onTakeover: () => {
                    this.coordinator.cancel();
                    this.dispatcher.cancelActionChain(this.scope);
                    this.turnTaking.interruptNow();
                },
                ...(this.scope ? { scope: this.scope } : {}),
                ...((_e = options.overlayOptions) !== null && _e !== void 0 ? _e : {}),
            };
            this.overlay = new GhostPilotOverlay(overlayOpts);
        }
        if (options.contextSensor === false) {
            this.contextSensor = null;
        }
        else if (options.contextSensor) {
            this.contextSensor = options.contextSensor;
        }
        else {
            this.contextSensor = new PageContextSensor({
                ...(this.scope ? { scope: this.scope } : {}),
                ...((_f = options.contextSensorOptions) !== null && _f !== void 0 ? _f : {}),
            });
        }
        this.turnTaking = (_g = options.turnTaking) !== null && _g !== void 0 ? _g : new TurnTakingController(this.coordinator, () => {
            var _a, _b;
            (_a = this.overlay) === null || _a === void 0 ? void 0 : _a.hideCursor();
            (_b = options.onStopSpeech) === null || _b === void 0 ? void 0 : _b.call(options);
        });
    }
    setLocale(locale) {
        var _a;
        this.locale = locale;
        (_a = this.overlay) === null || _a === void 0 ? void 0 : _a.setLocale(locale);
    }
    getActiveGoalCard() {
        return this.activeGoalCard;
    }
    evaluateUserPause(transcript, recentPauseMs) {
        return evaluateEndOfUtterance(transcript, recentPauseMs);
    }
    beginSpeech(sentences) {
        this.turnTaking.startSpeaking(sentences);
        this.coordinator.notifySpeakStart();
    }
    notifySentenceSpoken(index) {
        this.turnTaking.markSentenceSpoken(index);
        this.coordinator.notifyCuePoint(index);
    }
    finishSpeech() {
        this.turnTaking.finishSpeaking();
        this.coordinator.notifySpeakEnd();
    }
    interruptSpeech(nowMs = Date.now()) {
        var _a;
        (_a = this.overlay) === null || _a === void 0 ? void 0 : _a.hideAll();
        return this.turnTaking.interruptNow(nowMs);
    }
    async handleTurn(request) {
        var _a, _b, _c, _d, _e;
        const turnDecision = this.turnTaking.handleUserUtterance(request.text, (_a = request.nowMs) !== null && _a !== void 0 ? _a : Date.now());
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
        const effectiveText = (deictic === null || deictic === void 0 ? void 0 : deictic.resolved) ? deictic.enrichedQuery : request.text;
        if (this.goalCatalog.length > 0 && isGoalPlanningQuery(effectiveText)) {
            const cardOpts = {
                locale: this.locale,
                ...(this.budgetPresetsKc ? { budgetPresetsKc: this.budgetPresetsKc } : {}),
            };
            const goalCard = this.activeGoalCard
                ? this.goalWorkflow.reviseCard(this.activeGoalCard, { revisionQuery: effectiveText }, this.goalCatalog, cardOpts)
                : this.goalWorkflow.buildCardPayload(this.goalWorkflow.planGoal(effectiveText, this.goalCatalog), this.goalCatalog, cardOpts);
            this.activeGoalCard = goalCard;
            (_b = this.onMetric) === null || _b === void 0 ? void 0 : _b.call(this, 'answer_source', 'local');
            (_c = this.onMetric) === null || _c === void 0 ? void 0 : _c.call(this, 'goal_planned');
            return {
                kind: 'goal-plan',
                goalCard,
                ...((deictic === null || deictic === void 0 ? void 0 : deictic.resolved) ? { deictic } : {}),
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
        let driftCheck;
        if (response.reason === 'known' && response.local && response.text) {
            driftCheck = verifyAnswerAgainstLiveDom(response.text, { locale: this.locale }, this.scope);
            if (driftCheck.status === 'drifted' && driftCheck.disclaimerText) {
                response.text = `${response.text} ${driftCheck.disclaimerText}`.trim();
                (_d = this.onMetric) === null || _d === void 0 ? void 0 : _d.call(this, 'fact_drift_detected', (_e = driftCheck.kind) !== null && _e !== void 0 ? _e : 'price');
            }
        }
        return {
            kind: 'answered',
            response,
            ...((deictic === null || deictic === void 0 ? void 0 : deictic.resolved) ? { deictic } : {}),
            ...(driftCheck && driftCheck.status !== 'not-on-page' ? { driftCheck } : {}),
            interrupted: turnDecision.interrupted,
            turnDecision,
        };
    }
    reviseGoalCard(patch) {
        if (!this.activeGoalCard || this.goalCatalog.length === 0)
            return null;
        const cardOpts = {
            locale: this.locale,
            ...(this.budgetPresetsKc ? { budgetPresetsKc: this.budgetPresetsKc } : {}),
        };
        this.activeGoalCard = this.goalWorkflow.reviseCard(this.activeGoalCard, patch, this.goalCatalog, cardOpts);
        return this.activeGoalCard;
    }
    async executeOverlayAction(action, options = {}) {
        var _a, _b;
        const scope = (_a = options.scope) !== null && _a !== void 0 ? _a : this.scope;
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
                    durationMs: (_b = options.spotlightDurationMs) !== null && _b !== void 0 ? _b : 4200,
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
    async undoLastAction() {
        var _a;
        const res = await this.dispatcher.undoLastActionAsync();
        if (res.undone) {
            (_a = this.onMetric) === null || _a === void 0 ? void 0 : _a.call(this, 'dom_action', 'undo');
            if (this.overlay) {
                if (this.dispatcher.canUndo()) {
                    this.overlay.showMission({
                        label: this.locale === 'en' ? 'Last action undone' : 'Poslední akce vrácena',
                        canUndo: true,
                        autoHideMs: 3200,
                    });
                }
                else {
                    this.overlay.clearMission();
                    this.overlay.clearSpotlight();
                }
            }
        }
        return res;
    }
    registerWebMcp(prefix) {
        var _a;
        (_a = this.webMcpHandle) === null || _a === void 0 ? void 0 : _a.unregister();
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
    reset(sessionId) {
        var _a;
        this.engine.reset(sessionId);
        this.activeGoalCard = null;
        this.turnTaking.finishSpeaking();
        this.coordinator.cancel();
        (_a = this.overlay) === null || _a === void 0 ? void 0 : _a.hideAll();
    }
    dispose() {
        var _a, _b, _c;
        (_a = this.webMcpHandle) === null || _a === void 0 ? void 0 : _a.unregister();
        this.webMcpHandle = null;
        this.turnTaking.finishSpeaking();
        this.coordinator.cancel();
        this.dispatcher.cleanup(this.scope);
        (_b = this.overlay) === null || _b === void 0 ? void 0 : _b.destroy();
        (_c = this.contextSensor) === null || _c === void 0 ? void 0 : _c.stop();
        this.activeGoalCard = null;
    }
}
export function createAgentRuntime(options) {
    return new AgentRuntime(options);
}
//# sourceMappingURL=AgentRuntime.js.map