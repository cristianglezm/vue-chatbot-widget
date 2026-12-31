import { describe, it, expect, vi } from 'vitest';
import { textHash, embeddingConfigId, embeddingCacheKey } from '../src/services/embeddingConfig';
import { VectorCollection, type EmbeddingProvider, type CollectionOptions } from '../src/services/VectorCollection';
import { MemoryEmbeddingCache, tolerant, type EmbeddingCache } from '../src/repositories/embeddingCache';
import { PREPROCESSING_VERSION, type EmbeddingConfig } from '../src/services/embeddingConfig';

const DIMENSIONS = 64;

const hashWord = (word: string) => {
    let h = 2166136261;
    for(let i = 0; i < word.length; i++){
        h = Math.imul(h ^ word.charCodeAt(i), 16777619);
    }
    return (h >>> 0) % DIMENSIONS;
};

/** the same words give the same vector: the closer two texts are in words, the closer their vectors */
const bag = (text: string) => {
    const vector = new Array<number>(DIMENSIONS).fill(0);
    text.toLowerCase().split(/[^a-z0-9ñ]+/).filter(Boolean).forEach((word) => { vector[hashWord(word)] += 1; });
    return vector;
};

const baseConfig = (change: Partial<EmbeddingConfig> = {}): EmbeddingConfig => ({
    model: 'fake/bag-of-words', source: 'local', pooling: 'mean', normalize: false, dimensions: DIMENSIONS, preprocessing: PREPROCESSING_VERSION, ...change,
});

const makeProvider = (config = baseConfig()) => {
    const calls: Array<{ kind: string; texts: string[] }> = [];
    const provider: EmbeddingProvider = {
        config,
        embed: vi.fn(async (kind: 'document' | 'query', texts: string[]) => {
            calls.push({ kind, texts });
            const prefix = (kind === 'document' ? config.documentPrefix : config.queryPrefix) ?? '';
            return texts.map((text) => bag(prefix + text));
        }),
    };
    const documentTexts = () => calls.filter((c) => c.kind === 'document').flatMap((c) => c.texts);
    return { provider, calls, documentTexts };
};

interface Doc { title: string; body?: string[]; pinned?: boolean }

const make = (options: Partial<CollectionOptions<Doc>> = {}, provider = makeProvider(), cache: EmbeddingCache = new MemoryEmbeddingCache()) => {
    const collection = new VectorCollection<Doc>({
        provider: provider.provider, cache, id: (d) => d.title, chunks: (d) => d.body ?? [d.title], always: (d) => d.pinned === true, ...options,
    });
    const ask = async (text: string, search: Parameters<VectorCollection<Doc>['search']>[1] = {}) =>
        collection.search((await provider.provider.embed('query', [text]))[0], search).map((m) => m.id);
    return { collection, provider, cache, ask };
};

const DOCS: Doc[] = [
    { title: 'How do I make a new flower' },
    { title: 'How do I reproduce two flowers' },
    { title: 'See the descendants of a flower' },
    { title: 'Export my garden as a file' },
];

