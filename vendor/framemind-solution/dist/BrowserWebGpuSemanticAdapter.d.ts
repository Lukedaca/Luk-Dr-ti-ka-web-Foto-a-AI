import { type SemanticIntentConfig } from './SemanticIntents.js';
import type { IntentDefinition } from './types.js';
export type WebGpuDevicePreference = 'webgpu' | 'wasm' | 'auto';
export interface TensorLike {
    data: ArrayLike<number>;
}
export type FeatureExtractionPipelineLike = (text: string, options?: {
    pooling?: 'mean' | 'cls';
    normalize?: boolean;
}) => Promise<TensorLike | ArrayLike<number>>;
export type PipelineFactoryLike = (task: 'feature-extraction', modelId: string, options?: {
    device?: 'webgpu' | 'wasm';
    dtype?: string;
}) => Promise<FeatureExtractionPipelineLike>;
export interface BrowserWebGpuSemanticOptions {
    /** Multilingual ONNX model id, e.g. 'Xenova/multilingual-e5-small' or 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'. */
    modelId?: string;
    device?: WebGpuDevicePreference;
    dtype?: string;
    queryPrefix?: string;
    documentPrefix?: string;
    minScore?: number;
    minMargin?: number;
    excludeIntents?: string[];
    /**
     * Optional injected pipeline loader (e.g. `pipeline` from `@huggingface/transformers`).
     * Keeping it injected avoids forcing a heavy runtime dependency on deployments that stay lexical-only.
     */
    pipelineFactory: PipelineFactoryLike;
}
export interface BrowserWebGpuSemanticHandle {
    readonly config: SemanticIntentConfig;
    readonly modelId: string;
    readonly resolvedDevice: () => 'webgpu' | 'wasm' | null;
    warmup(): Promise<boolean>;
    isReady(): boolean;
}
export declare const DEFAULT_MULTILINGUAL_ONNX_MODEL = "Xenova/multilingual-e5-small";
/**
 * Safely checks whether WebGPU is available in the current runtime (browser vs. Node/SSR).
 */
export declare function detectWebGpuSupport(): boolean;
/**
 * Creates an opt-in, zero-server-egress browser embedding semantic layer (WebGPU with WASM fallback)
 * compatible with `FrameMindConfig.semanticIntents` (50+ languages in one shared vector space).
 */
export declare function createBrowserWebGpuSemanticAdapter(intents: IntentDefinition[], options: BrowserWebGpuSemanticOptions): BrowserWebGpuSemanticHandle;
//# sourceMappingURL=BrowserWebGpuSemanticAdapter.d.ts.map