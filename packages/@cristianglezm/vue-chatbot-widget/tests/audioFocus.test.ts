import { describe, it, expect, vi } from 'vitest';
import { takeAudio, leaveAudio } from '../src/services/audioFocus';

const element = () => document.createElement('audio');

describe('audioFocus', () => {
    it('stops the one that had the element when another takes it', () => {
        const el = element();
        const first = vi.fn();
        const second = vi.fn();
        takeAudio(el, first);
        takeAudio(el, second);
        expect(first).toHaveBeenCalledOnce();
        expect(second).not.toHaveBeenCalled();
    });

    it('does not stop a player that takes what it already has', () => {
        const el = element();
        const stop = vi.fn();
        takeAudio(el, stop);
        takeAudio(el, stop);
        expect(stop).not.toHaveBeenCalled();
    });

    it('stops only the latest holder when a third one comes', () => {
        const el = element();
        const [a, b, c] = [vi.fn(), vi.fn(), vi.fn()];
        takeAudio(el, a);
        takeAudio(el, b);
        takeAudio(el, c);
        expect(a).toHaveBeenCalledOnce();
        expect(b).toHaveBeenCalledOnce();
        expect(c).not.toHaveBeenCalled();
    });

    it('keeps elements apart', () => {
        const first = vi.fn();
        takeAudio(element(), first);
        takeAudio(element(), vi.fn());
        expect(first).not.toHaveBeenCalled();
    });

    it('stops nobody when the one that had the element left', () => {
        const el = element();
        const first = vi.fn();
        takeAudio(el, first);
        leaveAudio(el, first);
        takeAudio(el, vi.fn());
        expect(first).not.toHaveBeenCalled();
    });

    it('leaving does not take the element from the one that has it now', () => {
        const el = element();
        const [old, current] = [vi.fn(), vi.fn()];
        takeAudio(el, old);
        takeAudio(el, current);
        leaveAudio(el, old);
        takeAudio(el, vi.fn());
        expect(current).toHaveBeenCalledOnce();
    });

    it('leaving an element that is not there does nothing', () => {
        expect(() => { leaveAudio(null, vi.fn()); leaveAudio(undefined, vi.fn()); leaveAudio(element(), vi.fn()); }).not.toThrow();
    });
});
