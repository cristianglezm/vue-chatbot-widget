import type { ModelOptions, ProgressEvent } from './types';

/** A model that makes embeddings in the browser: where its files are, which model, where it runs and in which weights. */
export type EmbeddingModelOptions = ModelOptions;

/**
 * A server that makes embeddings (`/v1/embeddings` of llama.cpp, vLLM, OpenAI, ...).
 *
 * What the vectors are is not known from a server's address: how many numbers it makes and what a text needs before the
 * model reads it (E5 wants `query: ` and `passage: `, a server does not add them) are said here, and they are part of the
 * configuration that the vectors are kept under.
 */
export interface RemoteEmbeddingOptions {
    url: string;
    api_key: string;
    /** the name that the server knows the model by */
    model: string;
    /** how many numbers a vector of this model has */
    dimensions: number;
    /** put before a question and before a text that is searched in, as the model was trained; empty when it wants none */
    queryPrefix: string;
    documentPrefix: string;
}

/**
 * What the main thread asks of the embeddings worker. `embed` is answered by the model in the browser and `rEmbed` by a server.
 *
 * A request carries the options it is for, so that the vectors are of the model that the main thread names them after, whatever
 * was chosen since the last request. Its `id` comes back with the answer: several can be waiting (tools, documents, a question).
 */
export type EmbeddingJob =
    | { jobType: 'loadModel'; modelOptions: EmbeddingModelOptions; force?: boolean }
    | { jobType: 'reset' }
    | { jobType: 'embed'; id: number; kind: 'document' | 'query'; texts: string[]; modelOptions: EmbeddingModelOptions }
    | { jobType: 'rEmbed'; id: number; kind: 'document' | 'query'; texts: string[]; remoteOptions: RemoteEmbeddingOptions };

/** What the embeddings worker says. `vectors` are in the order of the texts of the request. An error of a request has its `id`. */
export type EmbeddingEvent =
    | { jobType: 'updateBtnTitle'; eventName: string; event: string }
    | { jobType: 'updateProgressBar'; eventName: string; event: ProgressEvent }
    | { jobType: 'vectors'; id: number; vectors: number[][] }
    | { jobType: 'error'; error: unknown; aborted?: boolean; id?: number };

/** Every job that the embeddings worker takes. */
export const EMBEDDING_JOBS = [
    'loadModel', 'reset', 'embed', 'rEmbed',
] as const satisfies readonly EmbeddingJob['jobType'][];

/** What the embeddings worker may add to what it says: an error says `aborted` when the wasm runtime gave up, and the request's `id`. */
export const EMBEDDING_OPTIONAL_EVENT_FIELDS = { error: ['aborted', 'id'] } as const;

/** What each thing that the embeddings worker says carries besides its `jobType`. */
export const EMBEDDING_EVENT_FIELDS = {
    updateBtnTitle: ['eventName', 'event'],
    updateProgressBar: ['eventName', 'event'],
    vectors: ['id', 'vectors'],
    error: ['error'],
} as const satisfies { [K in EmbeddingEvent['jobType']]: readonly (keyof Omit<Extract<EmbeddingEvent, { jobType: K }>, 'jobType'>)[] };
