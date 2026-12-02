import { describe, it, expect } from 'vitest';
import {
    GENERATION_DEFAULTS, GENERATION_OPTIONS, defaultRemoteChatOptions, supportedOptions, toLocalConfig, toRemoteBody,
} from '../src/protocol';
import type { Backend, GenerationOptions } from '../src/protocol';

const BACKENDS: Backend[] = ['local', 'openai', 'llamacpp'];
const ALL_KEYS = ['max_tokens', 'temperature', 'top_k', 'top_p', 'min_p', 'repeat_penalty', 'presence_penalty', 'frequency_penalty', 'seed', 'stop'];

describe('the table of options', () => {
    it('has each option once, in the order of the panel', () => {
        expect(GENERATION_OPTIONS.map((o) => o.key)).toEqual(ALL_KEYS);
    });

    it('is taken by at least one backend, has a label and a tooltip, and a range when it is a number', () => {
        for(const o of GENERATION_OPTIONS) {
            expect(o.backends.length, o.key).toBeGreaterThan(0);
            expect(o.label, o.key).not.toBe('');
            expect(o.tooltip, o.key).not.toBe('');
            if(o.type === 'list') {
                expect('min' in o, o.key).toBe(false);
            } else {
                expect(o.min, o.key).toBeLessThan(o.max);
                expect(o.step, o.key).toBeGreaterThan(0);
            }
        }
    });

    it('says what each backend takes', () => {
        expect(supportedOptions('local')).toEqual(['max_tokens', 'temperature', 'top_k', 'top_p', 'repeat_penalty']);
        expect(supportedOptions('openai')).toEqual(['max_tokens', 'temperature', 'top_p', 'presence_penalty', 'frequency_penalty', 'seed', 'stop']);
        expect(supportedOptions('llamacpp')).toEqual(ALL_KEYS);
    });
});

describe('the defaults', () => {
    it.each(BACKENDS)('of %s are options that it takes, inside their range, and cover all of them but the stop texts', (backend) => {
        const defaults = GENERATION_DEFAULTS[backend] as GenerationOptions;
        const taken = supportedOptions(backend);
        expect(Object.keys(defaults).sort()).toEqual(taken.filter((k) => k !== 'stop').sort());
        for(const o of GENERATION_OPTIONS) {
            const value = defaults[o.key];
            if(value === undefined || o.type === 'list') { continue; }
            expect(value, `${backend} ${o.key}`).toBeGreaterThanOrEqual(o.min as number);
            expect(value, `${backend} ${o.key}`).toBeLessThanOrEqual(o.max as number);
        }
    });

    it('of a model in the browser are greedy: temperature 0, so it does what it did before it had options', () => {
        expect(GENERATION_DEFAULTS.local.temperature).toBe(0);
        expect(toLocalConfig(GENERATION_DEFAULTS.local)).toEqual({ max_new_tokens: 256, do_sample: false });
    });

    it('of llama.cpp are the ones of its server, and they are what the stores of the widget start with', () => {
        const store = defaultRemoteChatOptions();
        expect(GENERATION_DEFAULTS.llamacpp).toMatchObject({
            max_tokens: store.max_tokens, temperature: store.temperature, top_k: store.top_k, top_p: store.top_p, min_p: store.min_p,
        });
    });
});

describe('toLocalConfig', () => {
    it('samples when the temperature is above 0, with what a model in the browser takes and nothing else', () => {
        const everything: GenerationOptions = {
            max_tokens: 100, temperature: 0.7, top_k: 30, top_p: 0.9, repeat_penalty: 1.2,
            min_p: 0.1, seed: 5, stop: ['x'], presence_penalty: 0.5, frequency_penalty: 0.5,
        };
        expect(toLocalConfig(everything)).toEqual({
            max_new_tokens: 100, do_sample: true, temperature: 0.7, top_k: 30, top_p: 0.9, repetition_penalty: 1.2,
        });
    });

    it('is greedy at temperature 0, and does not give the sampling options that it would warn about', () => {
        expect(toLocalConfig({ max_tokens: 50, temperature: 0, top_k: 30, top_p: 0.9, repeat_penalty: 1.3 }))
            .toEqual({ max_new_tokens: 50, do_sample: false, repetition_penalty: 1.3 });
    });

    it('is greedy when there is no temperature, and gives nothing for an option that is not set', () => {
        expect(toLocalConfig({})).toEqual({ do_sample: false });
    });

    it('does not give a repeat penalty of 1, which is no penalty', () => {
        expect(toLocalConfig({ repeat_penalty: 1 })).toEqual({ do_sample: false });
    });

    it('ignores what is not a finite number', () => {
        const wrong = { max_tokens: NaN, temperature: '0.5', top_k: Infinity, top_p: null } as unknown as GenerationOptions;
        expect(toLocalConfig(wrong)).toEqual({ do_sample: false });
    });
});

describe('toRemoteBody', () => {
    const everything: GenerationOptions = {
        max_tokens: 64, temperature: 0.5, top_k: 20, top_p: 0.8, min_p: 0.1, repeat_penalty: 1.1,
        presence_penalty: 0.2, frequency_penalty: 0.3, seed: 42, stop: ['END', '\n\n'],
    };

    it('gives llama.cpp everything that is set', () => {
        expect(toRemoteBody(everything, 'llamacpp')).toEqual(everything);
    });

    it('gives another OpenAI server only what that API has: no top_k, min_p or repeat penalty', () => {
        expect(toRemoteBody(everything, 'openai')).toEqual({
            max_tokens: 64, temperature: 0.5, top_p: 0.8, presence_penalty: 0.2, frequency_penalty: 0.3, seed: 42, stop: ['END', '\n\n'],
        });
    });

    it('sends a 0, which is a value, and does not send what is not set, an empty list of stop texts or a random seed', () => {
        expect(toRemoteBody({ temperature: 0, top_p: 0, min_p: 0, presence_penalty: 0, seed: -1, stop: [] }, 'llamacpp'))
            .toEqual({ temperature: 0, top_p: 0, min_p: 0, presence_penalty: 0 });
        expect(toRemoteBody({}, 'llamacpp')).toEqual({});
    });

    it('sends a seed of 0, which is a seed', () => {
        expect(toRemoteBody({ seed: 0 }, 'openai')).toEqual({ seed: 0 });
    });

    it('gives a copy of the stop texts: changing the body does not change the options', () => {
        const options: GenerationOptions = { stop: ['a'] };
        const body = toRemoteBody(options, 'openai');
        (body.stop as string[]).push('b');
        expect(options.stop).toEqual(['a']);
    });

    it('ignores what is not a finite number and what is not an option', () => {
        const wrong = { temperature: 'hot', top_k: NaN, url: 'http://x', api_key: 'k' } as unknown as GenerationOptions;
        expect(toRemoteBody(wrong, 'llamacpp')).toEqual({});
    });

    it.each(['openai', 'llamacpp'] as const)('never gives %s an option that it does not take', (backend) => {
        const taken = supportedOptions(backend) as string[];
        for(const key of Object.keys(toRemoteBody(everything, backend))) {
            expect(taken).toContain(key);
        }
    });

    it('sends llama.cpp what the widget has always sent: the five options of its remote panel', () => {
        const { max_tokens, temperature, top_k, top_p, min_p } = defaultRemoteChatOptions();
        expect(toRemoteBody({ ...defaultRemoteChatOptions() } as GenerationOptions, 'llamacpp'))
            .toMatchObject({ max_tokens, temperature, top_k, top_p, min_p });
    });
});
