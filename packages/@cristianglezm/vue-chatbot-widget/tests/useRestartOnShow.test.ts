import { describe, it, expect, vi, afterEach } from 'vitest';
import { nextTick, ref } from 'vue';
import { useRestartOnShow } from '../src/composables/useRestartOnShow';
import { useListeners } from '../src/composables/useListeners';

afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
});

const make = ({ withParent = true } = {}) => {
    vi.useFakeTimers();
    const parent = document.createElement('div');
    const child = document.createElement('div');
    parent.appendChild(child);
    document.body.appendChild(parent);
    const element = ref<HTMLElement | null>(withParent ? child : null);
    const calls: string[] = [];
    const { later, dispose } = useListeners();
    const api = useRestartOnShow({ element, restart: () => calls.push('restart'), place: () => calls.push('place'), later });
    // the mutation observer tells a microtask after the change, the timer is the 50 ms of the widget
    const settle = async () => { await Promise.resolve(); await vi.advanceTimersByTimeAsync(50); await nextTick(); };
    return { api, parent, calls, settle, dispose, element };
};

describe('useRestartOnShow', () => {
    it('starts when it is mounted: after 50 ms, and it is placed after the render', async () => {
        const { api, calls, settle } = make();
        api.watch();
        expect(calls).toEqual([]);
        await vi.advanceTimersByTimeAsync(49);
        expect(calls).toEqual([]);
        await settle();
        expect(calls).toEqual(['restart', 'place']);
    });

    it('starts again when the parent goes from hidden to shown', async () => {
        const { api, parent, calls, settle } = make();
        api.watch();
        await settle();
        calls.length = 0;
        parent.style.display = 'none';
        await settle();
        expect(calls).toEqual([]);
        parent.style.display = 'block';
        await settle();
        expect(calls).toEqual(['restart', 'place']);
    });

    it('a parent that was hidden before the widget was mounted starts it when it is shown', async () => {
        const { api, parent, calls, settle } = make();
        parent.style.display = 'none';
        api.watch();
        await settle();
        calls.length = 0;
        parent.style.display = '';
        await settle();
        expect(calls).toEqual(['restart', 'place']);
    });

    it('any other change of the style of the parent is not a reason to start again', async () => {
        const { api, parent, calls, settle } = make();
        api.watch();
        await settle();
        calls.length = 0;
        parent.style.opacity = '0.5';
        await settle();
        parent.style.display = 'flex';
        await settle();
        parent.style.display = 'grid';
        await settle();
        expect(calls).toEqual([]);
    });

    it('a change of another attribute of the parent is not looked at', async () => {
        const { api, parent, calls, settle } = make();
        parent.style.display = 'none';
        api.watch();
        await settle();
        calls.length = 0;
        parent.style.display = 'block';
        parent.removeAttribute('style');
        parent.setAttribute('data-x', '1');
        await settle();
        // the style change above is the one that counts: once
        expect(calls).toEqual(['restart', 'place']);
        calls.length = 0;
        parent.setAttribute('class', 'a');
        await settle();
        expect(calls).toEqual([]);
    });

    // the new conversation has another size: where the widget goes is known only after the render
    it('is placed after the render, not in the same turn as the restart', async () => {
        const { api, calls } = make();
        api.watch();
        vi.advanceTimersByTime(50);
        expect(calls).toEqual(['restart']);
        await nextTick();
        expect(calls).toEqual(['restart', 'place']);
    });

    it('waits the 50 ms after it is shown, it does not start at once', async () => {
        const { api, parent, calls, settle } = make();
        parent.style.display = 'none';
        api.watch();
        await settle();
        calls.length = 0;
        parent.style.display = 'block';
        await Promise.resolve();
        vi.advanceTimersByTime(49);
        expect(calls).toEqual([]);
        await settle();
        expect(calls).toEqual(['restart', 'place']);
    });

    it('a change of the style that leaves the parent hidden does not start it', async () => {
        const { api, parent, calls, settle } = make();
        parent.style.display = 'none';
        api.watch();
        await settle();
        calls.length = 0;
        parent.style.opacity = '0.5';
        await settle();
        expect(calls).toEqual([]);
    });

    // what is looked at is the style attribute, as the hosts that hide it do; a class that hides it is not
    it('a class that shows the parent is not looked at', async () => {
        const { api, parent, calls, settle } = make();
        const sheet = document.createElement('style');
        sheet.textContent = '.hidden { display: none; }';
        document.head.appendChild(sheet);
        parent.className = 'hidden';
        api.watch();
        await settle();
        calls.length = 0;
        parent.className = '';
        await settle();
        sheet.remove();
        expect(calls).toEqual([]);
    });

    it('stop takes the observer away', async () => {
        const { api, parent, calls, settle } = make();
        api.watch();
        await settle();
        calls.length = 0;
        parent.style.display = 'none';
        await settle();
        api.stop();
        parent.style.display = 'block';
        await settle();
        expect(calls).toEqual([]);
    });

    it('stop before watch, and twice, does nothing', () => {
        const { api } = make();
        expect(() => { api.stop(); api.stop(); }).not.toThrow();
    });

    it('a restart that was waiting does not happen when the widget goes', async () => {
        const { api, calls, settle, dispose } = make();
        api.watch();
        dispose();
        await settle();
        expect(calls).toEqual([]);
    });

    it('without the element there is nothing to watch, and it still starts', async () => {
        const { api, calls, settle } = make({ withParent: false });
        api.watch();
        await settle();
        expect(calls).toEqual(['restart', 'place']);
    });
});
