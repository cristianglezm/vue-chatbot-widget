import mitt from 'mitt';
import { defineStore, getActivePinia } from 'pinia';
import { markRaw, toRaw } from 'vue';
import WorkerManager, { type Channel } from '../WorkerManager';
import { useErrorStore } from '../ErrorStore';
import { createEmbeddingCache } from '../../repositories/embeddingCache';
import { settingsFor } from '../../repositories/storage';
import { defaultEmbeddingModelOptions, defaultRemoteEmbeddingOptions } from '../../protocol/defaults';
import { embeddingConfigOf } from '../../services/EmbeddingService';
import type { EmbeddingEvent, EmbeddingJob, EmbeddingModelOptions, RemoteEmbeddingOptions } from '../../protocol';
import type { WorkerFactory } from '../../plugin';

const channel = mitt() as unknown as Channel;
const wm = new WorkerManager(channel);

// the requests for vectors that the worker has not answered
interface Waiting { resolve(vectors: number[][]): void; reject(error: unknown): void }
const waiting = new Map<number, Waiting>();
let lastId = 0;

const send = (job: EmbeddingJob) => wm.sendRequest('embeddings', job);
const take = (id: number) => {
    const request = waiting.get(id);
    waiting.delete(id);
    return request;
};
// the worker is gone and what it had to do with it: nobody else will answer
const abandon = (error: unknown) => {
    wm.restartWorker('embeddings');
    useEmbeddingStore().isModelLoaded = false;
    useEmbeddingStore().isLoading = false;
    const lost = [...waiting.values()];
    waiting.clear();
    lost.forEach((request) => request.reject(error));
    return lost.length;
};

// an error that a request is waiting for is its caller's to report; one that nobody waits for goes to the person
wm.onError('embeddings', (error) => {
    // a worker that fails on its own never says that its load is over
    channel.emit('ChatBotWidget#ToEmitter', { eventName: 'ChatBotWidget#requestMultiProgressBar', event: { status: 'finish' } });
    if(abandon(error) === 0){
        useErrorStore().push(error);
    }
});
wm.onResponse('embeddings', (data: EmbeddingEvent) => {
    const store = useEmbeddingStore();
    switch(data.jobType){
        case "vectors":
            take(data.id)?.resolve(data.vectors);
            break;
        case "error":{
            if(data.id === undefined){
                // a load or a reset that failed
                store.isModelLoaded = false;
                store.isLoading = false;
                useErrorStore().push(data.error);
            }else{
                take(data.id)?.reject(data.error);
            }
            // a wasm runtime that aborted refuses every call until it is made again
            if(data.aborted){
                abandon(new Error('the embeddings worker was restarted before it answered'));
            }
        }
            break;
        case "updateBtnTitle":
            store.isModelLoaded = true;
            store.isLoading = false;
            channel.emit('ChatBotWidget#ToEmitter', data);
            break;
        case "updateProgressBar":
            channel.emit('ChatBotWidget#ToEmitter', data);
            break;
    }
});

// what each setting is called, under the prefix of the app
const SETTING_MODEL_OPTIONS = 'EmbeddingModelOptions';
const SETTING_REMOTE_OPTIONS = 'EmbeddingRemoteOptions';
const SETTING_IS_LOCAL = 'EmbeddingIsLocal';

/**
 * The options of the embeddings and the way to their worker. It is an `EmbeddingProvider`: a collection is given this store and
 * asks it for vectors.
 */
