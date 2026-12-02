import { GENERATION_DEFAULTS } from './generation';
import type { GenerationOptions } from './generation';
import type { ModelOptions, RemoteChatOptions, RemoteSpeechOptions, SpeechModelOptions } from './types';

/**
 * What the options are when nobody chose them, and what a field that an old save does not have becomes. They are functions: the
 * options are edited in place by the panels, so every store starts with a copy of its own. The values of the sampling are the ones
 * that llama.cpp's server starts with.
 */
export const defaultChatModelOptions = (): ModelOptions => ({
    host: 'huggingface',
    model: 'HuggingFaceTB/SmolLM2-135M-Instruct',
    device: 'CPU',
    dtype: 'q4',
});

export const defaultRemoteChatOptions = (): RemoteChatOptions => ({
    url: 'http://localhost:8080',
    api_key: 'sk-no-key-required',
    model: 'HuggingFaceTB/SmolLM2-135M-Instruct',
    kind: 'llamacpp',
    max_tokens: 256,
    top_k: 40,
    top_p: 0.95,
    min_p: 0.05,
    temperature: 0.8,
});

export const defaultSpeechModelOptions = (): SpeechModelOptions => ({
    host: 'huggingface',
    model: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    device: 'CPU',
    dtype: 'q8',
    voice: 'af_bella',
});

export const defaultRemoteSpeechOptions = (): RemoteSpeechOptions => ({
    url: 'http://localhost:8880',
    api_key: 'sk-no-key-required',
    model: 'kokoro',
    voice: 'af_bella',
});

/** How a model in the browser starts to generate: greedy, which is what it did before it had options. A copy, as the others. */
export const defaultLocalGenerationOptions = (): GenerationOptions => ({ ...GENERATION_DEFAULTS.local });
