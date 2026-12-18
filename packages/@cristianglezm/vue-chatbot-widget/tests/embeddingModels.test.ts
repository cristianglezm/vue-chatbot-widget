import { describe, it, expect } from 'vitest';
import { DEFAULT_EMBEDDING_MODEL, embeddingConfigFor, MULTILINGUAL_E5_SMALL } from '../src/services/embeddingModels';
import { embeddingConfigId } from '../src/services/embeddingConfig';
import { documentText, toolId, toolText, words } from '../src/services/embeddingText';

describe('the model that the widget starts with', () => {
    it('is multilingual E5 small', () => {
        expect(DEFAULT_EMBEDDING_MODEL).toBe(MULTILINGUAL_E5_SMALL);
        expect(DEFAULT_EMBEDDING_MODEL.config.model).toBe('Xenova/multilingual-e5-small');
    });

    // how the model is trained: with these, mean pooled and normalized, the vectors are 384 numbers
    it('is used the way it is trained: prefixes, mean pooling, normalization, 384 numbers', () => {
        expect(DEFAULT_EMBEDDING_MODEL.config).toMatchObject({
            queryPrefix: 'query: ', documentPrefix: 'passage: ', pooling: 'mean', normalize: true, dimensions: 384,
        });
        expect(DEFAULT_EMBEDDING_MODEL.maxTokens).toBe(512);
    });

    it('starts cutting where the widget always did, 0.8', () => {
        expect(DEFAULT_EMBEDDING_MODEL.threshold).toBe(0.8);
    });

    it('is in the browser unless a place is said', () => {
        expect(embeddingConfigFor(DEFAULT_EMBEDDING_MODEL).source).toBe('local');
        expect(embeddingConfigFor(DEFAULT_EMBEDDING_MODEL, 'http://localhost:8080').source).toBe('http://localhost:8080');
    });

    it('is the same configuration each time in the browser, and another on a server', async () => {
        const local = await embeddingConfigId(embeddingConfigFor(DEFAULT_EMBEDDING_MODEL));
        expect(await embeddingConfigId(embeddingConfigFor(DEFAULT_EMBEDDING_MODEL))).toBe(local);
        expect(await embeddingConfigId(embeddingConfigFor(DEFAULT_EMBEDDING_MODEL, 'http://localhost:8080'))).not.toBe(local);
    });

    it('does not change its preset when a config is made of it', () => {
        embeddingConfigFor(DEFAULT_EMBEDDING_MODEL, 'x');
        expect(DEFAULT_EMBEDDING_MODEL.config).not.toHaveProperty('source');
    });
});

describe('words', () => {
    it.each([
        ['selectSpecies', 'select species'],
        ['delete_all-flowers', 'delete all flowers'],
        ['goto', 'goto'],
        ['getDocument', 'get document'],
        ['HTTPServer', 'http server'],
        ['  spaced   out  ', 'spaced out'],
        ['', ''],
    ])('%s is %s', (name, expected) => {
        expect(words(name)).toBe(expected);
    });
});

describe('what is embedded of a tool', () => {
    const tool = { name: 'selectSpecies', description: 'It goes to the Species tab and selects one' };

    it('is its name as words and its description', () => {
        expect(toolText(tool)).toBe('select species: It goes to the Species tab and selects one');
    });

    it('is its description when it has no name', () => {
        expect(toolText({ description: 'It requests info for the user' })).toBe('It requests info for the user');
        expect(toolText({ name: '', description: 'only this' })).toBe('only this');
    });

    it('is called by its name, and by its description when it has none', () => {
        expect(toolId(tool)).toBe('selectSpecies');
        expect(toolId({ description: 'only this' })).toBe('only this');
    });

    it('does not change its id when the description is improved', () => {
        expect(toolId({ ...tool, description: 'another description' })).toBe(toolId(tool));
    });

    it('is another text when the description is another, so it is embedded again', () => {
        expect(toolText({ ...tool, description: 'another description' })).not.toBe(toolText(tool));
    });
});

describe('what is embedded of a document', () => {
    it('is its title', () => {
        expect(documentText({ title: 'How do I make a new flower?' })).toBe('How do I make a new flower?');
    });
});
