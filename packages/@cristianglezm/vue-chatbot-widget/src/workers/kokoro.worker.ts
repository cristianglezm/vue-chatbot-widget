import { Kokoro, speech, audioGen, rAudioGen, streamingAudioGen } from '../stores/KokoroStore/Kokoro';
import { errorEvent } from '../services/runtimeAbort';
import type { SpeechJob, SpeechEvent, ModelOptions, SpeechModelOptions } from '../protocol';

/**
 * @brief Web Worker that manages tasks related to loading a Kokoro model, resetting it, and processing text to audio.
 * 
 * This Web Worker listens for messages from the main thread, processes various tasks, and sends relevant updates or responses back.
 * The worker handles tasks such as:
 *   - Loading a new Kokoro model with specific configuration options.
 *   - Resetting the Kokoro instance.
 *   - Handling text to audio generation.
 * 
 * Based on the received message type, the worker either loads a model, resets the model, or processes a the text message using the model.
 * It reports progress and completion events back to the main thread, as well as the audio responses.
 * 
 * The worker uses the `Kokoro` class to manage model loading, resetting, and audio generation. It also reports progress via `postMessage` to update the UI.
 * 
 * @param {String} e.data.jobType - The type of job requested by the main thread. Possible values:
 *   - `"loadModel"`: Load the model with new configuration options.
 *   - `"reset"`: Reset the chatbot model and clear its state.
 *   - `"audioGen"`: generate audio for 'text'
 *   - `"rAudioGen"': generate audio for 'text' in the configured remote server.
 *   - `"streamingAudio"`: Generate audio for a given 'text' by splitting it into chunks and processing each chunk locally to audio.
 *   - `"rStreamingAudio"`: Generate audio for a given 'text' by splitting it into chunks and sending each chunk to a remote server for audio processing.
 * 
 * @param {Object} e.data.modelOptions - Configuration options for the model (only for the `"loadModel"` job type).
 *   @property {String} host - The host for the model (e.g., `"huggingface"` or `"localhost"`).
 *   @property {String} model - The model identifier (e.g., `"onnx-community/Kokoro-82M-ONNX"`).
 *   @property {String} device - The device for running the model (e.g., `"CPU"`).
 *   @property {String} dtype - The data type for the model (e.g., `"q4"`).
 *   @property {String} voice - the voice to use when generating the audio (e.g., `"af_bella"`)
 * 
 * @param {String} e.data.text - the text to make an audio for
 *
 * @example
 * // Send a message to the worker to load a model
 * KokoroWorker.postMessage({
 *   jobType: "loadModel",
 *   modelOptions: {
 *     host: "huggingface",
 *     model: "onnx-community/Kokoro-82M-ONNX",
 *     device: "CPU",
 *     dtype: "q4",
 *     voice: "af_bella"
 *   }
 * });
 * 
 * // Send a message to the worker for a chat response
 * KokoroWorker.postMessage({
 *   jobType: "audioGen",
 *   text: text
 * });
 * // the worker will respond with a jobType of "audioResp" for the audio generated
 *          post({
 *            jobType:"audioResp",
 *            response: audio
 *          });
 * // in case of error it will respond with this
 *          post({
 *            jobType:"error",
 *            error: error
 *          });
 */

/** the job of that kind, as the main thread sends it */
// (a job that is two kinds at once, `chat` and `streaming`, is the one of both)
type Job<T extends SpeechJob['jobType']> = SpeechJob extends infer U ? (U extends { jobType: infer K } ? (T extends K ? U : never) : never) : never;
/** what the library says while a model downloads */
type LibraryProgress = { status: string; file?: string; progress?: number };
// `self` is read when it is used, not when this is loaded: a test gives the worker a scope of its own before it imports it
const post = (event: SpeechEvent) => (self as unknown as { postMessage(event: SpeechEvent): void }).postMessage(event);

/**
 * @brief Compares the provided model options with the current model options to check for changes.
 * @param {Object} modelOptions - The model options to compare.
 * @param {String} modelOptions.host - The host URL or identifier.
 * @param {String} modelOptions.model - The model identifier.
 * @param {String} modelOptions.device - The device where the model will run (e.g., "CPU").
 * @param {String} modelOptions.dtype - The data type used by the model (e.g., "q4").
 * @param {String} modelOptions.voice - The voice type used by the model (e.g. "af_bella").
 * @returns {Boolean} - Returns true if the model options have changed, false otherwise.
 */
const hasModelOptionsChanged = (modelOptions: SpeechModelOptions | ModelOptions) => {
    return ((Kokoro.modelOptions.host !== modelOptions.host) ||
            (Kokoro.modelOptions.model !== modelOptions.model) ||
            (Kokoro.modelOptions.device !== modelOptions.device) ||
            (Kokoro.modelOptions.dtype !== modelOptions.dtype) ||
            Kokoro.modelOptions.voice !== (modelOptions as SpeechModelOptions).voice ||
            Kokoro.modelOptions.language !== (modelOptions as SpeechModelOptions).language);
};
/**
 * @brief Loads the model with the specified options. If the model options have changed, it resets the chatbot instance.
 *        This function also handles progress reporting and communication with the worker thread.
 * @param {Object} modelOptions - The new model options to use.
 * @param {Boolean} [force=false] - Reset the model even if the options did not change, ie: its cache was deleted.
 * @param {String} modelOptions.host - The host URL or identifier.
 * @param {String} modelOptions.model - The model identifier.
 * @param {String} modelOptions.device - The device where the model will run (e.g., "CPU").
 * @param {String} modelOptions.dtype - The data type used by the model (e.g., "q4").
 * @param {String} modelOptions.voice - The voice type used by the model (e.g. "af_bella").
 */
