import { describe, it, expect, vi } from 'vitest';
import { nextTick } from 'vue';
import { useWidgetHarness } from './helpers/widgetHarness';

vi.mock('@huggingface/transformers', () => ({
    pipeline: vi.fn(), env: {}, TextStreamer: class {}, InterruptableStoppingCriteria: class { interrupt(){} }, mean_pooling: vi.fn(), RawAudio: class {},
}));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: vi.fn() }, TextSplitterStream: class {} }));

describe('the widget shows what a model that thinks thought', () => {
    const h = useWidgetHarness();
    // the real block of the thought is rendered (the rest of the widget's children are stubs)
    const widget = () => h.mountWidget({ stubs: { ReasoningBlock: false } });
    const ask = async (wrapper) => {
        await h.open(wrapper);
        await h.type(wrapper, 'hello');
        await h.send(wrapper);
    };
    const stream = async (piece) => {
        h.chatbot.reply({ jobType: 'streaming', response: piece });
        await nextTick();
    };
    const blocks = (wrapper) => wrapper.findAll('.reasoning-block');
    const answers = (wrapper) => wrapper.findAll('.message-text').map((m) => m.text());

    describe('a message in the history', () => {
        it('has its thought in a block that is closed, above the answer', async () => {
            const wrapper = await widget();
            await h.chatStore.addMessage('assistant', 'The answer.', { text: 'The thought.', status: 'done' });
            await h.open(wrapper);
            await nextTick();
            expect(blocks(wrapper)).toHaveLength(1);
            expect(blocks(wrapper)[0].find('.reasoning-text').text()).toBe('The thought.');
            expect(blocks(wrapper)[0].find('summary').text()).toBe('Thought');
            expect(blocks(wrapper)[0].element.open).toBe(false);
            expect(answers(wrapper).at(-1)).toBe('The answer.');
            const bubble = wrapper.findAll('.message-bubble').at(-1);
            expect(bubble.element.children[0].classList.contains('reasoning-block')).toBe(true);
        });

        it('a message that has none has no block, and the bubble is as it was', async () => {
            const wrapper = await widget();
            await h.chatStore.addMessage('assistant', 'Plain.');
            await h.open(wrapper);
            await nextTick();
            expect(blocks(wrapper)).toHaveLength(0);
            expect(h.bubbles(wrapper).at(-1)).toBe('Plain.');
        });

        it('what is spoken is the answer: the thought is not in the text that the player is given', async () => {
            const wrapper = await widget();
            await h.chatStore.addMessage('assistant', 'The answer.', { text: 'The thought.', status: 'done' });
            await h.open(wrapper);
            await nextTick();
            // the greeting has a player too: the last one is the message that was added
            const player = wrapper.findAllComponents({ name: 'AudioPlayer' }).at(-1);
            expect(player.props('audioKey')).toBe('The answer.');
        });
    });

    describe('a message that is being written', () => {
        it('splits as it arrives: the thought in an open block that says it is thinking, the answer in the bubble', async () => {
            const wrapper = await widget();
            await ask(wrapper);
            await stream('<think>I should gre');
            expect(blocks(wrapper)).toHaveLength(1);
            expect(blocks(wrapper)[0].find('.reasoning-text').text()).toBe('I should gre');
            expect(blocks(wrapper)[0].find('summary').text()).toBe('Thinking…');
            expect(blocks(wrapper)[0].element.open).toBe(true);
            expect(answers(wrapper).at(-1)).toBe('');

            await stream('et.</think>Hel');
            expect(blocks(wrapper)[0].find('.reasoning-text').text()).toBe('I should greet.');
            expect(blocks(wrapper)[0].find('summary').text()).toBe('Thought');
            expect(blocks(wrapper)[0].element.open).toBe(false);
            expect(answers(wrapper).at(-1)).toBe('Hel');

            await stream('lo!');
            expect(answers(wrapper).at(-1)).toBe('Hello!');
        });

        it('never shows a tag that is cut in the middle: the dots stay until there is something to show', async () => {
            const wrapper = await widget();
            await ask(wrapper);
            await stream('<th');
            expect(wrapper.find('.bouncing-dots').exists()).toBe(true);
            expect(wrapper.text()).not.toContain('<th');
            expect(blocks(wrapper)).toHaveLength(0);
            await stream('ink>plan');
            expect(wrapper.find('.bouncing-dots').exists()).toBe(false);
            expect(blocks(wrapper)).toHaveLength(1);
            expect(wrapper.text()).not.toContain('<think');
        });

        it('the tag that opens a thought shows the block at once, empty, thinking', async () => {
            const wrapper = await widget();
            await ask(wrapper);
            await stream('<think>');
            expect(blocks(wrapper)).toHaveLength(1);
            expect(blocks(wrapper)[0].find('summary').text()).toBe('Thinking…');
            expect(wrapper.find('.bouncing-dots').exists()).toBe(false);
        });

        it('a text with no thought is a bubble as it was, with no block', async () => {
            const wrapper = await widget();
            await ask(wrapper);
            await stream('Hel');
            await stream('lo');
            expect(blocks(wrapper)).toHaveLength(0);
            expect(answers(wrapper).at(-1)).toBe('Hello');
        });

        it('a model that thinks, then the final answer: the history has the answer and the thought, and the pending one is gone', async () => {
            const wrapper = await widget();
            await ask(wrapper);
            await stream('<think>plan</think>Hello!');
            h.chatbot.reply({ jobType: 'response', response: [{ generated_text: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: '<think>plan</think>Hello!' }] }] });
            h.chatbot.reply({ jobType: 'done' });
            await nextTick();
            expect(h.chatStore.getLastMessage()).toMatchObject({ role: 'assistant', content: 'Hello!', reasoning: { text: 'plan', status: 'done' } });
            expect(blocks(wrapper)).toHaveLength(1);
            expect(answers(wrapper).filter((a) => a === 'Hello!')).toHaveLength(1);
            expect(wrapper.find('.bouncing-dots').exists()).toBe(false);
            expect(wrapper.errors).toEqual([]);
        });
    });
});
