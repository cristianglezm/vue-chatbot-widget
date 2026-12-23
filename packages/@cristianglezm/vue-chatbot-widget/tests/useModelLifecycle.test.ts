import { describe, it, expect, vi, afterEach } from 'vitest';
import mitt from 'mitt';
import { reactive } from 'vue';
import { useModelLifecycle } from '../src/composables/useModelLifecycle';
import { useListeners } from '../src/composables/useListeners';

afterEach(() => { vi.useRealTimers(); });

const fakeStore = (isLocal: boolean, hasModelLoaded: boolean) => ({
    isLocal, hasModelLoaded,
    saveIsLocal: vi.fn(), requestReset: vi.fn(), requestModelLoad: vi.fn(),
});

const make = ({ chat = fakeStore(true, false), voice = fakeStore(true, false), generateSpeech = false } = {}) => {
    const emitter = mitt<Record<string, unknown>>();
    const emitted: Array<[string, unknown]> = [];
    emitter.on('*', (type, payload) => emitted.push([String(type), payload]));
    const embeddings = { requestModelLoad: vi.fn(async () => {}), isReady: false, isLocal: true };
    const wanted = { embeddings: false };
    const { listen, later, dispose } = useListeners();
    const api = useModelLifecycle({
        emitter,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        chatBotStore: chat as any, kokoroStore: voice as any,
        options: { generateSpeech }, embeddingStore: embeddings, embeddingsNeeded: () => wanted.embeddings, listen, later,
    });
    return { api, emitter, emitted, chat, voice, embeddings, wanted, dispose };
};