describe('sync', () => {
    it('embeds each text once and says what it did', async () => {
        const { collection, provider } = make();
        const report = await collection.sync(DOCS);
        expect(report).toEqual({ items: 4, chunks: 4, reused: 0, embedded: 4 });
        expect(provider.documentTexts().sort()).toEqual(DOCS.map((d) => d.title).sort());
        expect(collection.size).toBe(4);
    });

    it('does not embed again what it already has', async () => {
        const { collection, provider } = make();
        await collection.sync(DOCS);
        provider.calls.length = 0;
        const report = await collection.sync(DOCS);
        expect(provider.calls).toEqual([]);
        expect(report).toMatchObject({ reused: 4, embedded: 0 });
    });

    it('embeds only what is new or changed', async () => {
        const { collection, provider } = make();
        await collection.sync(DOCS);
        provider.calls.length = 0;
        await collection.sync([DOCS[0], { title: 'How do I mutate a flower' }, DOCS[2]]);
        expect(provider.documentTexts()).toEqual(['How do I mutate a flower']);
    });

    it('no longer finds what the app no longer gives', async () => {
        const { collection, ask } = make();
        await collection.sync(DOCS);
        expect(await ask('descendants of a flower', { threshold: 0.4 })).toContain('See the descendants of a flower');
        await collection.sync([DOCS[0]]);
        expect(collection.size).toBe(1);
        expect(collection.has('See the descendants of a flower')).toBe(false);
        expect(await ask('descendants of a flower', { threshold: 0 })).toEqual(['How do I make a new flower']);
    });

    it('with nothing it is empty, and finds nothing', async () => {
        const { collection, ask } = make();
        await collection.sync(DOCS);
        await collection.sync([]);
        expect(collection.size).toBe(0);
        expect(await ask('flower', { threshold: 0 })).toEqual([]);
    });

    it('embeds a text that two items have once', async () => {
        const { collection, provider } = make();
        const report = await collection.sync([{ title: 'a', body: ['same words'] }, { title: 'b', body: ['same words'] }]);
        expect(provider.documentTexts()).toEqual(['same words']);
        expect(report).toMatchObject({ chunks: 2, embedded: 1 });
        expect(collection.size).toBe(2);
    });

    it('asks the cache for each key once, and for the keys of this configuration', async () => {
        const cache = new MemoryEmbeddingCache();
        const getMany = vi.spyOn(cache, 'getMany');
        const { collection, provider } = make({}, makeProvider(), cache);
        await collection.sync([{ title: 'a', body: ['same words'] }, { title: 'b', body: ['same words'] }]);
        const configId = await embeddingConfigId(provider.provider.config);
        expect(getMany).toHaveBeenCalledWith([embeddingCacheKey(configId, await textHash('same words'))]);
    });

    it('keeps the vector with what made it, and when', async () => {
        const cache = new MemoryEmbeddingCache();
        const { collection, provider } = make({ now: () => 42 }, makeProvider(), cache);
        await collection.sync([{ title: 'a', body: ['  same   words '] }]);
        const configId = await embeddingConfigId(provider.provider.config);
        const hash = await textHash('same words');
        const row = (await cache.getMany([embeddingCacheKey(configId, hash)])).get(embeddingCacheKey(configId, hash))!;
        expect(row).toMatchObject({ configId, textHash: hash, dimensions: DIMENSIONS, createdAt: 42 });
        expect(Array.from(row.vector)).toEqual(bag('same words'));
    });

    it('takes the text as the model sees it: a difference in spaces is not another text', async () => {
        const { collection, provider } = make();
        await collection.sync([{ title: 'a', body: ['  how   do I\n make a flower '] }]);
        provider.calls.length = 0;
        await collection.sync([{ title: 'a', body: ['how do I make a flower'] }]);
        expect(provider.calls).toEqual([]);
        expect(provider.provider.embed).toHaveBeenCalledWith('document', ['how do I make a flower']);
    });

    it('leaves out a chunk with no text, and numbers the others from 0', async () => {
        const { collection, provider } = make();
        const report = await collection.sync([{ title: 'a', body: ['one', '   ', '', 'two'] }]);
        expect(report.chunks).toBe(2);
        expect(provider.documentTexts()).toEqual(['one', 'two']);
        const { provider: p } = provider;
        expect(collection.searchWithin('a', (await p.embed('query', ['two']))[0], { threshold: 0.9 })[0].chunk).toBe(1);
    });

    it('two items with the same id are one: the last', async () => {
        const { collection, provider } = make();
        const report = await collection.sync([{ title: 'a', body: ['first version'] }, { title: 'a', body: ['second version'] }]);
        expect(report.items).toBe(1);
        expect(provider.documentTexts()).toEqual(['second version']);
    });

    describe('in batches', () => {
        it('asks the provider for no more than the batch at once, and for all of them', async () => {
            const { collection, provider } = make({ batchSize: 3 });
            const items = Array.from({ length: 8 }, (_, i) => ({ title: `item number ${i}` }));
            await collection.sync(items);
            expect(provider.calls.map((c) => c.texts.length)).toEqual([3, 3, 2]);
            expect(collection.size).toBe(8);
        });

        it('sixteen at a time if it is not said', async () => {
            const { collection, provider } = make();
            await collection.sync(Array.from({ length: 40 }, (_, i) => ({ title: `item number ${i}` })));
            expect(provider.calls.map((c) => c.texts.length)).toEqual([16, 16, 8]);
        });
    });

    describe('the cache', () => {
        it('is what a collection made later starts from: after a reload nothing is embedded', async () => {
            const cache = new MemoryEmbeddingCache();
            await make({}, makeProvider(), cache).collection.sync(DOCS);
            const later = make({}, makeProvider(), cache);
            const report = await later.collection.sync(DOCS);
            expect(later.provider.calls).toEqual([]);
            expect(report).toMatchObject({ reused: 4, embedded: 0 });
            expect(await later.ask('make a new flower', { threshold: 0.5 })).toContain('How do I make a new flower');
        });

        it('has every vector that was made, once', async () => {
            const { collection, cache } = make();
            await collection.sync(DOCS);
            expect(await cache.count()).toBe(4);
        });

        it('keeps another configuration apart: a model that is another embeds everything again', async () => {
            const cache = new MemoryEmbeddingCache();
            await make({}, makeProvider(baseConfig()), cache).collection.sync(DOCS);
            const other = make({}, makeProvider(baseConfig({ model: 'fake/another' })), cache);
            const report = await other.collection.sync(DOCS);
            expect(report).toMatchObject({ reused: 0, embedded: 4 });
            expect(await cache.count()).toBe(8);
        });

        it('a prefix that is another is another vector', async () => {
            const cache = new MemoryEmbeddingCache();
            await make({}, makeProvider(baseConfig({ documentPrefix: 'passage: ' })), cache).collection.sync(DOCS);
            const other = make({}, makeProvider(baseConfig({ documentPrefix: 'title: ' })), cache);
            expect((await other.collection.sync(DOCS)).embedded).toBe(4);
        });

        it('a row of another size than the configuration is made again', async () => {
            const { collection, provider, cache } = make();
            await collection.sync([DOCS[0]]);
            // what a damaged cache could hold under the key of the text: a row that is sound but is not of this configuration
            const [key] = await collectKeys(cache as MemoryEmbeddingCache);
            await cache.putMany([{ key, configId: key.split(':')[0], textHash: key.split(':')[1], dimensions: 3, vector: Float32Array.from([1, 2, 3]), createdAt: 1 }]);
            provider.calls.length = 0;
            expect(await collection.sync([DOCS[0]])).toMatchObject({ reused: 0, embedded: 1 });
            expect(provider.documentTexts()).toEqual([DOCS[0].title]);
        });

        const failing = (): EmbeddingCache => ({
            getMany: async () => { throw new Error('read'); },
            putMany: async () => { throw new Error('write'); },
            pruneConfigs: async () => 0, count: async () => 0, clear: async () => undefined,
            pruneUnused: async () => 0,
        });

        it('one that fails is slower and not wrong: the vectors are made (the cache of the widget is tolerant)', async () => {
            const { collection, provider } = make({}, makeProvider(), tolerant(failing()));
            expect(await collection.sync(DOCS)).toMatchObject({ reused: 0, embedded: 4 });
            expect(provider.documentTexts()).toHaveLength(4);
        });

        // what to do about a cache that throws is the business of whoever makes it: the collection does not hide it
        it('one that is not tolerant is not hidden', async () => {
            const { collection } = make({}, makeProvider(), failing());
            await expect(collection.sync(DOCS)).rejects.toThrow('read');
        });
    });

    describe('when the provider fails', () => {
        const flaky = (failAt: number) => {
            const base = makeProvider();
            let calls = 0;
            base.provider.embed = vi.fn(async (_kind: 'document' | 'query', texts: string[]) => {
                calls++;
                if(calls === failAt){
                    throw new Error('model crashed');
                }
                return texts.map((t: string) => bag(t));
            });
            return base;
        };

        it('says so, and the collection stays as it was', async () => {
            const provider = flaky(99);
            const { collection } = make({}, provider);
            await collection.sync([DOCS[0]]);
            provider.provider.embed = vi.fn(async () => { throw new Error('model crashed'); });
            await expect(collection.sync(DOCS)).rejects.toThrow('model crashed');
            expect(collection.size).toBe(1);
            expect(collection.has('How do I make a new flower')).toBe(true);
        });

        it('keeps what the batches before had made: the next try embeds only the rest', async () => {
            const provider = flaky(2);
            const cache = new MemoryEmbeddingCache();
            const { collection } = make({ batchSize: 2 }, provider, cache);
            await expect(collection.sync(DOCS)).rejects.toThrow('model crashed');
            expect(await cache.count()).toBe(2);
            const retry = make({ batchSize: 2 }, makeProvider(), cache);
            expect(await retry.collection.sync(DOCS)).toMatchObject({ reused: 2, embedded: 2 });
        });

        it('serves the next call: one failure does not stop the queue', async () => {
            const provider = flaky(1);
            const { collection } = make({}, provider);
            const first = collection.sync(DOCS);
            const second = collection.sync(DOCS);
            await expect(first).rejects.toThrow('model crashed');
            await expect(second).resolves.toMatchObject({ items: 4 });
        });

        it('a vector of another size than the configuration is refused', async () => {
            const provider = makeProvider();
            provider.provider.embed = vi.fn(async (_, texts) => texts.map(() => [1, 2, 3]));
            const { collection } = make({}, provider);
            await expect(collection.sync(DOCS)).rejects.toThrow('vector of 3 numbers');
            expect(collection.size).toBe(0);
        });

        it('fewer vectors than texts is refused', async () => {
            const provider = makeProvider();
            provider.provider.embed = vi.fn(async () => [bag('x')]);
            const { collection } = make({}, provider);
            await expect(collection.sync(DOCS)).rejects.toThrow('1 vectors for 4 texts');
        });
    });

    it('calls are served in order, one at a time', async () => {
        const provider = makeProvider();
        let running = 0;
        let overlapped = false;
        const embed = provider.provider.embed;
        provider.provider.embed = vi.fn(async (kind, texts) => {
            running++;
            overlapped ||= running > 1;
            await new Promise((resolve) => setTimeout(resolve, 5));
            running--;
            return embed(kind, texts);
        });
        const { collection } = make({}, provider);
        await Promise.all([collection.sync([DOCS[0]]), collection.sync([DOCS[1]]), collection.sync(DOCS.slice(2))]);
        expect(overlapped).toBe(false);
        // the last call is what the collection is
        expect(collection.size).toBe(2);
        expect(collection.has('Export my garden as a file')).toBe(true);
    });
});

