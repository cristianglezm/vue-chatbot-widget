import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { shallowMount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { useWidgetHarness, OPTIONS_KEY, UI_STUBS } from './helpers/widgetHarness';

vi.mock('@huggingface/transformers', () => ({
    pipeline: vi.fn(), env: {}, TextStreamer: class {}, InterruptableStoppingCriteria: class { interrupt(){} }, mean_pooling: vi.fn(), RawAudio: class {},
}));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));

const DEFAULT_WIDGET_OPTIONS = { generateSpeech: false, useEmbeddings: true, threshold: 0.8 };
const quota = () => { throw new DOMException('the quota is exceeded', 'QuotaExceededError'); };

describe('what the widget saves: the storage can be wrong, full or blocked', () => {
    const h = useWidgetHarness();
    afterEach(() => vi.restoreAllMocks());

    // a widget that reads the options that are in the storage now (the harness writes its own)
    const mountSaved = async (text) => {
        localStorage.setItem(OPTIONS_KEY, text);
        const errors = [];
        const wrapper = shallowMount(h.ChatBotWidget, {
            props: { emitter: h.emitter, greetings: 'Hello' }, attachTo: document.body,
            global: { stubs: UI_STUBS, config: { errorHandler: (e) => errors.push(e) } },
        });
        h.wrappers.push(wrapper);
        vi.advanceTimersByTime(60);
        await nextTick();
        return { wrapper, errors };
    };
    const checked = (wrapper, id) => wrapper.find(`#${id}`).element.checked;

    describe('the options of the widget that cannot be used', () => {
        it.each([['is not json', '{nope'], ['is null', 'null'], ['is a list', '[1,2]'], ['is a text', '"x"'], ['is empty', '']])(
            'a save that %s is the defaults, and the widget starts', async (_n, text) => {
                const { wrapper, errors } = await mountSaved(text);
                expect(errors).toEqual([]);
                expect(checked(wrapper, 'generateSpeech')).toBe(DEFAULT_WIDGET_OPTIONS.generateSpeech);
                expect(checked(wrapper, 'useEmbeddings')).toBe(DEFAULT_WIDGET_OPTIONS.useEmbeddings);
            });

        it('a save from an older version that lacks a field has the default of it', async () => {
            const { wrapper } = await mountSaved(JSON.stringify({ generateSpeech: true }));
            expect(checked(wrapper, 'generateSpeech')).toBe(true);
            expect(checked(wrapper, 'useEmbeddings')).toBe(true);
        });

        it('what was saved wins, also a false', async () => {
            const { wrapper } = await mountSaved(JSON.stringify({ generateSpeech: true, useEmbeddings: false, threshold: 0.5 }));
            expect(checked(wrapper, 'generateSpeech')).toBe(true);
            expect(checked(wrapper, 'useEmbeddings')).toBe(false);
        });
    });

    describe('a storage that is full or blocked', () => {
        it.each([
            ['saveModelOptions', 'modelOptions'], ['saveRemoteOptions', 'remoteOptions'],
            ['saveGenerationOptions', 'generationOptions'], ['saveIsLocal', 'isLocal'],
        ])('the chat store: %s does not fail, and what is in memory stays', async (action, field) => {
            const before = JSON.stringify(h.chatStore[field]);
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quota);
            await expect(h.chatStore[action]()).resolves.toBeUndefined();
            expect(JSON.stringify(h.chatStore[field])).toBe(before);
        });

        it.each([['saveModelOptions'], ['saveRemoteOptions'], ['saveIsLocal']])('the voice store: %s does not fail', async (action) => {
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quota);
            await expect(h.kokoroStore[action]()).resolves.toBeUndefined();
        });

        it('a change of an option of the widget does not throw to the page', async () => {
            const wrapper = await h.mountWidget();
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quota);
            await wrapper.find('#generateSpeech').setValue(true);
            expect(wrapper.errors).toEqual([]);
            expect(wrapper.find('#generateSpeech').element.checked).toBe(true);
        });

        it('a storage that cannot even be read gives the widget its defaults', async () => {
            vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
            const errors = [];
            const wrapper = shallowMount(h.ChatBotWidget, {
                props: { emitter: h.emitter }, attachTo: document.body,
                global: { stubs: UI_STUBS, config: { errorHandler: (e) => errors.push(e) } },
            });
            h.wrappers.push(wrapper);
            await nextTick();
            expect(errors).toEqual([]);
            expect(checked(wrapper, 'useEmbeddings')).toBe(true);
        });
    });
});

