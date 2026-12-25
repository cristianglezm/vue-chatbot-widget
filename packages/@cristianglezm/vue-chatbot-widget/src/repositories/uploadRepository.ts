import type { UploadedDocument } from '../services/extractFile';

/**
 * Keeps the files that the person added, in IndexedDB. Unlike the cache of vectors, what is here cannot be made again: a
 * failure (no storage, a full disk) is the caller's to say, and nothing is kept in memory in its place.
 */

const STORE = 'documents';

const request = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
});
// a write is done when its transaction is, a full disk fails it there
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('the files could not be saved'));
});

const isDocument = (row: unknown): row is UploadedDocument => {
    const d = row as Partial<UploadedDocument> | null;
    return typeof d?.name === 'string' && typeof d.size === 'number' && typeof d.addedAt === 'number' &&
        Array.isArray(d.chunks) && d.chunks.every((chunk) => typeof chunk === 'string');
};

export class UploadRepository {
    #opened?: Promise<IDBDatabase>;

    constructor(private readonly name: string, private readonly factory: IDBFactory | null = globalThis.indexedDB ?? null) {}

    #open(): Promise<IDBDatabase> {
        this.#opened ??= new Promise<IDBDatabase>((resolve, reject) => {
            if(!this.factory){
                reject(new Error('this browser cannot keep files'));
                return;
            }
            const req = this.factory.open(this.name, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'name' });
            req.onsuccess = () => {
                req.result.onversionchange = () => {
                    req.result.close();
                    this.#opened = undefined;
                };
                resolve(req.result);
            };
            req.onerror = () => reject(req.error);
        }).catch((error) => {
            // the next call tries again
            this.#opened = undefined;
            throw error;
        });
        return this.#opened;
    }

    async #store(mode: IDBTransactionMode) {
        const tx = (await this.#open()).transaction(STORE, mode);
        return { tx, store: tx.objectStore(STORE) };
    }

    /** every file that is kept, the first added first. A row that is not a file is left out. */
    async all(): Promise<UploadedDocument[]> {
        const { store } = await this.#store('readonly');
        return (await request(store.getAll())).filter(isDocument).sort((a, b) => a.addedAt - b.addedAt);
    }

    /** keeps a file, in the place of one of the same name */
    async save(document: UploadedDocument): Promise<void> {
        const { tx, store } = await this.#store('readwrite');
        // (a plain copy: a reactive one cannot be stored)
        store.put({ name: document.name, size: document.size, addedAt: document.addedAt, chunks: [...document.chunks] });
        await done(tx);
    }

    async remove(name: string): Promise<void> {
        const { tx, store } = await this.#store('readwrite');
        store.delete(name);
        await done(tx);
    }
}
