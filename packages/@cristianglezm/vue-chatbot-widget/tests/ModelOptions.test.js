import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { mountWithPinia } from './helpers/mountWithPinia';
import { createPinia, setActivePinia } from 'pinia';
import mitt from 'mitt';

vi.mock('@huggingface/transformers', () => ({
    pipeline: vi.fn(), env: {}, TextStreamer: class {}, InterruptableStoppingCriteria: class { interrupt(){} }, mean_pooling: vi.fn(), RawAudio: class {},
}));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));
// jsdom has no Cache Storage
vi.mock('../src/stores/CacheManager', () => ({
    CacheManager: class { reload() {} size() { return 0; } hasFiles() { return false; } },
}));

// The test files share one module registry (isolate: false). The components are imported after a reset, so they are
// bound to the mocks of THIS file, not to the ones of a file that ran before.
const components = {};
const modules = {};
beforeAll(async () => {
    vi.resetModules();
    modules.catalog = await import('../src/services/modelCatalog');
    modules.store = await import('../src/stores/ChatBotStore');
    components.ChatBotModelOptions = (await import('../src/components/ChatBotModelOptions.vue')).default;
    components.KokoroModelOptions = (await import('../src/components/KokoroModelOptions.vue')).default;
});

describe.each([
    ['ChatBotModelOptions', 'ChatBotWidget#loadChatBotModel'],
    ['KokoroModelOptions', 'ChatBotWidget#loadKokoroModel'],
])('%s: the load button', (name, LOAD) => {
    let emitter, loads, wrapper, Component;
    const click = async () => {
        await wrapper.find('button.safe-button').trigger('click');
    };

    beforeEach(() => {
        Component = components[name];
        setActivePinia(createPinia());
        emitter = mitt();
        loads = [];
        emitter.on(LOAD, (payload) => loads.push(payload));
        wrapper = mountWithPinia(Component, { props: { emitter }, global: { plugins: [] } });
    });

    it('asks to load the model', async () => {
        await click();
        expect(loads).toHaveLength(1);
    });

    it('does not force a reload by default', async () => {
        await click();
        expect(loads[0]).toEqual({ force: false });
    });

    // the cache of the loaded model was deleted: same options, but it has to be downloaded again
    it('forces the reload after the cache of the model was deleted', async () => {
        emitter.emit('modelOptions#forceReload');
        await click();
        expect(loads[0]).toEqual({ force: true });
    });

    it('only the first load after that is forced', async () => {
        emitter.emit('modelOptions#forceReload');
        await click();
        await click();
        expect(loads.map((l) => l.force)).toEqual([true, false]);
    });
});

