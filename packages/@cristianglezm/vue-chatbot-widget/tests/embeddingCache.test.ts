import { describe, it, expect, vi } from 'vitest';
import vm from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import {
    createEmbeddingCache, IndexedDbEmbeddingCache, isValidRow, MemoryEmbeddingCache, tolerant,
    type CachedEmbedding, type EmbeddingCache,
} from '../src/repositories/embeddingCache';

const row = (configId: string, textHash: string, vector = [0.1, 0.2, 0.3]): CachedEmbedding => ({
    key: `${configId}:${textHash}`, configId, textHash, dimensions: vector.length, vector: Float32Array.from(vector), createdAt: 1,
});
const keys = (map: Map<string, CachedEmbedding>) => [...map.keys()].sort();

// a database that someone else wrote, to put in what this code would never write
const raw = async (factory: IDBFactory, name: string, work: (store: IDBObjectStore) => void) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('embeddings', 'readwrite');
    work(tx.objectStore('embeddings'));
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
};

describe('isValidRow', () => {
    it('is a row with a vector that is the size it says and has only numbers', () => {
        expect(isValidRow(row('c', 'h'))).toBe(true);
    });

    it.each([
        ['nothing', undefined],
        ['null', null],
        ['a string', 'x'],
        ['no key', { ...row('c', 'h'), key: undefined }],
        ['no config', { ...row('c', 'h'), configId: 3 }],
        ['no hash', { ...row('c', 'h'), textHash: undefined }],
        ['a vector that is an array', { ...row('c', 'h'), vector: [0.1, 0.2, 0.3] }],
        ['a vector of another size than it says', { ...row('c', 'h'), dimensions: 4 }],
        ['dimensions that are not a whole number', { ...row('c', 'h'), dimensions: 3.5 }],
        ['an empty vector', { ...row('c', 'h', []), dimensions: 0 }],
        ['a NaN in the vector', { ...row('c', 'h'), vector: Float32Array.from([0.1, NaN, 0.3]) }],
        ['an Infinity in the vector', { ...row('c', 'h'), vector: Float32Array.from([0.1, Infinity, 0.3]) }],
    ])('is not a row with %s', (_, bad) => {
        expect(isValidRow(bad)).toBe(false);
    });

    // what comes out of a database, or another window, is a Float32Array of that realm, and `instanceof` is only true in its own
    it('is a row whose vector is a Float32Array of another realm', () => {
        const foreign = vm.runInNewContext('new Float32Array([1, 2, 3])') as Float32Array;
        expect(foreign instanceof Float32Array).toBe(false);
        expect(isValidRow({ ...row('c', 'h'), vector: foreign })).toBe(true);
    });

    it('is not a row under another key than its own', () => {
        expect(isValidRow(row('c', 'h'), 'c:other')).toBe(false);
        expect(isValidRow(row('c', 'h'), 'c:h')).toBe(true);
    });
});

const implementations: Array<[string, () => EmbeddingCache]> = [
    ['in memory', () => new MemoryEmbeddingCache()],
    ['in IndexedDB', () => new IndexedDbEmbeddingCache('cache', new IDBFactory())],
];

