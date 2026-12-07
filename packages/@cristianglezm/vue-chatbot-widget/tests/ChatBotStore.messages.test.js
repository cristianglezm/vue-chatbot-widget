import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { freshStores } from './helpers/freshStores';
import { FakeWorker } from './helpers/FakeWorker';
import {
    STORAGE_KEY_CHATBOT_MODEL_OPTIONS,
    STORAGE_KEY_CHATBOT_REMOTE_OPTIONS,
    STORAGE_KEY_CHATBOT_IS_LOCAL,
    STORAGE_KEY_CHATBOT_GENERATION_OPTIONS,
} from '../src/stores/ChatBotStore';

vi.mock('@huggingface/transformers', () => ({ RawAudio: class RawAudio{} }));

const setup = async () => {
    const m = await freshStores();
    const store = m.useChatBotStore();
    const worker = new FakeWorker();
    store.registerWorker(() => worker);
    return { store, worker, m };
};

describe('ChatBotStore: messages', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => vi.useRealTimers());

    it('starts with an empty history', async () => {
        const { store } = await setup();
        expect(store.getChatHistory).toEqual([]);
        expect(store.getLastMessage()).toBeUndefined();
    });

    it('adds messages as { id, role, content }, in order', async () => {
        const { store } = await setup();
        await store.addMessage('user', 'hello');
        await store.addMessage('assistant', 'hi');
        expect(store.getChatHistory).toEqual([
            { id: expect.any(Number), role: 'user', content: 'hello' },
            { id: expect.any(Number), role: 'assistant', content: 'hi' },
        ]);
        expect(store.getLastMessage().content).toBe('hi');
    });

    it('clearMessages empties the history', async () => {
        const { store } = await setup();
        await store.addMessage('user', 'hello');
        await store.clearMessages();
        expect(store.getChatHistory).toEqual([]);
    });

    it('ids grow with time, regenerate relies on that order', async () => {
        vi.useFakeTimers();
        const { store } = await setup();
        await store.addMessage('user', 'a');
        vi.advanceTimersByTime(5);
        await store.addMessage('assistant', 'b');
        const [a, b] = store.getChatHistory;
        expect(b.id).toBeGreaterThan(a.id);
    });

    // B7: the id was Date.now() + 1, two messages added in the same millisecond got the same id
    it('every message has its own id, even when added in the same millisecond', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(1_700_000_000_000);
        const { store } = await setup();
        for(let i = 0; i < 50; i++){
            await store.addMessage('info', `m${i}`);
        }
        const ids = store.getChatHistory.map((m) => m.id);
        expect(new Set(ids).size).toBe(50);
        expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    });

    it('ids still follow the clock after a burst in the same millisecond', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(1_700_000_000_000);
        const { store } = await setup();
        for(let i = 0; i < 5; i++){
            await store.addMessage('info', 'burst');
        }
        vi.advanceTimersByTime(10_000);
        await store.addMessage('user', 'later');
        const ids = store.getChatHistory.map((m) => m.id);
        expect(ids.at(-1)).toBeGreaterThanOrEqual(1_700_000_010_000);
    });
});

