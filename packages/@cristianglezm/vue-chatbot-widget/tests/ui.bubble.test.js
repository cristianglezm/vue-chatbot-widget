import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import BubbleButton from '../src/components/ui/BubbleButton.vue';
import DetailsPanel from '../src/components/ui/DetailsPanel.vue';

const read = (name) => readFileSync(join(import.meta.dirname, '../src/components/ui', name), 'utf8');

describe('BubbleButton', () => {
    it('is a button in a bubble, with the slot as its text', () => {
        const wrapper = mount(BubbleButton, { slots: { default: 'More' } });
        expect(wrapper.element.tagName).toBe('BUTTON');
        expect(wrapper.classes()).toContain('bubble-btn');
        expect(wrapper.text()).toBe('More');
    });
    it('does not submit a form: its type is button', () => {
        expect(mount(BubbleButton).attributes('type')).toBe('button');
    });
    it('clicks, and a disabled one does not', async () => {
        const wrapper = mount(BubbleButton);
        await wrapper.trigger('click');
        expect(wrapper.emitted('click')).toHaveLength(1);
        const off = mount(BubbleButton, { attrs: { disabled: true, title: 'why', id: 'b', 'data-testid': 't' } });
        expect(off.element.disabled).toBe(true);
        expect(off.attributes()).toMatchObject({ title: 'why', id: 'b', 'data-testid': 't' });
        await off.trigger('click');
        expect(off.emitted('click')).toBeUndefined();
    });
});

describe('the bubble look', () => {
    it('is written once, and the button and the heading of a details panel use it', () => {
        expect(read('bubble.css')).toContain('.bubble-btn');
        expect(read('BubbleButton.vue')).toContain('src="./bubble.css"');
        expect(read('DetailsPanel.vue')).toContain('src="./bubble.css"');
        expect(read('DetailsPanel.vue')).not.toMatch(/\.bubble-btn\s*\{/);
    });
    it('the heading of a details panel is still a bubble', () => {
        const wrapper = mount(DetailsPanel, { props: { summary: 'More' } });
        expect(wrapper.find('summary').classes()).toContain('bubble-btn');
    });
    it('dims a disabled bubble, and does not light it on hover', () => {
        expect(read('bubble.css')).toMatch(/\.bubble-btn:hover:not\(:disabled\)/);
        expect(read('bubble.css')).toMatch(/\.bubble-btn:disabled\s*\{[^}]*opacity: 0\.5/);
    });
});
