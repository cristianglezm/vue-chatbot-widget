import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import mitt from 'mitt';
import { FakeWorker } from './helpers/FakeWorker';

// the files that the fake Cache Storage has, and what was asked about them
const cache = vi.hoisted(() => ({ files: 0, has: false, hasFiles: vi.fn() }));
vi.mock('../src/stores/CacheManager', () => ({
    CacheManager: class {
        async reload(){}
        size(){ return cache.files; }
        hasFiles(host: string, files: string[]){ cache.hasFiles(host, files); return cache.has; }
    },
}));
vi.mock('../src/stores/AIUtils', async (original) => ({ ...await original<object>(), isGPUAvailable: () => false }));

const emitter = mitt();
// the test files share one module registry, and the widget's tests load these too: they are imported after a reset, so that
// they are bound to the mocks of this file
let createPinia: typeof import('pinia').createPinia;
let setActivePinia: typeof import('pinia').setActivePinia;
let mountWithPinia: typeof import('./helpers/mountWithPinia').mountWithPinia;
let EmbeddingOptions: typeof import('../src/components/EmbeddingOptions.vue').default;
let useEmbeddingStore: typeof import('../src/stores/EmbeddingStore').useEmbeddingStore;
beforeAll(async () => {
    vi.resetModules();
    ({ createPinia, setActivePinia } = await import('pinia'));
    ({ mountWithPinia } = await import('./helpers/mountWithPinia'));
    ({ default: EmbeddingOptions } = await import('../src/components/EmbeddingOptions.vue'));
    ({ useEmbeddingStore } = await import('../src/stores/EmbeddingStore'));
});
let wrapper: VueWrapper | undefined;
let worker: FakeWorker;
const show = async (props: Record<string, unknown> = {}) => {
    wrapper = mountWithPinia(EmbeddingOptions, {
        props: { emitter, threshold: 0.8, ...props },
        global: { stubs: { CacheManager: true } },
    }) as VueWrapper;
    await flushPromises();
    return wrapper;
};
const stored = (key: string) => JSON.parse(localStorage.getItem(`FlowerEvolver${key}`) as string);
const set = async (id: string, value: string) => { await wrapper!.find(`#${id}`).setValue(value); await flushPromises(); };
const loadButton = () => wrapper!.find('[data-testid="load-embedding-model"]');

beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    emitter.all.clear();
    cache.files = 0;
    cache.has = false;
    cache.hasFiles.mockClear();
    worker = new FakeWorker();
    useEmbeddingStore().registerWorker(() => worker as unknown as Worker);
    // the worker is kept by the module: the one of the test before is taken away
    useEmbeddingStore().wm.restartWorker('embeddings');
});
afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.useRealTimers();
});

describe('the options of the model in the browser', () => {
    it('saves a choice, and the model can only be typed for localhost', async () => {
        await show();
        const model = () => wrapper!.find<HTMLInputElement>('#Embedding-model').element;
        expect(model().disabled).toBe(true);

        await set('Embedding-hostSelect', 'localhost');
        expect(model().disabled).toBe(false);
        await set('Embedding-model', 'mine');
        await set('Embedding-dtype', 'fp32');
        expect(stored('EmbeddingModelOptions')).toMatchObject({ host: 'localhost', model: 'mine', dtype: 'fp32' });

        await set('Embedding-hostSelect', 'huggingface');
        expect(stored('EmbeddingModelOptions').model).toBe('Xenova/multilingual-e5-small');
    });

    it.each([
        ['q8', 'model_quantized.onnx'], ['fp32', 'model.onnx'], ['q4f16', 'model_q4f16.onnx'],
    ])('looks for the files of %s to say whether it downloads or loads', async (dtype, weights) => {
        useEmbeddingStore().modelOptions.dtype = dtype;
        cache.has = true;
        await show();
        expect(cache.hasFiles).toHaveBeenCalledWith('https://huggingface.co', ['config.json', 'tokenizer.json', 'tokenizer_config.json', weights]);
        expect(loadButton().text()).toBe('Load Model');
    });

    it('asks for the load, and again only when there is something else to load', async () => {
        const store = useEmbeddingStore();
        const asked = vi.fn();
        emitter.on('ChatBotWidget#loadEmbeddingModel', asked);
        await show();
        expect(loadButton().text()).toBe('Download Model');
        await loadButton().trigger('click');
        expect(asked).toHaveBeenCalledWith({ force: false });

        await store.requestModelLoad();
        worker.reply({ jobType: 'updateBtnTitle' });
        await flushPromises();
        expect(loadButton().attributes('disabled')).toBeDefined();

        await set('Embedding-dtype', 'fp32');
        expect(loadButton().attributes('disabled')).toBeUndefined();
    });

    it('forces the load after its files were deleted', async () => {
        const store = useEmbeddingStore();
        const asked = vi.fn();
        emitter.on('ChatBotWidget#loadEmbeddingModel', asked);
        await show();
        await store.requestModelLoad();
        worker.reply({ jobType: 'updateBtnTitle' });
        emitter.emit('modelOptions#forceReload');
        await flushPromises();
        await set('Embedding-dtype', 'q8');

        await loadButton().trigger('click');
        expect(asked).toHaveBeenCalledWith({ force: true });
        // once: with the model loaded there is nothing left to load
        expect(loadButton().attributes('disabled')).toBeDefined();
    });

    it('manages the cache of its files once there are some, and loads again after a host is deleted', async () => {
        const store = useEmbeddingStore();
        const asked = vi.fn();
        const space = vi.fn();
        emitter.on('ChatBotWidget#loadEmbeddingModel', asked);
        emitter.on('AppOptions#recalcSpace', space);
        const manage = () => wrapper!.find('[data-testid="open-embedding-cache"]');
        await show();
        expect(manage().attributes('disabled')).toBeDefined();
        wrapper!.unmount();

        cache.files = 2;
        await show();
        await store.requestModelLoad();
        worker.reply({ jobType: 'updateBtnTitle' });
        await manage().trigger('click');
        const manager = wrapper!.findComponent({ name: 'CacheManager' });
        expect(manager.props('cacheName')).toBe((await import('../src/stores/EmbeddingStore/Embeddings')).CACHE_KEY);

        manager.vm.$emit('on-delete-files');
        await flushPromises();
        expect(space).toHaveBeenCalledOnce();
        expect(loadButton().attributes('disabled')).toBeDefined();

        manager.vm.$emit('on-delete-host');
        await flushPromises();
        await loadButton().trigger('click');
        expect(asked).toHaveBeenCalledWith({ force: true });

        await wrapper!.find('[data-testid="close-embedding-cache"]').trigger('click');
        expect(manage().exists()).toBe(true);
    });

    it('looks again a moment after the model is ready, and takes away only its own listeners', async () => {
        const other = vi.fn();
        emitter.on('EmbeddingModelOptions#updateBtnTitle', other);
        await show();
        vi.useFakeTimers();
        cache.has = true;
        emitter.emit('EmbeddingModelOptions#updateBtnTitle', '');
        await vi.advanceTimersByTimeAsync(500);
        expect(loadButton().text()).toBe('Load Model');

        wrapper!.unmount();
        wrapper = undefined;
        expect(emitter.all.get('EmbeddingModelOptions#updateBtnTitle')).toEqual([other]);
        expect(emitter.all.get('modelOptions#forceReload')).toEqual([]);
    });
});

