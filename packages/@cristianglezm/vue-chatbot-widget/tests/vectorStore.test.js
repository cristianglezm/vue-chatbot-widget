import { describe, it, expect, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { isProxy } from 'vue';
import { useVectorStore } from '../src/stores/vectorStore';

const vec = (...n) => new Float32Array(n);

describe('vectorStore', () => {
    let store;
    beforeEach(() => {
        setActivePinia(createPinia());
        store = useVectorStore();
    });

    describe('documents', () => {
        it('starts empty', () => {
            expect(store.getDocumentLength).toBe(0);
            expect(store.documentsKeys()).toEqual([]);
        });

        it('adds, finds and reads a document by title', () => {
            store.addDocument('t1', 'content 1');
            expect(store.hasDocument('t1')).toBe(true);
            expect(store.hasDocument('nope')).toBe(false);
            expect(store.getDocument('t1')).toBe('content 1');
            expect(store.getDocument('nope')).toBeUndefined();
            expect(store.getDocumentLength).toBe(1);
        });

        it('adding the same title again replaces the content', () => {
            store.addDocument('t1', 'old');
            store.addDocument('t1', 'new');
            expect(store.getDocument('t1')).toBe('new');
            expect(store.getDocumentLength).toBe(1);
        });

        it('maps an array of { title, content }', () => {
            store.mapDocuments([{ title: 'a', content: 'A' }, { title: 'b', content: 'B' }]);
            expect(store.documentsKeys()).toEqual(['a', 'b']);
            expect(store.getDocument('b')).toBe('B');
        });

        it('removes a document', () => {
            store.addDocument('t1', 'x');
            store.removeDocument('t1');
            expect(store.hasDocument('t1')).toBe(false);
            expect(store.documentsKeys()).toEqual([]);
        });

        // B5: Object.keys(<a Map>) is always [], so the getter never returned anything
        it('getDocuments lists every document as { title, content }', () => {
            store.mapDocuments([{ title: 'a', content: 'A' }, { title: 'b', content: 'B' }]);
            expect(store.getDocuments).toEqual([{ title: 'a', content: 'A' }, { title: 'b', content: 'B' }]);
        });
    });

    describe('tools', () => {
        const weather = { name: 'weather', description: 'get the weather', parameters: {} };
        const mail = { name: 'mail', description: 'send an email', parameters: {} };

        it('starts empty', () => {
            expect(store.getToolsLength).toBe(0);
            expect(store.getTools).toEqual([]);
        });

        it('adds, finds, reads and removes a tool by key', () => {
            store.addTool('k', weather);
            expect(store.hasTool('k')).toBe(true);
            expect(store.getTool('k')).toEqual(weather);
            expect(store.toolsKeys()).toEqual(['k']);
            store.removeTool('k');
            expect(store.hasTool('k')).toBe(false);
        });

        it('maps tools using their description as key', () => {
            store.mapTools([weather, mail]);
            expect(store.toolsKeys()).toEqual(['get the weather', 'send an email']);
        });

        it('maps tools with a custom key', () => {
            store.mapTools([weather, mail], (t) => t.name);
            expect(store.toolsKeys()).toEqual(['weather', 'mail']);
        });

        it('getTools returns the plain tool objects, not reactive proxies', () => {
            store.mapTools([weather]);
            expect(store.getTools).toEqual([weather]);
            expect(isProxy(store.getTools[0])).toBe(false);
        });

        it('getLength counts tools and documents', () => {
            store.mapTools([weather, mail]);
            store.addDocument('d', 'x');
            expect(store.getLength).toBe(3);
        });
    });

    // a vector at the angle whose cosine is `c` from (1, 0)
    const at = (c) => [c, Math.sqrt(1 - c * c)];
});
