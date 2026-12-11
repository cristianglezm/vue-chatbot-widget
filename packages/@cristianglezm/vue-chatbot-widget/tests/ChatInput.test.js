import { describe, it, expect, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ChatInput from '../src/components/ChatInput.vue';
import TypingIndicator from '../src/components/TypingIndicator.vue';

describe('ChatInput', () => {
    let wrapper;
    afterEach(() => wrapper?.unmount());
    const make = (props = {}) => {
        wrapper = mount(ChatInput, {
            props: { modelValue: '', 'onUpdate:modelValue': (v) => wrapper.setProps({ modelValue: v }), ...props },
            attachTo: document.body,
        });
        return wrapper;
    };
    const press = (init) => wrapper.find('textarea').trigger('keydown', init);

    it('shows the text, and updates it as it is typed', async () => {
        make({ modelValue: 'hi' });
        expect(wrapper.find('textarea').element.value).toBe('hi');
        await wrapper.find('textarea').setValue('hello');
        expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['hello']);
    });

    it('sends with Enter, and with the button', async () => {
        make({ modelValue: 'x' });
        await press({ key: 'Enter' });
        expect(wrapper.emitted('send')).toHaveLength(1);
        await wrapper.find('button').trigger('click');
        expect(wrapper.emitted('send')).toHaveLength(2);
    });

    it('does not let Enter put a new line in the text it sends', async () => {
        make();
        const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
        wrapper.find('textarea').element.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });

    it('makes a new line with Shift+Enter and does not send', async () => {
        make({ modelValue: 'hello' });
        await press({ key: 'Enter', shiftKey: true });
        expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['hello\n']);
        expect(wrapper.emitted('send')).toBeUndefined();
    });

    it('does not let the browser add its own new line to the one that Shift+Enter makes', () => {
        make();
        const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true });
        wrapper.find('textarea').element.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });

    it('only confirms the text of an input method when Enter is pressed while composing', async () => {
        make({ modelValue: 'ni' });
        await press({ key: 'Enter', isComposing: true });
        await press({ key: 'Enter', keyCode: 229 });
        expect(wrapper.emitted('send')).toBeUndefined();
        await press({ key: 'Enter', shiftKey: true, isComposing: true });
        expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    });

    it('ignores the other keys', async () => {
        make({ modelValue: 'a' });
        await press({ key: 'a' });
        expect(wrapper.emitted('send')).toBeUndefined();
    });

    it('is disabled while the chat is busy, and does not send', async () => {
        make({ busy: true });
        expect(wrapper.find('textarea').element.disabled).toBe(true);
        expect(wrapper.find('textarea').classes()).toContain('disabled');
        expect(wrapper.find('button').element.disabled).toBe(true);
        await wrapper.find('button').trigger('click');
        expect(wrapper.emitted('send')).toBeUndefined();
    });

    it('takes the focus back when it is free again, and not before', async () => {
        make({ busy: true });
        wrapper.find('textarea').element.blur();
        await wrapper.setProps({ modelValue: 'typing' });
        expect(document.activeElement).not.toBe(wrapper.find('textarea').element);
        await wrapper.setProps({ busy: false });
        expect(document.activeElement).toBe(wrapper.find('textarea').element);
    });
});

describe('the look of the input', () => {
    // a rule of the widget does not reach inside a component: the field has to say how it looks when it is busy and empty
    const css = readFileSync(join(import.meta.dirname, '../src/components/ChatInput.vue'), 'utf8');
    it('dims the field while the chat is busy', () => {
        expect(css).toMatch(/textarea\.disabled\s*\{[^}]*opacity: 0\.5/);
    });
    it('shows the placeholder paler than the text', () => {
        expect(css).toMatch(/textarea::placeholder\s*\{[^}]*opacity: 0\.5/);
    });
});

describe('TypingIndicator', () => {
    it('is three dots, said as a status', () => {
        const wrapper = mount(TypingIndicator);
        expect(wrapper.findAll('.dot')).toHaveLength(3);
        expect(wrapper.find('.bouncing-dots').exists()).toBe(true);
        expect(wrapper.attributes()).toMatchObject({ role: 'status', 'aria-label': 'assistant is typing' });
    });
});