describe('ChatBotModelOptions: which model', () => {
    const SMOL = 'HuggingFaceTB/SmolLM2-135M-Instruct';
    const QWEN = 'onnx-community/Qwen3-0.6B-ONNX';
    const GREEDY = { max_tokens: 256, temperature: 0, top_k: 50, top_p: 1, repeat_penalty: 1 };
    let wrapper, store;

    // a panel of an app that gave `models` (the base selection when it gave none), with what the person had saved
    const panel = (models, saved = {}) => {
        localStorage.clear();
        if(saved.modelOptions){
            localStorage.setItem('FlowerEvolverChatBotModelOptions', JSON.stringify(saved.modelOptions));
        }
        const pinia = createPinia();
        if(models !== undefined){
            modules.catalog.registerModels(pinia, models);
        }
        setActivePinia(pinia);
        store = modules.store.useChatBotStore(pinia);
        wrapper = mountWithPinia(components.ChatBotModelOptions, { props: { emitter: mitt() }, global: { plugins: [] } });
        return wrapper;
    };
    const field = () => wrapper.find('#chatbot-model-id');
    const options = () => wrapper.findAll('#chatbot-model-id option').map((o) => [o.element.value, o.text()]);

    it('on the Hugging Face host with the base selection: a select of those models, with the one that is chosen', () => {
        panel();
        expect(field().element.tagName).toBe('SELECT');
        expect(options()).toEqual([
            [SMOL, 'SmolLM2 135M (default)'],
            [QWEN, 'Qwen3 0.6B (thinks)'],
        ]);
        expect(field().element.value).toBe(SMOL);
    });

    it('choosing a model sets it with its dtype and how it generates, saves them, and shows the dtype', async () => {
        panel();
        await field().setValue(QWEN);
        expect(store.modelOptions).toMatchObject({ host: 'huggingface', model: QWEN, dtype: 'q8' });
        expect(store.generationOptions).toMatchObject({ temperature: 0.6, top_p: 0.95, top_k: 20 });
        expect(store.generationOptions.max_tokens).toBeGreaterThanOrEqual(1024);
        expect(JSON.parse(localStorage.getItem('FlowerEvolverChatBotModelOptions')).model).toBe(QWEN);
        expect(JSON.parse(localStorage.getItem('FlowerEvolverChatBotGenerationOptions')).temperature).toBe(0.6);
        expect(wrapper.find('#chatbot-quant-select-dtype').element.value).toBe('q8');
    });

    it('choosing the model that generates greedily again gives that back', async () => {
        panel();
        await field().setValue(QWEN);
        await field().setValue(SMOL);
        expect(store.modelOptions.model).toBe(SMOL);
        expect(store.generationOptions).toEqual(GREEDY);
    });

    it('a change of another option does not take the model away (it used to be put back to the default)', async () => {
        panel(undefined, { modelOptions: { host: 'huggingface', model: QWEN, dtype: 'q4' } });
        await wrapper.find('#chatbot-quant-select-dtype').setValue('q8');
        expect(store.modelOptions).toMatchObject({ model: QWEN, dtype: 'q8' });
        expect(field().element.value).toBe(QWEN);
    });

    it('a model that is not in the list, saved from the local host, is the first of the list when the host is the hub, with what suits it', async () => {
        panel([{ id: 'org/a', label: 'A', dtype: 'q8', generation: { max_tokens: 1500, temperature: 0.6 } }, { id: 'org/b' }],
            { modelOptions: { host: 'localhost', model: 'my/custom', dtype: 'q4' } });
        expect(field().element.tagName).toBe('INPUT');
        await wrapper.find('#chatbot-host-select').setValue('huggingface');
        expect(store.modelOptions).toMatchObject({ model: 'org/a', dtype: 'q8' });
        expect(store.generationOptions).toMatchObject({ max_tokens: 1500, temperature: 0.6 });
        expect(JSON.parse(localStorage.getItem('FlowerEvolverChatBotModelOptions'))).toMatchObject({ model: 'org/a', dtype: 'q8' });
        expect(JSON.parse(localStorage.getItem('FlowerEvolverChatBotGenerationOptions'))).toMatchObject({ max_tokens: 1500 });
        expect(field().element.tagName).toBe('SELECT');
        expect(field().element.value).toBe('org/a');
    });

    it('a label that is not given is the id', () => {
        panel([{ id: 'org/a', label: 'A' }, { id: 'org/b' }]);
        expect(options()).toEqual([['org/a', 'A'], ['org/b', 'org/b']]);
    });

    it('on the local host the model is typed, with a list or not, and what is typed is kept', async () => {
        panel(undefined, { modelOptions: { host: 'localhost', model: 'my/custom', dtype: 'q4' } });
        expect(field().element.tagName).toBe('INPUT');
        expect(field().element.disabled).toBe(false);
        await field().setValue('typed/model');
        expect(store.modelOptions.model).toBe('typed/model');
        expect(wrapper.findAll('#chatbot-model-id option')).toHaveLength(0);
    });

    it('with no models (an empty list) the model of the hub is fixed to the default, as it always was', async () => {
        panel([], { modelOptions: { host: 'huggingface', model: 'someone/else', dtype: 'q4' } });
        expect(field().element.tagName).toBe('INPUT');
        expect(field().element.disabled).toBe(true);
        await wrapper.find('#chatbot-quant-select-dtype').setValue('q8');
        expect(store.modelOptions.model).toBe(SMOL);
    });

    it('with one model there is nothing to choose: it is the model, shown and fixed', async () => {
        panel([{ id: 'org/only', label: 'The only one' }]);
        expect(field().element.tagName).toBe('INPUT');
        expect(field().element.disabled).toBe(true);
        await wrapper.find('#chatbot-quant-select-dtype').setValue('q8');
        expect(store.modelOptions.model).toBe('org/only');
        expect(field().element.value).toBe('org/only');
    });

    it('the options of the model that are not in the form are not touched: the host and the device stay', async () => {
        panel();
        await wrapper.find('#chatbot-device-cpu').setValue();
        await field().setValue(QWEN);
        expect(store.modelOptions).toMatchObject({ host: 'huggingface', device: 'CPU' });
    });
});
