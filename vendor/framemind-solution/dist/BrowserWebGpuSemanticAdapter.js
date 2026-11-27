import { collectIntentExamples, DEFAULT_SEMANTIC_MIN_MARGIN, DEFAULT_SEMANTIC_MIN_SCORE, SemanticIntentIndex, } from './SemanticIntents.js';
export const DEFAULT_MULTILINGUAL_ONNX_MODEL = 'Xenova/multilingual-e5-small';
/**
 * Safely checks whether WebGPU is available in the current runtime (browser vs. Node/SSR).
 */
export function detectWebGpuSupport() {
    try {
        return typeof navigator !== 'undefined' && Boolean(navigator.gpu);
    }
    catch {
        return false;
    }
}
function extractVector(output) {
    if (output && typeof output === 'object' && 'data' in output && output.data) {
        return output.data;
    }
    return output;
}
/**
 * Creates an opt-in, zero-server-egress browser embedding semantic layer (WebGPU with WASM fallback)
 * compatible with `FrameMindConfig.semanticIntents` (50+ languages in one shared vector space).
 */
export function createBrowserWebGpuSemanticAdapter(intents, options) {
    var _a, _b, _c, _d, _e;
    const modelId = (_a = options.modelId) !== null && _a !== void 0 ? _a : DEFAULT_MULTILINGUAL_ONNX_MODEL;
    const queryPrefix = (_b = options.queryPrefix) !== null && _b !== void 0 ? _b : 'query: ';
    const documentPrefix = (_c = options.documentPrefix) !== null && _c !== void 0 ? _c : 'passage: ';
    const rawExamples = collectIntentExamples(intents);
    let pipelinePromise = null;
    let indexPromise = null;
    let ready = false;
    let activeDevice = null;
    async function loadPipeline() {
        if (pipelinePromise)
            return pipelinePromise;
        pipelinePromise = (async () => {
            var _a;
            const pref = (_a = options.device) !== null && _a !== void 0 ? _a : 'auto';
            const tryWebGpu = pref === 'webgpu' || (pref === 'auto' && detectWebGpuSupport());
            if (tryWebGpu) {
                try {
                    const pipe = await options.pipelineFactory('feature-extraction', modelId, {
                        device: 'webgpu',
                        ...(options.dtype ? { dtype: options.dtype } : {}),
                    });
                    activeDevice = 'webgpu';
                    return pipe;
                }
                catch {
                    if (pref === 'webgpu')
                        throw new Error('WebGPU pipeline initialization failed');
                }
            }
            const pipe = await options.pipelineFactory('feature-extraction', modelId, {
                device: 'wasm',
                ...(options.dtype ? { dtype: options.dtype } : {}),
            });
            activeDevice = 'wasm';
            return pipe;
        })();
        return pipelinePromise;
    }
    async function ensureIndex() {
        if (indexPromise)
            return indexPromise;
        indexPromise = (async () => {
            const pipe = await loadPipeline();
            const embedded = [];
            for (const example of rawExamples) {
                const out = await pipe(`${documentPrefix}${example.text}`, { pooling: 'mean', normalize: true });
                embedded.push({ intentId: example.intentId, vector: extractVector(out) });
            }
            ready = true;
            return new SemanticIntentIndex(embedded);
        })();
        return indexPromise;
    }
    const config = {
        processing: 'local',
        minScore: (_d = options.minScore) !== null && _d !== void 0 ? _d : DEFAULT_SEMANTIC_MIN_SCORE,
        minMargin: (_e = options.minMargin) !== null && _e !== void 0 ? _e : DEFAULT_SEMANTIC_MIN_MARGIN,
        ...(options.excludeIntents ? { excludeIntents: options.excludeIntents } : {}),
        resolver: async (text) => {
            if (!text.trim() || rawExamples.length === 0)
                return [];
            const [pipe, index] = await Promise.all([loadPipeline(), ensureIndex()]);
            const queryVec = extractVector(await pipe(`${queryPrefix}${text}`, { pooling: 'mean', normalize: true }));
            return index.rank(queryVec);
        },
    };
    return {
        config,
        modelId,
        resolvedDevice: () => activeDevice,
        async warmup() {
            try {
                await ensureIndex();
                return true;
            }
            catch {
                return false;
            }
        },
        isReady: () => ready,
    };
}
//# sourceMappingURL=BrowserWebGpuSemanticAdapter.js.map