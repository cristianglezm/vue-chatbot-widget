import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@huggingface/transformers', () => ({
    pipeline: vi.fn(), env: {}, TextStreamer: class {}, InterruptableStoppingCriteria: class { interrupt(){} }, mean_pooling: vi.fn(), RawAudio: class {},
}));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));

let initStores, useChatBotStore, BASE_CHAT_MODELS, STORAGE_KEY_CHATBOT_MODEL_OPTIONS, STORAGE_KEY_CHATBOT_GENERATION_OPTIONS;
beforeAll(async () => {
    vi.resetModules();
    ({ initStores } = await import('../src/plugin'));
    ({ BASE_CHAT_MODELS } = await import('../src/services/modelCatalog'));
    ({ useChatBotStore, STORAGE_KEY_CHATBOT_MODEL_OPTIONS, STORAGE_KEY_CHATBOT_GENERATION_OPTIONS } = await import('../src/stores/ChatBotStore'));
});

const GREEDY = { max_tokens: 256, temperature: 0, top_k: 50, top_p: 1, repeat_penalty: 1 };
const storeWith = (options = {}) => {
    const pinia = initStores({ pinia: createPinia(), ...options });
    setActivePinia(pinia);
    return useChatBotStore(pinia);
};
const saved = (key) => JSON.parse(localStorage.getItem(key));

describe('the models of the plugin', () => {
    beforeEach(() => localStorage.clear());

    it('are the base selection when the app gives none', () => {
        expect(storeWith().models).toEqual(BASE_CHAT_MODELS);
    });

    it('are the list that the app gives, which can be empty (then the model stays fixed)', () => {
        expect(storeWith({ models: [{ id: 'org/one' }, { id: 'org/two' }] }).models).toEqual([{ id: 'org/one' }, { id: 'org/two' }]);
        expect(storeWith({ models: [] }).models).toEqual([]);
    });

    it('are not a state that is saved: what is saved are the options, and the list is the app\'s every time', () => {
        const store = storeWith({ models: [{ id: 'org/one' }] });
        expect(store.models).toEqual([{ id: 'org/one' }]);
        expect(Object.keys(localStorage).join()).not.toMatch(/models/i);
    });
});

describe('selecting a model', () => {
    beforeEach(() => localStorage.clear());
    const list = [
        { id: 'org/plain', label: 'Plain' },
        { id: 'org/thinker', label: 'Thinker', dtype: 'q8', generation: { max_tokens: 2048, temperature: 0.6, top_k: 20 } },
    ];

    it('sets the model, its dtype and how it generates, and saves them', async () => {
        const store = storeWith({ models: list });
        expect(await store.selectModel('org/thinker')).toBe(true);
        expect(store.modelOptions).toMatchObject({ model: 'org/thinker', dtype: 'q8' });
        expect(store.generationOptions).toEqual({ ...GREEDY, max_tokens: 2048, temperature: 0.6, top_k: 20 });
        expect(saved(STORAGE_KEY_CHATBOT_MODEL_OPTIONS)).toMatchObject({ model: 'org/thinker', dtype: 'q8' });
        expect(saved(STORAGE_KEY_CHATBOT_GENERATION_OPTIONS)).toEqual({ ...GREEDY, max_tokens: 2048, temperature: 0.6, top_k: 20 });
    });

    it('a model with no dtype leaves the one that was chosen, and one with no generation is how the browser always generated', async () => {
        const store = storeWith({ models: list });
        await store.selectModel('org/thinker');
        store.modelOptions.dtype = 'fp16';
        await store.selectModel('org/plain');
        expect(store.modelOptions).toMatchObject({ model: 'org/plain', dtype: 'fp16' });
        expect(store.generationOptions).toEqual(GREEDY);
        expect(saved(STORAGE_KEY_CHATBOT_GENERATION_OPTIONS)).toEqual(GREEDY);
    });

    it('a model that is not in the list is not selected: nothing changes, nothing is saved', async () => {
        const store = storeWith({ models: list });
        const before = JSON.stringify([store.modelOptions, store.generationOptions]);
        expect(await store.selectModel('org/unknown')).toBe(false);
        expect(await store.selectModel('')).toBe(false);
        expect(JSON.stringify([store.modelOptions, store.generationOptions])).toBe(before);
        expect(localStorage.length).toBe(0);
    });

    it('does not touch the host, the device or the options of a server', async () => {
        const store = storeWith({ models: list });
        store.modelOptions.host = 'localhost';
        store.modelOptions.device = 'GPU';
        store.remoteOptions.temperature = 0.1;
        await store.selectModel('org/thinker');
        expect(store.modelOptions).toMatchObject({ host: 'localhost', device: 'GPU' });
        expect(store.remoteOptions.temperature).toBe(0.1);
    });

    it('is the generation of that model and not what was left of the one before', async () => {
        const store = storeWith({ models: list });
        await store.selectModel('org/thinker');
        await store.selectModel('org/thinker');
        expect(store.generationOptions).toEqual({ ...GREEDY, max_tokens: 2048, temperature: 0.6, top_k: 20 });
        store.generationOptions.max_tokens = 5;
        await store.selectModel('org/thinker');
        expect(store.generationOptions.max_tokens).toBe(2048);
    });
});

