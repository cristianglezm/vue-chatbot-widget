import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import ChatMessage from '../src/components/ChatMessage.vue';
import MessageActions from '../src/components/MessageActions.vue';
import ReasoningBlock from '../src/components/ReasoningBlock.vue';
import { vScrollIntoView } from '../src/directives/scrollIntoView';

afterEach(() => { delete Element.prototype.scrollIntoView; });

describe('ChatMessage', () => {
    it('says who speaks and what they say', () => {
        const wrapper = mount(ChatMessage, { props: { role: 'assistant', content: 'Hello\nthere' } });
        expect(wrapper.find('.chat-role').text()).toBe('assistant');
        expect(wrapper.find('.message-text').text()).toBe('Hello\nthere');
        expect(wrapper.findComponent(ReasoningBlock).exists()).toBe(false);
    });

    it('shows what a model that thinks thought, above the answer, as a block that is streaming or done', () => {
        const wrapper = mount(ChatMessage, { props: { role: 'assistant', content: 'a', reasoning: { text: 'hmm', streaming: true } } });
        const block = wrapper.findComponent(ReasoningBlock);
        expect(block.props()).toMatchObject({ text: 'hmm', streaming: true });
        expect(wrapper.find('.message-bubble').element.firstElementChild).toBe(block.element);
    });

    it('shows its slot in place of the bubble', () => {
        const wrapper = mount(ChatMessage, { props: { role: 'assistant' }, slots: { default: '<i class="dots" />' } });
        expect(wrapper.find('.dots').exists()).toBe(true);
        expect(wrapper.find('.message-bubble').exists()).toBe(false);
        expect(wrapper.find('.chat-role').text()).toBe('assistant');
    });

    it('keeps the bubble in sight only when it is asked to follow', () => {
        Element.prototype.scrollIntoView = vi.fn();
        mount(ChatMessage, { props: { role: 'assistant', content: 'a' } });
        expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
        const followed = mount(ChatMessage, { props: { role: 'assistant', content: 'a', follow: true } });
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'end', behavior: 'smooth' });
        const calls = Element.prototype.scrollIntoView.mock.calls.length;
        return followed.setProps({ content: 'ab' }).then(() => {
            expect(Element.prototype.scrollIntoView.mock.calls.length).toBeGreaterThan(calls);
        });
    });

    it('does not follow, when updated, a bubble that was not asked to', async () => {
        Element.prototype.scrollIntoView = vi.fn();
        const wrapper = mount(ChatMessage, { props: { role: 'user', content: 'a' } });
        await wrapper.setProps({ content: 'ab' });
        expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    });
});

describe('MessageActions', () => {
    const make = (props = {}) => mount(MessageActions, {
        props: { content: 'the answer', audioPlayer: {}, ...props },
        global: { stubs: { AudioPlayer: { name: 'AudioPlayer', props: ['audioKey', 'isAudioPlaying'], emits: ['onRequestAudio'], template: '<i class="player" :data-key="audioKey" />' } } },
    });

    it('has the player for the text of the answer', () => {
        const wrapper = make();
        expect(wrapper.find('.player').attributes('data-key')).toBe('the answer');
    });
    it('says what the player asks for', async () => {
        const wrapper = make();
        wrapper.findComponent({ name: 'AudioPlayer' }).vm.$emit('onRequestAudio', 'say it');
        expect(wrapper.emitted('requestAudio')).toEqual([['say it']]);
    });
    it('asks for another answer, unless the chat is busy', async () => {
        const wrapper = make();
        await wrapper.find('button').trigger('click');
        expect(wrapper.emitted('regenerate')).toHaveLength(1);
        const busy = make({ busy: true });
        expect(busy.find('button').element.disabled).toBe(true);
        await busy.find('button').trigger('click');
        expect(busy.emitted('regenerate')).toBeUndefined();
    });
});

describe('the scroll directive', () => {
    it('scrolls the element to its end, smoothly, when it is mounted and when it is updated', () => {
        const el = { scrollIntoView: vi.fn() };
        vScrollIntoView.mounted(el);
        vScrollIntoView.updated(el);
        expect(el.scrollIntoView.mock.calls).toEqual([[{ block: 'end', behavior: 'smooth' }], [{ block: 'end', behavior: 'smooth' }]]);
    });
});