// the keys that the memory cache holds, for the test that damages one
const collectKeys = async (cache: MemoryEmbeddingCache): Promise<string[]> =>
    [...((cache as unknown as { rows: Map<string, unknown> }).rows.keys())];

describe('search', () => {
    const setup = async (options: Partial<CollectionOptions<Doc>> = {}, docs: Doc[] = DOCS) => {
        const made = make(options);
        await made.collection.sync(docs);
        return made;
    };

    it('finds what is about the question, the best first', async () => {
        const { ask } = await setup();
        const found = await ask('how do I make a flower', { threshold: 0.4 });
        expect(found[0]).toBe('How do I make a new flower');
        expect(found).not.toContain('Export my garden as a file');
    });

    it('gives the score, the item and the chunk', async () => {
        const { collection, provider } = await setup();
        const [match] = collection.search((await provider.provider.embed('query', ['See the descendants of a flower']))[0], { threshold: 0.99 });
        expect(match.id).toBe('See the descendants of a flower');
        expect(match.item).toBe(DOCS[2]);
        expect(match.chunk).toBe(0);
        expect(match.score).toBeCloseTo(1, 5);
    });

    it('is only what reaches the threshold', async () => {
        const { ask } = await setup();
        expect(await ask('zzz qqq', { threshold: 0 })).toHaveLength(4);
        expect((await ask('flower', { threshold: 0 })).length).toBe(4);
        expect((await ask('flower', { threshold: 0.99 })).length).toBe(0);
        expect(await ask('make flower', { threshold: 0.5 })).toContain('How do I make a new flower');
        expect(await ask('make flower', { threshold: 0.9 })).toEqual([]);
    });

    // 0.8 is where the widget has always cut: "make a new flower" is 4 of the 7 words of a title, a score of about 0.76
    it('0.7 is where it is cut when no threshold is said', async () => {
        const { ask } = await setup();
        expect(await ask('How do I make a new flower')).toEqual(['How do I make a new flower']);
        // 5 of the 7 words: about 0.85, over it
        expect(await ask('i make a new flower')).toEqual(['How do I make a new flower']);
        // 3 of the 7: about 0.65
        expect(await ask('a new flower')).toEqual([]);
        expect(await ask('a new flower', { threshold: 0.6 })).toContain('How do I make a new flower');
        expect(await ask('zzz qqq')).toEqual([]);
    });

    it('is at most maxResults', async () => {
        const { ask } = await setup();
        expect((await ask('flower', { threshold: 0, maxResults: 2 })).length).toBe(2);
        expect(await ask('flower', { threshold: 0, maxResults: 0 })).toEqual([]);
    });

    it('with maxResults they are the best ones, not the first ones', async () => {
        const { ask } = await setup({}, [{ title: 'flower unrelated words here today' }, { title: 'flower' }, { title: 'flower again' }]);
        expect(await ask('flower', { threshold: 0, maxResults: 1 })).toEqual(['flower']);
    });

    it('is sorted by score', async () => {
        const { collection, provider } = await setup();
        const scores = collection.search((await provider.provider.embed('query', ['how do I make flowers']))[0], { threshold: 0 }).map((m) => m.score);
        expect(scores).toEqual([...scores].sort((a, b) => b - a));
    });

    it('an item with many chunks is one match, by the chunk that is closest', async () => {
        const { collection, provider } = await setup({}, [{ title: 'long', body: ['about gardens', 'about the species of flowers', 'about exporting'] }]);
        const found = collection.search((await provider.provider.embed('query', ['species of flowers']))[0], { threshold: 0.3 });
        expect(found).toHaveLength(1);
        expect(found[0].chunk).toBe(1);
    });

    describe('what is always there', () => {
        const docs: Doc[] = [...DOCS, { title: 'goto the route', pinned: true }];

        it('is among the matches whatever its score', async () => {
            const { ask } = await setup({}, docs);
            expect(await ask('zzz qqq', { threshold: 0.5 })).toEqual(['goto the route']);
        });

        it('is not counted in maxResults', async () => {
            const { ask } = await setup({}, docs);
            const found = await ask('flower', { threshold: 0, maxResults: 1 });
            expect(found).toHaveLength(2);
            expect(found).toContain('goto the route');
        });

        it('is in its place by score, not first: a match that is closer than it comes before it', async () => {
            const { ask } = await setup({}, [{ title: 'flower' }, { title: 'zzz qqq www', pinned: true }]);
            expect(await ask('flower', { threshold: 0.5 })).toEqual(['flower', 'zzz qqq www']);
        });

        it('is once, also when it reaches the threshold', async () => {
            const { ask } = await setup({}, docs);
            const found = await ask('goto the route', { threshold: 0.5 });
            expect(found.filter((id) => id === 'goto the route')).toHaveLength(1);
        });
    });

    it('refuses a question of another size, which is another space', async () => {
        const { collection } = await setup();
        expect(() => collection.search([1, 2, 3])).toThrow('vector of 3 numbers');
        expect(() => collection.searchWithin('x', [1, 2, 3])).toThrow('vector of 3 numbers');
    });

    it('finds nothing in a collection that was not synced', () => {
        const { collection } = make();
        expect(collection.search(new Array(DIMENSIONS).fill(1), { threshold: 0 })).toEqual([]);
    });
});

