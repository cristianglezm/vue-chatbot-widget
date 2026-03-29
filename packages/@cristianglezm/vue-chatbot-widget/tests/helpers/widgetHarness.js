import { vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { shallowMount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { FakeWorker } from './FakeWorker';

// the small ui components are the markup of the options: a test that mounts the widget with shallowMount renders them (and the row
// that they are in), and the panels and modals stay stubs
export const UI_STUBS = { CheckboxField: false, DetailsPanel: false, ModalDialog: false, FieldRow: false, ChatInput: false, TypingIndicator: false, SafeButton: false, ChatMessage: false, MessageActions: false, ReasoningBlock: false, AudioPlayer: false, WidgetToolbar: false, ToolSteps: false, UnsafeButton: false, PlusMenu: false, FilesPanel: false };

export const OPTIONS_KEY = 'chatbotWidget#Options';

/**
 * The ChatBotWidget with the real stores, fake workers and its children stubbed.
 * Call it inside a describe. The test file must mock transformers.js and kokoro-js itself (vi.mock is hoisted per file):
 *   vi.mock('@huggingface/transformers', () => ({ pipeline: vi.fn(), env: {}, TextStreamer: class {}, mean_pooling: vi.fn(), RawAudio: class {} }));
 *   vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));
 * Everything the tests use is a property of the returned object, it is renewed before each test.
 */
export const useWidgetHarness = () => {
    const h = { wrappers: [] };

    // The test files share one module registry (isolate: false): the widget and the stores are imported after a reset,
    // so they are bound to the mocks of the test file and the test talks to the same stores the widget uses.
    beforeAll(async () => {
        vi.resetModules();
        ({ default: h.mitt } = await import('mitt'));
        const pinia = await import('pinia');
        h.createPinia = pinia.createPinia;
        h.setActivePinia = pinia.setActivePinia;
        h.stores = {
            ...await import('../../src/stores/ChatBotStore'),
            ...await import('../../src/stores/KokoroStore'),
            ...await import('../../src/stores/ErrorStore'),
            ...await import('../../src/stores/vectorStore'),
            ...await import('../../src/stores/EmbeddingStore'),
            ...await import('../../src/stores/UploadStore'),
        };
        h.ChatBotWidget = (await import('../../src/components/ChatBotWidget.vue')).default;
        // jsdom has none of these
        Element.prototype.scrollIntoView = vi.fn();
        HTMLDialogElement.prototype.showModal = vi.fn(function(){ this.setAttribute('open', ''); });
        HTMLDialogElement.prototype.close = vi.fn(function(){ this.removeAttribute('open'); this.dispatchEvent(new Event('close')); });
        HTMLMediaElement.prototype.play = vi.fn(async () => {});
        HTMLMediaElement.prototype.pause = vi.fn();
    });

    beforeEach(() => {
        vi.useFakeTimers();
        // without crypto.subtle the audio cache is keyed by the text: no real async hashing, microtasks are enough
        vi.stubGlobal('crypto', {});
        h.setActivePinia(h.createPinia());
        h.emitter = h.mitt();
        h.wrappers = [];
        h.answered = 0;
        h.chatStore = h.stores.useChatBotStore();
        h.kokoroStore = h.stores.useKokoroStore();
        h.errorStore = h.stores.useErrorStore();
        h.vector = h.stores.useVectorStore();
        h.embeddingStore = h.stores.useEmbeddingStore();
        h.stores.useUploadStore();
        h.chatbot = new FakeWorker();
        h.embedder = new FakeWorker();
        h.embeddingStore.wm.addWorker('embeddings', h.embedder);
        h.kokoro = new FakeWorker();
        // replaces the worker of the (module level) worker manager, its handlers stay
        h.chatStore.wm.addWorker('chatbot', h.chatbot);
        h.kokoroStore.wm.addWorker('kokoro', h.kokoro);
    });
    afterEach(() => h.wrappers.forEach((w) => w.unmount()));

    // `options` are the widget's saved options (localStorage), `props` its props
    h.mountWidget = async ({ options = {}, props = {}, loaded = true, plugins = [], stubs = {} } = {}) => {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify({ generateSpeech: false, useEmbeddings: false, threshold: 0.8, ...options }));
        const errors = [];
        const wrapper = shallowMount(h.ChatBotWidget, {
            props: { emitter: h.emitter, greetings: 'Hello, how can I help?', ...props },
            attachTo: document.body,
            global: { plugins, stubs: { ...UI_STUBS, ...stubs }, config: { errorHandler: (e) => errors.push(e) } },
        });
        wrapper.errors = errors;
        h.wrappers.push(wrapper);
        h.chatStore.isModelLoaded = loaded;
        vi.advanceTimersByTime(60); // the greeting is added after 50 ms
        await nextTick();
        return wrapper;
    };
    // loads the embedding model, as the red dot does: the vectors of the tools and documents are made then
    h.loadEmbeddings = async (vectorOf) => {
        await h.embeddingStore.requestModelLoad();
        h.embedder.reply({ jobType: 'updateBtnTitle', eventName: 'EmbeddingModelOptions#updateBtnTitle', event: '' });
        return h.embed(vectorOf);
    };
    h.open = (wrapper) => wrapper.find('.drop-menu').trigger('click');
    h.type = (wrapper, text) => wrapper.find('textarea').setValue(text);
    h.send = (wrapper) => wrapper.find('[aria-label="Send"]').trigger('click');
    h.sent = (worker, ...jobTypes) => worker.posted.filter((m) => jobTypes.includes(m.jobType));
    h.bubbles = (wrapper) => wrapper.findAll('.message-bubble').map((b) => b.text());
    h.busy = (wrapper) => wrapper.find('textarea').element.disabled;
    // answers what the embeddings worker was asked until it is asked no more: `vectorOf` says the vector of a text, by its
    // first numbers (the rest of the 384 are zeros). Gives back the texts, one list per request.
    h.embed = async (vectorOf = () => [1, 0]) => {
        const asked = [];
        for(let idle = 0; idle < 20; idle++){
            await vi.advanceTimersByTimeAsync(0);
            const next = h.sent(h.embedder, 'embed', 'rEmbed')[h.answered];
            if(next){
                h.answered++;
                idle = 0;
                asked.push(next.texts);
                const vectors = next.texts.map((text) => [...vectorOf(text), ...new Array(384).fill(0)].slice(0, 384));
                h.embedder.reply({ jobType: 'vectors', id: next.id, vectors });
            }
        }
        await nextTick();
        return asked;
    };

    return h;
};
