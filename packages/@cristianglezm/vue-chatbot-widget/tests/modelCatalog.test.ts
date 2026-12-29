import { describe, it, expect } from 'vitest';
import { BASE_CHAT_MODELS, CHAT_DTYPES, cleanModels, defaultModelId, modelsFor, registerModels } from '../src/services/modelCatalog';
import { defaultChatModelOptions, supportedOptions } from '../src/protocol';

describe('the base selection of small models for the web', () => {
    it('starts with the model that the widget has always started with, as it was', () => {
        expect(BASE_CHAT_MODELS[0].id).toBe(defaultChatModelOptions().model);
        expect(BASE_CHAT_MODELS[0].id).toBe('HuggingFaceTB/SmolLM2-135M-Instruct');
        expect(BASE_CHAT_MODELS[0].generation).toBeUndefined();
    });

    it('has Qwen3 0.6B, which thinks: sampling as its model card says (not greedy, which makes it repeat) and room to think', () => {
        const qwen = BASE_CHAT_MODELS.find((m) => m.id === 'onnx-community/Qwen3-0.6B-ONNX');
        expect(qwen).toBeDefined();
        expect(qwen?.generation).toMatchObject({ temperature: 0.6, top_p: 0.95, top_k: 20 });
        expect(qwen?.generation?.max_tokens).toBeGreaterThanOrEqual(1024);
        // q4 aborts on the CPU (the wasm runtime stops with Aborted(), reported by the user on 10 Dec); q8 loads
        expect(qwen?.dtype).toBe('q8');
    });

    it('every entry has a text id, no id twice, a label, a dtype that exists and generation options that the browser takes', () => {
        const ids = BASE_CHAT_MODELS.map((m) => m.id);
        expect(new Set(ids).size).toBe(ids.length);
        for(const entry of BASE_CHAT_MODELS){
            expect(entry.id).toMatch(/^[\w.-]+\/[\w.-]+$/);
            expect(entry.label).toBeTruthy();
            expect(CHAT_DTYPES).toContain(entry.dtype);
            for(const key of Object.keys(entry.generation ?? {})){
                expect(supportedOptions('local'), `${entry.id}: ${key}`).toContain(key);
            }
        }
    });

    it('is cleaned already: cleaning it changes nothing', () => {
        expect(cleanModels(BASE_CHAT_MODELS)).toEqual(BASE_CHAT_MODELS);
    });
});

describe('cleanModels: what an app gives as its list', () => {
    it('keeps an entry as it is given', () => {
        const entry = { id: 'org/model', label: 'A model', dtype: 'q8', generation: { max_tokens: 512, temperature: 0.7 } };
        expect(cleanModels([entry])).toEqual([entry]);
    });

    it('an entry needs only an id, and the id has no spaces around it', () => {
        expect(cleanModels([{ id: '  org/model\n' }])).toEqual([{ id: 'org/model' }]);
    });

    it.each([
        ['nothing', null], ['a text', 'org/model'], ['a number', 3], ['a list', ['org/model']],
        ['no id', { label: 'x' }], ['an id that is not text', { id: 5 }], ['an empty id', { id: '' }], ['an id of spaces', { id: '   ' }],
    ])('leaves out an entry that is %s', (_n, entry) => {
        expect(cleanModels([entry, { id: 'org/kept' }])).toEqual([{ id: 'org/kept' }]);
    });

    it('a model that is there twice is there once, the first', () => {
        expect(cleanModels([{ id: 'a/b', label: 'first' }, { id: 'c/d' }, { id: ' a/b ', label: 'second' }])).toEqual([{ id: 'a/b', label: 'first' }, { id: 'c/d' }]);
    });

    it('leaves out what is not usable of an entry and keeps the rest of it', () => {
        expect(cleanModels([{ id: 'a/b', label: '', dtype: 'q99', generation: 'lots' }])).toEqual([{ id: 'a/b' }]);
        expect(cleanModels([{ id: 'a/b', label: 7, dtype: 4 }])).toEqual([{ id: 'a/b' }]);
    });

    it('keeps the generation options that the browser takes and are numbers, and leaves out the others', () => {
        const out = cleanModels([{ id: 'a/b', generation: { max_tokens: 100, temperature: '0.5', top_k: Number.NaN, nonsense: 1, mirostat: 2, top_p: 0.9, repeat_penalty: Infinity } }]);
        expect(out).toEqual([{ id: 'a/b', generation: { max_tokens: 100, top_p: 0.9 } }]);
    });

    it('an entry with a generation that has nothing usable has none', () => {
        expect(cleanModels([{ id: 'a/b', generation: { nonsense: 1 } }])).toEqual([{ id: 'a/b' }]);
    });

    it('does not change what it was given', () => {
        const given = [{ id: ' a/b ', generation: { max_tokens: 1, nonsense: 2 } }];
        const before = JSON.stringify(given);
        cleanModels(given);
        expect(JSON.stringify(given)).toBe(before);
    });
});

describe('the models of a pinia', () => {
    it('are the base selection until the app gives its own', () => {
        expect(modelsFor({})).toEqual(BASE_CHAT_MODELS);
        expect(modelsFor(undefined)).toEqual(BASE_CHAT_MODELS);
    });

    it('are the list that the app gave, cleaned', () => {
        const pinia = {};
        registerModels(pinia, [{ id: 'org/one' }, { nope: true }, { id: 'org/two', label: 'Two' }]);
        expect(modelsFor(pinia)).toEqual([{ id: 'org/one' }, { id: 'org/two', label: 'Two' }]);
    });

    it('can be none: an app that gives an empty list keeps the model fixed, as it was', () => {
        const pinia = {};
        registerModels(pinia, []);
        expect(modelsFor(pinia)).toEqual([]);
    });

    it.each([['nothing', undefined], ['a text', 'x'], ['an object', { id: 'a/b' }], ['null', null]])('a list that is %s is no list: the base selection', (_n, given) => {
        const pinia = {};
        registerModels(pinia, given);
        expect(modelsFor(pinia)).toEqual(BASE_CHAT_MODELS);
    });

    it('belong to their pinia: the list of one app is not the list of another', () => {
        const one = {};
        const two = {};
        registerModels(one, [{ id: 'org/one' }]);
        expect(modelsFor(two)).toEqual(BASE_CHAT_MODELS);
        expect(modelsFor(one)).toEqual([{ id: 'org/one' }]);
    });

    it('are a copy: changing what was given or what is read does not change the list', () => {
        const pinia = {};
        const given = [{ id: 'org/one', generation: { max_tokens: 5 } }];
        registerModels(pinia, given);
        given[0].id = 'changed';
        given[0].generation.max_tokens = 9;
        const read = modelsFor(pinia) as Array<{ id: string; generation?: { max_tokens?: number } }>;
        read[0].id = 'also changed';
        expect(modelsFor(pinia)).toEqual([{ id: 'org/one', generation: { max_tokens: 5 } }]);
    });
});

describe('defaultModelId', () => {
    it('is the first model of the list, or the fallback when there is none', () => {
        expect(defaultModelId([{ id: 'a/b' }, { id: 'c/d' }], 'fall/back')).toBe('a/b');
        expect(defaultModelId([], 'fall/back')).toBe('fall/back');
    });
});

describe('a model that takes no files', () => {
    it('is kept as said, and only a `false` says it', () => {
        expect(cleanModels([{ id: 'a', uploads: false }, { id: 'b', uploads: true }, { id: 'c', uploads: 0 }]))
            .toEqual([{ id: 'a', uploads: false }, { id: 'b' }, { id: 'c' }]);
    });
});
