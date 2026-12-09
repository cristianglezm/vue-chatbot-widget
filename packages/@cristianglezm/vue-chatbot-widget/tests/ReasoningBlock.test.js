import { describe, it, expect, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import ReasoningBlock from '../src/components/ReasoningBlock.vue';

let wrapper;
const make = (props) => {
    wrapper = mount(ReasoningBlock, { props });
    return wrapper;
};
afterEach(() => wrapper?.unmount());
const details = () => wrapper.find('details').element;

describe('ReasoningBlock', () => {
    it('shows the thought as it is, with its lines', () => {
        make({ text: 'First.\n  Second.' });
        expect(wrapper.find('.reasoning-text').element.textContent).toBe('First.\n  Second.');
    });

    it('does not read the thought as markup', () => {
        make({ text: '<b>not bold</b> <script>x</script>' });
        expect(wrapper.find('.reasoning-text').element.innerHTML).not.toContain('<b>');
        expect(wrapper.find('.reasoning-text').text()).toBe('<b>not bold</b> <script>x</script>');
    });

    it('while the model thinks it says so, is open, and says that it is thinking', () => {
        make({ text: 'plan', streaming: true });
        expect(wrapper.find('summary').text()).toBe('Thinking…');
        expect(details().open).toBe(true);
        expect(wrapper.find('details').attributes('data-state')).toBe('thinking');
    });

    it('when it is done it says Thought and is closed', () => {
        make({ text: 'plan' });
        expect(wrapper.find('summary').text()).toBe('Thought');
        expect(details().open).toBe(false);
        expect(wrapper.find('details').attributes('data-state')).toBe('done');
    });

    it('closes when the thinking ends, and opens when it starts again', async () => {
        make({ text: 'plan', streaming: true });
        await wrapper.setProps({ streaming: false });
        expect(details().open).toBe(false);
        expect(wrapper.find('summary').text()).toBe('Thought');
        await wrapper.setProps({ streaming: true });
        expect(details().open).toBe(true);
    });

    it('a click on the summary opens it, and another closes it', async () => {
        make({ text: 'plan' });
        await wrapper.find('summary').trigger('click');
        expect(details().open).toBe(true);
        await wrapper.find('summary').trigger('click');
        expect(details().open).toBe(false);
    });

    it('what the person chose is kept while the model goes on thinking: it does not open again under them', async () => {
        make({ text: 'a', streaming: true });
        await wrapper.find('summary').trigger('click');
        expect(details().open).toBe(false);
        await wrapper.setProps({ text: 'a longer thought' });
        expect(details().open).toBe(false);
        expect(wrapper.find('.reasoning-text').text()).toBe('a longer thought');
    });

    it('a block that the person closed while the model thought opens by itself for the next thought', async () => {
        make({ text: 'a', streaming: true });
        await wrapper.find('summary').trigger('click');
        expect(details().open).toBe(false);
        await wrapper.setProps({ streaming: false });
        await wrapper.setProps({ streaming: true });
        expect(details().open).toBe(true);
    });

    it('but the choice is forgotten when the thinking ends or begins: the next thought opens by itself', async () => {
        make({ text: 'a', streaming: true });
        await wrapper.find('summary').trigger('click');
        expect(details().open).toBe(false);
        await wrapper.setProps({ streaming: false });
        expect(details().open).toBe(false);
        await wrapper.find('summary').trigger('click');
        expect(details().open).toBe(true);
        await wrapper.setProps({ streaming: true });
        expect(details().open).toBe(true);
    });

    it('the click does not toggle the details by itself as well (it would open and close at once)', async () => {
        make({ text: 'plan' });
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        wrapper.find('summary').element.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
    });

    it('is a group that can be read: the summary can be reached with the keyboard', () => {
        make({ text: 'plan' });
        expect(wrapper.find('summary').element.tabIndex).toBeGreaterThanOrEqual(0);
    });
});
