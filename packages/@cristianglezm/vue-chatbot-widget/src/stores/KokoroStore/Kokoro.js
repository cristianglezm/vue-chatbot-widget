import { env } from '@huggingface/transformers';
import { createRemoteClient } from '../../services/remoteClient';
import { KokoroTTS, TextSplitterStream } from "kokoro-js";
import { ModelCache, isGPUAvailable } from '../AIUtils';
import { ModelService } from '../../services/ModelService';
import { TTSService } from '../../services/TTSService';

// @todo replace with 'fe-kokoro-cache' when able to use custom cache.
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
export const createKokoro = ({ load = null } = {}) => new ModelService({
    defaults: {
        host: "huggingface",
        model: "onnx-community/Kokoro-82M-v1.0-ONNX",
        device: "CPU",
        dtype: "q8",
        voice: "af_bella"
    },
    env,
    cache: () => new ModelCache(CACHE_KEY),
    load: load ?? ((options, progress_callback) => KokoroTTS.from_pretrained(options.model, {
        dtype: options.dtype,
        device: options.device === "CPU" ? "wasm" : "webgpu",
        progress_callback
    }))
    // kokoro-js gives no way to free its model: a reset only forgets it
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
    library: { TextSplitterStream },
    remoteClient: createRemoteClient
});

/**
 * @brief Generates audio from text using Kokoro.
 * @param {string} text - The text to be converted to speech.
 * @returns {Promise<Object>} - The generated audio.
 */
export const audioGen = (text) => speech.generate(text);
/**
 * @brief Streams audio for a text, sentence by sentence.
 * @param {Function} callback - Is given the splitter to push the text to and the stream of audio that comes out of it; it is awaited.
 */
export const streamingAudioGen = (callback) => speech.stream(callback);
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
export const rAudioGen = (text, remoteOptions) => speech.rGenerate(text, remoteOptions);
