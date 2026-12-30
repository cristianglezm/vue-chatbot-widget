import { settingKey, settingsFor } from '../../repositories/storage';
import { defaultSpeechModelOptions, defaultRemoteSpeechOptions } from '../../protocol/defaults';
import mitt from 'mitt';
import type { SpeechEvent, SpeechJob, SpeechModelOptions, RemoteSpeechOptions } from '../../protocol';
import type { WorkerFactory } from '../../plugin';
import { defineStore, getActivePinia } from 'pinia';
import WorkerManager, { type Channel } from '../WorkerManager';
import { markRaw, toRaw } from 'vue';
import { useErrorStore } from '../ErrorStore';
import { mergeChunks, encodeWav } from '../../services/audioMerge';

const channel = mitt() as unknown as Channel;
const wm = new WorkerManager(channel);

/** the chunks of a stream that is being made, kept until it is done and they are merged */
interface PendingChunk { text: string; audio: string }

const send = (job: SpeechJob) => wm.sendRequest('kokoro', job);
// An error ends the audio that was being made: the widget waits for it (it is busy until the audio or the end of the
// stream comes), and the chunks of a stream that will never be done must not end up in the next audio.
const audioFailed = (error: unknown) => {
    useErrorStore().push(error);
    useKokoroStore().pendingChunks = [];
    channel.emit('ChatBotWidget#AudioChunkDone');
};
wm.onError('kokoro', (error: unknown) => {
    audioFailed(error);
    // a worker that fails on its own never says that its load is over
    channel.emit('ChatBotWidget#ToEmitter', { eventName: 'ChatBotWidget#requestMultiProgressBar', event: { status: 'finish' } });
});
wm.onResponse('kokoro', (data: SpeechEvent) => {
    const KokoroStore = useKokoroStore();
    const jobType = data.jobType;
    switch(jobType){
        case "updateBtnTitle":{
            KokoroStore.isModelLoaded = true;
            channel.emit('ChatBotWidget#ToEmitter', data);
        }
            break;
        case "error":{
            audioFailed(data.error);
            if(data.aborted){
                // a wasm runtime that aborted refuses every call until it is made again: a new worker, and the model has to be loaded again
                wm.restartWorker('kokoro');
                KokoroStore.isModelLoaded = false;
            }
        }
            break;
        case "updateProgressBar":{
            channel.emit('ChatBotWidget#ToEmitter', data);
        }
            break;
        case "audioResp":{
            KokoroStore.addAudio(data.text, data.audio);
            channel.emit('ChatBotWidget#audioResp', {
                audio: data.audio,
                text: data.text
            });
        }
            break;
        case "streamingAudioChunk":{
            KokoroStore.pendingChunks.push({text: data.text, audio: data.audio});
            channel.emit('ChatBotWidget#AudioChunk', {
                audio: data.audio,
                text: data.text
            });
        }
            break;
        case "streamingAudioChunk#done":{
            KokoroStore._mergePendingChunks(data.text)
                .catch((e: unknown) => useErrorStore().push(e))
                .finally(() => channel.emit('ChatBotWidget#AudioChunkDone'));
        }
            break;
    }
});
export const hashText = async (text: string) => {
    // crypto.subtle only exists in secure contexts (https, localhost) and the hash is only the key of an
    // in-memory cache, the text itself does the same job on a plain http page.
    if(!globalThis.crypto?.subtle){
        return text;
    }
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(byte => byte.toString(16).padStart(2, '0')).join('');
    return hashHex;
}

// what each setting is called, under the prefix of the app (FlowerEvolver unless it says otherwise)
const SETTING_MODEL_OPTIONS = "KokoroModelOptions";
const SETTING_REMOTE_OPTIONS = "KokoroRemoteOptions";
const SETTING_IS_LOCAL = "KokoroIsLocal";
// the keys under the default prefix, which are the ones that an app that does not say has always had
export const STORAGE_KEY_KOKORO_MODEL_OPTIONS = settingKey(SETTING_MODEL_OPTIONS);
export const STORAGE_KEY_KOKORO_REMOTE_OPTIONS = settingKey(SETTING_REMOTE_OPTIONS);
export const STORAGE_KEY_KOKORO_IS_LOCAL = settingKey(SETTING_IS_LOCAL);

