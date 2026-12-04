import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import mitt from 'mitt';
import { defineComponent } from 'vue';
import { mount } from '@vue/test-utils';
import WorkerManager from '../src/stores/WorkerManager';
import { useErrorStore } from '../src/stores/ErrorStore';
import { CacheManager } from '../src/stores/CacheManager';
import { ModelCache, dataURLToBlob, isGPUAvailable } from '../src/stores/AIUtils';
import { getAudioContext } from '../src/audioContext';
import { useVectorStore } from '../src/stores/vectorStore';
import { useDraggable } from '../src/composables/useDraggable';

// These modules are TypeScript: this file is checked by `vue-tsc -b`, so a type that is wrong or too narrow fails to compile,
// and the `@ts-expect-error` lines say what a caller may not do.

describe('WorkerManager is used as typed', () => {
    it('takes the emitter of the app (mitt) and a factory that makes a Worker', () => {
        const wm = new WorkerManager(mitt());
        const fake = { terminate: vi.fn(), postMessage: vi.fn() } as unknown as Worker;
        wm.registerFactory('chat', () => fake);
        expect(wm.ensureWorker('chat')).toBe(fake);
        expect(wm.has('chat')).toBe(true);
        wm.deleteWorker('chat');
        expect(wm.has('chat')).toBe(false);
    });

    it('does not take what is not a channel or a name, or a factory that is not a function', () => {
        // @ts-expect-error a worker manager needs the emitter
        expect(() => new WorkerManager()).not.toThrow();
        const wm = new WorkerManager(mitt());
        // @ts-expect-error the name of a worker is a string
        wm.has(1);
        // @ts-expect-error a factory is a function that returns a Worker
        expect(() => wm.registerFactory('x', {})).toThrow(TypeError);
    });
});

describe('ErrorStore is used as typed', () => {
    beforeEach(() => setActivePinia(createPinia()));

    it('collects what went wrong, last in is first out', () => {
        const errors = useErrorStore();
        errors.push('one');
        errors.push({ message: 'two' });
        const length: number = errors.getLength;
        expect(length).toBe(2);
        expect(errors.getErrors).toEqual(['one', { message: 'two' }]);
        errors.pop();
        expect(errors.getLength).toBe(1);
        errors.clear();
        expect(errors.getErrors).toEqual([]);
    });
});

describe('CacheManager and the helpers are used as typed', () => {
    it('a cache manager is for a named cache and says its size and what it has', async () => {
        vi.stubGlobal('caches', { open: async () => ({ keys: async () => [], delete: async () => true }) });
        const cm = new CacheManager('some-cache');
        await cm.initCache();
        const size: number = cm.size();
        expect(size).toBe(0);
        const has: boolean = cm.hasFiles('http://x', ['a']);
        expect(has).toBe(false);
        // @ts-expect-error a host is a string
        cm.hasFiles(1, []);
        vi.unstubAllGlobals();
    });

    it('the model cache has a name, and a data url is a blob', () => {
        expect(new ModelCache().cacheName).toBe('transformers-cache');
        expect(new ModelCache('mine').cacheName).toBe('mine');
        const blob: Blob = dataURLToBlob('data:text/plain;base64,aGk=');
        expect(blob.type).toBe('text/plain');
        expect(typeof isGPUAvailable()).toBe('boolean');
    });

    it('the audio context is one, given again', () => {
        class FakeContext {}
        vi.stubGlobal('AudioContext', FakeContext);
        const first = getAudioContext();
        expect(getAudioContext()).toBe(first);
        vi.unstubAllGlobals();
    });
});

describe('the vector store is used as typed', () => {
    beforeEach(() => setActivePinia(createPinia()));

    it('documents are text under a title, tools are schemas with a description, embeddings are numbers', () => {
        const store = useVectorStore();
        store.addDocument('How?', 'Like this.');
        const content: string | undefined = store.getDocument('How?');
        expect(content).toBe('Like this.');
        store.addTool('weather', { description: 'weather', name: 'weather', parameters: {} });
        const tool = store.getTool('weather');
        expect(tool?.description).toBe('weather');
        store.addDocumentEmbeddings('How?', new Float32Array([1, 0]));
        store.addToolEmbeddings('weather', [0, 1]);
        const titles: string[] = store.retrieveDocuments([1, 0], 0.9);
        const tools = store.retrieveTools(new Float32Array([0, 1]));
        expect(titles).toEqual(['How?']);
        expect(tools.map((t) => t.description)).toEqual(['weather']);
    });

    it('does not take a title that is not text, a tool with no description, or embeddings that are not numbers', () => {
        const store = useVectorStore();
        // checked by the compiler, never run: a call that must not compile would otherwise change the store
        const mustNotCompile = () => {
            // @ts-expect-error a title is a string
            store.hasDocument(1);
            // @ts-expect-error a tool is found by its description
            store.addTool('x', { name: 'no description' });
            // @ts-expect-error embeddings are numbers
            store.retrieveDocuments('not numbers');
            // @ts-expect-error the content of a document is text
            store.addDocument('t', { not: 'text' });
        };
        expect(mustNotCompile).toBeTypeOf('function');
        expect(store.getLength).toBe(0);
    });
});

describe('useDraggable is used as typed', () => {
    it('is given a point, and says where it is and whether it is held', () => {
        let drag!: ReturnType<typeof useDraggable>;
        const wrapper = mount(defineComponent({ setup() { drag = useDraggable(); return {}; }, template: '<div/>' }));
        drag.setPosition({ x: 3, y: 4 });
        expect(drag.position.value).toEqual({ x: 3, y: 4 });
        expect(drag.isDragging.value).toBe(false);
        // checked by the compiler, never run
        const mustNotCompile = () => {
            // @ts-expect-error a point has both coordinates
            drag.setPosition({ x: 1 });
            // @ts-expect-error the mouse handler takes a mouse event
            drag.onMouseDown({ touches: [] });
        };
        expect(mustNotCompile).toBeTypeOf('function');
        wrapper.unmount();
    });
});