export const useEmbeddingStore = defineStore('EmbeddingStore', {
    state: () => {
        const settings = settingsFor(getActivePinia());
        return {
            wm,
            channel,
            settings: markRaw(settings),
            // the vectors that were made, for the collections: one cache per app
            vectors: markRaw(createEmbeddingCache(settings.key('EmbeddingVectors'))),
            isModelLoaded: false,
            // a load was asked for and the worker has not answered
            isLoading: false,
            isLocal: settings.loadFlag(settings.key(SETTING_IS_LOCAL), true),
            modelOptions: settings.loadOptions<EmbeddingModelOptions>(settings.key(SETTING_MODEL_OPTIONS), defaultEmbeddingModelOptions()),
            // the options that the worker was last asked for
            oldModelOptions: null as EmbeddingModelOptions | null,
            remoteOptions: settings.loadOptions<RemoteEmbeddingOptions>(settings.key(SETTING_REMOTE_OPTIONS), defaultRemoteEmbeddingOptions()),
        };
    },
    getters: {
        hasModelLoaded: (state) => state.isModelLoaded,
        /** the model of the chosen options is loaded */
        isReady(): boolean {
            return this.isModelLoaded && !this.hasModelOptionsChanged;
        },
        /** a request would not make the worker download anything: the model is loaded, or on its way */
        isAvailable(): boolean {
            return (this.isModelLoaded || this.isLoading) && !this.hasModelOptionsChanged;
        },
        /** what the vectors of the chosen options are: the worker names them the same */
        config: (state) => embeddingConfigOf(state.modelOptions, state.isLocal ? null : state.remoteOptions),
        hasModelOptionsChanged: (state) => {
            const old = state.oldModelOptions;
            return old === null || old.host !== state.modelOptions.host || old.model !== state.modelOptions.model ||
                old.device !== state.modelOptions.device || old.dtype !== state.modelOptions.dtype;
        },
    },
    actions: {
        /** whether the app gave a worker to ask */
        hasWorker(){
            return this.wm.canRun('embeddings');
        },
        registerWorker(factory: WorkerFactory){
            this.wm.registerFactory('embeddings', factory);
        },
        /**
         * One vector for each text, from the chosen model or server, which the worker loads if it has to. The options are the
         * ones at the time of the call. It rejects with the reason when there are no vectors.
         */
        embed(kind: 'document' | 'query', texts: string[]): Promise<number[][]> {
            if(texts.length === 0){
                return Promise.resolve([]);
            }
            const id = ++lastId;
            const answer = new Promise<number[][]>((resolve, reject) => waiting.set(id, { resolve, reject }));
            // (a copy: what is posted cannot be reactive)
            const request = { id, kind, texts: [...texts] };
            if(this.isLocal){
                const modelOptions = structuredClone(toRaw(this.modelOptions));
                // another model has to be loaded; when nothing changed the one that is there goes on
                if(this.hasModelOptionsChanged){
                    this.isModelLoaded = false;
                    this.oldModelOptions = modelOptions;
                }
                send({ jobType: 'embed', ...request, modelOptions });
            }else{
                send({ jobType: 'rEmbed', ...request, remoteOptions: structuredClone(toRaw(this.remoteOptions)) });
            }
            return answer;
        },
        /** Loads the model ahead of its first use (or checks the server). `force` loads it again, ie: its cache was deleted. */
        async requestModelLoad(force = false){
            if(this.isLocal){
                this.oldModelOptions = structuredClone(toRaw(this.modelOptions));
                this.isLoading = true;
                send({ jobType: 'loadModel', modelOptions: structuredClone(toRaw(this.modelOptions)), force });
            }else{
                fetch(this.remoteOptions.url + '/health')
                .then((response) => {
                    if(!response.ok){
                        throw Error('health endpoint not available.');
                    }
                    return response.json();
                })
                .then((server: { status?: string }) => {
                    this.isModelLoaded = server.status === 'ok';
                }) // it doesn't support /health, assume is ok (openAI, hf, etc)
                .catch(() => { this.isModelLoaded = true; });
            }
        },
        async requestReset(){
            if(!this.isLocal){
                return;
            }
            this.isModelLoaded = false;
            this.isLoading = false;
            // what is loaded next is loaded for the first time
            this.oldModelOptions = null;
            send({ jobType: 'reset' });
        },
        /** Chooses the model in the browser or a server, and keeps the choice. The model that is left is freed. */
        async setLocal(isLocal: boolean){
            if(isLocal === this.isLocal){
                return;
            }
            // (asked while the store is still local: a store that is not ignores it)
            await this.requestReset();
            this.isLocal = isLocal;
            // what a server said says nothing of the model in the browser
            this.isModelLoaded = false;
            await this.saveIsLocal();
        },
        /** Deletes the cached vectors: they are made again when they are needed. */
        async forgetVectors(){
            await this.vectors.clear();
        },
        async saveModelOptions(){
            this.settings.save(this.settings.key(SETTING_MODEL_OPTIONS), this.modelOptions);
        },
        async saveRemoteOptions(){
            this.settings.save(this.settings.key(SETTING_REMOTE_OPTIONS), this.remoteOptions);
        },
        async saveIsLocal(){
            this.settings.save(this.settings.key(SETTING_IS_LOCAL), this.isLocal);
        },
    },
});
