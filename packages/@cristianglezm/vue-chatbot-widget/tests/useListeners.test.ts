import { describe, it, expect, vi, afterEach } from 'vitest';
import mitt from 'mitt';
import { useListeners } from '../src/composables/useListeners';

afterEach(() => { vi.useRealTimers(); });

// the emitter of the app, and what its listeners are, so that a handler that was not taken away can be seen
const channel = () => {
    const emitter = mitt<Record<string, unknown>>();
    return { emitter, handlers: (event: string) => emitter.all.get(event) ?? [] };
};

describe('useListeners', () => {
    it('listens, and the handler gets the payload', () => {
        const { emitter } = channel();
        const { listen } = useListeners();
        const got = vi.fn();
        listen(emitter, 'a', got);
        emitter.emit('a', 1);
        expect(got).toHaveBeenCalledWith(1);
    });

    it('dispose takes away the handlers that were registered, and only those', () => {
        const { emitter, handlers } = channel();
        const mine = vi.fn();
        const theirs = vi.fn();
        const { listen, dispose } = useListeners();
        emitter.on('a', theirs);
        listen(emitter, 'a', mine);
        dispose();
        emitter.emit('a', 1);
        expect(mine).not.toHaveBeenCalled();
        expect(theirs).toHaveBeenCalledOnce();
        expect(handlers('a')).toEqual([theirs]);
    });

    it('takes away the same handler on two channels and two events', () => {
        const one = channel();
        const two = channel();
        const h = vi.fn();
        const { listen, dispose } = useListeners();
        listen(one.emitter, 'a', h);
        listen(one.emitter, 'b', h);
        listen(two.emitter, 'a', h);
        dispose();
        expect([one.handlers('a'), one.handlers('b'), two.handlers('a')]).toEqual([[], [], []]);
    });

    it('two instances do not take away each other\'s handlers', () => {
        const { emitter } = channel();
        const a = useListeners();
        const b = useListeners();
        const fromA = vi.fn();
        const fromB = vi.fn();
        a.listen(emitter, 'x', fromA);
        b.listen(emitter, 'x', fromB);
        a.dispose();
        emitter.emit('x', 1);
        expect(fromA).not.toHaveBeenCalled();
        expect(fromB).toHaveBeenCalledOnce();
    });

    // the same function added again after the first dispose is somebody else's now: a second dispose must not take it away
    it('a second dispose does nothing', () => {
        const { emitter, handlers } = channel();
        const { listen, dispose } = useListeners();
        const h = vi.fn();
        listen(emitter, 'a', h);
        dispose();
        emitter.on('a', h);
        dispose();
        expect(handlers('a')).toEqual([h]);
    });

    describe('later', () => {
        it('runs after the time, once', () => {
            vi.useFakeTimers();
            const { later } = useListeners();
            const fn = vi.fn();
            later(fn, 100);
            vi.advanceTimersByTime(99);
            expect(fn).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            vi.advanceTimersByTime(1000);
            expect(fn).toHaveBeenCalledOnce();
        });

        it('does not run after dispose', () => {
            vi.useFakeTimers();
            const { later, dispose } = useListeners();
            const fn = vi.fn();
            later(fn, 100);
            dispose();
            vi.advanceTimersByTime(1000);
            expect(fn).not.toHaveBeenCalled();
        });

        it('one that already ran is not cleared again, and the others still are', () => {
            vi.useFakeTimers();
            const { later, dispose } = useListeners();
            const clear = vi.spyOn(globalThis, 'clearTimeout');
            const done = vi.fn();
            const pending = vi.fn();
            later(done, 10);
            later(pending, 100);
            vi.advanceTimersByTime(10);
            clear.mockClear();
            dispose();
            expect(clear).toHaveBeenCalledOnce();
            vi.advanceTimersByTime(1000);
            expect(done).toHaveBeenCalledOnce();
            expect(pending).not.toHaveBeenCalled();
        });
    });
});
