import {
  collectIntentExamples,
  DEFAULT_SEMANTIC_MIN_MARGIN,
  DEFAULT_SEMANTIC_MIN_SCORE,
  SemanticIntentIndex,
  type SemanticIntentConfig,
} from './SemanticIntents.js';
import type { IntentDefinition } from './types.js';

export type WebGpuDevicePreference = 'webgpu' | 'wasm' | 'auto';

export interface TensorLike {
  data: ArrayLike<number>;
}

export type FeatureExtractionPipelineLike = (
  text: string,
  options?: { pooling?: 'mean' | 'cls'; normalize?: boolean },
) => Promise<TensorLike | ArrayLike<number>>;

export type PipelineFactoryLike = (
  task: 'feature-extraction',
  modelId: string,
  options?: { device?: 'webgpu' | 'wasm'; dtype?: string },
) => Promise<FeatureExtractionPipelineLike>;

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

export const DEFAULT_MULTILINGUAL_ONNX_MODEL = 'Xenova/multilingual-e5-small';

/**
 * Safely checks whether WebGPU is available in the current runtime (browser vs. Node/SSR).
 */
export function detectWebGpuSupport(): boolean {
  try {
    return typeof navigator !== 'undefined' && Boolean((navigator as { gpu?: unknown }).gpu);
  } catch {
    return false;
  }
}

function extractVector(output: TensorLike | ArrayLike<number>): ArrayLike<number> {
  if (output && typeof output === 'object' && 'data' in output && output.data) {
    return output.data;
  }
  return output as ArrayLike<number>;
}

/**
 * Creates an opt-in, zero-server-egress browser embedding semantic layer (WebGPU with WASM fallback)
 * compatible with `FrameMindConfig.semanticIntents` (50+ languages in one shared vector space).
 */
export function createBrowserWebGpuSemanticAdapter(
  intents: IntentDefinition[],
  options: BrowserWebGpuSemanticOptions,
): BrowserWebGpuSemanticHandle {
  const modelId = options.modelId ?? DEFAULT_MULTILINGUAL_ONNX_MODEL;
  const queryPrefix = options.queryPrefix ?? 'query: ';
  const documentPrefix = options.documentPrefix ?? 'passage: ';
  const rawExamples = collectIntentExamples(intents);

  let pipelinePromise: Promise<FeatureExtractionPipelineLike> | null = null;
  let indexPromise: Promise<SemanticIntentIndex> | null = null;
  let ready = false;
  let activeDevice: 'webgpu' | 'wasm' | null = null;

  async function loadPipeline(): Promise<FeatureExtractionPipelineLike> {
    if (pipelinePromise) return pipelinePromise;
    pipelinePromise = (async () => {
      const pref = options.device ?? 'auto';
      const tryWebGpu = pref === 'webgpu' || (pref === 'auto' && detectWebGpuSupport());

      if (tryWebGpu) {
        try {
          const pipe = await options.pipelineFactory('feature-extraction', modelId, {
            device: 'webgpu',
            ...(options.dtype ? { dtype: options.dtype } : {}),
          });
          activeDevice = 'webgpu';
          return pipe;
        } catch {
          if (pref === 'webgpu') throw new Error('WebGPU pipeline initialization failed');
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

  async function ensureIndex(): Promise<SemanticIntentIndex> {
    if (indexPromise) return indexPromise;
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

  const config: SemanticIntentConfig = {
    processing: 'local',
    minScore: options.minScore ?? DEFAULT_SEMANTIC_MIN_SCORE,
    minMargin: options.minMargin ?? DEFAULT_SEMANTIC_MIN_MARGIN,
    ...(options.excludeIntents ? { excludeIntents: options.excludeIntents } : {}),
    resolver: async (text: string) => {
      if (!text.trim() || rawExamples.length === 0) return [];
      const [pipe, index] = await Promise.all([loadPipeline(), ensureIndex()]);
      const queryVec = extractVector(await pipe(`${queryPrefix}${text}`, { pooling: 'mean', normalize: true }));
      return index.rank(queryVec);
    },
  };

  return {
    config,
    modelId,
    resolvedDevice: () => activeDevice,
    async warmup(): Promise<boolean> {
      try {
        await ensureIndex();
        return true;
      } catch {
        return false;
      }
    },
    isReady: () => ready,
  };
}
