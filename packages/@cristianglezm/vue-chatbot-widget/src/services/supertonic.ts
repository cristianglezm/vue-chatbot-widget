import type { LocalSpeechModel, SentenceSplitter, SpeechAudio } from './TTSService';

/**
 * Supertonic, the other voice of the browser: the `text-to-speech` pipeline of transformers.js, made to look like the voice model
 * that `TTSService` uses.
 */
export const SUPERTONIC_MODEL = 'onnx-community/Supertonic-TTS-2-ONNX';
export const SUPERTONIC_VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'];
export const SUPERTONIC_LANGUAGES = [
    { value: 'en', label: 'English' }, { value: 'es', label: 'Spanish' }, { value: 'fr', label: 'French' },
    { value: 'pt', label: 'Portuguese' }, { value: 'ko', label: 'Korean' },
];
export const SUPERTONIC_VOICES_CACHE_KEY = 'supertonic-voices';

/** whether a model of the voice options is spoken by this engine */
export const isSupertonic = (model: string): boolean => /supertonic/i.test(model);

/** The pipeline of the library, as much of it as this uses. */
export interface SpeechPipeline {
    (text: string, options: { speaker_embeddings: Float32Array; num_inference_steps: number; speed: number }): Promise<SpeechAudio>;
    dispose?(): unknown;
}

export interface VoiceDeps {
    fetch: (url: string) => Promise<Response>;
    /** where fetched voices are kept, when the browser can */
    caches?: Pick<CacheStorage, 'open'>;
}

const browser = (): VoiceDeps => ({ fetch: (url) => fetch(url), caches: globalThis.caches });

/** The numbers of a voice of a model: from the cache, or fetched and kept there. */
export async function loadVoice(url: string, deps: VoiceDeps = browser()): Promise<Float32Array> {
    // (a browser may refuse the cache, ie: a private window: the voice is fetched every time then)
    const cache = await deps.caches?.open(SUPERTONIC_VOICES_CACHE_KEY).catch(() => undefined);
    let response = await cache?.match(url).catch(() => undefined);
    if(!response){
        response = await deps.fetch(url);
        if(!response.ok){
            throw new Error(`the voice could not be downloaded (${response.status}): ${url}`);
        }
        await cache?.put(url, response.clone()).catch(() => {});
    }
    return new Float32Array(await response.arrayBuffer());
}

export interface SupertonicOptions {
    /** the address of the model, ie: `https://huggingface.co/<model>/resolve/main` */
    base: string;
    /** read at each sentence */
    language: () => string;
    voice?: (url: string) => Promise<Float32Array>;
}

export function createSupertonic(pipeline: SpeechPipeline, { base, language, voice = loadVoice }: SupertonicOptions): LocalSpeechModel & { release(): unknown } {
    const voices = new Map<string, Float32Array>();
    const generate = async (text: string, options: { voice: string }): Promise<SpeechAudio> => {
        // a voice of the other engine may be saved in the options
        const name = SUPERTONIC_VOICES.includes(options.voice) ? options.voice : SUPERTONIC_VOICES[0];
        let speaker = voices.get(name);
        if(!speaker){
            speaker = await voice(`${base}/voices/${name}.bin`);
            voices.set(name, speaker);
        }
        const tag = language() || 'en';
        return pipeline(`<${tag}>${text}</${tag}>`, { speaker_embeddings: speaker, num_inference_steps: 5, speed: 1.05 });
    };
    return {
        generate,
        async *stream(splitter: SentenceSplitter, options: { voice: string }){
            for await(const text of splitter){
                yield { text, audio: await generate(text, options) };
            }
        },
        release: () => pipeline.dispose?.(),
    };
}
