import type { FrameMindResponse } from './types.js';
import type { SemanticIntentDecision } from './SemanticIntents.js';
import type { CzechRegister } from './CzechConversationEngine.js';
import type { SupportedLanguageCode, TranslationMode } from './MultilingualBridge.js';

export type DecisionResolutionPath =
  | 'safety-shield'
  | 'local-deterministic'
  | 'ngram-semantic'
  | 'managed-provider'
  | 'deferred';

export interface DecisionTraceSource {
  label: string;
  url: string;
  lastVerifiedAt: string;
  contentHash?: string;
}

/**
 * Audit-ready, PII-free decision trace attached to every FrameMindResponse (v3.5.0).
 * Proves why the agent answered, where facts came from, and whether any cloud tokens were spent.
 */
export interface DecisionTrace {
  version: '3.8.0';
  resolutionPath: DecisionResolutionPath;
  intent: string;
  reason: FrameMindResponse['reason'];
  confidence: number;
  latencyMs: number;
  cloudTokensUsed: number;
  piiFreeGuaranteed: true;
  actionsCount: number;
  language?: SupportedLanguageCode;
  locale?: string;
  register?: CzechRegister;
  translationMode?: TranslationMode;
  interrupted?: boolean;
  deferred?: string;
  source?: DecisionTraceSource;
}

export interface DecisionTraceContextMeta {
  language?: SupportedLanguageCode;
  locale?: string;
  register?: CzechRegister;
  translationMode?: TranslationMode;
  interrupted?: boolean;
}

export function buildDecisionTrace(
  response: FrameMindResponse,
  latencyMs: number,
  semantic?: SemanticIntentDecision,
  contentHash?: string,
  meta?: DecisionTraceContextMeta,
): DecisionTrace {
  let resolutionPath: DecisionResolutionPath;
  if (response.intent === 'safety_refusal') {
    resolutionPath = 'safety-shield';
  } else if (response.providerUsed) {
    resolutionPath = 'managed-provider';
  } else if (response.reason === 'unknown') {
    resolutionPath = 'deferred';
  } else if (semantic && response.intent === semantic.intentId) {
    resolutionPath = 'ngram-semantic';
  } else {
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
    ...(meta?.language ? { language: meta.language } : {}),
    ...(meta?.locale ? { locale: meta.locale } : {}),
    ...(meta?.register ? { register: meta.register } : {}),
    ...(meta?.translationMode ? { translationMode: meta.translationMode } : {}),
    ...(meta?.interrupted ? { interrupted: true } : {}),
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
