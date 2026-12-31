/** A vector that was made, and what it was made from (see `embeddingCacheKey`). */
export interface CachedEmbedding {
    /** `embeddingCacheKey(configId, textHash)` */
    key: string;
    /** the configuration that made it: another configuration's vectors are never looked at */
    configId: string;
    textHash: string;
    dimensions: number;
    vector: Float32Array;
    createdAt: number;
    /** when it was last read, to the day; a row that was never read again has none */
    usedAt?: number;
}

const DAY = 24 * 60 * 60 * 1000;
// a row is not written at every read: once a day is as close as the sweep needs
const isStaleMark = (row: CachedEmbedding, now: number) => now - (row.usedAt ?? row.createdAt) >= DAY;
const lastUsed = (row: CachedEmbedding) => row.usedAt ?? row.createdAt;

/**
 * The vectors that were already made, so that a text is embedded once and not at every load.
 *
 * It only keeps and gives back: what makes a key and what a vector means is the business of whoever asks. A key that is not
 * there is not in the map that `getMany` gives back, and a row that cannot be trusted is not there either.
 */
export interface EmbeddingCache {
    getMany(keys: string[]): Promise<Map<string, CachedEmbedding>>;
    putMany(entries: CachedEmbedding[]): Promise<void>;
    /** removes the vectors of every configuration but these (a model that is no longer used), and says how many */
    pruneConfigs(keepConfigIds: string[]): Promise<number>;
    /** removes the vectors that nothing has read since `before` (a text that was edited, a file that was removed), and says how many */
    pruneUnused(before: number): Promise<number>;
    count(): Promise<number>;
    clear(): Promise<void>;
}

/** Whether it is a Float32Array, also one that came out of a database or another window (`instanceof` is only true in its own realm). */
const isFloat32Array = (value: unknown): value is Float32Array => Object.prototype.toString.call(value) === '[object Float32Array]';

/** A row is only as good as it can be proved: the vector is the size it says, and has only numbers. */
export const isValidRow = (row: unknown, key?: string): row is CachedEmbedding => {
    const r = row as Partial<CachedEmbedding> | null | undefined;
    if(!r || typeof r !== 'object' || typeof r.key !== 'string' || typeof r.configId !== 'string' || typeof r.textHash !== 'string'){
        return false;
    }
    if(key !== undefined && r.key !== key){
        return false;
    }
    // (a size that is not a whole number is not the length of anything)
    if(!isFloat32Array(r.vector) || r.vector.length !== r.dimensions || r.dimensions < 1){
        return false;
    }
    for(let i = 0; i < r.vector.length; i++){
        if(!Number.isFinite(r.vector[i])){
            return false;
        }
    }
    return true;
};

/** In memory only: for a browser that has no IndexedDB, or will not give one (a private window), and for the tests. */
export class MemoryEmbeddingCache implements EmbeddingCache {
    private rows = new Map<string, CachedEmbedding>();

    async getMany(keys: string[]) {
        const found = new Map<string, CachedEmbedding>();
        for(const key of keys){
            const row = this.rows.get(key);
            if(isValidRow(row, key)){
                if(isStaleMark(row, Date.now())){
                    row.usedAt = Date.now();
                }
                found.set(key, row);
            }
        }
        return found;
    }

    async putMany(entries: CachedEmbedding[]) {
        for(const entry of entries){
            this.rows.set(entry.key, { ...entry, vector: entry.vector.slice() });
        }
    }

    async pruneConfigs(keepConfigIds: string[]) {
        const keep = new Set(keepConfigIds);
        let removed = 0;
        for(const [key, row] of this.rows){
            if(!keep.has(row.configId)){
                this.rows.delete(key);
                removed++;
            }
        }
        return removed;
    }

    async pruneUnused(before: number) {
        let removed = 0;
        for(const [key, row] of this.rows){
            if(lastUsed(row) < before){
                this.rows.delete(key);
                removed++;
            }
        }
        return removed;
    }

    async count() {
        return this.rows.size;
    }

    async clear() {
        this.rows.clear();
    }
}

const STORE = 'embeddings';
const CONFIG_INDEX = 'configId';

const promisify = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

const finished = (tx: IDBTransaction): Promise<void> => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('the transaction was aborted'));
});

/**
 * In IndexedDB, in a database of its own (a name that the app can prefix, as it does for its settings).
 *
 * A transaction does one thing and no more: nothing in it waits for anything but the database, because a transaction that is
 * waiting on something else is closed by the browser. The vectors are made before they are put, never while.
 */
export class IndexedDbEmbeddingCache implements EmbeddingCache {
    private opened?: Promise<IDBDatabase>;

    constructor(private readonly name: string, private readonly factory: IDBFactory) {}