export const useKokoroStore = defineStore('KokoroStore', {
    state: () => {
        // the settings of the app that made this pinia: where they are kept, and under which keys
        const settings = settingsFor(getActivePinia());
        return {
            wm,
            channel,
            settings: markRaw(settings),
            isModelLoaded: false,
            isLocal: settings.loadFlag(settings.key(SETTING_IS_LOCAL), true),
            modelOptions: settings.loadOptions<SpeechModelOptions>(settings.key(SETTING_MODEL_OPTIONS), defaultSpeechModelOptions()),
            oldModelOptions: null as SpeechModelOptions | null,
            remoteOptions: settings.loadOptions<RemoteSpeechOptions>(settings.key(SETTING_REMOTE_OPTIONS), defaultRemoteSpeechOptions()),
            audios: new Map<string, string>(),
            pendingChunks: [] as PendingChunk[],
        };
    },
    getters: {
        getAudios: (state) => {
            return state.audios;
        },
        hasModelLoaded: (state) => {
            return state.isModelLoaded;
        },
        hasModelOptionsChanged: (state) => {
            if(state.oldModelOptions === null) return true;
            return ((state.oldModelOptions.host !== state.modelOptions.host) ||
                    (state.oldModelOptions.model !== state.modelOptions.model) ||
                    (state.oldModelOptions.device !== state.modelOptions.device) ||
                    (state.oldModelOptions.dtype !== state.modelOptions.dtype) ||
                    (state.oldModelOptions.voice !== state.modelOptions.voice) ||
                    (state.oldModelOptions.language !== state.modelOptions.language));
        }
    },
    actions: {
        /**
         * @brief Tells the store how to build its worker (it is created on the first request).
         * @param factory {Function} () => new Worker, ie: () => new KokoroWorker()
         */
        registerWorker(factory: WorkerFactory){
            this.wm.registerFactory('kokoro', factory);
        },
        async addAudio(text: string, audio: string){
            let hash = await hashText(text);
            this.audios.set(hash, audio);
        },
        async getAudio(text: string){
            let hash = await hashText(text);
            return this.audios.get(hash);
        },
        async clearAudios(){
            this.audios = new Map<string, string>();
        },
        async requestAudioGen(text: string){
            if(this.isLocal){
                if(this.isModelLoaded){
                    send({
                        jobType: "audioGen",
                        text: text
                    });
                }
            }else{
                send({
                    jobType: "rAudioGen",
                    text: text,
                    remoteOptions: structuredClone(toRaw(this.remoteOptions))
                });
            }
        },
        async requestStreamingAudioGen(text: string){
            if(this.isLocal){
                if(this.isModelLoaded){
                    send({
                        jobType: "streamingAudio",
                        text: text
                    });
                }
            }else{
                send({
                    jobType: "rStreamingAudio",
                    text: text,
                    remoteOptions: structuredClone(toRaw(this.remoteOptions))
                });
            }
        },
        /**
         * @brief Asks the worker to load the model (or checks the remote server).
         * @param force {Boolean} Reload the model even if it is already loaded with the same options, ie: its cache was deleted.
         */
        async requestModelLoad(force = false){
            if(this.isLocal){
                this.oldModelOptions = structuredClone(toRaw(this.modelOptions));
                send({
                    jobType: "loadModel",
                    modelOptions: structuredClone(toRaw(this.modelOptions)),
                    force: force
                });
            }else{
                fetch(this.remoteOptions.url + "/health")
                .then((response) => {
                    if(!response.ok){
                        throw Error("health endpoint not available.");
                    }
                    return response.json();
                })
                .then((server: { status?: string }) => {
                    this.isModelLoaded = server.status === "ok";
                }) // it doesn't support /health, assume is ok (openAI, hf, etc)
                .catch(() => { this.isModelLoaded = true; })
            }
        },
        async requestReset(){
            if(!this.isLocal){
                return;
            }
            this.isModelLoaded = false;
            send({
                jobType: "reset",
            });
        },
        async _mergePendingChunks(text: string){
            if(!this.pendingChunks || this.pendingChunks.length === 0){
              return;
            }
            // these chunks are this audio's whatever happens next: a failure must not leave them for the next one,
            // and the chunks of a stream that starts meanwhile are not part of this one.
            const chunks = this.pendingChunks;
            this.pendingChunks = [];
            const wavBlob = encodeWav(await mergeChunks(chunks.map((chunk) => chunk.audio)));
            const audioURL = URL.createObjectURL(wavBlob);
            await this.addAudio(text, audioURL);
        },
        async saveModelOptions(){
            this.settings.save(this.settings.key(SETTING_MODEL_OPTIONS), this.modelOptions);
        },
        async saveRemoteOptions(){
            this.settings.save(this.settings.key(SETTING_REMOTE_OPTIONS), this.remoteOptions);
        },
        async saveIsLocal(){
            this.settings.save(this.settings.key(SETTING_IS_LOCAL), this.isLocal);
        }
    }
});
