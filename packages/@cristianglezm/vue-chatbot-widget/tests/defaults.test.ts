import { describe, it, expect } from 'vitest';
import {
    NO_API_KEY, defaultChatModelOptions, defaultRemoteChatOptions, defaultRemoteSpeechOptions, defaultSpeechModelOptions,
} from '../src/protocol';

// The panels edit the options in place, so each caller gets an object of its own. (The tests of the stores import everything again
// for each store, so they cannot see two callers that share one: it is checked here.)
describe.each([
    ['defaultChatModelOptions', defaultChatModelOptions],
    ['defaultRemoteChatOptions', defaultRemoteChatOptions],
    ['defaultSpeechModelOptions', defaultSpeechModelOptions],
    ['defaultRemoteSpeechOptions', defaultRemoteSpeechOptions],
])('%s', (_name, make) => {
    it('gives a new object each time, with the same values', () => {
        const first = make();
        const second = make();
        expect(second).not.toBe(first);
        expect(second).toEqual(first);
    });

    it('is not changed by editing what an earlier call gave', () => {
        const first = make() as unknown as Record<string, unknown>;
        const key = Object.keys(first)[0];
        const before = first[key];
        first[key] = 'edited';
        expect((make() as unknown as Record<string, unknown>)[key]).toBe(before);
    });
});

describe('the defaults of the sampling', () => {
    it('are the ones that the server of llama.cpp starts with, and one api key placeholder for every server', () => {
        expect(defaultRemoteChatOptions()).toMatchObject({ temperature: 0.8, top_k: 40, top_p: 0.95, min_p: 0.05, max_tokens: 256 });
        expect(defaultRemoteChatOptions().api_key).toBe(NO_API_KEY);
        expect(NO_API_KEY).toBe('sk-no-key-required');
        expect(defaultRemoteSpeechOptions().api_key).toBe(NO_API_KEY);
    });
});