describe.each(implementations)('the cache %s', (_, make) => {
    it('gives back what was put, the vector as it was', async () => {
        const cache = make();
        await cache.putMany([row('c1', 'a', [0.5, -0.25]), row('c1', 'b', [1, 2])]);
        const found = await cache.getMany(['c1:a', 'c1:b']);
        expect(keys(found)).toEqual(['c1:a', 'c1:b']);
        expect(Array.from(found.get('c1:a')!.vector)).toEqual([0.5, -0.25]);
        expect(found.get('c1:a')).toMatchObject({ configId: 'c1', textHash: 'a', dimensions: 2, createdAt: 1 });
    });

    it('has nothing for a key that was not put, and nothing for no keys', async () => {
        const cache = make();
        await cache.putMany([row('c1', 'a')]);
        expect(keys(await cache.getMany(['c1:missing']))).toEqual([]);
        expect(keys(await cache.getMany(['c1:a', 'c1:missing']))).toEqual(['c1:a']);
        expect((await cache.getMany([])).size).toBe(0);
    });

    it('puts nothing without failing', async () => {
        const cache = make();
        await expect(cache.putMany([])).resolves.toBeUndefined();
        expect(await cache.count()).toBe(0);
    });

    it('replaces a vector put again under the same key, and does not count it twice', async () => {
        const cache = make();
        await cache.putMany([row('c1', 'a', [1, 1])]);
        await cache.putMany([row('c1', 'a', [2, 2])]);
        expect(await cache.count()).toBe(1);
        expect(Array.from((await cache.getMany(['c1:a'])).get('c1:a')!.vector)).toEqual([2, 2]);
    });

    it('keeps the same text under two configurations apart', async () => {
        const cache = make();
        await cache.putMany([row('gemma', 'h', [1, 0]), row('e5', 'h', [0, 1, 0])]);
        const found = await cache.getMany(['gemma:h', 'e5:h']);
        expect(Array.from(found.get('gemma:h')!.vector)).toEqual([1, 0]);
        expect(Array.from(found.get('e5:h')!.vector)).toEqual([0, 1, 0]);
    });

    it('does not share the vector with whoever put it', async () => {
        const cache = make();
        const entry = row('c1', 'a', [1, 2]);
        await cache.putMany([entry]);
        entry.vector[0] = 99;
        expect(Array.from((await cache.getMany(['c1:a'])).get('c1:a')!.vector)).toEqual([1, 2]);
    });

    it('removes the vectors of the configurations that are not kept, and says how many', async () => {
        const cache = make();
        await cache.putMany([row('old', 'a'), row('old', 'b'), row('new', 'a'), row('other', 'a')]);
        expect(await cache.pruneConfigs(['new', 'other'])).toBe(2);
        expect(await cache.count()).toBe(2);
        expect(keys(await cache.getMany(['old:a', 'old:b', 'new:a', 'other:a']))).toEqual(['new:a', 'other:a']);
    });

    it('prunes nothing when all are kept, and everything when none is', async () => {
        const cache = make();
        await cache.putMany([row('a', '1'), row('b', '1')]);
        expect(await cache.pruneConfigs(['a', 'b', 'c'])).toBe(0);
        expect(await cache.count()).toBe(2);
        expect(await cache.pruneConfigs([])).toBe(2);
        expect(await cache.count()).toBe(0);
    });

    it('is emptied by clear', async () => {
        const cache = make();
        await cache.putMany([row('a', '1'), row('b', '1')]);
        await cache.clear();
        expect(await cache.count()).toBe(0);
        expect((await cache.getMany(['a:1'])).size).toBe(0);
    });

    it('many at once: all of them come back', async () => {
        const cache = make();
        const many = Array.from({ length: 500 }, (_, i) => row('c', String(i), [i, i + 1]));
        await cache.putMany(many);
        const found = await cache.getMany(many.map((r) => r.key));
        expect(found.size).toBe(500);
        expect(Array.from(found.get('c:499')!.vector)).toEqual([499, 500]);
    });
});

describe('the cache in IndexedDB', () => {
    it('is still there after a reload: another instance on the same database finds it', async () => {
        const factory = new IDBFactory();
        const first = new IndexedDbEmbeddingCache('cache', factory);
        await first.putMany([row('c1', 'a', [0.5, 0.25])]);
        await first.close();
        const second = new IndexedDbEmbeddingCache('cache', factory);
        expect(Array.from((await second.getMany(['c1:a'])).get('c1:a')!.vector)).toEqual([0.5, 0.25]);
    });

    it('is a database for each name', async () => {
        const factory = new IDBFactory();
        const one = new IndexedDbEmbeddingCache('app-one', factory);
        const two = new IndexedDbEmbeddingCache('app-two', factory);
        await one.putMany([row('c', 'a')]);
        expect(await two.count()).toBe(0);
    });

    it('opens the database once for calls that come together', async () => {
        const factory = new IDBFactory();
        const open = vi.spyOn(factory, 'open');
        const cache = new IndexedDbEmbeddingCache('cache', factory);
        await Promise.all([cache.count(), cache.getMany(['x']), cache.putMany([row('c', 'a')]), cache.count()]);
        expect(open).toHaveBeenCalledOnce();
    });

    describe('what cannot be trusted', () => {
        const damaged = async () => {
            const factory = new IDBFactory();
            const cache = new IndexedDbEmbeddingCache('cache', factory);
            await cache.putMany([row('c', 'good', [1, 2])]);
            await raw(factory, 'cache', (store) => {
                store.put({ ...row('c', 'size'), dimensions: 5 });
                store.put({ ...row('c', 'nan'), vector: Float32Array.from([1, NaN, 3]) });
                store.put({ ...row('c', 'array'), vector: [1, 2, 3] });
                store.put({ ...row('c', 'moved'), key: 'c:somewhere-else' });
                store.put({ key: 'c:junk', whatever: true });
            });
            return cache;
        };

        it('is not given back, and the rest is', async () => {
            const cache = await damaged();
            const found = await cache.getMany(['c:good', 'c:size', 'c:nan', 'c:array', 'c:junk']);
            expect(keys(found)).toEqual(['c:good']);
        });

        it('is taken away, so that it is made again and not found again', async () => {
            const cache = await damaged();
            expect(await cache.count()).toBe(6);
            await cache.getMany(['c:good', 'c:size', 'c:nan', 'c:array', 'c:junk']);
            // the row that was put under a key that is not its own is not what was asked for: it stays for whoever asks for that one
            expect(await cache.count()).toBe(2);
        });

        it('a row under another key than its own is not given for the key it is stored under', async () => {
            const cache = await damaged();
            expect((await cache.getMany(['c:moved'])).size).toBe(0);
        });
    });

    describe('when it cannot be opened', () => {
        it('says so, and tries again the next time', async () => {
            const factory = new IDBFactory();
            const real = factory.open.bind(factory);
            const fail = vi.fn()
                .mockImplementationOnce(() => {
                    const request = {} as IDBOpenDBRequest;
                    queueMicrotask(() => {
                        Object.defineProperty(request, 'error', { value: new DOMException('denied', 'SecurityError') });
                        request.onerror?.(new Event('error'));
                    });
                    return request;
                })
                .mockImplementation(real);
            factory.open = fail as unknown as IDBFactory['open'];
            const cache = new IndexedDbEmbeddingCache('cache', factory);
            await expect(cache.count()).rejects.toThrow('denied');
            await expect(cache.count()).resolves.toBe(0);
            expect(fail).toHaveBeenCalledTimes(2);
        });
    });

    it('lets another tab change the database: it closes its connection and does not block it', async () => {
        const factory = new IDBFactory();
        const cache = new IndexedDbEmbeddingCache('cache', factory);
        await cache.count();
        const upgraded = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = factory.open('cache', 2);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error('blocked'));
        });
        expect(upgraded.version).toBe(2);
        upgraded.close();
    });
});