    private open(): Promise<IDBDatabase> {
        // one opening for everybody; one that failed is forgotten, so that the next call tries again
        this.opened ??= new Promise<IDBDatabase>((resolve, reject) => {
            const request = this.factory.open(this.name, 1);
            request.onupgradeneeded = () => {
                const store = request.result.createObjectStore(STORE, { keyPath: 'key' });
                store.createIndex(CONFIG_INDEX, CONFIG_INDEX);
            };
            request.onsuccess = () => {
                const db = request.result;
                // another tab wants to change the database: let it
                db.onversionchange = () => {
                    db.close();
                    this.opened = undefined;
                };
                resolve(db);
            };
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error('the embedding cache is blocked by another tab'));
        }).catch((error) => {
            this.opened = undefined;
            throw error;
        });
        return this.opened;
    }

    async getMany(keys: string[]) {
        const found = new Map<string, CachedEmbedding>();
        if(keys.length === 0){
            return found;
        }
        const db = await this.open();
        const store = db.transaction(STORE, 'readonly').objectStore(STORE);
        const bad: string[] = [];
        await Promise.all(keys.map(async (key) => {
            const row = await promisify(store.get(key));
            if(row === undefined){
                return;
            }
            if(isValidRow(row, key)){
                found.set(key, row);
            }else{
                bad.push(key);
            }
        }));
        const now = Date.now();
        const used = [...found.values()].filter((row) => isStaleMark(row, now));
        if(bad.length || used.length){
            // what cannot be trusted is taken away, so that it is made again and not found again, and what was read is marked so;
            // the reading did not need to write
            const tx = db.transaction(STORE, 'readwrite');
            bad.forEach((key) => tx.objectStore(STORE).delete(key));
            used.forEach((row) => tx.objectStore(STORE).put({ ...row, usedAt: now }));
            await finished(tx);
        }
        return found;
    }

    async putMany(entries: CachedEmbedding[]) {
        if(entries.length === 0){
            return;
        }
        const db = await this.open();
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        entries.forEach((entry) => store.put(entry));
        await finished(tx);
    }

    async pruneConfigs(keepConfigIds: string[]) {
        const keep = new Set(keepConfigIds);
        const db = await this.open();
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        let removed = 0;
        await new Promise<void>((resolve, reject) => {
            const request = store.index(CONFIG_INDEX).openKeyCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if(!cursor){
                    resolve();
                    return;
                }
                if(!keep.has(cursor.key as string)){
                    store.delete(cursor.primaryKey);
                    removed++;
                }
                cursor.continue();
            };
            request.onerror = () => reject(request.error);
        });
        await finished(tx);
        return removed;
    }

    async pruneUnused(before: number) {
        const db = await this.open();
        const tx = db.transaction(STORE, 'readwrite');
        let removed = 0;
        await new Promise<void>((resolve, reject) => {
            const request = tx.objectStore(STORE).openCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if(!cursor){
                    resolve();
                    return;
                }
                if(lastUsed(cursor.value as CachedEmbedding) < before){
                    cursor.delete();
                    removed++;
                }
                cursor.continue();
            };
            request.onerror = () => reject(request.error);
        });
        await finished(tx);
        return removed;
    }

    async count() {
        const db = await this.open();
        return promisify(db.transaction(STORE, 'readonly').objectStore(STORE).count());
    }

    async clear() {
        const db = await this.open();
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).clear();
        await finished(tx);
    }

    /** lets go of the database (the tests, and a page that is done with it) */
    async close() {
        if(this.opened){
            (await this.opened.catch(() => undefined))?.close();
            this.opened = undefined;
        }
    }
}

/**
 * The cache is only a help: without it the vectors are made again, which is slower and not wrong. So a cache that fails (a full
 * disk, a database that a private window will not open, a browser with none) is not an error of the widget: what it was asked is
 * answered as if nothing was there, and who wants to know is told through `onError`.
 */
export function tolerant(cache: EmbeddingCache, onError: (error: unknown) => void = () => undefined): EmbeddingCache {
    const guard = async <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
        try{
            return await work();
        }catch(error){
            onError(error);
            return fallback;
        }
    };
    return {
        getMany: (keys) => guard(() => cache.getMany(keys), new Map()),
        putMany: (entries) => guard(() => cache.putMany(entries), undefined),
        pruneConfigs: (keep) => guard(() => cache.pruneConfigs(keep), 0),
        pruneUnused: (before) => guard(() => cache.pruneUnused(before), 0),
        count: () => guard(() => cache.count(), 0),
        clear: () => guard(() => cache.clear(), undefined),
    };
}

/** The cache for this browser: IndexedDB when it has it, in memory when it does not, and never one that throws. */
export function createEmbeddingCache(name: string, factory: IDBFactory | null = globalThis.indexedDB ?? null, onError?: (error: unknown) => void): EmbeddingCache {
    return tolerant(factory ? new IndexedDbEmbeddingCache(name, factory) : new MemoryEmbeddingCache(), onError);
}
