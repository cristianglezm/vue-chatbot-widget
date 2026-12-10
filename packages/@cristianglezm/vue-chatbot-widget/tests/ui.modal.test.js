import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import ModalDialog from '../src/components/ui/ModalDialog.vue';
import ConfirmModal from '../src/components/ConfirmModal.vue';
import MultiProgressModal from '../src/components/MultiProgressModal.vue';
import mitt from 'mitt';

// jsdom has no <dialog>.showModal()/close()
beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function(){ this.setAttribute('open', ''); });
    HTMLDialogElement.prototype.close = vi.fn(function(){ this.removeAttribute('open'); this.dispatchEvent(new Event('close')); });
});
afterEach(() => { delete HTMLDialogElement.prototype.showModal; delete HTMLDialogElement.prototype.close; });

describe('ModalDialog', () => {
    const make = (props = {}, attrs = {}) => mount(ModalDialog, { props, attrs, slots: { default: '<p class="inside">in</p>' } });

    it('is a dialog that holds what it is given, and its attributes are the dialog\'s', () => {
        const wrapper = make({}, { id: 'd', 'data-testid': 't' });
        expect(wrapper.element.tagName).toBe('DIALOG');
        expect(wrapper.attributes()).toMatchObject({ id: 'd', 'data-testid': 't' });
        expect(wrapper.find('.inside').exists()).toBe(true);
        expect(wrapper.find('h2').exists()).toBe(false);
    });

    it('is opened and closed by whoever has it, and says close however it was closed', async () => {
        const wrapper = make();
        wrapper.vm.open();
        expect(wrapper.element.hasAttribute('open')).toBe(true);
        wrapper.vm.close();
        expect(wrapper.element.hasAttribute('open')).toBe(false);
        expect(wrapper.emitted('close')).toHaveLength(1);
        wrapper.element.dispatchEvent(new Event('close'));
        expect(wrapper.emitted('close')).toHaveLength(2);
    });

    it('has a title, and a cross only when it is closable; the cross says dismiss and does not close it', async () => {
        const wrapper = make({ title: 'Sure?', closable: true });
        wrapper.vm.open();
        expect(wrapper.find('h2').text()).toBe('Sure?');
        await wrapper.find('button[aria-label="Close"]').trigger('click');
        expect(wrapper.emitted('dismiss')).toHaveLength(1);
        expect(wrapper.element.hasAttribute('open')).toBe(true);
        expect(make({ title: 'x' }).find('button').exists()).toBe(false);
    });

    it('says that Esc was pressed, and keeps itself open while it is locked', async () => {
        const wrapper = make({ locked: true });
        const event = new Event('cancel', { cancelable: true });
        wrapper.element.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(wrapper.emitted('cancel')).toHaveLength(1);
        const free = make();
        const other = new Event('cancel', { cancelable: true });
        free.element.dispatchEvent(other);
        expect(other.defaultPrevented).toBe(false);
        expect(free.emitted('cancel')).toHaveLength(1);
    });

    it('cannot be dismissed with the cross while it is locked', () => {
        expect(make({ title: 't', closable: true, locked: true }).find('button[aria-label="Close"]').element.disabled).toBe(true);
    });

    it.each([['wide'], ['fit'], ['form']])('has the size %s, and tall', (size) => {
        const wrapper = make({ size, tall: true });
        expect(wrapper.classes()).toEqual(expect.arrayContaining([size, 'tall']));
    });
});

describe('the modals that use it', () => {
    const attach = (component, props) => mount(component, { props: { channel: mitt(), ...props }, attachTo: document.body });
    afterEach(() => { document.body.innerHTML = ''; });

    it('ConfirmModal is a ModalDialog with the id that it is given', () => {
        const wrapper = attach(ConfirmModal, { id: 'c', on: 'ask' });
        expect(wrapper.findComponent(ModalDialog).exists()).toBe(true);
        expect(document.getElementById('c').tagName).toBe('DIALOG');
    });

    it('ConfirmModal keeps the dialog open on Esc, so that the requests that wait are not left stuck', async () => {
        const channel = mitt();
        mount(ConfirmModal, { props: { channel, id: 'c2', on: 'ask' }, attachTo: document.body });
        vi.useFakeTimers();
        channel.emit('ask', { title: 't', message: 'm', btnNo: 'n', btnYes: 'y' });
        channel.emit('ask', { title: 't2', message: 'm2', btnNo: 'n', btnYes: 'y' });
        await vi.advanceTimersByTimeAsync(30);
        const event = new Event('cancel', { cancelable: true });
        document.getElementById('c2').dispatchEvent(event);
        vi.useRealTimers();
        expect(event.defaultPrevented).toBe(true);
    });

    it('MultiProgressModal is a ModalDialog with the id, the role and the label that it had', () => {
        const wrapper = attach(MultiProgressModal, { id: 'm', on: 'progress' });
        expect(wrapper.findComponent(ModalDialog).exists()).toBe(true);
        expect(document.getElementById('m').getAttribute('aria-labelledby')).toBe('modalTitle');
        expect(document.getElementById('m').getAttribute('role')).toBe('dialog');
    });
});
