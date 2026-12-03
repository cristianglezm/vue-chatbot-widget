import { env } from '@huggingface/transformers';
import { createRemoteClient } from '../../services/remoteClient';
import { defaultRemoteSpeechOptions } from '../../protocol/defaults';
import { KokoroTTS, TextSplitterStream } from "kokoro-js";
import { ModelCache, isGPUAvailable } from '../AIUtils';
import { ModelService } from '../../services/ModelService';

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
 * @brief Generates audio from text using Kokoro.
 *
 * @param {string} text - The text to be converted to speech.
 *
 * @returns {Promise<Object>} - The generated audio.
 */
export const audioGen = async (text) => {
    let tts = await Kokoro.getInstance();
    let audio = await tts.generate(text, {
        voice: Kokoro.modelOptions.voice,
    });
    return audio;
};
/**
 * @brief Generates audio from text(splits the text and streams the chunks) using Kokoro.
 *
 * @param {Function} callback
 * @param {TextSplitterStream} splitter
 * @param {AsyncGenerator} stream
 */
export const streamingAudioGen = async (callback) => {
    let tts = await Kokoro.getInstance();
    const splitter = new TextSplitterStream();
    const stream = tts.stream(splitter, {
        voice: Kokoro.modelOptions.voice
    });
    await callback(splitter, stream);
};
/**
 * @brief Generates audio from text using remote text-to-speech (TTS) service.
 *
 * @param {string} text - The text to be converted to speech.
 * @param {Object} [remoteOptions] - Configuration options for the remote TTS service.
 * @param {string} [remoteOptions.url="http://localhost:8880"] - The base URL of the remote TTS service.
 * @param {string} [remoteOptions.api_key="sk-no-key-required"] - The API key for the remote TTS service.
 * @param {string} [remoteOptions.model="kokoro"] - The TTS model to be used.
 * @param {string} [remoteOptions.voice="af_bella"] - The voice to be used.
 * 
 * @returns {Promise<Blob>} - The generated audio as a Blob.
 */
export const rAudioGen = async (text, remoteOptions) => {
    const { url, api_key, model, voice } = { ...defaultRemoteSpeechOptions(), ...remoteOptions };
    const fullUrl = url + "/v1/audio/speech";
    const hf = createRemoteClient(api_key, fullUrl);
    let audio = await hf.textToSpeech({
        "model": model,
        "input": text,
        "voice": voice,
        "stream": true,
        "speed": 1.0,
        "response_format": "wav",
        "lang_code": "a",
        "return_download_link": false
    });
    return audio;
};
