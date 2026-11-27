export function buildDecisionTrace(response, latencyMs, semantic, contentHash) {
    let resolutionPath;
    if (response.intent === 'safety_refusal') {
        resolutionPath = 'safety-shield';
    }
    else if (response.providerUsed) {
        resolutionPath = 'managed-provider';
    }
    else if (response.reason === 'unknown') {
        resolutionPath = 'deferred';
    }
    else if (semantic && response.intent === semantic.intentId) {
        resolutionPath = 'ngram-semantic';
    }
    else {
        resolutionPath = 'local-deterministic';
    }
    return {
        version: '3.5.0',
        resolutionPath,
        intent: response.intent,
        reason: response.reason,
        confidence: response.confidence,
        latencyMs: Math.max(0, Math.round(latencyMs * 100) / 100),
        cloudTokensUsed: response.providerUsed ? -1 : 0,
        piiFreeGuaranteed: true,
        actionsCount: Array.isArray(response.actions) ? response.actions.length : 0,
        ...(response.deferred ? { deferred: response.deferred } : {}),
        ...(response.source
            ? {
                source: {
                    label: response.source.label,
                    url: response.source.url,
                    lastVerifiedAt: response.source.lastVerifiedAt,
                    ...(contentHash ? { contentHash } : {}),
                },
            }
            : {}),
    };
}
//# sourceMappingURL=DecisionTrace.js.map