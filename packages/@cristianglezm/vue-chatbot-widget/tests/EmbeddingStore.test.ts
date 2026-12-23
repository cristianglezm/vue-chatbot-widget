import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeWorker } from './helpers/FakeWorker';
import type { EmbeddingProvider } from '../src/services/VectorCollection';
import type { EmbeddingJob } from '../src/protocol';

// the store keeps its worker and its waiting requests at module level: every test has its own
const fresh = async () => {
    vi.resetModules();
    const { createPinia, setActivePinia } = await import('pinia');
    const pinia = createPinia();
    setActivePinia(pinia);
    const { useEmbeddingStore } = await import('../src/stores/EmbeddingStore');
    const { useErrorStore } = await import('../src/stores/ErrorStore');
    return { pinia, useEmbeddingStore, useErrorStore };
};

const setup = async () => {
    const m = await fresh();
    const store = m.useEmbeddingStore();
    const errors = m.useErrorStore();
    const workers: FakeWorker[] = [];
    store.registerWorker(() => {
        workers.push(new FakeWorker());
        return workers.at(-1) as unknown as Worker;
    });
    const posted = (n = 0) => workers[n].posted as unknown as EmbeddingJob[];
    const idOf = (job: EmbeddingJob) => (job as Extract<EmbeddingJob, { jobType: 'embed' }>).id;
    return { ...m, store, errors, workers, posted, idOf };
};
// what a promise came to, without waiting for one that never does
const outcome = (promise: Promise<unknown>) => {
    const seen: { value?: unknown; error?: unknown } = {};
    promise.then((value) => { seen.value = value; }, (error) => { seen.error = error; });
    return seen;
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the embedding store', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => vi.unstubAllGlobals());

    it('starts with the model in the browser and the defaults', async () => {
        const { store } = await setup();
        expect(store.isLocal).toBe(true);
        expect(store.hasModelLoaded).toBe(false);
        expect(store.modelOptions).toEqual({ host: 'huggingface', model: 'Xenova/multilingual-e5-small', device: 'CPU', dtype: 'q8' });
        expect(store.remoteOptions.url).toBe('http://localhost:8081');
    });

    it('keeps its options and reads them back', async () => {
        const { store } = await setup();
        store.isLocal = false;
        store.modelOptions.dtype = 'fp32';
        store.remoteOptions.model = 'served';
        await store.saveIsLocal();
        await store.saveModelOptions();
        await store.saveRemoteOptions();

        const again = (await setup()).store;
        expect([again.isLocal, again.modelOptions.dtype, again.remoteOptions.model]).toEqual([false, 'fp32', 'served']);
    });

    it('keeps them under the prefix of the app', async () => {
        const m = await fresh();
        const { initStores } = await import('../src/plugin');
        initStores({ pinia: m.pinia, storagePrefix: 'MyApp' });
        const store = m.useEmbeddingStore(m.pinia);
        store.modelOptions.dtype = 'fp16';
        await store.saveModelOptions();
        expect(JSON.parse(localStorage.getItem('MyAppEmbeddingModelOptions') as string).dtype).toBe('fp16');
    });

    it('names its vectors as the worker does', async () => {
        const { store } = await setup();
        const { embeddingsFrom } = await import('../src/stores/EmbeddingStore/Embeddings');
        expect(store.config).toEqual(embeddingsFrom(null).config);
        store.modelOptions.dtype = 'fp32';
        expect(store.config.dtype).toBe('fp32');
        store.isLocal = false;
        expect(store.config).toEqual(embeddingsFrom(store.remoteOptions).config);
        expect(store.config.source).toBe('http://localhost:8081');
    });

    it('is what a collection asks for vectors', async () => {
        const { store, workers, posted, idOf } = await setup();
        const { VectorCollection } = await import('../src/services/VectorCollection');
        const { MemoryEmbeddingCache } = await import('../src/repositories/embeddingCache');
        const provider: EmbeddingProvider = store;
        const collection = new VectorCollection<string>({ provider, cache: new MemoryEmbeddingCache(), id: (t) => t, chunks: (t) => [t] });

        const synced = collection.sync(['one']);
        await vi.waitFor(() => expect(posted()).toHaveLength(1));
        workers[0].reply({ jobType: 'vectors', id: idOf(posted()[0]), vectors: [new Array(384).fill(1)] });

        await expect(synced).resolves.toMatchObject({ embedded: 1 });
    });

    it('asks the worker with a copy of the options and of the texts, and each request gets its own answer', async () => {
        const { store, workers, posted, idOf } = await setup();
        const texts = ['a'];
        const first = store.embed('document', texts);
        const second = store.embed('query', ['b']);
        texts.push('later');
        const sent = posted().map((job) => structuredClone(job));
        store.modelOptions.dtype = 'fp32';

        expect(posted()).toEqual(sent);
        expect(sent[0]).toEqual({ jobType: 'embed', id: idOf(sent[0]), kind: 'document', texts: ['a'], modelOptions: { ...store.modelOptions, dtype: 'q8' } });
        expect(idOf(sent[1])).not.toBe(idOf(sent[0]));

        workers[0].reply({ jobType: 'vectors', id: idOf(sent[1]), vectors: [[2]] });
        workers[0].reply({ jobType: 'vectors', id: idOf(sent[0]), vectors: [[1]] });
        await expect(first).resolves.toEqual([[1]]);
        await expect(second).resolves.toEqual([[2]]);
    });

    it('asks a server when the model is not local', async () => {
        const { store, posted } = await setup();
        store.isLocal = false;
        store.embed('query', ['a']);
        expect(posted()[0]).toMatchObject({ jobType: 'rEmbed', kind: 'query', texts: ['a'], remoteOptions: { url: 'http://localhost:8081' } });
    });

    it('asks nothing for no texts', async () => {
        const { store, workers } = await setup();
        await expect(store.embed('document', [])).resolves.toEqual([]);
        expect(workers).toHaveLength(0);
    });

    it('rejects the request that failed, and leaves reporting it to the caller', async () => {
        const { store, errors, workers, posted, idOf } = await setup();
        const first = outcome(store.embed('document', ['a']));
        const second = outcome(store.embed('document', ['b']));
        workers[0].reply({ jobType: 'error', error: 'bad', id: idOf(posted()[0]) });
        await flush();

        expect(first).toEqual({ error: 'bad' });
        expect(second).toEqual({});
        expect(errors.getErrors).toEqual([]);
        expect(workers[0].terminated).toBe(false);
    });

    it('after an abort rejects everything that was waiting and makes a new worker', async () => {
        const { store, errors, workers, posted, idOf } = await setup();
        const first = outcome(store.embed('document', ['a']));
        const second = outcome(store.embed('document', ['b']));
        workers[0].reply({ jobType: 'updateBtnTitle' });
        workers[0].reply({ jobType: 'error', error: 'Aborted()', aborted: true, id: idOf(posted()[0]) });
        await flush();

        expect(first).toEqual({ error: 'Aborted()' });
        expect(String(second.error)).toContain('restarted');
        expect(store.hasModelLoaded).toBe(false);
        expect(workers[0].terminated).toBe(true);
        expect(errors.getErrors).toEqual([]);
        store.embed('document', ['c']);
        expect(workers).toHaveLength(2);
    });

    it('rejects everything when the worker itself fails, and says so to the person only if nobody was waiting', async () => {
        const { store, errors, workers } = await setup();
        const request = outcome(store.embed('document', ['a']));
        workers[0].fail('boom', 'w.js', 1);
        await flush();
        expect(request).toEqual({ error: 'boom at w.js at line 1' });
        expect(errors.getErrors).toEqual([]);
        expect(workers[0].terminated).toBe(true);

        await store.requestReset();
        workers[1].fail('again', 'w.js', 2);
        expect(errors.getErrors).toEqual(['again at w.js at line 2']);
    });

    it('counts only the unanswered as waiting: a crash after an answer is for the person', async () => {
        const { store, errors, workers, posted, idOf } = await setup();
        const answered = store.embed('document', ['a']);
        workers[0].reply({ jobType: 'vectors', id: idOf(posted()[0]), vectors: [[1]] });
        await answered;
        workers[0].fail('boom', 'w.js', 1);
        expect(errors.getErrors).toEqual(['boom at w.js at line 1']);
    });

    it('rejects when there is no worker', async () => {
        const m = await fresh();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await expect(m.useEmbeddingStore().embed('query', ['a'])).rejects.toContain('workers');
    });

    it('reports a failed load to the person', async () => {
        const { store, errors, workers } = await setup();
        await store.requestModelLoad();
        workers[0].reply({ jobType: 'updateBtnTitle' });
        workers[0].reply({ jobType: 'error', error: 'no network' });
        expect(errors.getErrors).toEqual(['no network']);
        expect(store.hasModelLoaded).toBe(false);
    });

    it('loads when asked, and passes the progress and the end of the load on', async () => {
        const { store, workers, posted } = await setup();
        const heard = vi.fn();
        store.channel.on('ChatBotWidget#ToEmitter', heard);
        await store.requestModelLoad(true);
        expect(posted()).toEqual([{ jobType: 'loadModel', modelOptions: store.modelOptions, force: true }]);

        const progress = { jobType: 'updateProgressBar', eventName: 'e', event: { status: 'finish' } };
        const ready = { jobType: 'updateBtnTitle', eventName: 'f', event: '' };
        workers[0].reply(progress);
        expect(store.hasModelLoaded).toBe(false);
        workers[0].reply(ready);
        expect(store.hasModelLoaded).toBe(true);
        expect(heard.mock.calls).toEqual([[progress], [ready]]);
    });

    it('is not loaded once another model is asked for, until the worker says that one is', async () => {
        const { store, workers } = await setup();
        await store.requestModelLoad();
        workers[0].reply({ jobType: 'updateBtnTitle' });
        store.embed('query', ['a']);
        expect(store.hasModelLoaded).toBe(true);

        store.modelOptions.dtype = 'fp32';
        store.embed('query', ['a']);
        expect(store.hasModelLoaded).toBe(false);
        workers[0].reply({ jobType: 'updateBtnTitle' });
        store.embed('query', ['a']);
        expect(store.hasModelLoaded).toBe(true);
    });

    it.each([
        ['is ready', (w: FakeWorker) => w.reply({ jobType: 'updateBtnTitle' }), true],
        ['could not be loaded', (w: FakeWorker) => w.reply({ jobType: 'error', error: 'no network' }), false],
        ['took the worker with it', (w: FakeWorker) => w.fail('boom', 'w.js', 1), false],
    ])('is on its way until the model %s', async (_what, happen, ready) => {
        const { store, workers } = await setup();
        await store.requestModelLoad();
        expect([store.isLoading, store.isAvailable, store.isReady]).toEqual([true, true, false]);
        happen(workers[0]);
        expect([store.isLoading, store.isAvailable, store.isReady]).toEqual([false, ready, ready]);
        await store.requestReset();
        expect([store.isLoading, store.isAvailable]).toEqual([false, false]);
    });

    it('frees the model on a reset, and does nothing with a server', async () => {
        const { store, workers, posted } = await setup();
        await store.requestModelLoad();
        workers[0].reply({ jobType: 'updateBtnTitle' });
        await store.requestReset();
        expect(store.hasModelLoaded).toBe(false);
        expect(store.hasModelOptionsChanged).toBe(true);
        expect(posted().at(-1)).toEqual({ jobType: 'reset' });

        store.isLocal = false;
        await store.requestReset();
        expect(posted()).toHaveLength(2);
    });

    it.each([
        ['ok', async () => new Response('{"status":"ok"}'), true],
        ['loading', async () => new Response('{"status":"loading"}'), false],
        ['without /health', async () => new Response('', { status: 404 }), true],
    ])('asks a server that is %s whether it is there', async (_name, answer, loaded) => {
        const { store, workers } = await setup();
        const fetch = vi.fn(answer);
        vi.stubGlobal('fetch', fetch);
        store.isLocal = false;
        await store.requestModelLoad();
        await vi.waitFor(() => expect(store.hasModelLoaded).toBe(loaded));
        await flush();
        expect(store.hasModelLoaded).toBe(loaded);
        expect(fetch).toHaveBeenCalledWith('http://localhost:8081/health');
        expect(workers).toHaveLength(0);
    });
});
