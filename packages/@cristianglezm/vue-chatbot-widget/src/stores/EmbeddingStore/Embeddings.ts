import { env, pipeline } from '@huggingface/transformers';

import { ModelCache } from '../AIUtils';
import { ModelService, type ModelServiceConfig, type ProgressCallback } from '../../services/ModelService';
import { EmbeddingService, type FeatureExtractor } from '../../services/EmbeddingService';
import { createRemoteClient } from '../../services/remoteClient';
import { defaultEmbeddingModelOptions } from '../../protocol/defaults';
import type { EmbeddingModelOptions, RemoteEmbeddingOptions } from '../../protocol/embedding';

/** The model of the browser: the pipeline of transformers.js, as much of it as the widget uses, and what frees it. */
type EmbeddingModel = FeatureExtractor & { dispose(): unknown };

/** what builds the model: the tests give another one */
type ModelLoad = ModelServiceConfig<EmbeddingModel, EmbeddingModelOptions>['load'];

// The types of the library are too big for the compiler to follow, so the boundary is cast once, here (as for the chat model).
const loadPipeline = pipeline as unknown as (
    task: string, model: string, options: { dtype: string; device: string; progress_callback?: ProgressCallback },
) => Promise<EmbeddingModel>;

/** The cache of the files of the model. It is not the voice's: what its cache manager deletes is only its own. */
export const CACHE_KEY = 'fe-embeddings-cache';

const TASK = 'feature-extraction';

/** Makes the service that loads the embedding model and holds it. `load` builds the model instead of the pipeline. */
export const createEmbeddings = ({ load = null }: { load?: ModelLoad | null } = {}) => new ModelService<EmbeddingModel, EmbeddingModelOptions>({
    defaults: defaultEmbeddingModelOptions(),
    env,
    cache: () => new ModelCache(CACHE_KEY),
    load: load ?? ((options, progress) => loadPipeline(TASK, options.model, {
        dtype: options.dtype,
        device: options.device === 'CPU' ? 'wasm' : 'webgpu',
        progress_callback: progress ?? undefined,
    })),
    dispose: (model) => model.dispose(),
});

/** The embedding model of this thread. */
export const Embeddings = createEmbeddings();

/** What makes the vectors of this thread: with a server's options, the server; with none, the model in the browser. */
export const embeddingsFrom = (remote: RemoteEmbeddingOptions | null) => new EmbeddingService({
    model: Embeddings,
    remote: () => remote,
    remoteClient: createRemoteClient,
});
