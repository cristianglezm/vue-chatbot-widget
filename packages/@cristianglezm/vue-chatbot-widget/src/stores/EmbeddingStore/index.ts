import mitt from 'mitt';
import { defineStore } from 'pinia';
import WorkerManager, { type Channel } from '../WorkerManager';
import { useErrorStore } from '../ErrorStore';
import type { EmbeddingEvent, EmbeddingJob } from '../../protocol';
import type { WorkerFactory } from '../../plugin';

const channel = mitt() as unknown as Channel;
const wm = new WorkerManager(channel);

const send = (job: EmbeddingJob) => wm.sendRequest('embeddings', job);
wm.onError('embeddings', (error) => useErrorStore().push(error));
wm.onResponse('embeddings', (data: EmbeddingEvent) => {
    if(data.jobType === 'error'){
        useErrorStore().push(data.error);
        if(data.aborted){
            // a wasm runtime that aborted refuses every call until it is made again
            wm.restartWorker('embeddings');
        }
    }
});

export const useEmbeddingStore = defineStore('EmbeddingStore', {
    actions: {
        registerWorker(factory: WorkerFactory){
            wm.registerFactory('embeddings', factory);
        },
        async requestReset(){
            send({ jobType: 'reset' });
        },
    },
});
