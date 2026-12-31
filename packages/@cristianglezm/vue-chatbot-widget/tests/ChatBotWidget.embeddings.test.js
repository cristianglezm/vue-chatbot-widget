// The widget with the embeddings on: which tools and documents go to the model with a message.
import { describe, it, expect, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { useWidgetHarness } from './helpers/widgetHarness';

vi.mock('@huggingface/transformers', () => ({ pipeline: vi.fn(), env: {}, TextStreamer: class {}, InterruptableStoppingCriteria: class { interrupt(){} }, mean_pooling: vi.fn(), RawAudio: class {} }));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));

const tools = [{ name: 'weather', description: 'get the weather' }, { name: 'email', description: 'send an email' }];
const documents = [{ title: 'how is the weather', content: 'a' }, { title: 'how to write', content: 'b' }];
const aboutWeather = (text) => (text.includes('weather') ? [1, 0] : [0, 1]);
const PROGRESS = 'ChatBotWidget#requestMultiProgressBar';

describe('ChatBotWidget with embeddings', () => {
    const h = useWidgetHarness();
    const mount = async ({ load = true, ...mounting } = {}) => {
        const wrapper = await h.mountWidget({ options: { useEmbeddings: true }, props: { tools, documents }, ...mounting });
        if(load){
            await h.loadEmbeddings(aboutWeather);
        }
        await h.open(wrapper);
        return wrapper;
    };
    const ask = async (wrapper, text = 'what is the weather?') => {
        await h.type(wrapper, text);
        await h.send(wrapper);
    };
    const streamed = () => h.sent(h.chatbot, 'streaming');
    const done = async () => { h.chatbot.reply({ jobType: 'done' }); await nextTick(); };

    it('embeds the tools, the documents and the message, and gives the model what is close', async () => {
        const wrapper = await mount();
        await ask(wrapper);
        expect(h.busy(wrapper)).toBe(true);
        expect(wrapper.find('textarea').element.value).toBe('');

        const asked = await h.embed(aboutWeather);
        asked.unshift(...h.sent(h.embedder, 'embed').slice(0, 2).map((job) => job.texts));

        expect(asked).toEqual([
            ['weather: get the weather', 'email: send an email'],
            ['how is the weather', 'how to write'],
            ['what is the weather?'],
        ]);
        expect(h.sent(h.embedder, 'embed').map((job) => job.kind)).toEqual(['document', 'document', 'query']);
        expect(streamed()).toHaveLength(1);
        expect(streamed()[0]).toMatchObject({ tools: [tools[0]], documents: ['how is the weather'] });
        // the chat model is not asked for vectors any more
        expect(h.sent(h.chatbot, 'embeddings', 'rEmbeddings')).toEqual([]);
    });

    it('embeds only the message the next time, and everything again with another model', async () => {
        const wrapper = await mount();
        await ask(wrapper);
        await h.embed(aboutWeather);
        await done();

        await ask(wrapper, 'send an email');
        expect(await h.embed(aboutWeather)).toEqual([['send an email']]);
        expect(streamed().at(-1)).toMatchObject({ tools: [tools[1]], documents: ['how to write'] });
        await done();

        h.embeddingStore.modelOptions.dtype = 'fp32';
        expect((await h.loadEmbeddings(aboutWeather)).map((texts) => texts.length)).toEqual([2, 2]);
        await ask(wrapper);
        expect((await h.embed(aboutWeather)).map((texts) => texts.length)).toEqual([1]);
        // the vectors of the model that is not used any more are gone
        expect(await h.embeddingStore.vectors.count()).toBe(4);
    });

    it('gives at most the most results of the options, in the order of the app', async () => {
        const close = (text) => (text.includes('weather') ? [1, 0.2] : [1, 0]);
        const wrapper = await mount({ options: { useEmbeddings: true, maxResults: 1 }, load: false });
        await h.loadEmbeddings(close);
        await ask(wrapper);
        await h.embed(close);
        expect(streamed()[0].tools).toEqual([tools[0]]);
    });

    it.each([
        ['the option is off', { options: { useEmbeddings: false } }],
        ['the lists are empty', { props: { tools: [], documents: [] } }],
    ])('embeds nothing when %s', async (_when, mounting) => {
        const wrapper = await mount({ ...mounting, load: false });
        await ask(wrapper);
        expect(await h.embed()).toEqual([]);
        expect(streamed()).toHaveLength(1);
        expect(h.embedder.posted).toEqual([]);
    });

    it('asks for nothing about what the app did not give', async () => {
        const wrapper = await mount({ props: { documents } });
        await ask(wrapper);
        await h.embed(aboutWeather);
        expect(streamed()[0].tools).toBeNull();
        expect(streamed()[0].documents).toEqual(['how is the weather']);
    });

    const info = () => h.chatStore.getChatHistory.filter((m) => m.role === 'info').map((m) => m.content);
    const COMPUTING = 'I am computing the embeddings, please wait.';

    it('downloads nothing for a message: everything is used, and the person is told once how to load them', async () => {
        const asked = [];
        h.emitter.on(PROGRESS, (e) => asked.push(e));
        const wrapper = await mount({ load: false });
        await ask(wrapper);
        await done();
        await ask(wrapper);
        await vi.advanceTimersByTimeAsync(3000);

        expect(h.embedder.posted).toEqual([]);
        expect(asked).toEqual([]);
        expect(streamed()).toHaveLength(2);
        expect(streamed()[1].tools).toEqual(tools);
        expect(info()).toEqual([expect.stringContaining('red dot')]);
    });

    it('is loaded by the red dot with the chat model, and computes then with the chat waiting', async () => {
        const asked = [];
        h.emitter.on(PROGRESS, (e) => asked.push(e));
        h.emitter.on('ChatBotWidget#loadChatBotModel', () => {});
        const wrapper = await mount({ load: false, loaded: false });
        const dot = () => wrapper.findComponent({ name: 'WidgetToolbar' });
        dot().vm.$emit('loadModel');
        await vi.advanceTimersByTimeAsync(2000);
        expect(asked.map((e) => e.title)).toEqual(['downloading or loading chatbot model', 'downloading or loading embeddings model']);

        h.chatStore.isModelLoaded = true;
        expect(dot().props('online')).toBe(false);
        asked.at(-1).onLoad();
        expect(h.sent(h.embedder, 'loadModel')).toHaveLength(1);

        h.embedder.reply({ jobType: 'updateBtnTitle', eventName: 'EmbeddingModelOptions#updateBtnTitle', event: '' });
        await vi.advanceTimersByTimeAsync(0);
        expect(dot().props('online')).toBe(true);
        expect(h.busy(wrapper)).toBe(true);
        expect(info()).toEqual([COMPUTING]);
        await h.embed(aboutWeather);
        expect(h.busy(wrapper)).toBe(false);

        await ask(wrapper);
        await h.embed(aboutWeather);
        expect(info()).toEqual([COMPUTING]);
        expect(streamed()[0].tools).toEqual([tools[0]]);
    });

    it('waits for a model that is on its way', async () => {
        const wrapper = await mount({ load: false });
        await h.embeddingStore.requestModelLoad();
        await ask(wrapper);
        await h.embed(aboutWeather);
        expect(streamed()[0].tools).toEqual([tools[0]]);
    });

    it('gives everything and says why when the vectors cannot be made', async () => {
        const wrapper = await mount({ load: false });
        await h.embeddingStore.requestModelLoad();
        await ask(wrapper);
        await vi.advanceTimersByTimeAsync(0);
        h.embedder.reply({ jobType: 'error', error: new Error('no network'), id: h.sent(h.embedder, 'embed')[0].id });
        await vi.advanceTimersByTimeAsync(0);

        expect(h.errorStore.getErrors).toEqual(['The tools and documents could not be searched, every one of them is used: no network']);
        expect(streamed()[0]).toMatchObject({ tools, documents: ['how is the weather', 'how to write'] });
        expect(h.busy(wrapper)).toBe(true); // for the answer
        expect(wrapper.errors).toEqual([]);
    });

    it('gives everything with a warning, once, to an app that has no embeddings worker', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(h.embeddingStore, 'hasWorker').mockReturnValue(false);
        const wrapper = await mount({ load: false });
        await ask(wrapper);
        await done();
        await ask(wrapper);

        expect(streamed()).toHaveLength(2);
        expect(streamed()[1].tools).toEqual(tools);
        expect(warn).toHaveBeenCalledOnce();
        expect(h.errorStore.getErrors).toEqual([]);
        expect(h.embedder.posted).toEqual([]);
    });

    it('does not use vectors of two models when the options change while it searches', async () => {
        const wrapper = await mount({ props: { tools }, load: false });
        await h.embeddingStore.requestModelLoad();
        await ask(wrapper);
        await vi.advanceTimersByTimeAsync(0);
        h.embeddingStore.modelOptions.dtype = 'fp32';
        await h.embed(aboutWeather);

        expect(h.errorStore.getErrors[0]).toContain('changed');
        expect(h.sent(h.embedder, 'embed')).toHaveLength(1);
        expect(streamed()[0].tools).toEqual(tools);
    });

    it('shows its options only while the option is on, and frees the model when it is turned off', async () => {
        h.embeddingStore.isModelLoaded = true;
        const wrapper = await mount({ stubs: { EmbeddingOptions: true } });
        const panel = () => wrapper.findComponent({ name: 'EmbeddingOptions' });
        expect(panel().exists()).toBe(true);

        // after the model of the chat (the voice's is there only with speech on)
        expect(wrapper.findAll('details summary').map((summary) => summary.text())).toEqual(['LLM Options', 'Embeddings Options']);

        panel().vm.$emit('update:threshold', 0.5);
        panel().vm.$emit('update:maxResults', 3);
        panel().vm.$emit('change');
        expect(JSON.parse(localStorage.getItem('chatbotWidget#Options'))).toMatchObject({ threshold: 0.5, maxResults: 3 });

        await wrapper.find('#useEmbeddings').setValue(false);
        expect(panel().exists()).toBe(false);
        expect(h.sent(h.embedder, 'reset')).toHaveLength(1);
    });
});