describe('searchWithin', () => {
    const body = ['the first part is about gardens', 'the second part is about species of flowers', 'the third part is about exporting files'];

    it('is the chunks of one item that are close, the best first, and no other item', async () => {
        const { collection, provider } = make();
        await collection.sync([{ title: 'manual', body }, { title: 'other', body: ['species of flowers in another document'] }]);
        const found = collection.searchWithin('manual', (await provider.provider.embed('query', ['species of flowers']))[0], { threshold: 0.1 });
        expect(found.every((m) => m.id === 'manual')).toBe(true);
        expect(found[0].chunk).toBe(1);
        expect(found.map((m) => m.score)).toEqual([...found.map((m) => m.score)].sort((a, b) => b - a));
    });

    it('is limited by the threshold and by maxResults', async () => {
        const { collection, provider } = make();
        await collection.sync([{ title: 'manual', body }]);
        const query = (await provider.provider.embed('query', ['the part is about']))[0];
        expect(collection.searchWithin('manual', query, { threshold: 0 })).toHaveLength(3);
        expect(collection.searchWithin('manual', query, { threshold: 0, maxResults: 2 })).toHaveLength(2);
        expect(collection.searchWithin('manual', query, { threshold: 0.99 })).toHaveLength(0);
    });

    it('is nothing for an item that is not there', async () => {
        const { collection, provider } = make();
        await collection.sync([{ title: 'manual', body }]);
        expect(collection.searchWithin('nothing', (await provider.provider.embed('query', ['x']))[0], { threshold: 0 })).toEqual([]);
    });
});

