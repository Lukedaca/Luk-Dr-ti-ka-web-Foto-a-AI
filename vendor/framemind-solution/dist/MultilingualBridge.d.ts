export type SupportedLanguageCode = 'cs' | 'sk' | 'en' | 'de' | 'pl' | 'uk' | 'fr' | 'es' | 'it';
export type TranslationMode = 'native-kb' | 'cross-lingual-local' | 'needs-verified-translation';
export interface LanguageDetectionResult {
    lang: SupportedLanguageCode;
    locale: string;
    confidence: number;
    isForeign: boolean;
}
/**
 * Fast, deterministic zero-dependency language detector (< 0.5 ms).
 * Defaults to `cs` for ambiguous/short brand queries when baseLocale is Czech.
 */
export declare function detectLanguage(text: string, baseLocale?: string): LanguageDetectionResult;
/**
 * Expands a foreign-language query with Czech canonical domain equivalents so the local
 * deterministic IntentEngine can match verified intents without spending cloud tokens.
 */
export declare function expandCrossLingualQuery(text: string, detectedLang: SupportedLanguageCode): string;
/**
 * Resolves a localized template from `responsesByLang` if provided on an IntentResponseRule.
 */
export declare function resolveLocalizedTemplate(responsesByLang: Partial<Record<SupportedLanguageCode, string>> | undefined, lang: SupportedLanguageCode, baseLang?: SupportedLanguageCode): {
    template?: string;
    translationMode: TranslationMode;
};
//# sourceMappingURL=MultilingualBridge.d.ts.map