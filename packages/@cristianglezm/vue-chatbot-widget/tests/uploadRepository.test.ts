import { describe, it, expect } from 'vitest';
import { reactive } from 'vue';
import { IDBFactory } from 'fake-indexeddb';
import { UploadRepository } from '../src/repositories/uploadRepository';

const doc = (name: string, addedAt = 1, chunks = [`about ${name}`]) => ({ name, size: 3, addedAt, chunks });

describe('UploadRepository', () => {
    const make = (factory = new IDBFactory()) => ({ factory, files: new UploadRepository('db', factory) });

    it('keeps files for the next visit, the first added first', async () => {
        const { factory, files } = make();
        await files.save(doc('b.md', 2));
        await files.save(doc('a.md', 3));
        await files.save(reactive(doc('c.md', 1)));
        await expect(make(factory).files.all()).resolves.toEqual([doc('c.md', 1), doc('b.md', 2), doc('a.md', 3)]);
    });

    it('replaces a file of the same name, with none of its pieces left', async () => {
        const { files } = make();
        await files.save(doc('a.md', 1, ['one', 'two']));
        await files.save(doc('a.md', 2, ['new']));
        await expect(files.all()).resolves.toEqual([doc('a.md', 2, ['new'])]);
    });

    it('removes a file, and only that one', async () => {
        const { files } = make();
        await files.save(doc('a.md'));
        await files.save(doc('b.md'));
        await files.remove('a.md');
        await expect(files.all()).resolves.toEqual([doc('b.md')]);
    });

    it('leaves out a row that is not a file', async () => {
        const { factory, files } = make();
        await files.save(doc('a.md'));
        const db = await new Promise<IDBDatabase>((resolve) => {
            const req = factory.open('db');
            req.onsuccess = () => resolve(req.result);
        });
        const tx = db.transaction('documents', 'readwrite');
        for(const bad of [{ name: 'x' }, { ...doc('y'), chunks: [1] }, { ...doc('z'), size: 'big' }]){
            tx.objectStore('documents').put(bad);
        }
        await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
        db.close();
        await expect(files.all()).resolves.toEqual([doc('a.md')]);
    });

    it('says it when the browser cannot keep files', async () => {
        const files = new UploadRepository('db', null);
        await expect(files.save(doc('a.md'))).rejects.toThrow('cannot keep files');
        await expect(files.all()).rejects.toThrow('cannot keep files');
    });

    it('says it when a write fails, and tries to open again after a failed opening', async () => {
        const factory = new IDBFactory();
        const open = factory.open.bind(factory);
        let fail = true;
        const flaky = { open: (name: string, version: number) => {
            if(fail){
                fail = false;
                throw new Error('private window');
            }
            return open(name, version);
        } } as unknown as IDBFactory;
        const files = new UploadRepository('db', flaky);
        await expect(files.all()).rejects.toThrow('private window');
        await expect(files.all()).resolves.toEqual([]);
        // a name that cannot be a key fails the write
        await expect(files.save({ ...doc('a.md'), name: undefined as never })).rejects.toThrow();
    });
});
