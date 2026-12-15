import { describe, it, expect, vi, afterEach } from 'vitest';
import { defineComponent, nextTick, ref, watch } from 'vue';
import { mount } from '@vue/test-utils';
import { useWidgetPlacement } from '../src/composables/useWidgetPlacement';

// the window is 1024x768 in jsdom, and it has no layout: the box says what size it has
const host = (size: { width: number; height: number } | null = { width: 300, height: 120 }) => {
    const box = size ? ({ getBoundingClientRect: () => ({ ...size }) } as unknown as HTMLElement) : null;
    const chatBox = ref<HTMLElement | null>(box);
    let api!: ReturnType<typeof useWidgetPlacement>;
    const wrapper = mount(defineComponent({
        setup() {
            api = useWidgetPlacement(chatBox);
            return () => null;
        },
    }));
    const resize = (width: number, height: number) => {
        chatBox.value = { getBoundingClientRect: () => ({ width, height }) } as unknown as HTMLElement;
    };
    return { api, wrapper, resize };
};

afterEach(() => { vi.restoreAllMocks(); });

describe('useWidgetPlacement', () => {
    it('starts closed, not expanded, and at the origin until it is placed', () => {
        const { api } = host();
        expect([api.chatOpened.value, api.expanded.value]).toEqual([false, false]);
        expect(api.position.value).toEqual({ x: 0, y: 0 });
    });

    describe('the corner', () => {
        it('is the bottom right one, 20 from the edges, with the size that the widget has', () => {
            const { api } = host({ width: 300, height: 120 });
            api.resetPosition();
            expect(api.position.value).toEqual({ x: 1024 - 300 - 20, y: 768 - 120 - 20 });
        });

        it('does nothing without the element', () => {
            const { api } = host(null);
            api.resetPosition();
            api.keepInViewport();
            expect(api.position.value).toEqual({ x: 0, y: 0 });
        });
    });

    describe('keeping it inside the window', () => {
        it('moves it up and left only as much as it needs', () => {
            const { api, resize } = host({ width: 300, height: 120 });
            api.resetPosition();
            resize(300, 500);
            api.keepInViewport();
            expect(api.position.value).toEqual({ x: 1024 - 300 - 20, y: 768 - 500 - 20 });
        });

        it('leaves it where it is when it fits', () => {
            const { api } = host({ width: 300, height: 120 });
            api.onMouseDown({ clientX: 0, clientY: 0 } as MouseEvent);
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 50 }));
            document.dispatchEvent(new MouseEvent('mouseup'));
            api.keepInViewport();
            expect(api.position.value).toEqual({ x: 40, y: 50 });
        });

        // a write of the same place would still make everything that watches the position run again
        it('does not write the position when it fits', async () => {
            const { api } = host({ width: 300, height: 120 });
            api.resetPosition();
            await nextTick();
            const changed = vi.fn();
            watch(api.position, changed);
            api.keepInViewport();
            await nextTick();
            expect(changed).not.toHaveBeenCalled();
        });

        it('never puts it at a negative position, when the window is smaller than the widget', () => {
            const { api } = host({ width: 2000, height: 2000 });
            api.keepInViewport();
            expect(api.position.value).toEqual({ x: 0, y: 0 });
        });
    });

    describe('the chat', () => {
        it('opens and closes, and after the render the widget is kept inside the window', async () => {
            const { api, resize } = host({ width: 300, height: 120 });
            api.resetPosition();
            api.toggleChat();
            expect(api.chatOpened.value).toBe(true);
            resize(300, 500);
            await nextTick();
            expect(api.position.value.y).toBe(768 - 500 - 20);
            api.toggleChat();
            expect(api.chatOpened.value).toBe(false);
        });

        it('is not expanded after it is toggled', () => {
            const { api } = host();
            api.fullScreen(true);
            api.toggleChat();
            expect(api.expanded.value).toBe(false);
            expect(api.chatOpened.value).toBe(false);
        });
    });

    describe('the whole window', () => {
        it('opens the chat at 20, 20', () => {
            const { api } = host();
            api.fullScreen(true);
            expect([api.expanded.value, api.chatOpened.value]).toEqual([true, true]);
            expect(api.position.value).toEqual({ x: 20, y: 20 });
        });

        it('going back closes the chat and puts the widget in the corner with its size after the render', async () => {
            const { api, resize } = host({ width: 300, height: 500 });
            api.fullScreen(true);
            api.fullScreen(false);
            expect([api.expanded.value, api.chatOpened.value]).toEqual([false, false]);
            // not yet: the size is the old one until the render
            expect(api.position.value).toEqual({ x: 20, y: 20 });
            resize(300, 120);
            await nextTick();
            expect(api.position.value).toEqual({ x: 1024 - 300 - 20, y: 768 - 120 - 20 });
        });
    });
});