describe('useModelLifecycle', () => {
    describe('the chat changes to a server', () => {
        it('resets the model of the browser that is loaded, and saves the choice', () => {
            const { api, chat, emitted } = make({ chat: fakeStore(true, true) });
            api.togglePanelLLM();
            expect(chat.requestReset).toHaveBeenCalledOnce();
            expect(chat.isLocal).toBe(false);
            expect(chat.saveIsLocal).toHaveBeenCalledOnce();
            expect(emitted.filter(([t]) => t === 'ChatBotWidget#loadChatBotModel')).toEqual([]);
        });

        it('has nothing to reset when the model of the browser was not loaded', () => {
            const { api, chat } = make({ chat: fakeStore(true, false) });
            api.togglePanelLLM();
            expect(chat.requestReset).not.toHaveBeenCalled();
            expect(chat.isLocal).toBe(false);
            expect(chat.saveIsLocal).toHaveBeenCalledOnce();
        });

        it('resets the model before the choice changes, a store that is not local ignores a reset', () => {
            const chat = fakeStore(true, true);
            let wasLocal: boolean | undefined;
            chat.requestReset.mockImplementation(() => { wasLocal = chat.isLocal; });
            make({ chat }).api.togglePanelLLM();
            expect(wasLocal).toBe(true);
        });
    });

    describe('the chat changes back to the browser', () => {
        it('loads the model again only if one was loaded', () => {
            const { api, chat, emitted } = make({ chat: fakeStore(false, true) });
            api.togglePanelLLM();
            expect(chat.isLocal).toBe(true);
            expect(emitted).toContainEqual(['ChatBotWidget#loadChatBotModel', undefined]);
            expect(chat.requestReset).not.toHaveBeenCalled();
        });

        it('does not make the person download a model that they did not ask for', () => {
            const { api, emitted } = make({ chat: fakeStore(false, false) });
            api.togglePanelLLM();
            expect(emitted).toEqual([]);
        });
    });

    describe('the embeddings', () => {
        it('are loaded through the progress dialog when the app or their options ask', () => {
            vi.useFakeTimers();
            const { api, emitter, emitted, chat, embeddings } = make();
            api.listenForLoads();
            emitter.emit('ChatBotWidget#loadEmbeddingModel', { force: true });
            vi.advanceTimersByTime(2000);
            const request = emitted.find(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')![1] as { title: string; onLoad: () => Promise<void> };
            expect(request.title).toBe('downloading or loading embeddings model');
            request.onLoad();
            expect(embeddings.requestModelLoad).toHaveBeenCalledWith(true);
            expect(chat.requestModelLoad).not.toHaveBeenCalled();
            vi.useRealTimers();
        });
    });

    describe('a load that is asked of a server', () => {
        it.each(['ChatBot', 'Kokoro', 'Embedding'])('opens no progress dialog for %s: it would never be told that it is over', (name) => {
            vi.useFakeTimers();
            const { api, emitter, emitted, chat, voice, embeddings } = make({ chat: fakeStore(false, false), voice: fakeStore(false, false) });
            embeddings.isLocal = false;
            api.listenForLoads();
            emitter.emit(`ChatBotWidget#load${name}Model`, { force: true });
            vi.advanceTimersByTime(2000);
            const asked = { ChatBot: chat, Kokoro: voice, Embedding: embeddings }[name]!.requestModelLoad;
            expect(asked).toHaveBeenCalledExactlyOnceWith(true);
            expect(emitted.filter(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')).toEqual([]);
            vi.useRealTimers();
        });
    });

    describe('the dot, when the chat needs embeddings', () => {
        const LOADS = ['ChatBotWidget#loadChatBotModel', 'ChatBotWidget#loadEmbeddingModel'];
        const loads = (emitted: Array<[string, unknown]>) => emitted.map(([t]) => t).filter((t) => LOADS.includes(t));
        const with_ = (chat: ReturnType<typeof fakeStore>) => {
            const m = make({ chat });
            m.wanted.embeddings = true;
            return m;
        };

        it('loads them after the chat model is ready, once', () => {
            const { api, emitted } = with_(fakeStore(true, false));
            api.loadChatBot();
            expect(loads(emitted)).toEqual(['ChatBotWidget#loadChatBotModel']);
            api.onChatReady();
            api.onChatReady();
            expect(loads(emitted)).toEqual(LOADS);
        });

        it.each([['a chat model that is loaded', fakeStore(true, true)], ['a chat server', fakeStore(false, false)]])('loads them at once with %s', (_name, chat) => {
            const { api, emitted } = with_(chat);
            api.loadChatBot();
            expect(loads(emitted)).toEqual(['ChatBotWidget#loadEmbeddingModel']);
        });

        it('loads nothing when the chat model is ready without a click', () => {
            const { api, emitted } = with_(fakeStore(true, true));
            api.onChatReady();
            expect(loads(emitted)).toEqual([]);
        });

        it('is green only when they are loaded too', () => {
            const missing = with_(fakeStore(true, true));
            expect(missing.api.isChatBotOnline.value).toBe(false);
            const ready = with_(fakeStore(true, true));
            ready.embeddings.isReady = true;
            expect(ready.api.isChatBotOnline.value).toBe(true);
            ready.api.loadChatBot();
            expect(loads(ready.emitted)).toEqual([]);
        });
    });

    describe('the voice', () => {
        it('goes to a server resetting the model of the browser that was loaded', () => {
            const { api, voice } = make({ voice: fakeStore(true, true) });
            api.togglePanelKokoro();
            expect(voice.requestReset).toHaveBeenCalledOnce();
            expect(voice.isLocal).toBe(false);
            expect(voice.saveIsLocal).toHaveBeenCalledOnce();
        });

        it('comes back loading the model if it was loaded, and not if it was not', () => {
            const loaded = make({ voice: fakeStore(false, true) });
            loaded.api.togglePanelKokoro();
            expect(loaded.emitted).toEqual([['ChatBotWidget#loadKokoroModel', undefined]]);
            const not = make({ voice: fakeStore(false, false) });
            not.api.togglePanelKokoro();
            expect(not.emitted).toEqual([]);
            expect(not.voice.isLocal).toBe(true);
        });

        it('does not touch the chat', () => {
            const { api, chat } = make({ voice: fakeStore(true, true) });
            api.togglePanelKokoro();
            expect(chat.saveIsLocal).not.toHaveBeenCalled();
            expect(chat.requestReset).not.toHaveBeenCalled();
        });
    });

    describe('load', () => {
        it('a model of the browser goes through the dialog of the app, once', () => {
            const { api, emitted, chat } = make();
            api.loadChatBot();
            expect(emitted).toEqual([['ChatBotWidget#loadChatBotModel', undefined]]);
            expect(chat.requestModelLoad).not.toHaveBeenCalled();
        });

        it('one that is loaded is not loaded again', () => {
            const { api, emitted } = make({ chat: fakeStore(true, true) });
            api.loadChatBot();
            expect(emitted).toEqual([]);
        });

        it('a server is told to load', () => {
            const { api, chat, emitted } = make({ chat: fakeStore(false, false) });
            api.loadChatBot();
            expect(chat.requestModelLoad).toHaveBeenCalledOnce();
            expect(emitted).toEqual([]);
        });

        it('the voice is loaded with the chat when the person wants speech and it is not loaded', () => {
            const { api, voice } = make({ generateSpeech: true });
            api.loadChatBot();
            expect(voice.requestModelLoad).toHaveBeenCalledOnce();
        });

        it.each([
            ['the person does not want speech', { generateSpeech: false, voice: fakeStore(true, false) }],
            ['the voice is loaded', { generateSpeech: true, voice: fakeStore(true, true) }],
        ])('the voice is not loaded when %s', (_, opts) => {
            const { api, voice } = make(opts);
            api.loadChatBot();
            expect(voice.requestModelLoad).not.toHaveBeenCalled();
        });
    });

    describe('what the app asks for', () => {
        it('a load of the chat model asks for the progress dialog after a moment, and the dialog calls back to load it', () => {
            vi.useFakeTimers();
            const { api, emitter, emitted, chat } = make();
            api.listenForLoads();
            emitter.emit('ChatBotWidget#loadChatBotModel');
            expect(emitted.filter(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')).toEqual([]);
            vi.advanceTimersByTime(1999);
            expect(emitted.filter(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')).toEqual([]);
            vi.advanceTimersByTime(1);
            const request = emitted.find(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')![1] as { status: string; title: string; onLoad: () => Promise<void> };
            expect([request.status, request.title]).toEqual(['setup', 'downloading or loading chatbot model']);
            expect(chat.requestModelLoad).not.toHaveBeenCalled();
            request.onLoad();
            expect(chat.requestModelLoad).toHaveBeenCalledWith(false);
        });

        it('the voice has its own title and loads the voice', () => {
            vi.useFakeTimers();
            const { api, emitter, emitted, chat, voice } = make();
            api.listenForLoads();
            emitter.emit('ChatBotWidget#loadKokoroModel');
            vi.advanceTimersByTime(2000);
            const request = emitted.find(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')![1] as { title: string; onLoad: () => Promise<void> };
            expect(request.title).toBe('downloading or loading Kokoro model');
            request.onLoad();
            expect(voice.requestModelLoad).toHaveBeenCalledWith(false);
            expect(chat.requestModelLoad).not.toHaveBeenCalled();
        });

        it.each([
            ['ChatBotWidget#loadChatBotModel', 'chat'],
            ['ChatBotWidget#loadKokoroModel', 'voice'],
        ])('%s with force loads it again over the cache, and only force: true is force', (event, which) => {
            vi.useFakeTimers();
            const m = make();
            m.api.listenForLoads();
            const store = which === 'chat' ? m.chat : m.voice;
            m.emitter.emit(event, { force: true });
            m.emitter.emit(event, { force: 'yes' });
            m.emitter.emit(event, {});
            vi.advanceTimersByTime(2000);
            const requests = m.emitted.filter(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')
                .map(([, r]) => r as { onLoad: () => Promise<void> });
            expect(requests).toHaveLength(3);
            requests.forEach((r) => r.onLoad());
            expect(store.requestModelLoad.mock.calls).toEqual([[true], [false], [false]]);
        });

        it('stops listening and the pending dialog is not asked for when the widget goes', () => {
            vi.useFakeTimers();
            const { api, emitter, emitted, dispose } = make();
            api.listenForLoads();
            emitter.emit('ChatBotWidget#loadChatBotModel');
            dispose();
            emitter.emit('ChatBotWidget#loadKokoroModel');
            vi.advanceTimersByTime(5000);
            expect(emitted.filter(([t]) => t === 'ChatBotWidget#requestMultiProgressBar')).toEqual([]);
        });
    });

    it('the chat is online when its model is loaded, and follows it', () => {
        const chat = reactive(fakeStore(true, false));
        const { api } = make({ chat });
        expect(api.isChatBotOnline.value).toBe(false);
        chat.hasModelLoaded = true;
        expect(api.isChatBotOnline.value).toBe(true);
    });
});
