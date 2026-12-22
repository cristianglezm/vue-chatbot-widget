import type { EmbeddingModelOptions, RemoteEmbeddingOptions } from '../protocol/embedding';
import type { EmbeddingConfig } from './embeddingConfig';
import { DEFAULT_EMBEDDING_MODEL, embeddingConfigFor, type EmbeddingModelPreset } from './embeddingModels';
import type { ModelService } from './ModelService';
import type { ServerClient } from './remoteClient';
import type { EmbeddingProvider } from './VectorCollection';

/** The feature extraction of the model in the browser: as much of the pipeline of transformers.js as the widget uses. */
export interface FeatureExtractor {
    (texts: string[], options: { pooling: string; normalize: boolean }): Promise<{ tolist(): unknown }>;
}

/** The part of the client of a server that embeddings use. */
export type EmbeddingsClient = Pick<ServerClient, 'embeddings'>;

export interface EmbeddingServiceDeps {
    /** the model in the browser, with its options, loaded when it is first needed */
    model: Pick<ModelService<FeatureExtractor, EmbeddingModelOptions>, 'getInstance' | 'modelOptions'>;
    /** the server to use, or nothing to use the model in the browser: read at each call, so it follows what the person chose */
    remote: () => RemoteEmbeddingOptions | null;
    remoteClient: (apiKey: string, url: string) => EmbeddingsClient;
    /** the models whose use is known; the first is what a model that is not among them is taken to be like */
    presets?: EmbeddingModelPreset[];
}

const isVector = (value: unknown): value is number[] => Array.isArray(value) && value.length > 0 && value.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * The vectors of an answer of a server, in the order of the texts that were asked: the shape of OpenAI (`{ data: [{ embedding,
 * index }] }`, llama.cpp's `/v1/embeddings` too) and the list that llama.cpp's own `/embedding` gives (`[{ embedding: [[...]] }]`).
 */
export const vectorsOf = (reply: unknown): number[][] => {
    const list = Array.isArray(reply) ? reply : (reply as { data?: unknown } | null | undefined)?.data;
    if(!Array.isArray(list)){
        throw new Error('the server did not answer with embeddings');
    }
    return (list as Array<{ embedding?: unknown; index?: number }>)
        .map((entry, position) => ({ position: entry?.index ?? position, embedding: entry?.embedding }))
        .sort((a, b) => a.position - b.position)
        .map(({ embedding }) => {
            const vector = Array.isArray(embedding) && Array.isArray(embedding[0]) ? embedding[0] : embedding;
            if(!isVector(vector)){
                throw new Error('the server did not answer with embeddings');
            }
            return vector;
        });
};

/**
 * What the vectors are with these options: a server's (`remote`), or the model in the browser's when there is none. It needs no
 * model, so the main thread, which only names the vectors that a worker makes, says the same as the worker.
 */
export const embeddingConfigOf = (options: EmbeddingModelOptions, remote: RemoteEmbeddingOptions | null, known?: EmbeddingModelPreset[]): EmbeddingConfig => {
    const presets = known?.length ? known : [DEFAULT_EMBEDDING_MODEL];
    if(remote){
        const { preprocessing } = presets[0].config;
        return {
            model: remote.model,
            source: remote.url,
            // the server pools and normalizes: what it does is not ours to say, and a change of it is a change of server
            pooling: 'server',
            normalize: false,
            dimensions: remote.dimensions,
            queryPrefix: remote.queryPrefix,
            documentPrefix: remote.documentPrefix,
            preprocessing,
        };
    }
    const preset = presets.find((p) => p.config.model === options.model) ?? presets[0];
    // where the files come from is part of it: the same name on a local folder may be other weights
    return { ...embeddingConfigFor(preset, options.host === 'huggingface' ? 'local' : `local:${options.host}`), model: options.model, dtype: options.dtype };
};

/**
 * Makes the vectors of texts with a model of their own (not the one that chats): in the browser or on a server.
 *
 * It is the {@link EmbeddingProvider} of the collections: its `config` says what the vectors are (a change of model or of
 * server is another configuration, and nothing of one is compared with the other), and `embed` puts the prefixes of that
 * configuration before the texts, as the model was trained.
 */
export class EmbeddingService implements EmbeddingProvider {
    readonly #deps: EmbeddingServiceDeps;

    constructor(deps: EmbeddingServiceDeps) {
        this.#deps = deps;
    }

    get config(): EmbeddingConfig {
        return embeddingConfigOf(this.#deps.model.modelOptions, this.#deps.remote(), this.#deps.presets);
    }

    async embed(kind: 'document' | 'query', texts: string[]): Promise<number[][]> {
        if(texts.length === 0){
            return [];
        }
        // one configuration for the whole call: what the person changes meanwhile is for the next one
        const config = this.config;
        const remote = this.#deps.remote();
        const prefix = (kind === 'query' ? config.queryPrefix : config.documentPrefix) ?? '';
        const input = texts.map((text) => prefix + text);
        const vectors = remote ? await this.#onServer(remote, input) : await this.#inBrowser(config, input);
        if(vectors.length !== texts.length){
            throw new Error(`the embedding model gave ${vectors.length} vectors for ${texts.length} texts`);
        }
        const wrong = vectors.find((vector) => vector.length !== config.dimensions);
        if(wrong){
            throw new Error(`${config.model} gave vectors of ${wrong.length} numbers, and ${config.dimensions} were expected: check the options of the embeddings`);
        }
        return vectors;
    }

    async #inBrowser(config: EmbeddingConfig, input: string[]): Promise<number[][]> {
        const extract = await this.#deps.model.getInstance();
        const rows = (await extract(input, { pooling: config.pooling, normalize: config.normalize })).tolist();
        if(!Array.isArray(rows) || !rows.every(isVector)){
            throw new Error('the embedding model did not give one vector for each text');
        }
        return rows;
    }

    async #onServer(remote: RemoteEmbeddingOptions, input: string[]): Promise<number[][]> {
        const reply = await this.#deps.remoteClient(remote.api_key, remote.url).embeddings({ model: remote.model, input });
        return vectorsOf(reply);
    }
}