describe('a model that was saved and the list of the app', () => {
    beforeEach(() => localStorage.clear());
    const list = [
        { id: 'org/first', dtype: 'q8', generation: { max_tokens: 1500, temperature: 0.6 } },
        { id: 'org/second' },
    ];
    const save = (options) => localStorage.setItem(STORAGE_KEY_CHATBOT_MODEL_OPTIONS, JSON.stringify(options));

    it('on the hub, a saved model that is not in the list is the first of it, with its dtype and its generation', () => {
        save({ host: 'huggingface', model: 'someone/else', dtype: 'fp16', device: 'GPU' });
        const store = storeWith({ models: list });
        expect(store.modelOptions).toMatchObject({ host: 'huggingface', model: 'org/first', dtype: 'q8', device: 'GPU' });
        expect(store.generationOptions).toEqual({ ...GREEDY, max_tokens: 1500, temperature: 0.6 });
    });

    it('a saved model that is in the list is kept, with what was saved with it', () => {
        save({ host: 'huggingface', model: 'org/second', dtype: 'fp16' });
        localStorage.setItem(STORAGE_KEY_CHATBOT_GENERATION_OPTIONS, JSON.stringify({ max_tokens: 99 }));
        const store = storeWith({ models: list });
        expect(store.modelOptions).toMatchObject({ model: 'org/second', dtype: 'fp16' });
        expect(store.generationOptions.max_tokens).toBe(99);
    });

    it('on the local host any model is the person\'s: nothing is replaced', () => {
        save({ host: 'localhost', model: 'my/custom', dtype: 'q4' });
        expect(storeWith({ models: list }).modelOptions).toMatchObject({ host: 'localhost', model: 'my/custom' });
    });

    it('with no models (an empty list) nothing is replaced: the model is as it was saved', () => {
        save({ host: 'huggingface', model: 'someone/else', dtype: 'q4' });
        expect(storeWith({ models: [] }).modelOptions.model).toBe('someone/else');
    });

    it('with the base selection and nothing saved, the model is the one that the widget always started with', () => {
        const store = storeWith();
        expect(store.modelOptions).toMatchObject({ host: 'huggingface', model: 'HuggingFaceTB/SmolLM2-135M-Instruct', dtype: 'q4' });
        expect(store.generationOptions).toEqual(GREEDY);
    });

    it('what the start replaced is not saved until something is: opening the page does not write', () => {
        save({ host: 'huggingface', model: 'someone/else', dtype: 'q4' });
        storeWith({ models: list });
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY_CHATBOT_MODEL_OPTIONS)).model).toBe('someone/else');
    });
});