describe('tolerant', () => {
    const failing = (error = new Error('quota')): EmbeddingCache => ({
        getMany: vi.fn(async () => { throw error; }),
        putMany: vi.fn(async () => { throw error; }),
        pruneConfigs: vi.fn(async () => { throw error; }),
        pruneUnused: vi.fn(async () => { throw error; }),
        count: vi.fn(async () => { throw error; }),
        clear: vi.fn(async () => { throw error; }),
    });

    it('answers as if there was nothing when the cache fails, and says what failed', async () => {
        const onError = vi.fn();
        const cache = tolerant(failing(), onError);
        expect((await cache.getMany(['a'])).size).toBe(0);
        await expect(cache.putMany([row('c', 'a')])).resolves.toBeUndefined();
        expect(await cache.pruneConfigs([])).toBe(0);
        expect(await cache.count()).toBe(0);
        await expect(cache.clear()).resolves.toBeUndefined();
        expect(onError).toHaveBeenCalledTimes(5);
        expect(onError.mock.calls[0][0]).toEqual(new Error('quota'));
    });

    it('does not change what a cache that works gives', async () => {
        const cache = tolerant(new MemoryEmbeddingCache());
        await cache.putMany([row('c', 'a')]);
        expect(keys(await cache.getMany(['c:a']))).toEqual(['c:a']);
        expect(await cache.count()).toBe(1);
    });

    it('is quiet about a failure by default', async () => {
        await expect(tolerant(failing()).count()).resolves.toBe(0);
    });
});

describe('createEmbeddingCache', () => {
    it('is in memory without IndexedDB, and works', async () => {
        const cache = createEmbeddingCache('cache', null);
        await cache.putMany([row('c', 'a')]);
        expect(keys(await cache.getMany(['c:a']))).toEqual(['c:a']);
    });

    it('is in IndexedDB with it', async () => {
        const factory = new IDBFactory();
        await createEmbeddingCache('cache', factory).putMany([row('c', 'a')]);
        expect(await new IndexedDbEmbeddingCache('cache', factory).count()).toBe(1);
    });

    it('does not throw when the database cannot be used: the vectors are made again', async () => {
        const factory = { open: () => { throw new Error('private window'); } } as unknown as IDBFactory;
        const onError = vi.fn();
        const cache = createEmbeddingCache('cache', factory, onError);
        expect((await cache.getMany(['c:a'])).size).toBe(0);
        await expect(cache.putMany([row('c', 'a')])).resolves.toBeUndefined();
        expect(onError).toHaveBeenCalled();
    });
});

describe.each([
    ['in memory', () => new MemoryEmbeddingCache() as EmbeddingCache],
    ['in IndexedDB', () => new IndexedDbEmbeddingCache('sweep', new IDBFactory())],
])('sweeping what is not used, %s', (_where, make) => {
    const DAY = 24 * 60 * 60 * 1000;
    const row = (key: string, createdAt: number): CachedEmbedding => ({ key, configId: 'c', textHash: key, dimensions: 1, vector: new Float32Array([1]), createdAt });

    it('removes what was neither made nor read lately, and says how many', async () => {
        const cache = make();
        const now = Date.now();
        await cache.putMany([row('old', now - 40 * DAY), row('read', now - 40 * DAY), row('new', now - DAY)]);
        await cache.getMany(['read']);

        await expect(cache.pruneUnused(now - 30 * DAY)).resolves.toBe(1);

        expect([...(await cache.getMany(['old', 'read', 'new'])).keys()].sort()).toEqual(['new', 'read']);
    });

    it('marks a row at most once a day', async () => {
        const cache = make();
        const now = Date.now();
        await cache.putMany([row('a', now - 2 * DAY), row('b', now)]);
        await cache.getMany(['a', 'b']);
        const first = await cache.getMany(['a', 'b']);
        expect(first.get('a')!.usedAt).toBeGreaterThanOrEqual(now);
        expect(first.get('b')!.usedAt).toBeUndefined();
    });
});

describe('a cache that cannot be swept', () => {
    it('is not an error', async () => {
        const failing = { pruneUnused: async () => { throw new Error('no'); } } as unknown as EmbeddingCache;
        await expect(tolerant(failing).pruneUnused(0)).resolves.toBe(0);
    });
});
