import { InferenceClient } from '@huggingface/inference';

/**
 * The client of a server that speaks the OpenAI protocol (llama.cpp, vLLM, a hosted one): `url` is the endpoint that every request of
 * the client goes to, and `apiKey` its token. It is `new HfInference(key).endpoint(url)` without the two names that the library
 * marks as going away: `HfInference` adds nothing to `InferenceClient`, and `endpoint()` only builds this.
 */
export const createRemoteClient = (apiKey: string, url: string): InferenceClient =>
    new InferenceClient(apiKey, { endpointUrl: url });
