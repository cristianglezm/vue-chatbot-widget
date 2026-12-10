import { describe, it, expect, vi } from 'vitest';
import { freshStores, flush } from './helpers/freshStores';
import { FakeWorker } from './helpers/FakeWorker';

vi.mock('@huggingface/transformers', () => ({ RawAudio: class RawAudio{} }));

describe('voice store: a worker whose wasm runtime aborted', () => {
    const setup = async () => {
        const store = (await freshStores()).useKokoroStore();
        const workers = [];
        store.registerWorker(() => { const w = new FakeWorker(); workers.push(w); return w; });
        store.wm.ensureWorker('kokoro');
        store.isModelLoaded = true;
        return { store, workers };
    };
    const abort = { jobType: 'error', error: new Error('Aborted()'), aborted: true };

    it('is ended, the model counts as not loaded, and the next request goes to a new worker', async () => {
        const { store, workers } = await setup();
        workers[0].reply(abort);
        await flush();
        expect(workers[0].terminated).toBe(true);
        expect(store.isModelLoaded).toBe(false);
        store.wm.ensureWorker('kokoro');
        expect(workers).toHaveLength(2);
    });

    it('still hears the new worker (the listeners were not taken away)', async () => {
        const { store, workers } = await setup();
        workers[0].reply(abort);
        store.wm.ensureWorker('kokoro');
        workers[1].reply({ jobType: 'updateBtnTitle', eventName: 'x', event: '' });
        await flush();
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
