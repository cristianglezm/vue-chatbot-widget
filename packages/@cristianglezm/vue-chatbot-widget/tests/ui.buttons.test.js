import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import SafeButton from '../src/components/ui/SafeButton.vue';
import UnsafeButton from '../src/components/ui/UnsafeButton.vue';

describe.each([
    ['SafeButton', SafeButton, 'safe-button'],
    ['UnsafeButton', UnsafeButton, 'unsafe-button'],
])('%s', (_name, Button, cls) => {
    it('is a button of its kind, with the slot as its text', () => {
        const wrapper = mount(Button, { slots: { default: 'Go' } });
        expect(wrapper.element.tagName).toBe('BUTTON');
        expect(wrapper.classes()).toEqual(expect.arrayContaining(['cw-button', cls]));
        expect(wrapper.text()).toBe('Go');
    });

    it('does not submit a form: its type is button', () => {
        expect(mount(Button).attributes('type')).toBe('button');
    });

    it('clicks, and a disabled one does not', async () => {
        const wrapper = mount(Button, { slots: { default: 'Go' } });
        await wrapper.trigger('click');
        expect(wrapper.emitted('click')).toHaveLength(1);
        const off = mount(Button, { attrs: { disabled: true, title: 'why' } });
        expect(off.element.disabled).toBe(true);
        expect(off.attributes('title')).toBe('why');
        await off.trigger('click');
        expect(off.emitted('click')).toBeUndefined();
    });

    it('has the size that it is given, and none for the normal one', () => {
        expect(mount(Button).classes()).not.toContain('small');
        expect(mount(Button, { props: { size: 'small' } }).classes()).toContain('small');
    });
});

describe('the buttons that use them', () => {
    const read = (name) => readFileSync(join(import.meta.dirname, '../src/components', name), 'utf8');
    it('no longer write their own copy of the rules', () => {
        expect(read('CacheManager.vue')).not.toMatch(/\.unsafe-button\s*\{/);
        expect(read('CacheManager.vue')).not.toContain('<button');
    });
    it('the margin of every button is one variable that a host of the buttons can set', () => {
        const css = readFileSync(join(import.meta.dirname, '../src/components/ui/button.css'), 'utf8');
        expect(css).toContain('var(--cw-button-margin, 0.6rem 0.6rem 0rem 1.25rem)');
    });
});