describe('the prefix of the keys', () => {
    const h = useWidgetHarness();
    let initStores, useChatBotStore, useKokoroStore;
    beforeAll(async () => {
        ({ initStores } = await import('../src/plugin'));
        ({ useChatBotStore } = await import('../src/stores/ChatBotStore'));
        ({ useKokoroStore } = await import('../src/stores/KokoroStore'));
    });

    // `initStores` is the one place that is told the prefix, as an app would
    const storesWith = (options = {}) => {
        // no models: these tests are about the keys, and on the hub a saved model that the list does not have is replaced (tests of the models)
        const pinia = initStores({ pinia: h.createPinia(), models: [], ...options });
        h.setActivePinia(pinia);
        return { pinia, chat: useChatBotStore(pinia), kokoro: useKokoroStore(pinia) };
    };

    it('is FlowerEvolver without one: the keys that the widget has always had', async () => {
        localStorage.setItem('FlowerEvolverChatBotModelOptions', JSON.stringify({ model: 'saved/chat' }));
        localStorage.setItem('FlowerEvolverKokoroIsLocal', 'false');
        const { chat, kokoro } = storesWith();
        expect(chat.modelOptions.model).toBe('saved/chat');
        expect(kokoro.isLocal).toBe(false);
        chat.modelOptions.model = 'other/chat';
        await chat.saveModelOptions();
        expect(JSON.parse(localStorage.getItem('FlowerEvolverChatBotModelOptions')).model).toBe('other/chat');
    });

    it('is the one that the app gives: every setting is read from and written to its own key, and not the others', async () => {
        const saved = (name, value) => localStorage.setItem(`Acme${name}`, JSON.stringify(value));
        saved('ChatBotModelOptions', { model: 'acme/chat' });
        saved('ChatBotRemoteOptions', { url: 'http://acme-chat' });
        saved('ChatBotGenerationOptions', { temperature: 0.9 });
        saved('ChatBotIsLocal', false);
        saved('KokoroModelOptions', { voice: 'acme_voice' });
        saved('KokoroRemoteOptions', { url: 'http://acme-voice' });
        saved('KokoroIsLocal', false);
        localStorage.setItem('FlowerEvolverChatBotModelOptions', JSON.stringify({ model: 'not/this' }));
        localStorage.setItem('FlowerEvolverChatBotIsLocal', 'true');
        localStorage.setItem('FlowerEvolverKokoroModelOptions', JSON.stringify({ voice: 'not_this' }));

        const { chat, kokoro } = storesWith({ storagePrefix: 'Acme' });
        expect(chat.modelOptions.model).toBe('acme/chat');
        expect(chat.remoteOptions.url).toBe('http://acme-chat');
        expect(chat.generationOptions.temperature).toBe(0.9);
        expect(chat.isLocal).toBe(false);
        expect(kokoro.modelOptions.voice).toBe('acme_voice');
        expect(kokoro.remoteOptions.url).toBe('http://acme-voice');
        expect(kokoro.isLocal).toBe(false);

        const before = { ...localStorage };
        chat.modelOptions.model = 'acme/changed';
        chat.remoteOptions.url = 'http://changed-chat';
        chat.generationOptions.temperature = 0.3;
        chat.isLocal = true;
        kokoro.modelOptions.voice = 'changed_voice';
        kokoro.remoteOptions.url = 'http://changed-voice';
        kokoro.isLocal = true;
        await Promise.all([
            chat.saveModelOptions(), chat.saveRemoteOptions(), chat.saveGenerationOptions(), chat.saveIsLocal(),
            kokoro.saveModelOptions(), kokoro.saveRemoteOptions(), kokoro.saveIsLocal(),
        ]);
        const now = (name) => JSON.parse(localStorage.getItem(`Acme${name}`));
        expect(now('ChatBotModelOptions').model).toBe('acme/changed');
        expect(now('ChatBotRemoteOptions').url).toBe('http://changed-chat');
        expect(now('ChatBotGenerationOptions').temperature).toBe(0.3);
        expect(now('ChatBotIsLocal')).toBe(true);
        expect(now('KokoroModelOptions').voice).toBe('changed_voice');
        expect(now('KokoroRemoteOptions').url).toBe('http://changed-voice');
        expect(now('KokoroIsLocal')).toBe(true);
        // what is under the default prefix is not touched
        ['FlowerEvolverChatBotModelOptions', 'FlowerEvolverChatBotIsLocal', 'FlowerEvolverKokoroModelOptions'].forEach((k) => {
            expect(localStorage.getItem(k)).toBe(before[k]);
        });
        expect(Object.keys(localStorage).filter((k) => k.startsWith('FlowerEvolver')).sort()).toEqual([
            'FlowerEvolverChatBotIsLocal', 'FlowerEvolverChatBotModelOptions', 'FlowerEvolverKokoroModelOptions',
        ]);
    });

    it('two apps on a page with different prefixes do not read each other', async () => {
        localStorage.setItem('OneChatBotModelOptions', JSON.stringify({ model: 'one/chat' }));
        localStorage.setItem('TwoChatBotModelOptions', JSON.stringify({ model: 'two/chat' }));
        const one = storesWith({ storagePrefix: 'One' });
        const two = storesWith({ storagePrefix: 'Two' });
        expect(one.chat.modelOptions.model).toBe('one/chat');
        expect(two.chat.modelOptions.model).toBe('two/chat');
        one.chat.modelOptions.model = 'one/changed';
        await one.chat.saveModelOptions();
        expect(JSON.parse(localStorage.getItem('OneChatBotModelOptions')).model).toBe('one/changed');
        expect(JSON.parse(localStorage.getItem('TwoChatBotModelOptions')).model).toBe('two/chat');
    });

    it('the widget keeps its options under the key that it always had without a prefix, and under the prefix with one', async () => {
        const widgetWith = async (options) => {
            const { pinia, chat } = storesWith(options);
            h.chatStore = chat;
            const wrapper = shallowMount(h.ChatBotWidget, {
                props: { emitter: h.emitter }, attachTo: document.body, global: { stubs: UI_STUBS, plugins: [pinia] },
            });
            h.wrappers.push(wrapper);
            await nextTick();
            return wrapper;
        };
        localStorage.setItem(OPTIONS_KEY, JSON.stringify({ generateSpeech: true }));
        localStorage.setItem('AcmeWidgetOptions', JSON.stringify({ generateSpeech: false, useEmbeddings: false }));

        const plain = await widgetWith();
        expect(plain.find('#generateSpeech').element.checked).toBe(true);
        await plain.find('#generateSpeech').setValue(false);
        expect(JSON.parse(localStorage.getItem(OPTIONS_KEY)).generateSpeech).toBe(false);

        const acme = await widgetWith({ storagePrefix: 'Acme' });
        expect(acme.find('#useEmbeddings').element.checked).toBe(false);
        await acme.find('#generateSpeech').setValue(true);
        expect(JSON.parse(localStorage.getItem('AcmeWidgetOptions')).generateSpeech).toBe(true);
        expect(JSON.parse(localStorage.getItem(OPTIONS_KEY)).generateSpeech).toBe(false);
    });
});
