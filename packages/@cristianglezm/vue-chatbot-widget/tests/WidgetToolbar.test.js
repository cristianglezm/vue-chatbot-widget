import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import WidgetToolbar from '../src/components/WidgetToolbar.vue';

describe('WidgetToolbar', () => {
    const make = (props = {}) => mount(WidgetToolbar, { props });

    it('has the title of the chat', () => {
        expect(make().find('h2').text()).toBe('ChatBot');
    });

    describe('the gear', () => {
        it('says that the options were asked for', async () => {
            const wrapper = make();
            await wrapper.find('.gear-button').trigger('click');
            expect(wrapper.emitted('toggleOptions')).toHaveLength(1);
        });
        it('looks disabled when the options cannot be changed', () => {
            expect(make({ editable: false }).find('.gear-button').classes()).toContain('disabled');
            expect(make({ editable: true }).find('.gear-button').classes()).not.toContain('disabled');
        });
    });

    describe('the button that expands the widget', () => {
        it('offers to expand it, and says so with true', async () => {
            const wrapper = make({ expanded: false });
            expect(wrapper.find('[aria-label="expand-button"]').exists()).toBe(true);
            expect(wrapper.find('[aria-label="unexpand-button"]').exists()).toBe(false);
            await wrapper.find('.expand-button').trigger('click');
            expect(wrapper.emitted('fullscreen')).toEqual([[true]]);
        });
        it('offers to shrink it when it is expanded, and says so with false', async () => {
            const wrapper = make({ expanded: true });
            expect(wrapper.find('[aria-label="unexpand-button"]').exists()).toBe(true);
            expect(wrapper.find('[aria-label="expand-button"]').exists()).toBe(false);
            await wrapper.find('.expand-button').trigger('click');
            expect(wrapper.emitted('fullscreen')).toEqual([[false]]);
        });
    });

    describe('the handle', () => {
        it('gives the mouse and the touch events that grab it, as they are', async () => {
            const wrapper = make();
            await wrapper.find('.grab-hand').trigger('mousedown', { clientX: 7 });
            await wrapper.find('.grab-hand').trigger('touchstart', { touches: [{ clientX: 3, clientY: 4 }] });
            expect(wrapper.emitted('grabMouse')).toHaveLength(1);
            expect(wrapper.emitted('grabMouse')[0][0]).toBeInstanceOf(MouseEvent);
            expect(wrapper.emitted('grabMouse')[0][0].clientX).toBe(7);
            expect(wrapper.emitted('grabTouch')).toHaveLength(1);
            expect(wrapper.emitted('grabTouch')[0][0].touches).toEqual([{ clientX: 3, clientY: 4 }]);
        });
        it('shows that it is grabbed while it is dragged', () => {
            expect(make({ dragging: true }).find('.grab-hand').classes()).toContain('grabbed');
            expect(make({ dragging: false }).find('.grab-hand').classes()).not.toContain('grabbed');
        });
    });

    describe('the light', () => {
        it('is on when the model is loaded and off when it is not', () => {
            expect(make({ online: true }).find('.status-icon circle').classes()).toEqual(['status-icon-online']);
            expect(make({ online: false }).find('.status-icon circle').classes()).toEqual(['status-icon-offline']);
        });
        it('loads the model when it is pressed', async () => {
            const wrapper = make();
            await wrapper.find('.status-icon').trigger('click');
            expect(wrapper.emitted('loadModel')).toHaveLength(1);
            expect(wrapper.find('.led-button').attributes('title')).toBe('load chatbot model');
        });
    });

    describe('the button that opens the chat', () => {
        it('says that the chat was asked to open or close, with the chat closed or open', async () => {
            for(const chatOpened of [false, true]){
                const wrapper = make({ chatOpened });
                await wrapper.find('.drop-menu').trigger('click');
                expect(wrapper.emitted('toggleChat')).toHaveLength(1);
            }
        });
        it('shows another icon when the chat is open', () => {
            const closed = make({ chatOpened: false }).find('.drop-menu svg').html();
            const opened = make({ chatOpened: true }).find('.drop-menu svg').html();
            expect(closed).not.toBe(opened);
        });
    });
});
