import { describe, it, expect, vi } from 'vitest';
import { useAudioQueue } from '../src/composables/useAudioQueue';

// an audio element like the browsers': paused is false as soon as play() is called, and it is paused again when it ends
const audioElement = () => {
    const el = document.createElement('audio');
    let paused = true;
    Object.defineProperty(el, 'paused', { get: () => paused, configurable: true });
    el.play = vi.fn(async () => { paused = false; });
    const end = () => { paused = true; el.dispatchEvent(new Event('ended')); };
    return { el, end };
};

const make = ({ loaded = true, generateSpeech = true, last = { role: 'assistant', content: 'the answer' }, cached = undefined as string | undefined, withPlayer = true } = {}) => {
    const { el, end } = audioElement();
    const kokoroStore = {
        hasModelLoaded: loaded,
        requestAudioGen: vi.fn(),
        requestStreamingAudioGen: vi.fn(),
        getAudio: vi.fn(async () => cached),
        channel: { emit: vi.fn() },
    };
    const chatBotStore = { getLastMessage: () => last };
    const errorStore = { push: vi.fn() };
    const queue = useAudioQueue({
        player: () => (withPlayer ? el : null),
        options: { generateSpeech },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        kokoroStore: kokoroStore as any, chatBotStore: chatBotStore as any, errorStore: errorStore as any,
    });
    queue.attach();
    return { queue, el, end, kokoroStore, errorStore };
};

describe('useAudioQueue', () => {
    describe('asking for the speech of a message', () => {
        it('says when the speech model is not loaded, and asks for nothing', () => {
            const { queue, kokoroStore, errorStore } = make({ loaded: false });
            queue.requestAudio('hi');
            expect(errorStore.push).toHaveBeenCalledWith('The Speech generation model is not loaded, please load it first.');
            expect(kokoroStore.requestAudioGen).not.toHaveBeenCalled();
            expect(queue.processing.value).toBe(false);
        });

        it('asks once, and not again while it is being generated', () => {
            const { queue, kokoroStore } = make();
            queue.requestAudio('one');
            queue.requestAudio('two');
            expect(kokoroStore.requestAudioGen).toHaveBeenCalledOnce();
            expect(kokoroStore.requestAudioGen).toHaveBeenCalledWith('one');
            expect(queue.processing.value).toBe(true);
            queue.onResponse();
            expect(queue.processing.value).toBe(false);
            queue.requestAudio('three');
            expect(kokoroStore.requestAudioGen).toHaveBeenCalledTimes(2);
        });
    });

    describe('playing the chunks', () => {
        it('the first one plays at once and the rest wait, in order, until each one ends', () => {
            const { queue, el, end } = make();
            queue.onChunk({ audio: 'blob:1' });
            queue.onChunk({ audio: 'blob:2' });
            queue.onChunk({ audio: 'blob:3' });
            expect(el.getAttribute('src')).toBe('blob:1');
            expect(el.play).toHaveBeenCalledOnce();
            end();
            expect(el.getAttribute('src')).toBe('blob:2');
            end();
            expect(el.getAttribute('src')).toBe('blob:3');
            end();
            expect(el.play).toHaveBeenCalledTimes(3);
        });

        it('is busy from the first chunk until the last one has arrived, and the waiting ones still play', () => {
            const { queue, el, end } = make();
            queue.onChunk({ audio: 'blob:1' });
            queue.onChunk({ audio: 'blob:2' });
            expect(queue.processing.value).toBe(true);
            queue.onChunkDone();
            expect(queue.processing.value).toBe(false);
            end();
            expect(el.getAttribute('src')).toBe('blob:2');
        });

        it('a chunk after the queue ran empty starts again', () => {
            const { queue, el, end } = make();
            queue.onChunk({ audio: 'blob:1' });
            end();
            expect(el.play).toHaveBeenCalledOnce();
            queue.onChunk({ audio: 'blob:2' });
            expect(el.getAttribute('src')).toBe('blob:2');
        });

        it('does not move the queue after it is detached', () => {
            const { queue, el, end } = make();
            queue.onChunk({ audio: 'blob:1' });
            queue.onChunk({ audio: 'blob:2' });
            queue.detach();
            end();
            expect(el.getAttribute('src')).toBe('blob:1');
        });

        it('a chunk before the player is mounted does not throw', () => {
            const { queue } = make({ withPlayer: false });
            expect(() => queue.onChunk({ audio: 'blob:1' })).not.toThrow();
            expect(queue.processing.value).toBe(true);
        });
    });

    describe('the speech of an answer', () => {
        it('is generated as a stream, and the widget is busy meanwhile', async () => {
            const { queue, kokoroStore } = make();
            await queue.speakAnswer();
            expect(kokoroStore.requestStreamingAudioGen).toHaveBeenCalledWith('the answer');
            expect(queue.processing.value).toBe(true);
        });

        it('one that was spoken before is played again, not generated again', async () => {
            const { queue, kokoroStore } = make({ cached: 'blob:cached' });
            await queue.speakAnswer();
            expect(kokoroStore.channel.emit).toHaveBeenCalledWith('ChatBotWidget#audioResp', { audio: 'blob:cached', text: 'the answer' });
            expect(kokoroStore.requestStreamingAudioGen).not.toHaveBeenCalled();
            expect(queue.processing.value).toBe(false);
        });

        it('nothing for the message of the person, and it is not left busy', async () => {
            const { queue, kokoroStore } = make({ last: { role: 'user', content: 'hi' } });
            await queue.speakAnswer();
            expect(kokoroStore.requestStreamingAudioGen).not.toHaveBeenCalled();
            expect(queue.processing.value).toBe(false);
        });

        it.each([
            ['the option is off', { generateSpeech: false }],
            ['the speech model is not loaded', { loaded: false }],
        ])('nothing when %s', async (_, opts) => {
            const { queue, kokoroStore } = make(opts);
            await queue.speakAnswer();
            expect(kokoroStore.getAudio).not.toHaveBeenCalled();
            expect(kokoroStore.requestStreamingAudioGen).not.toHaveBeenCalled();
        });

        it('nothing while another speech is being generated', async () => {
            const { queue, kokoroStore } = make();
            queue.onChunk({ audio: 'blob:1' });
            await queue.speakAnswer();
            expect(kokoroStore.requestStreamingAudioGen).not.toHaveBeenCalled();
        });
    });
});
