import type { ModelOptions } from './types';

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