describe('ChatBotWidget with tools and documents that are always given', () => {
    const h = useWidgetHarness();
    const always = [
        { name: 'getDocument', description: 'reads a page', always: true },
        { name: 'weather', description: 'get the weather' },
        { name: 'email', description: 'send an email', always: false },
    ];
    const pages = [{ title: 'how to write', content: 'b', always: true }, { title: 'how is the weather', content: 'a' }, { title: 'how to count', content: 'c' }];
    const plain = ({ name, description }) => ({ name, description });
    // only what speaks of the weather is close to the message
    const aboutWeather = (text) => (text.includes('weather') ? [1, 0] : [0, 1]);
    const ask = async (options, mounting = {}) => {
        const wrapper = await h.mountWidget({ options, props: { tools: always, documents: pages }, ...mounting });
        if(options.useEmbeddings){
            await h.loadEmbeddings(aboutWeather);
        }
        await h.open(wrapper);
        await h.type(wrapper, 'what is the weather?');
        await h.send(wrapper);
        await h.embed(aboutWeather);
        return h.sent(h.chatbot, 'streaming')[0];
    };

    it('are given whatever their score, and do not count in the most results', async () => {
        const asked = await ask({ useEmbeddings: true, maxResults: 1 });
        expect(asked.tools).toEqual([plain(always[0]), plain(always[1])]);
        expect(asked.documents).toEqual(['how to write', 'how is the weather']);
    });

    it.each([
        ['with embeddings off', { useEmbeddings: false }],
        ['with embeddings on', { useEmbeddings: true, threshold: 0 }],
    ])('the model is not told of the flag, %s', async (_when, options) => {
        const asked = await ask(options);
        expect(asked.tools).toStrictEqual(always.map(plain));
        // (the app's own objects are not changed)
        expect(always[0].always).toBe(true);
    });
});