describe('a provider whose model is changed while a sync is under way', () => {
    // a provider like the real ones: its configuration and its vectors are those of the options at the time of the call
    const changing = () => {
        let model = 'first';
        const asked: string[] = [];
        const provider: EmbeddingProvider = {
            get config(){ return baseConfig({ model }); },
            embed: vi.fn(async (_kind: 'document' | 'query', texts: string[]) => {
                asked.push(model);
                return texts.map((text) => bag(`${model} ${text}`));
            }),
        };
        return { provider, asked, change: (to: string) => { model = to; } };
    };
    const collectionOf = (provider: EmbeddingProvider, cache: EmbeddingCache) =>
        new VectorCollection<string>({ provider, cache, id: (t) => t, chunks: (t) => [t], batchSize: 1 });

    it.each([
        ['between two batches', 1, (cache: MemoryEmbeddingCache, change: () => void) => {
            const put = cache.putMany.bind(cache);
            vi.spyOn(cache, 'putMany').mockImplementationOnce((rows) => { change(); return put(rows); });
        }],
        ['while the cache is read', 0, (cache: MemoryEmbeddingCache, change: () => void) => {
            const get = cache.getMany.bind(cache);
            vi.spyOn(cache, 'getMany').mockImplementationOnce((keys) => { change(); return get(keys); });
        }],
    ])('stops, %s, before the other model\'s vectors are kept as the first one\'s', async (_when, kept, interfere) => {
        const { provider, asked, change } = changing();
        const cache = new MemoryEmbeddingCache();
        interfere(cache, () => change('second'));
        const collection = collectionOf(provider, cache);

        await expect(collection.sync(['one', 'two'])).rejects.toThrow('changed');
        expect(asked).not.toContain('second');
        expect(await cache.count()).toBe(kept);
        expect(collection.size).toBe(0);

        await expect(collection.sync(['one', 'two'])).resolves.toMatchObject({ embedded: 2 });
    });

    it('keeps the vectors of a batch that was asked before the change under the model that made them', async () => {
        const { provider, change } = changing();
        const cache = new MemoryEmbeddingCache();
        const embed = provider.embed;
        provider.embed = async (kind, texts) => {
            const made = embed(kind, texts);
            change('second');
            return made;
        };
        const firstId = await embeddingConfigId(baseConfig({ model: 'first' }));

        await expect(collectionOf(provider, cache).sync(['one', 'two'])).rejects.toThrow('changed');

        const key = embeddingCacheKey(firstId, await textHash('one'));
        expect((await cache.getMany([key])).get(key)?.vector).toEqual(Float32Array.from(bag('first one')));
    });
});
