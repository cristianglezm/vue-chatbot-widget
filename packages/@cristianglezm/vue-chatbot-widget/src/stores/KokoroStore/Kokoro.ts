import { env, pipeline } from '@huggingface/transformers';
import { createSupertonic, isSupertonic, type SpeechPipeline } from '../../services/supertonic';
import { createRemoteClient } from '../../services/remoteClient';
import { KokoroTTS, TextSplitterStream } from "kokoro-js";
import { ModelCache, isGPUAvailable } from '../AIUtils';
import { ModelService, type ModelServiceConfig, type ProgressCallback } from '../../services/ModelService';
import { TTSService, type LocalSpeechModel, type TTSLibrary } from '../../services/TTSService';
import type { SpeechModelOptions } from '../../protocol/types';

// @todo replace with 'fe-kokoro-cache' when able to use custom cache.
/** what builds the model: the tests give another one */
type ModelLoad = ModelServiceConfig<LocalSpeechModel, SpeechModelOptions>['load'];

// The library types its dtypes as the ones of the model that it was written for, and the options of the widget are strings: the boundary
// is cast once, here, to what the service says it needs. It is called on the class, as it always was.
const KokoroLoader = KokoroTTS as unknown as {
    from_pretrained(model: string, options: { dtype: string; device: string; progress_callback?: ProgressCallback }): Promise<LocalSpeechModel>;
};

const loadPipeline = pipeline as unknown as (
    task: string, model: string, options: { dtype: string; device: string; progress_callback?: ProgressCallback },
) => Promise<SpeechPipeline>;

export const CACHE_KEY = 'transformers-cache';
export const VOICES_CACHE_KEY = 'kokoro-voices';
export { isGPUAvailable };

/**
 * @brief Makes the service that loads the voice model (kokoro-js) and holds it.
 * @param {Object} [options]
 * @param {Function} [options.load] - Builds the model from the options and the progress callback, instead of `KokoroTTS.from_pretrained`.
 * @returns {ModelService} - A service with a state of its own.
 * @default
 * const modelOptions = {
 *      host: "huggingface",
 *      model: "onnx-community/Kokoro-82M-v1.0-ONNX",
 *      device: "CPU",
 *      dtype: "q8",
 *      voice: "af_bella"
 * };
 */
export const createKokoro = ({ load = null }: { load?: ModelLoad | null } = {}) => new ModelService<LocalSpeechModel, SpeechModelOptions>({
    defaults: {
        host: "huggingface",
        model: "onnx-community/Kokoro-82M-v1.0-ONNX",
        device: "CPU",
        dtype: "q8",
        voice: "af_bella"
    },
    env,
    cache: () => new ModelCache(CACHE_KEY),
    load: load ?? (async (options, progress): Promise<LocalSpeechModel> => {
        const how = {
            dtype: options.dtype,
            device: options.device === "CPU" ? "wasm" : "webgpu",
            progress_callback: progress ?? undefined
        };
        if(!isSupertonic(options.model)){
            return KokoroLoader.from_pretrained(options.model, how);
        }
        const host = options.host === 'huggingface' ? 'https://huggingface.co' : 'http://localhost';
        const revision = options.host === 'huggingface' ? '/resolve/main' : '';
        return createSupertonic(await loadPipeline('text-to-speech', options.model, how), {
            base: `${host}/${options.model}${revision}`,
            // the options of the thread can change without the model
            language: () => Kokoro.modelOptions.language ?? 'en',
        });
    }),
    // kokoro-js gives no way to free its model: a reset only forgets it. Supertonic says how to free its own.
    dispose: (model) => (model as LocalSpeechModel & { release?(): unknown }).release?.(),
});
/**
 * @brief The voice model of this thread: `getInstance`, `hasModelLoaded`, `reset`, `setModelOptions` and `modelOptions`.
 */
export const Kokoro = createKokoro();
/**
 * @brief Text to speech of this thread, from the voice model in the browser (`Kokoro`) and from a server.
 * This is the one place that gives the sentence splitter of kokoro-js.
 */
export const speech = new TTSService({
    model: Kokoro,
    library: { TextSplitterStream } as unknown as TTSLibrary,
    remoteClient: createRemoteClient
});

/**
 * @brief Generates audio from text using Kokoro.
 * @param {string} text - The text to be converted to speech.
 * @returns {Promise<Object>} - The generated audio.
 */
export const audioGen = (...args: Parameters<TTSService['generate']>) => speech.generate(...args);
/**
 * @brief Streams audio for a text, sentence by sentence.
 * @param {Function} callback - Is given the splitter to push the text to and the stream of audio that comes out of it; it is awaited.
 */
export const streamingAudioGen = (...args: Parameters<TTSService['stream']>) => speech.stream(...args);
/**
 * @brief Generates audio from text with a server (llama.cpp, Kokoro-FastAPI, OpenAI, ...).
 * @param {string} text - The text to be converted to speech.
 * @param {Object} remoteOptions - options for the server.
 * @param {String} remoteOptions.url - url for the server
 * @param {String} remoteOptions.api_key - api key for the server
 * @param {String} remoteOptions.model - model to use if supported.
 * @param {String} remoteOptions.voice - voice to use.
 * @returns {Promise<Blob>} - The generated audio.
 */
export const rAudioGen = (...args: Parameters<TTSService['rGenerate']>) => speech.rGenerate(...args);