describe('ChatBotWidget when the app changes its tools and documents, ie: on another page', () => {
    const h = useWidgetHarness();
    const home = [{ name: 'goto', description: 'go to a page' }];
    const flowers = [{ name: 'water', description: 'water a flower' }];
    const ask = async (wrapper) => {
        const before = h.sent(h.chatbot, 'streaming').length;
        await h.type(wrapper, 'hello');
        await h.send(wrapper);
        const embedded = await h.embed();
        h.chatbot.reply({ jobType: 'done' });
        await nextTick();
        expect(h.sent(h.chatbot, 'streaming')).toHaveLength(before + 1);
        return { ...h.sent(h.chatbot, 'streaming').at(-1), embedded };
    };

    it.each([['off', false], ['on', true]])('gives what there is at the time of each message, with embeddings %s', async (_state, useEmbeddings) => {
        const wrapper = await h.mountWidget({ options: { useEmbeddings }, props: { tools: home, documents: [{ title: 'start', content: 'a' }] } });
        if(useEmbeddings){
            await h.loadEmbeddings();
        }
        await h.open(wrapper);
        expect(await ask(wrapper)).toMatchObject({ tools: home, documents: ['start'] });
        expect(h.stores.useVectorStore().getDocument('start')).toBe('a');

        await wrapper.setProps({ tools: flowers, documents: [{ title: 'care', content: 'b' }] });
        const second = await ask(wrapper);
        expect(second).toMatchObject({ tools: flowers, documents: ['care'] });
        expect(second.tools).toHaveLength(1);
        expect(second.embedded).toEqual(useEmbeddings ? [['water: water a flower'], ['care'], ['hello']] : []);
        // (the app's executor reads documents from the store)
        expect(h.stores.useVectorStore().getDocument('care')).toBe('b');

        await wrapper.setProps({ tools: null, documents: null });
        expect(await ask(wrapper)).toMatchObject({ tools: null, documents: null });
    });

    it('sees a tool that is pushed into the same list, and gives one of the same name once', async () => {
        const tools = reactive([...home]);
        const wrapper = await h.mountWidget({ props: { tools, documents: null } });
        await h.open(wrapper);
        tools.push(flowers[0], { name: 'goto', description: 'again' });
        const { tools: given } = await ask(wrapper);
        expect(given.map((tool) => tool.name)).toEqual(['goto', 'water']);
        expect(() => structuredClone(given)).not.toThrow();
    });
});

describe('ChatBotWidget and vectors that nothing uses any more', () => {
    const h = useWidgetHarness();

    it('are swept once, after the lists of the visit were read', async () => {
        const wrapper = await h.mountWidget({ options: { useEmbeddings: true }, props: { tools: [{ name: 'goto', description: 'go' }], documents: null } });
        const old = Date.now() - 40 * 24 * 60 * 60 * 1000;
        const vectors = h.embeddingStore.vectors;
        await vectors.putMany([{ key: 'gone', textHash: 'g', configId: 'other', dimensions: 1, vector: new Float32Array([1]), createdAt: old }]);
        const swept = vi.spyOn(vectors, 'pruneUnused');
        await h.loadEmbeddings();
        await h.open(wrapper);
        for(let i = 0; i < 2; i++){
            await h.type(wrapper, `hello ${i}`);
            await h.send(wrapper);
            await h.embed();
            h.chatbot.reply({ jobType: 'done' });
            await nextTick();
        }
        expect(swept).toHaveBeenCalledOnce();
        expect(Date.now() - swept.mock.calls[0][0]).toBeGreaterThanOrEqual(30 * 24 * 60 * 60 * 1000 - 1000);
    });
});
