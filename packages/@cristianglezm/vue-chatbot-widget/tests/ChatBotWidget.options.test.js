import { describe, it, expect, vi } from 'vitest';
import { nextTick } from 'vue';
import { useWidgetHarness, OPTIONS_KEY, UI_STUBS } from './helpers/widgetHarness';

vi.mock('@huggingface/transformers', () => ({
    pipeline: vi.fn(), env: {}, TextStreamer: class {}, InterruptableStoppingCriteria: class { interrupt(){} }, mean_pooling: vi.fn(), RawAudio: class {},
}));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));

describe('ChatBotWidget: options, panels and config', () => {
    const h = useWidgetHarness();
    const saved = () => JSON.parse(localStorage.getItem(OPTIONS_KEY));
    const checkbox = (wrapper, id) => wrapper.find(`#${id}`);
    const switchPanel = (wrapper, index) => wrapper.findAllComponents({ name: 'SwitchPanel' })[index];

    describe('the options of the widget', () => {
        it('shows the saved ones', async () => {
            const wrapper = await h.mountWidget({ options: { generateSpeech: true, useEmbeddings: false } });
            expect(checkbox(wrapper, 'generateSpeech').element.checked).toBe(true);
            expect(checkbox(wrapper, 'useEmbeddings').element.checked).toBe(false);
        });

        it('has defaults: no speech, embeddings on', async () => {
            localStorage.clear();
            const wrapper = await h.mountWidget();
            localStorage.removeItem(OPTIONS_KEY);
            wrapper.unmount();
            h.wrappers = [];
            const fresh = (await import('@vue/test-utils')).shallowMount(h.ChatBotWidget, { props: { emitter: h.emitter }, attachTo: document.body, global: { stubs: UI_STUBS } });
            h.wrappers.push(fresh);
            expect(checkbox(fresh, 'generateSpeech').element.checked).toBe(false);
            expect(checkbox(fresh, 'useEmbeddings').element.checked).toBe(true);
        });

        it('changing one saves all of them', async () => {
            const wrapper = await h.mountWidget({ options: { generateSpeech: false, useEmbeddings: false, threshold: 0.8 } });
            await checkbox(wrapper, 'generateSpeech').setValue(true);
            expect(saved()).toEqual({ generateSpeech: true, useEmbeddings: false, threshold: 0.8, maxResults: '', maxToolRounds: 10 });
        });

        it('the next widget starts with what was saved', async () => {
            const first = await h.mountWidget();
            await checkbox(first, 'useEmbeddings').setValue(true);
            first.unmount();
            h.wrappers = [];
            const { shallowMount } = await import('@vue/test-utils');
            const second = shallowMount(h.ChatBotWidget, { props: { emitter: h.emitter }, attachTo: document.body, global: { stubs: UI_STUBS } });
            h.wrappers.push(second);
            expect(checkbox(second, 'useEmbeddings').element.checked).toBe(true);
        });
    });

    describe.each([
        { name: 'the chat model', index: 0, store: () => h.chatStore, worker: () => h.chatbot, key: 'FlowerEvolverChatBotIsLocal', load: 'ChatBotWidget#loadChatBotModel' },
        { name: 'the speech model', index: 1, store: () => h.kokoroStore, worker: () => h.kokoro, key: 'FlowerEvolverKokoroIsLocal', load: 'ChatBotWidget#loadKokoroModel' },
    ])('switching $name between local and remote', ({ index, store, worker, key, load }) => {
        // (the panel of the voice is there only while speech is generated)
        const speaking = { options: { generateSpeech: true, useEmbeddings: false } };
        const toggle = (wrapper) => switchPanel(wrapper, index).vm.$emit('onChange');

        it('saves the choice', async () => {
            const wrapper = await h.mountWidget(speaking);
            toggle(wrapper);
            expect(store().isLocal).toBe(false);
            expect(localStorage.getItem(key)).toBe('false');
            toggle(wrapper);
            expect(store().isLocal).toBe(true);
            expect(localStorage.getItem(key)).toBe('true');
        });

        // the reset was asked after isLocal had been changed, and a store that is not local ignores it:
        // the local model stayed in memory and the led stayed green
        it('local to remote: the local model that was loaded is reset', async () => {
            const wrapper = await h.mountWidget(speaking);
            store().isModelLoaded = true;
            toggle(wrapper);
            expect(h.sent(worker(), 'reset')).toHaveLength(1);
            expect(store().isModelLoaded).toBe(false);
            expect(store().isLocal).toBe(false);
        });

        it('local to remote: nothing to reset when nothing was loaded', async () => {
            const wrapper = await h.mountWidget({ ...speaking, loaded: false });
            store().isModelLoaded = false;
            toggle(wrapper);
            expect(worker().posted).toEqual([]);
        });

        it('remote to local: loads the local model if something was loaded', async () => {
            const wrapper = await h.mountWidget(speaking);
            store().isLocal = false;
            store().isModelLoaded = true;
            const asked = vi.fn();
            h.emitter.on(load, asked);
            toggle(wrapper);
            expect(asked).toHaveBeenCalledOnce();
            expect(store().isLocal).toBe(true);
        });

        it('remote to local: nothing to load when nothing was loaded', async () => {
            const wrapper = await h.mountWidget({ ...speaking, loaded: false });
            store().isLocal = false;
            store().isModelLoaded = false;
            const asked = vi.fn();
            h.emitter.on(load, asked);
            toggle(wrapper);
            expect(asked).not.toHaveBeenCalled();
        });
    });

    describe('the config prop', () => {
        const config = (c) => ({ editable: false, config: c });

        it('sets the models and servers of the stores, merging what it does not mention', async () => {
            await h.mountWidget({ props: config({
                llm: { isLocal: false, modelOptions: { model: 'org/other' }, remoteOptions: { url: 'http://srv' } },
                tts: { modelOptions: { voice: 'am_adam' }, remoteOptions: { model: 'x' } },
            }) });
            expect(h.chatStore.isLocal).toBe(false);
            expect(h.chatStore.modelOptions).toMatchObject({ model: 'org/other', dtype: 'q4', device: 'CPU' });
            expect(h.chatStore.remoteOptions).toMatchObject({ url: 'http://srv', max_tokens: 256 });
            expect(h.kokoroStore.modelOptions).toMatchObject({ voice: 'am_adam', dtype: 'q8' });
            expect(h.kokoroStore.remoteOptions).toMatchObject({ model: 'x', url: 'http://localhost:8880' });
        });

        it('ignores what the stores do not have', async () => {
            await h.mountWidget({ props: config({ llm: { nothing: 1, modelOptions: { nope: 2 } } }) });
            expect(h.chatStore.nothing).toBeUndefined();
            expect(h.chatStore.modelOptions.nope).toBeUndefined();
        });

        it('sets the options of the widget', async () => {
            const wrapper = await h.mountWidget({ options: { generateSpeech: false, useEmbeddings: false }, props: config({ generateSpeech: true, useEmbeddings: true }) });
            expect(checkbox(wrapper, 'generateSpeech').element.checked).toBe(true);
            expect(checkbox(wrapper, 'useEmbeddings').element.checked).toBe(true);
        });

        // `if(props.config.useEmbeddings)`: false is falsy, so a config could only turn things on
        it('can also turn them off, over what was saved', async () => {
            const wrapper = await h.mountWidget({ options: { generateSpeech: true, useEmbeddings: true }, props: config({ generateSpeech: false, useEmbeddings: false }) });
            expect(checkbox(wrapper, 'generateSpeech').element.checked).toBe(false);
            expect(checkbox(wrapper, 'useEmbeddings').element.checked).toBe(false);
        });

        it('a threshold of 0 is a threshold: what is orthogonal to the message is retrieved', async () => {
            const tools = [{ name: 'weather', description: 'get the weather' }];
            const wrapper = await h.mountWidget({ options: { useEmbeddings: true, threshold: 0.8 }, props: { tools, ...config({ threshold: 0 }) } });
            const orthogonal = (text) => (text === 'hello' ? [1, 0] : [0, 1]); // similarity 0
            await h.loadEmbeddings(orthogonal);
            await h.open(wrapper);
            await h.type(wrapper, 'hello');
            await h.send(wrapper);
            await h.embed(orthogonal);
            expect(h.sent(h.chatbot, 'streaming')[0].tools).toEqual(tools);
        });

        it('is not saved: the next widget without it starts from what the user saved', async () => {
            await h.mountWidget({ props: config({ generateSpeech: true }) });
            expect(saved().generateSpeech).toBe(false);
        });
    });

    describe('the most tool steps', () => {
        it('is saved, is what the store goes by, and keeps a whole number from 0', async () => {
            const wrapper = await h.mountWidget({ stubs: { NumberField: false } });
            expect(h.chatStore.maxToolRounds).toBe(10);
            for(const [typed, kept] of [['3', 3], ['0', 0], ['-1', 10], ['1.5', 10], ['', 10], ['4', 4]]) {
                await wrapper.find('#maxToolRounds').setValue(typed);
                expect(h.chatStore.maxToolRounds).toBe(kept);
                expect(JSON.parse(localStorage.getItem('chatbotWidget#Options')).maxToolRounds).toBe(kept);
            }
        });

        it('can be set by the config of the app', async () => {
            await h.mountWidget({ props: { editable: false, config: { maxToolRounds: 0 } } });
            expect(h.chatStore.maxToolRounds).toBe(0);
        });

        it('empties what streamed when the model is asked again', async () => {
            const wrapper = await h.mountWidget();
            await h.open(wrapper);
            await h.type(wrapper, 'hello');
            await h.send(wrapper);
            h.chatStore.channel.emit('ChatBotWidget#stream', 'a tool call');
            await nextTick();
            expect(wrapper.text()).toContain('a tool call');
            h.chatStore.channel.emit('ChatBotWidget#round');
            await nextTick();
            expect(wrapper.text()).not.toContain('a tool call');
            expect(h.busy(wrapper)).toBe(true);
        });
    });

    describe('the steps of the tools', () => {
        it('are shown while there are some, with a button that stops them', async () => {
            const wrapper = await h.mountWidget();
            await h.open(wrapper);
            const stop = () => wrapper.find('[data-testid="stop-tools"]');
            expect(stop().exists()).toBe(false);
            const stopTools = vi.spyOn(h.chatStore, 'stopTools');
            h.chatStore.maxToolRounds = 5;
            h.chatStore.toolStep = 2;
            await nextTick();
            expect(wrapper.text()).toContain('Tool step 2 of 5');
            await stop().trigger('click');
            expect(stopTools).toHaveBeenCalledOnce();
        });
    });

    describe('the voice options', () => {
        const panels = (wrapper) => wrapper.findAll('details summary').map((summary) => summary.text());

        it('are shown only while speech is generated, and the voice is freed when it is turned off', async () => {
            const wrapper = await h.mountWidget();
            expect(panels(wrapper)).not.toContain('TTS Options');

            await wrapper.find('#generateSpeech').setValue(true);
            expect(panels(wrapper)).toEqual(['LLM Options', 'TTS Options']);
            expect(h.sent(h.kokoro, 'reset')).toHaveLength(0);

            await wrapper.find('#generateSpeech').setValue(false);
            expect(panels(wrapper)).toEqual(['LLM Options']);
            expect(h.sent(h.kokoro, 'reset')).toHaveLength(1);
        });
    });

    describe('a turn that is taken up again', () => {
        it('makes the chat busy, and shows what streams', async () => {
            const wrapper = await h.mountWidget();
            await h.open(wrapper);
            expect(h.busy(wrapper)).toBe(false);
            h.chatStore.channel.emit('ChatBotWidget#resume');
            h.chatStore.channel.emit('ChatBotWidget#stream', 'going on');
            await nextTick();
            expect(h.busy(wrapper)).toBe(true);
            expect(wrapper.text()).toContain('going on');
        });
    });
});
