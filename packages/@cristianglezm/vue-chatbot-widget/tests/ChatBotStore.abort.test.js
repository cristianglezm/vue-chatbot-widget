import { describe, it, expect, vi } from 'vitest';
import { freshStores, flush } from './helpers/freshStores';
import { FakeWorker } from './helpers/FakeWorker';

vi.mock('@huggingface/transformers', () => ({ RawAudio: class RawAudio{} }));

describe('chatbot store: a worker whose wasm runtime aborted', () => {
    const setup = async () => {
        const store = (await freshStores()).useChatBotStore();
        const workers = [];
        store.registerWorker(() => { const w = new FakeWorker(); workers.push(w); return w; });
        await store.requestModelLoad();
        store.isModelLoaded = true;
        return { store, workers };
    };

    it('is ended, the model counts as not loaded, and the next load goes to a new worker', async () => {
        const { store, workers } = await setup();
        workers[0].reply({ jobType: 'error', error: new Error('Aborted()'), aborted: true });
        await flush();
        expect(workers[0].terminated).toBe(true);
        expect(store.isModelLoaded).toBe(false);
        await store.requestModelLoad();
        expect(workers).toHaveLength(2);
        expect(workers[1].posted[0]).toMatchObject({ jobType: 'loadModel' });
    });

    it('still hears the new worker (the listeners were not taken away)', async () => {
        const { store, workers } = await setup();
        workers[0].reply({ jobType: 'error', error: new Error('Aborted()'), aborted: true });
        await store.requestModelLoad();
        workers[1].reply({ jobType: 'updateBtnTitle', eventName: 'x', event: '' });
        expect(store.isModelLoaded).toBe(true);
    });

    it('keeps the worker for an error that is not an abort', async () => {
        const { store, workers } = await setup();
        workers[0].reply({ jobType: 'error', error: new Error('network down') });
        await flush();
        expect(workers[0].terminated).toBe(false);
        expect(store.isModelLoaded).toBe(true);
    });
});
