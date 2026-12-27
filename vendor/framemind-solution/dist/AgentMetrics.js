/** A bounded vocabulary prevents free text or visitor identifiers entering daily analytics. */
const types = new Set([
    'conversation_started', 'user_message', 'question_topic', 'chat_error',
    'proactive_shown', 'proactive_click', 'tour_started', 'lead_sent',
    'answer_source', 'dom_action',
    'fact_drift_detected', 'mission_completed', 'goal_planned',
]);
const topics = new Set(['cenik', 'spoluprace', 'agent', 'weby', 'sport', 'foto', 'technologie', 'kontakt', 'firma', 'ostatni',
    'ceny', 'termin', 'portret', 'ai', 'portfolio', 'osobni']);
const actions = new Set(['send_inquiry', 'request_callback', 'subscribe_newsletter', 'book_consultation', 'send_brief_to_email']);
const answerSources = new Set(['local', 'llm', 'fallback']);
const domActions = new Set([
    'navigate', 'scroll_to', 'highlight_element', 'highlight_range', 'compare_elements',
    'click_element', 'switch_tab', 'open_accordion', 'fill_field', 'open_menu', 'set_theme', 'ground_evidence',
    'undo', 'self_healed',
]);
const driftKinds = new Set(['', 'price', 'time', 'text']);
export function validateAgentMetric(value) {
    var _a;
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return null;
    const input = value;
    if (Object.keys(input).some(key => !['type', 'name'].includes(key)) || typeof input.type !== 'string' || !types.has(input.type))
        return null;
    const name = (_a = input.name) !== null && _a !== void 0 ? _a : '';
    if (typeof name !== 'string')
        return null;
    if (input.type === 'question_topic' ? !topics.has(name)
        : input.type === 'chat_error' ? !/^((network|failed)_(online|offline)|http_[1-5][0-9]{2}|limit_reached)$/.test(name)
            : input.type === 'lead_sent' ? !actions.has(name)
                : input.type === 'answer_source' ? !answerSources.has(name)
                    : input.type === 'dom_action' ? !domActions.has(name)
                        : input.type === 'fact_drift_detected' ? !driftKinds.has(name)
                            : input.type === 'proactive_shown' ? name !== 'home'
                                : input.type === 'proactive_click' ? !['demo', 'ask', 'browse'].includes(name)
                                    : name !== '')
        return null;
    return { type: input.type, name };
}
/**
 * Deterministic B2B ROI aggregator over bounded, PII-free AgentMetrics events (S5).
 */
export function summarizeRoiMetrics(events) {
    let localAnswers = 0;
    let llmAnswers = 0;
    let fallbackAnswers = 0;
    let ghostPilotActions = 0;
    let undoneActions = 0;
    let selfHealedActions = 0;
    let missionsCompleted = 0;
    let goalsPlanned = 0;
    let driftAlerts = 0;
    let confirmedLeads = 0;
    for (const raw of events) {
        const valid = validateAgentMetric(raw);
        if (!valid)
            continue;
        if (valid.type === 'answer_source') {
            if (valid.name === 'local')
                localAnswers += 1;
            else if (valid.name === 'llm')
                llmAnswers += 1;
            else if (valid.name === 'fallback')
                fallbackAnswers += 1;
        }
        else if (valid.type === 'dom_action') {
            if (valid.name === 'undo')
                undoneActions += 1;
            else if (valid.name === 'self_healed')
                selfHealedActions += 1;
            else
                ghostPilotActions += 1;
        }
        else if (valid.type === 'mission_completed') {
            missionsCompleted += 1;
        }
        else if (valid.type === 'goal_planned') {
            goalsPlanned += 1;
        }
        else if (valid.type === 'fact_drift_detected') {
            driftAlerts += 1;
        }
        else if (valid.type === 'lead_sent') {
            confirmedLeads += 1;
        }
    }
    const totalAnswers = localAnswers + llmAnswers + fallbackAnswers;
    const localCoveragePct = totalAnswers > 0 ? Math.round((localAnswers / totalAnswers) * 1000) / 10 : 0;
    return {
        totalAnswers,
        localAnswers,
        llmAnswers,
        fallbackAnswers,
        localCoveragePct,
        estimatedCloudCallsSaved: localAnswers + goalsPlanned,
        ghostPilotActions,
        undoneActions,
        selfHealedActions,
        missionsCompleted,
        goalsPlanned,
        driftAlerts,
        confirmedLeads,
    };
}
//# sourceMappingURL=AgentMetrics.js.map