// The widget with files that the person added: which pieces of them go to the model with a message.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { nextTick, markRaw } from 'vue';
import { IDBFactory } from 'fake-indexeddb';
import { useWidgetHarness } from './helpers/widgetHarness';

vi.mock('@huggingface/transformers', () => ({ pipeline: vi.fn(), env: {}, TextStreamer: class {}, InterruptableStoppingCriteria: class { interrupt(){} }, RawAudio: class {} }));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));

const aboutWeather = (text) => (text.includes('weather') ? [1, 0] : [0, 1]);

describe('ChatBotWidget with files that were added', () => {
    const h = useWidgetHarness();
    // the database works with `setImmediate`, which stays real
    beforeEach(() => {
        vi.useRealTimers();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    });
    // the store of the files, with a database of its own
    const uploads = async (factory = new IDBFactory()) => {
        vi.stubGlobal('indexedDB', factory);
        const { useUploadStore } = await import('../src/stores/UploadStore');
        const { UploadRepository } = await import('../src/repositories/uploadRepository');
        const store = useUploadStore();
        store.repository = markRaw(new UploadRepository('uploads', factory));
        return store;
    };
    const file = (name, text) => new File([text], name);
    const piece = (name) => `<file name="${name}">`;
    const asked = () => h.sent(h.chatbot, 'streaming');
    const question = (job) => job.messages.filter((m) => m.role === 'user').at(-1).content;
    const info = () => h.chatStore.getChatHistory.filter((m) => m.role === 'info').map((m) => m.content);
    const ask = async (wrapper, text = 'what is the weather?', vectorOf = aboutWeather) => {
        await h.type(wrapper, text);
        await h.send(wrapper);
        const embedded = await h.embed(vectorOf);
        await vi.waitFor(() => expect(asked().length).toBeGreaterThan(0));
        return embedded;
    };
    const done = async () => { h.chatbot.reply({ jobType: 'done' }); await nextTick(); };
    const mounted = async (store, { useEmbeddings = true, load = true, ...mounting } = {}) => {
        const wrapper = await h.mountWidget({ options: { useEmbeddings }, ...mounting });
        await store.load();
        if(load){
            await h.loadEmbeddings(aboutWeather);
        }
        await h.open(wrapper);
        return wrapper;
    };

    it('gives the pieces close to the question ahead of it, and keeps the history as it was typed', async () => {
        const store = await uploads();
        await store.add(file('w.md', '# weather\nrain today'));
        await store.add(file('c.txt', 'how to cook'));
        const wrapper = await mounted(store);
        await ask(wrapper);

        expect(question(asked()[0])).toBe(`<context>\n${piece('w.md')}\nweather\n\nrain today\n</file>\n</context>\n\nwhat is the weather?`);
        expect(h.chatStore.getChatHistory.at(-1).content).toBe('what is the weather?');
        expect(asked()[0].passages).toBeUndefined();
    });

    it('gives at most four pieces, and nothing of a file that was removed', async () => {
        const store = await uploads();
        for(let i = 0; i < 6; i++){
            await store.add(file(`w${i}.txt`, `weather ${i}`));
        }
        const wrapper = await mounted(store);
        await ask(wrapper);
        expect(question(asked()[0]).match(/<file /g)).toHaveLength(4);
        await done();

        for(let i = 0; i < 6; i++){
            await store.remove(`w${i}.txt`);
        }
        await h.type(wrapper, 'what is the weather?');
        await h.send(wrapper);
        await vi.waitFor(() => expect(asked()).toHaveLength(2));
        expect(question(asked()[1])).toBe('what is the weather?');
    });

    it.each([
        ['the option is off', { useEmbeddings: false, load: false }],
        ['the model is not loaded', { load: false }],
    ])('without a search, when %s, gives the first pieces and says once that some are left out', async (_when, mounting) => {
        const store = await uploads();
        for(let i = 0; i < 6; i++){
            await store.add(file(`f${i}.txt`, `text ${i}`));
        }
        const wrapper = await mounted(store, mounting);
        await ask(wrapper);
        await done();
        await h.type(wrapper, 'again');
        await h.send(wrapper);
        await vi.waitFor(() => expect(asked()).toHaveLength(2));

        expect(question(asked()[1])).toContain(piece('f0.txt'));
        expect(question(asked()[1])).not.toContain(piece('f4.txt'));
        expect(info().filter((m) => m.includes('first 4'))).toHaveLength(1);
        expect(h.embedder.posted).toEqual([]);
    });

    it('asking for the answer again gives them again', async () => {
        const store = await uploads();
        await store.add(file('w.txt', 'weather: rain'));
        const wrapper = await mounted(store);
        await ask(wrapper);
        h.chatbot.reply({ jobType: 'response', response: [{ generated_text: [{ role: 'assistant', content: 'no idea' }] }] });
        await done();
        wrapper.vm.$.setupState.regenerate(h.chatStore.getChatHistory.at(-1).id);
        await h.embed(aboutWeather);
        await vi.waitFor(() => expect(asked()).toHaveLength(2));
        expect(question(asked()[1])).toContain(piece('w.txt'));
    });

    it('are kept for the next visit, and make the red dot need the embeddings', async () => {
        const factory = new IDBFactory();
        await (await uploads(factory)).add(file('w.txt', 'weather: rain'));
        const store = await uploads(factory);
        store.files = [];
        store.loading = null;
        store.loaded = false;
        const wrapper = await h.mountWidget({ options: { useEmbeddings: true } });
        await vi.waitFor(() => expect(store.files.map((f) => f.name)).toEqual(['w.txt']));
        await nextTick();
        expect(wrapper.findComponent({ name: 'WidgetToolbar' }).props('online')).toBe(false);
    });

    it('says why a file is not added, and why it could not be saved', async () => {
        const store = await uploads();
        await expect(store.add(file('a.pdf', 'x'))).resolves.toBe(false);
        store.repository = { save: async () => { throw new Error('disk full'); }, remove: async () => { throw new Error('locked'); } };
        await expect(store.add(file('a.txt', 'x'))).resolves.toBe(false);
        await store.remove('a.txt');
        expect(h.errorStore.getErrors).toEqual([
            'a.pdf: only text and Markdown files can be added.', 'a.txt could not be saved: disk full', 'a.txt could not be removed: locked',
        ]);
        expect(store.files).toEqual([]);
    });

    describe('the + menu', () => {
        const plus = (wrapper) => wrapper.find('[aria-label="More options"]');
        const pick = async (wrapper, ...files) => {
            const input = wrapper.find('input[type="file"]');
            Object.defineProperty(input.element, 'files', { value: files, configurable: true });
            await input.trigger('change');
        };
        const names = (wrapper) => wrapper.findAll('li').map((li) => li.find('span').text());

        it('is opened and closed by its button, Escape and a press outside, not by one inside', async () => {
            const wrapper = await mounted(await uploads(), { attachTo: document.body });
            const panel = () => wrapper.find('.plus-panel').exists();
            const press = async (element) => { element.dispatchEvent(new Event('pointerdown', { bubbles: true })); await nextTick(); };
            expect(panel()).toBe(false);
            await plus(wrapper).trigger('click');
            expect([panel(), plus(wrapper).attributes('aria-expanded')]).toEqual([true, 'true']);
            await press(wrapper.find('[data-testid="add-files"]').element);
            expect(panel()).toBe(true);
            await press(document.body);
            expect(panel()).toBe(false);
            await plus(wrapper).trigger('click');
            await plus(wrapper).trigger('keydown', { key: 'Escape' });
            expect(panel()).toBe(false);
            await plus(wrapper).trigger('click');
            await plus(wrapper).trigger('click');
            expect(panel()).toBe(false);
        });

        it('adds the files that are picked, embeds them at once, and removes one', async () => {
            const store = await uploads();
            const wrapper = await mounted(store);
            await plus(wrapper).trigger('click');
            expect(wrapper.text()).toContain('up to 1 MB');
            const open = vi.spyOn(wrapper.find('input[type="file"]').element, 'click');
            await wrapper.find('[data-testid="add-files"]').trigger('click');
            expect(open).toHaveBeenCalledOnce();

            await pick(wrapper, file('a.md', 'weather'), file('b.pdf', 'x'), file('c.txt', 'cook'));
            await vi.waitFor(() => expect(names(wrapper)).toEqual(['a.md', 'c.txt']));
            expect(h.errorStore.getErrors).toEqual([expect.stringContaining('b.pdf')]);
            expect(await h.embed(aboutWeather)).toEqual([['weather', 'cook']]);

            await wrapper.find('[aria-label="Remove a.md"]').trigger('click');
            await vi.waitFor(() => expect(names(wrapper)).toEqual(['c.txt']));
        });

        it('embeds nothing when nothing was added', async () => {
            const wrapper = await mounted(await uploads());
            await plus(wrapper).trigger('click');
            await pick(wrapper, file('b.pdf', 'x'));
            await vi.waitFor(() => expect(h.errorStore.getErrors).toHaveLength(1));
            expect(await h.embed()).toEqual([]);
        });

        it.each([
            ['a model and embeddings in the browser', true, true, false],
            ['a chat server', false, true, true],
            ['an embeddings server', true, false, true],
        ])('says whether the text goes to a server, with %s', async (_what, chatLocal, embeddingsLocal, told) => {
            const wrapper = await mounted(await uploads(), { load: false });
            h.chatStore.isLocal = chatLocal;
            h.embeddingStore.isLocal = embeddingsLocal;
            await plus(wrapper).trigger('click');
            expect(wrapper.text().includes('sent to your server')).toBe(told);
        });
    });

    describe('when the app takes them away', () => {
        const plus = (wrapper) => wrapper.find('[aria-label="More options"]');
        const stored = async () => {
            const store = await uploads();
            await store.add(file('w.txt', 'weather: rain'));
            return store;
        };

        it('with its config there is no + button, and the files added before are not given', async () => {
            const wrapper = await mounted(await stored(), { load: false, props: { config: { uploads: false } } });
            expect(plus(wrapper).exists()).toBe(false);
            await ask(wrapper);
            expect(question(asked()[0])).toBe('what is the weather?');
            expect(h.embedder.posted).toEqual([]);
        });

        it('for a model of its list, while that model is the one in use in the browser', async () => {
            const wrapper = await mounted(await stored(), { load: false, props: { config: { uploads: true } } });
            h.chatStore.models = [{ id: 'small', uploads: false }, { id: 'big' }];
            const shown = async (model, isLocal = true) => {
                h.chatStore.modelOptions.model = model;
                h.chatStore.isLocal = isLocal;
                await nextTick();
                return plus(wrapper).exists();
            };
            expect(await shown('small')).toBe(false);
            expect(await shown('big')).toBe(true);
            expect(await shown('typed by hand')).toBe(true);
            // a server's model is not the one of the list
            expect(await shown('small', false)).toBe(true);
        });

        it('a red dot that only the files needed is green without them', async () => {
            const wrapper = await mounted(await stored(), { load: false, props: { config: { uploads: false } } });
            expect(wrapper.findComponent({ name: 'WidgetToolbar' }).props('online')).toBe(true);
        });
    });
});
