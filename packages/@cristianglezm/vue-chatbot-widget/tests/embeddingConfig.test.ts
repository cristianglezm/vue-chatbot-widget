import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import {
    canonicalize, embeddingCacheKey, embeddingConfigId, normalizeText, PREPROCESSING_VERSION, sha256Bytes, sha256Hex, textHash,
    type EmbeddingConfig,
} from '../src/services/embeddingConfig';

afterEach(() => { vi.unstubAllGlobals(); });

const oracle = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const noSubtle = () => vi.stubGlobal('crypto', {});

const config = (): EmbeddingConfig => ({
    model: 'onnx-community/embeddinggemma-300m-ONNX', source: 'local', dtype: 'q8', pooling: 'mean', normalize: true, dimensions: 768,
    queryPrefix: 'task: search result | query: ', documentPrefix: 'title: none | text: ', preprocessing: PREPROCESSING_VERSION,
});

describe('sha256', () => {
    it('is the SHA-256 that is known for a few texts', async () => {
        expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
        expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });

    // the browser does it when it can: the same hash from the slow path is what the tests below say, this is which one runs
    it('uses crypto.subtle when there is one, and the plain code when there is not', async () => {
        const digest = vi.fn(async () => new Uint8Array(32).buffer);
        vi.stubGlobal('crypto', { subtle: { digest } });
        await sha256Hex('abc');
        expect(digest).toHaveBeenCalledWith('SHA-256', expect.anything());
        digest.mockClear();
        noSubtle();
        await sha256Hex('abc');
        expect(digest).not.toHaveBeenCalled();
    });

    describe('without crypto.subtle (a page on plain http)', () => {
        it('is the same hash', async () => {
            noSubtle();
            expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
            expect(await sha256Hex('')).toBe(oracle(''));
        });

        // the padding changes at 55, 56 and 64 bytes: a mistake in it only shows at the edges of the blocks
        it.each([0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000])('is the same hash for %i bytes', async (length) => {
            noSubtle();
            const text = 'a'.repeat(length);
            expect(await sha256Hex(text)).toBe(oracle(text));
        });

        it('is the same hash for text that is not ASCII, whose length in bytes is not its length', async () => {
            noSubtle();
            for(const text of ['ñandú', '日本語のテキスト', 'emoji 🌸🌼 and more', 'e\u0301', 'ÅÄÖ'.repeat(40)]){
                expect(await sha256Hex(text)).toBe(oracle(text));
            }
        });

        it('is the same hash for a long text and for many different ones', async () => {
            noSubtle();
            const long = 'the flower of the species '.repeat(5000);
            expect(await sha256Hex(long)).toBe(oracle(long));
            for(let i = 0; i < 200; i++){
                const text = `text ${i} ` + String.fromCharCode(...Array.from({ length: i % 90 }, (_, j) => 32 + ((i * 7 + j * 13) % 90)));
                expect(await sha256Hex(text)).toBe(oracle(text));
            }
        });

        it('gives 32 bytes', () => {
            expect(sha256Bytes(new Uint8Array(3))).toHaveLength(32);
        });
    });
});

describe('canonicalize', () => {
    it('is the same text for the same fields in another order, at any depth', () => {
        expect(canonicalize({ a: 1, b: { c: 2, d: 3 } })).toBe(canonicalize({ b: { d: 3, c: 2 }, a: 1 }));
    });

    it('leaves out what is undefined, as if it was not there', () => {
        expect(canonicalize({ a: 1, b: undefined })).toBe(canonicalize({ a: 1 }));
    });

    it('tells apart what is different: a value, a type, an array order, a null', () => {
        const texts = [{ a: 1 }, { a: 2 }, { a: '1' }, { a: [1, 2] }, { a: [2, 1] }, { a: null }, { a: true }, { b: 1 }].map(canonicalize);
        expect(new Set(texts).size).toBe(texts.length);
    });

    it('writes an undefined in a list as JSON does, a null', () => {
        expect(canonicalize([1, undefined])).toBe('[1,null]');
        expect(canonicalize(undefined)).toBe('null');
    });

    it('does not mix a key with a value that looks like it', () => {
        expect(canonicalize({ 'a:1': 2 })).not.toBe(canonicalize({ a: { 1: 2 } }));
    });
});

