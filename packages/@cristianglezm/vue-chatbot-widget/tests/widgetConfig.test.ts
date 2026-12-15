import { describe, it, expect } from 'vitest';
import { applyConfig, applyWidgetConfig } from '../src/services/widgetConfig';

describe('applyConfig', () => {
    it('sets a value over the one of the store, and leaves the rest', () => {
        const store = { a: 1, b: 2 };
        applyConfig({ a: 10 }, store);
        expect(store).toEqual({ a: 10, b: 2 });
    });

    it('does not add a key that the store does not have', () => {
        const store: Record<string, unknown> = { a: 1 };
        applyConfig({ nothing: 1, deep: { x: 1 } }, store);
        expect(store).toEqual({ a: 1 });
    });

    it('a key that the config leaves undefined does not change the store', () => {
        const store = { a: 1 };
        applyConfig({ a: undefined }, store);
        expect(store.a).toBe(1);
    });

    it('false, 0 and an empty string are values', () => {
        const store = { flag: true, n: 5, s: 'x' };
        applyConfig({ flag: false, n: 0, s: '' }, store);
        expect(store).toEqual({ flag: false, n: 0, s: '' });
    });

    it('an object is merged into the one of the store, one level at a time', () => {
        const store = { model: { id: 'a', dtype: 'q8', deep: { x: 1, y: 2 } }, other: 1 };
        applyConfig({ model: { dtype: 'q4', deep: { y: 20 } } }, store);
        expect(store).toEqual({ model: { id: 'a', dtype: 'q4', deep: { x: 1, y: 20 } }, other: 1 });
    });

    it('an object for a key that the store has nothing under is not applied', () => {
        const store: Record<string, unknown> = { a: 1 };
        applyConfig({ model: { dtype: 'q4' } }, store);
        expect(store).toEqual({ a: 1 });
    });

    it('an array replaces the one of the store, it is not merged', () => {
        const store = { list: [1, 2, 3] };
        const list = [9];
        applyConfig({ list }, store);
        expect(store.list).toBe(list);
    });

    it('nothing, or null, changes nothing, also inside', () => {
        const store = { a: 1, o: { x: 1 } };
        applyConfig(undefined, store);
        applyConfig(null, store);
        applyConfig({ o: null }, store);
        expect(store).toEqual({ a: 1, o: { x: 1 } });
    });

    it('does not read what the config inherits', () => {
        const store = { a: 1 };
        applyConfig(Object.create({ a: 2 }), store);
        expect(store.a).toBe(1);
    });
});

describe('applyWidgetConfig', () => {
    const make = () => ({
        options: { generateSpeech: false, useEmbeddings: true, threshold: 0.8 },
        llm: { isLocal: true, modelOptions: { model: 'org/a', dtype: 'q8' } },
        tts: { isLocal: true, modelOptions: { voice: 'af_bella' } },
    });

    it('sets the three options of the widget', () => {
        const { options, llm, tts } = make();
        applyWidgetConfig({ generateSpeech: true, useEmbeddings: false, threshold: 0.5 }, options, llm, tts);
        expect(options).toEqual({ generateSpeech: true, useEmbeddings: false, threshold: 0.5 });
    });

    it('an option that the config does not say keeps its value, a 0 and a false do not count as not said', () => {
        const { options, llm, tts } = make();
        applyWidgetConfig({ threshold: 0 }, options, llm, tts);
        expect(options).toEqual({ generateSpeech: false, useEmbeddings: true, threshold: 0 });
        applyWidgetConfig({ useEmbeddings: false }, options, llm, tts);
        expect(options.useEmbeddings).toBe(false);
    });

    it('llm goes to the chat store and tts to the voice store', () => {
        const { options, llm, tts } = make();
        applyWidgetConfig({ llm: { isLocal: false, modelOptions: { dtype: 'q4' } }, tts: { modelOptions: { voice: 'am_adam' } } }, options, llm, tts);
        expect(llm).toEqual({ isLocal: false, modelOptions: { model: 'org/a', dtype: 'q4' } });
        expect(tts).toEqual({ isLocal: true, modelOptions: { voice: 'am_adam' } });
    });

    it('a config with nothing in it changes nothing', () => {
        const { options, llm, tts } = make();
        applyWidgetConfig({}, options, llm, tts);
        expect(options).toEqual(make().options);
        expect(llm).toEqual(make().llm);
        expect(tts).toEqual(make().tts);
    });
});