describe('the options of a server', () => {
    it('shows and saves them, and keeps the dimensions a whole number', async () => {
        useEmbeddingStore().isLocal = false;
        await show();
        for(const [id, value] of [['url', 'http://vec'], ['apiKey', 'k'], ['remoteModel', 'm'], ['dimensions', '768'], ['queryPrefix', 'q: '], ['documentPrefix', '']]) {
            await set(`Embedding-${id}`, value);
        }
        const all = { url: 'http://vec', api_key: 'k', model: 'm', dimensions: 768, queryPrefix: 'q: ', documentPrefix: '' };
        expect(stored('EmbeddingRemoteOptions')).toEqual(all);
        for(const bad of ['', '0', '1.5']) {
            await set('Embedding-dimensions', bad);
            expect(stored('EmbeddingRemoteOptions').dimensions).toBe(384);
        }
    });

    it('is switched to and back, freeing the model that is left', async () => {
        const store = useEmbeddingStore();
        await store.requestModelLoad();
        worker.reply({ jobType: 'updateBtnTitle' });
        await show();
        const toggle = async () => { await wrapper!.find('.switch-panel-ball').trigger('click'); await flushPromises(); };

        await toggle();
        expect(store.isLocal).toBe(false);
        expect(worker.posted.at(-1)).toEqual({ jobType: 'reset' });
        expect(localStorage.getItem('FlowerEvolverEmbeddingIsLocal')).toBe('false');
        expect(wrapper!.find('#Embedding-url').exists()).toBe(true);

        store.isModelLoaded = true;
        await toggle();
        expect(store.isLocal).toBe(true);
        expect(store.hasModelLoaded).toBe(false);
    });
});

describe('what is shared by both', () => {
    it.each([
        ['0.55', 0.55], ['3', 1], ['-1', 0], ['', 0.8],
    ])('keeps a threshold of "%s" as %d and says there is something to save', async (typed, kept) => {
        await show();
        await set('Embedding-threshold', typed);
        expect(wrapper!.emitted('update:threshold')?.at(-1)).toEqual([kept]);
        expect(wrapper!.emitted('change')).toHaveLength(1);
    });

    it.each([
        ['5', 5], ['2.7', 2], ['0', ''], ['', ''],
    ])('keeps "%s" max results as %j', async (typed, kept) => {
        await show({ maxResults: 9 });
        await set('Embedding-maxResults', typed);
        expect(wrapper!.emitted('update:maxResults')?.at(-1)).toEqual([kept]);
        expect(wrapper!.emitted('change')).toHaveLength(1);
    });

    it('forgets the cached vectors', async () => {
        const store = useEmbeddingStore();
        await store.vectors.putMany([{ key: 'k', textHash: 'h', configId: 'c', dimensions: 1, vector: new Float32Array([1]), createdAt: 1 }]);
        await show();
        const button = wrapper!.find('[data-testid="forget-vectors"]');
        await button.trigger('click');
        await flushPromises();
        expect(await store.vectors.count()).toBe(0);
        expect(button.attributes('disabled')).toBeDefined();
    });
});
