export function buildDecisionTrace(response, latencyMs, semantic, contentHash, meta) {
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
        version: '3.8.0',
        resolutionPath,
        intent: response.intent,
        reason: response.reason,
        confidence: response.confidence,
        latencyMs: Math.max(0, Math.round(latencyMs * 100) / 100),
        cloudTokensUsed: response.providerUsed ? -1 : 0,
        piiFreeGuaranteed: true,
        actionsCount: Array.isArray(response.actions) ? response.actions.length : 0,
        ...((meta === null || meta === void 0 ? void 0 : meta.language) ? { language: meta.language } : {}),
        ...((meta === null || meta === void 0 ? void 0 : meta.locale) ? { locale: meta.locale } : {}),
        ...((meta === null || meta === void 0 ? void 0 : meta.register) ? { register: meta.register } : {}),
        ...((meta === null || meta === void 0 ? void 0 : meta.translationMode) ? { translationMode: meta.translationMode } : {}),
        ...((meta === null || meta === void 0 ? void 0 : meta.interrupted) ? { interrupted: true } : {}),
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