describe('embeddingConfigId', () => {
    it('is the same for the same config, however it was written', async () => {
        const one = config();
        const another = Object.fromEntries(Object.entries(config()).reverse()) as unknown as EmbeddingConfig;
        expect(await embeddingConfigId(one)).toBe(await embeddingConfigId(another));
        expect(await embeddingConfigId(one)).toMatch(/^[0-9a-f]{64}$/);
    });

    it('does not change when an optional field is undefined', async () => {
        const { revision: _unused, ...without } = { ...config(), revision: undefined };
        expect(await embeddingConfigId({ ...config(), revision: undefined })).toBe(await embeddingConfigId(without as EmbeddingConfig));
    });

    // any of these makes a vector that cannot stand in for one of another
    it.each([
        ['model', { model: 'Xenova/multilingual-e5-small' }],
        ['source', { source: 'http://localhost:8080' }],
        ['revision', { revision: 'abc123' }],
        ['dtype', { dtype: 'fp32' }],
        ['pooling', { pooling: 'cls' }],
        ['normalize', { normalize: false }],
        ['dimensions', { dimensions: 512 }],
        ['queryPrefix', { queryPrefix: 'query: ' }],
        ['documentPrefix', { documentPrefix: 'passage: ' }],
        ['preprocessing', { preprocessing: 'nfc-ws-v2' }],
    ])('is another when the %s is another', async (_, change) => {
        expect(await embeddingConfigId({ ...config(), ...change })).not.toBe(await embeddingConfigId(config()));
    });

    it('is the same without crypto.subtle', async () => {
        const withSubtle = await embeddingConfigId(config());
        noSubtle();
        expect(await embeddingConfigId(config())).toBe(withSubtle);
    });
});

describe('normalizeText', () => {
    it('is composed unicode, one space for a run of whitespace, and no space at the ends', () => {
        expect(normalizeText('  How do I\n\tmake   a flower?  ')).toBe('How do I make a flower?');
        expect(normalizeText('e\u0301')).toBe('\u00e9');
    });

    it('keeps the case, the punctuation and the language', () => {
        expect(normalizeText('¿Cómo hago UNA flor?')).toBe('¿Cómo hago UNA flor?');
    });

    it('does nothing to a text that is already normal, also twice', () => {
        const text = 'see the descendants of a flower';
        expect(normalizeText(text)).toBe(text);
        expect(normalizeText(normalizeText('  a \n b '))).toBe('a b');
    });

    it('has a version, which is part of the config', () => {
        expect(PREPROCESSING_VERSION).toBe('nfc-ws-v1');
    });
});

describe('textHash', () => {
    it('is the hash of the text after it is normalized, so what the model sees is what is hashed', async () => {
        expect(await textHash('  a \n b ')).toBe(oracle('a b'));
        expect(await textHash('a b')).toBe(await textHash('a\t\tb\n'));
    });

    it('is another for another text, and for another prefix', async () => {
        const hashes = await Promise.all([textHash('a'), textHash('b'), textHash('a', 'query: '), textHash('a', 'passage: ')]);
        expect(new Set(hashes).size).toBe(4);
    });

    it('puts the prefix before the text, as the model gets it', async () => {
        expect(await textHash('hello', 'query: ')).toBe(oracle('query: hello'));
    });
});

describe('embeddingCacheKey', () => {
    it('has the config and the text: the same text under two configs is two keys', () => {
        expect(embeddingCacheKey('c1', 'h')).toBe('c1:h');
        expect(embeddingCacheKey('c1', 'h')).not.toBe(embeddingCacheKey('c2', 'h'));
        expect(embeddingCacheKey('c1', 'h1')).not.toBe(embeddingCacheKey('c1', 'h2'));
    });
});