const loadModel = async (modelOptions: SpeechModelOptions | ModelOptions, force = false) => {
    if(force || hasModelOptionsChanged(modelOptions)){
        await Kokoro.reset();
    }
    Kokoro.setModelOptions(modelOptions as SpeechModelOptions);
    const onProgress = (event: unknown) => {
        const data = event as LibraryProgress;
        switch(data.status){
          case "initiate":{
              let event = {
                status: "init" as const,
                name: data.file as string,
                progress: 0,
                total: 100
              };
              post({
                jobType: "updateProgressBar",
                eventName: "ChatBotWidget#requestMultiProgressBar",
                event: event
              });
          }
            break;
          case "progress":{
              let event = {
                status: "update" as const,
                name: data.file as string,
                progress: data.progress as number
              };
              post({
                jobType: "updateProgressBar",
                eventName: "ChatBotWidget#requestMultiProgressBar",
                event: event
              });
          }
            break;
        }
    };
    try{
        await Kokoro.getInstance(onProgress);
        // `done` is reported once per downloaded file, the model is only ready when all of them are loaded.
        post({
            jobType: "updateBtnTitle",
            eventName: "ChatBotModelOptions#updateBtnTitle",
            event: ""
        });
    }finally{
        // the modal also has to close when the load failed, the error itself is reported by the caller.
        post({
            jobType: "updateProgressBar",
            eventName: "ChatBotWidget#requestMultiProgressBar",
            event: { status: "finish" }
        });
    }
}

const _audioGen = async (job: Job<'audioGen'>) => {
    const text = job.text;
    let audio = await audioGen(text);
    const blob = await audio.toBlob({ type: 'audio/wav' });
    post({
        jobType: "audioResp",
        audio: URL.createObjectURL(blob),
        text: text
    });
};
const _streamingAudioGen = async (job: Job<'streamingAudio'>) => {
    const fullText = job.text;
    // awaited: a failure while streaming has to reach the try/catch of the router
    await streamingAudioGen(async (splitter, stream) => {
        splitter.push(fullText);
        splitter.close();
        for await(const { text, audio } of stream){
            const blob = audio.toBlob({type: 'audio/wav'});
            post({
                jobType: "streamingAudioChunk",
                audio: URL.createObjectURL(blob),
                text: text
            });
        }
        post({
            jobType: "streamingAudioChunk#done",
            text: fullText
        });
    });
};
const _rStreamingAudioGen = async (job: Job<'rStreamingAudio'>) => {
    const fullText = job.text;
    const remoteOptions = job.remoteOptions;
    for await(const text of speech.sentences(fullText)){
        let blob = await rAudioGen(text, remoteOptions);
        post({
            jobType: "streamingAudioChunk",
            audio: URL.createObjectURL(blob),
            text: text
        });
    }
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    await sleep(200);
    post({
        jobType: "streamingAudioChunk#done",
        text: fullText
    });
};
const _rAudioGen = async (job: Job<'rAudioGen'>) => {
    const text = job.text;
    const remoteOptions = job.remoteOptions;
    let blob = await rAudioGen(text, remoteOptions);
    post({
        jobType: "audioResp",
        audio: URL.createObjectURL(blob),
        text: text
    });
};
(self as unknown as { onmessage: (e: MessageEvent<SpeechJob>) => unknown }).onmessage = async (e) => {
    const job = e.data;
    switch(job.jobType){
        case "loadModel":{
          try{
                await loadModel(job.modelOptions, job.force);
          }catch(err){
              post(errorEvent(err, job.modelOptions));
          }
        }
            break;
        case "reset":{
            try{
                await Kokoro.reset();
            }catch(e){
                post({
                  jobType: "error",
                  error: e
                });
            }
        }
            break;
        case "audioGen":{
            try{
                await _audioGen(job);
            }catch(err){
                post(errorEvent(err, Kokoro.modelOptions));
            }
        }
            break;
        case "streamingAudio":{
            try{
                await _streamingAudioGen(job);
            }catch(err){
                post(errorEvent(err, Kokoro.modelOptions));
            }
        }
            break;
        case "rAudioGen":{
            try{
                await _rAudioGen(job);
            }catch(e){
                post({
                  jobType: "error",
                  error: e
                });
            }
        }
            break;
        case "rStreamingAudio":{
            try{
                await _rStreamingAudioGen(job);
            }catch(e){
                post({
                    jobType: "error",
                    error: e
                });
            }
        }
            break;
    }
};