describe('ChatBotStore: what is sent to the worker', () => {
    beforeEach(() => localStorage.clear());
    const history = async (store) => {
        await store.addMessage('user', 'hello');
        await store.addMessage('info', 'ran a command');
        await store.addMessage('assistant', 'hi');
    };
    const extras = { chat_template: 'tpl', tools: [{ name: 't' }], documents: ['d'] };

    it('chat: messages without the info ones, plus template, tools and documents', async () => {
        const { store, worker } = await setup();
        await history(store);
        await store.requestChat(extras);
        expect(worker.posted).toHaveLength(1);
        expect(worker.posted[0]).toMatchObject({ jobType: 'chat', ...extras });
        expect(worker.posted[0].messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    });

    it('template, tools and documents default to null', async () => {
        const { store, worker } = await setup();
        await store.requestChat({});
        expect(worker.posted[0]).toMatchObject({ chat_template: null, tools: null, documents: null });
    });

    it('chat on a remote server also sends the remote options', async () => {
        const { store, worker } = await setup();
        store.isLocal = false;
        await store.requestChat({});
        expect(worker.posted[0]).toMatchObject({ jobType: 'rChat', remoteOptions: store.remoteOptions });
    });

    it('streaming: local and remote', async () => {
        const { store, worker } = await setup();
        await store.requestStreamingChat({});
        store.isLocal = false;
        await store.requestStreamingChat({});
        expect(worker.posted.map((m) => m.jobType)).toEqual(['streaming', 'rStreaming']);
        expect(worker.posted[0].remoteOptions).toBeUndefined();
        expect(worker.posted[1].remoteOptions).toBeDefined();
    });

    describe('how to generate', () => {
        const chosen = { max_tokens: 64, temperature: 0.7, top_k: 20, top_p: 0.9, repeat_penalty: 1.2 };
        const ways = [
            ['chat', (store) => store.requestChat({}), 'chat'],
            ['streaming', (store) => store.requestStreamingChat({}), 'streaming'],
            ['regenerate', async (store) => { await store.addMessage('user', 'u'); await store.addMessage('assistant', 'a'); await store.requestRegenerate(store.getChatHistory[1].id, {}); }, 'streaming'],
        ];

        it.each(ways)('a model in the browser is told how to generate by %s', async (_name, send, jobType) => {
            const { store, worker } = await setup();
            Object.assign(store.generationOptions, chosen);
            await send(store);
            expect(worker.posted[0]).toMatchObject({ jobType, generation: chosen });
        });

        it('what it is sent is a copy: the worker cannot change the options of the store', async () => {
            const { store, worker } = await setup();
            await store.requestChat({});
            worker.posted[0].generation.temperature = 99;
            expect(store.generationOptions.temperature).toBe(0);
        });

        it('a server is sent its own options and no generation of the local model', async () => {
            const { store, worker } = await setup();
            store.isLocal = false;
            await store.requestChat({});
            await store.requestStreamingChat({});
            expect(worker.posted.map((m) => m.generation)).toEqual([undefined, undefined]);
        });
    });

    it('what the worker receives is a copy, changing it does not touch the history', async () => {
        const { store, worker } = await setup();
        await store.addMessage('user', 'hello');
        await store.requestChat({});
        worker.posted[0].messages[0].content = 'changed';
        expect(store.getChatHistory[0].content).toBe('hello');
    });

    it('embeddings: local and remote', async () => {
        const { store, worker } = await setup();
        await store.requestEmbeddings('user', ['a']);
        store.isLocal = false;
        await store.requestEmbeddings('tool', ['b']);
        expect(worker.posted[0]).toEqual({ jobType: 'embeddings', type: 'user', texts: ['a'] });
        expect(worker.posted[1]).toMatchObject({ jobType: 'rEmbeddings', type: 'tool', texts: ['b'], remoteOptions: expect.any(Object) });
    });

    it('reset: only local models have something to reset', async () => {
        const { store, worker } = await setup();
        store.isModelLoaded = true;
        await store.requestReset();
        expect(worker.posted).toEqual([{ jobType: 'reset' }]);
        expect(store.isModelLoaded).toBe(false);

        store.isLocal = false;
        store.isModelLoaded = true;
        await store.requestReset();
        expect(worker.posted).toHaveLength(1);
        expect(store.isModelLoaded).toBe(true);
    });

    // what the widget keeps on a message (its id, `hover` that the template writes, the embeddings of the text) is not for the model:
    // it spends the context, and a template that prints a message can print it
    describe('a message goes to the worker as { role, content } and nothing else', () => {
        const withExtras = async () => {
            const ctx = await setup();
            ctx.store.chatHistory.push(
                { id: 1, role: 'user', content: 'u1', hover: true, embeddings: [0.1, 0.2] },
                { id: 2, role: 'info', content: 'i1', hover: false },
                { id: 3, role: 'assistant', content: 'a1', hover: false },
                { id: 4, role: 'user', content: 'u2' },
            );
            return ctx;
        };
        const remote = (ask) => async (store) => { store.isLocal = false; await ask(store); };
        const chat = (store) => store.requestChat({});
        const streaming = (store) => store.requestStreamingChat({});
        const regenerate = (store) => store.requestRegenerate(4, {});
        it.each([
            ['chat', chat, ['u1', 'a1', 'u2']],
            ['chat on a server', remote(chat), ['u1', 'a1', 'u2']],
            ['streaming', streaming, ['u1', 'a1', 'u2']],
            ['streaming on a server', remote(streaming), ['u1', 'a1', 'u2']],
            ['regenerate', regenerate, ['u1', 'a1']],
            ['regenerate on a server', remote(regenerate), ['u1', 'a1']],
        ])('%s', async (_name, ask, texts) => {
            const { store, worker } = await withExtras();
            await ask(store);
            const sent = worker.posted[0].messages;
            expect(sent.map((m) => m.content)).toEqual(texts);
            for(const message of sent){
                expect(Object.keys(message).sort()).toEqual(['content', 'role']);
            }
        });

        it('the history keeps what the widget put on its messages', async () => {
            const { store } = await withExtras();
            await store.requestChat({});
            expect(store.chatHistory[0]).toMatchObject({ id: 1, hover: true, embeddings: [0.1, 0.2] });
        });
    });
});

describe('ChatBotStore: regenerate', () => {
    beforeEach(() => localStorage.clear());
    // ids are given so the test does not depend on the clock
    const withHistory = async () => {
        const ctx = await setup();
        ctx.store.chatHistory.push(
            { id: 1, role: 'user', content: 'u1' },
            { id: 2, role: 'info', content: 'i1' },
            { id: 3, role: 'assistant', content: 'a1' },
            { id: 4, role: 'user', content: 'u2' },
            { id: 5, role: 'assistant', content: 'a2' },
        );
        return ctx;
    };

    it('drops the message and everything after it, and asks again', async () => {
        const { store, worker } = await withHistory();
        await store.requestRegenerate(5, {});
        expect(store.chatHistory.map((m) => m.id)).toContain(4);
        expect(store.chatHistory.map((m) => m.id)).not.toContain(5);
        expect(worker.posted).toHaveLength(1);
        expect(worker.posted[0].jobType).toBe('streaming');
    });

    it('does not send the info messages to the model', async () => {
        const { store, worker } = await withHistory();
        await store.requestRegenerate(5, {});
        expect(worker.posted[0].messages.map((m) => m.content)).toEqual(['u1', 'a1', 'u2']);
    });

    // B8: the visible history was replaced by the list that is sent to the model, which has no info messages
    it('keeps the info messages that came before in the visible history', async () => {
        const { store } = await withHistory();
        await store.requestRegenerate(5, {});
        expect(store.chatHistory.map((m) => m.content)).toEqual(['u1', 'i1', 'a1', 'u2']);
    });

    it('regenerating an earlier message drops the later turns as well', async () => {
        const { store, worker } = await withHistory();
        await store.requestRegenerate(3, {});
        expect(store.chatHistory.map((m) => m.content)).toEqual(['u1', 'i1']);
        expect(worker.posted[0].messages.map((m) => m.content)).toEqual(['u1']);
    });

    it('remote server: rStreaming with the remote options, template, tools and documents', async () => {
        const { store, worker } = await withHistory();
        store.isLocal = false;
        await store.requestRegenerate(5, { chat_template: 'tpl', tools: [1], documents: [2] });
        expect(worker.posted[0]).toMatchObject({ jobType: 'rStreaming', chat_template: 'tpl', tools: [1], documents: [2] });
        expect(worker.posted[0].remoteOptions).toBeDefined();
    });
});

describe('ChatBotStore: saved options (localStorage)', () => {
    beforeEach(() => localStorage.clear());

    it('uses the defaults when nothing is saved', async () => {
        const { store } = await setup();
        expect(store.isLocal).toBe(true);
        expect(store.modelOptions).toMatchObject({ model: 'HuggingFaceTB/SmolLM2-135M-Instruct', device: 'CPU', dtype: 'q4' });
        expect(store.remoteOptions).toMatchObject({ url: 'http://localhost:8080', max_tokens: 256 });
    });

    it('reads what was saved, when the store is created', async () => {
        localStorage.setItem(STORAGE_KEY_CHATBOT_IS_LOCAL, 'false');
        localStorage.setItem(STORAGE_KEY_CHATBOT_MODEL_OPTIONS, JSON.stringify({ host: 'x', model: 'm', device: 'GPU', dtype: 'fp16' }));
        localStorage.setItem(STORAGE_KEY_CHATBOT_REMOTE_OPTIONS, JSON.stringify({ url: 'http://srv' }));
        const { store } = await setup();
        expect(store.isLocal).toBe(false);
        expect(store.modelOptions.model).toBe('m');
        expect(store.remoteOptions.url).toBe('http://srv');
    });

    const DEFAULT_MODEL = { host: 'huggingface', model: 'HuggingFaceTB/SmolLM2-135M-Instruct', device: 'CPU', dtype: 'q4' };
    const DEFAULT_REMOTE = {
        url: 'http://localhost:8080', api_key: 'sk-no-key-required', model: 'HuggingFaceTB/SmolLM2-135M-Instruct',
        kind: 'llamacpp', max_tokens: 256, top_k: 40, top_p: 0.95, min_p: 0.05, temperature: 0.8,
    };
    const DEFAULT_GENERATION = { max_tokens: 256, temperature: 0, top_k: 50, top_p: 1, repeat_penalty: 1 };

    it('a field that the saved options do not have is the default one (an older save, from before the field existed)', async () => {
        // (on the local host: any model is the person's; on the hub only the models of the list are used, which has its own tests)
        localStorage.setItem(STORAGE_KEY_CHATBOT_MODEL_OPTIONS, JSON.stringify({ host: 'localhost', model: 'm' }));
        localStorage.setItem(STORAGE_KEY_CHATBOT_REMOTE_OPTIONS, JSON.stringify({ url: 'http://srv', temperature: 0 }));
        const { store } = await setup();
        expect(store.modelOptions).toEqual({ ...DEFAULT_MODEL, host: 'localhost', model: 'm' });
        // 0 is a value that was saved, not a missing one
        expect(store.remoteOptions).toEqual({ ...DEFAULT_REMOTE, url: 'http://srv', temperature: 0 });
    });

    it.each([['not json', '{nope'], ['null', 'null'], ['a number', '7'], ['a list', '[1,2]'], ['a text', '"x"']])(
        'options that were saved as %s are the defaults, the store is created', async (_name, saved) => {
            localStorage.setItem(STORAGE_KEY_CHATBOT_MODEL_OPTIONS, saved);
            localStorage.setItem(STORAGE_KEY_CHATBOT_REMOTE_OPTIONS, saved);
            localStorage.setItem(STORAGE_KEY_CHATBOT_IS_LOCAL, saved === 'null' ? 'null' : saved);
            const { store } = await setup();
            expect(store.modelOptions).toEqual(DEFAULT_MODEL);
            expect(store.remoteOptions).toEqual(DEFAULT_REMOTE);
            expect(store.isLocal).toBe(true);
        });

    it('a browser that does not let the page read its storage gets the defaults', async () => {
        const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
        try {
            const { store } = await setup();
            expect(store.modelOptions).toEqual(DEFAULT_MODEL);
            expect(store.remoteOptions).toEqual(DEFAULT_REMOTE);
            expect(store.isLocal).toBe(true);
        } finally {
            read.mockRestore();
        }
    });

    it('a model in the browser starts greedy, and what is saved over that wins (a 0 is a value)', async () => {
        expect((await setup()).store.generationOptions).toEqual(DEFAULT_GENERATION);
        localStorage.setItem(STORAGE_KEY_CHATBOT_GENERATION_OPTIONS, JSON.stringify({ temperature: 0.7, top_k: 0 }));
        expect((await setup()).store.generationOptions).toEqual({ ...DEFAULT_GENERATION, temperature: 0.7, top_k: 0 });
    });

    it.each([['not json', '{nope'], ['null', 'null'], ['a list', '[1,2]']])('generation options saved as %s are the defaults', async (_n, saved) => {
        localStorage.setItem(STORAGE_KEY_CHATBOT_GENERATION_OPTIONS, saved);
        expect((await setup()).store.generationOptions).toEqual(DEFAULT_GENERATION);
    });

    it('saveGenerationOptions keeps them, and they are not the server options', async () => {
        const { store } = await setup();
        store.generationOptions.temperature = 0.5;
        await store.saveGenerationOptions();
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY_CHATBOT_GENERATION_OPTIONS))).toEqual({ ...DEFAULT_GENERATION, temperature: 0.5 });
        expect(store.remoteOptions.temperature).toBe(0.8);
    });

    it('two stores do not share the defaults: changing the options of one is not seen by the next', async () => {
        const first = await setup();
        first.store.remoteOptions.top_k = 1;
        first.store.modelOptions.dtype = 'fp16';
        const second = await setup();
        expect(second.store.remoteOptions.top_k).toBe(40);
        expect(second.store.modelOptions.dtype).toBe('q4');
    });

    it('save* write them, and the next store reads them back', async () => {
        const first = await setup();
        first.store.isLocal = false;
        first.store.modelOptions.dtype = 'fp16';
        first.store.remoteOptions.url = 'http://other';
        await first.store.saveIsLocal();
        await first.store.saveModelOptions();
        await first.store.saveRemoteOptions();

        const second = await setup();
        expect(second.store.isLocal).toBe(false);
        expect(second.store.modelOptions.dtype).toBe('fp16');
        expect(second.store.remoteOptions.url).toBe('http://other');
    });

    it('nothing is saved until save* is called', async () => {
        const { store } = await setup();
        store.modelOptions.dtype = 'fp16';
        expect(localStorage.getItem(STORAGE_KEY_CHATBOT_MODEL_OPTIONS)).toBeNull();
    });

    it('hasModelOptionsChanged compares host, model, device and dtype with the last requested load', async () => {
        const { store } = await setup();
        expect(store.hasModelOptionsChanged).toBe(true); // nothing was loaded yet
        await store.requestModelLoad();
        expect(store.hasModelOptionsChanged).toBe(false);
        for(const [field, value] of [['host', 'localhost'], ['model', 'x/y'], ['device', 'GPU'], ['dtype', 'fp16']]){
            const before = store.modelOptions[field];
            store.modelOptions[field] = value;
            expect(store.hasModelOptionsChanged, field).toBe(true);
            store.modelOptions[field] = before;
            expect(store.hasModelOptionsChanged, field).toBe(false);
        }
    });

});
