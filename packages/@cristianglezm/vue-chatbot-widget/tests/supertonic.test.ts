import { describe, it, expect, vi } from 'vitest';
import { createSupertonic, isSupertonic, loadVoice, SUPERTONIC_MODEL } from '../src/services/supertonic';

const bytes = () => new Response(new Float32Array([1, 2]).buffer);

describe('the Supertonic voice', () => {
    const make = () => {
        const pipeline = Object.assign(vi.fn(async (text: string) => ({ toBlob: () => new Blob([text]) })), { dispose: vi.fn() });
        const voice = vi.fn(async (_url: string) => new Float32Array([1]));
        let language = 'es';
        const model = createSupertonic(pipeline, { base: 'http://m', language: () => language, voice });
        return { model, pipeline, voice, speak: (l: string) => { language = l; } };
    };

    it('is known by the name of its model', () => {
        expect([isSupertonic(SUPERTONIC_MODEL), isSupertonic('x/supertonic-3'), isSupertonic('onnx-community/Kokoro-82M-v1.0-ONNX')]).toEqual([true, true, false]);
    });

    it('speaks a text in the language of the moment, with the voice asked, fetched once', async () => {
        const { model, pipeline, voice, speak } = make();
        await model.generate('hola', { voice: 'M2' });
        speak('');
        await model.generate('hi', { voice: 'M2' });
        expect(pipeline.mock.calls.map(([text]) => text)).toEqual(['<es>hola</es>', '<en>hi</en>']);
        expect(pipeline).toHaveBeenLastCalledWith(expect.anything(), { speaker_embeddings: new Float32Array([1]), num_inference_steps: 5, speed: 1.05 });
        expect(voice).toHaveBeenCalledExactlyOnceWith('http://m/voices/M2.bin');
    });

    it('takes its first voice for one of the other engine', async () => {
        const { model, voice } = make();
        await model.generate('a', { voice: 'af_bella' });
        expect(voice).toHaveBeenCalledWith('http://m/voices/F1.bin');
    });

    it('speaks a stream sentence by sentence, and frees the pipeline', async () => {
        const { model, pipeline } = make();
        const sentences = (async function*(){ yield 'one.'; yield 'two.'; })();
        const said: string[] = [];
        for await(const chunk of model.stream(sentences as never, { voice: 'F1' })){
            said.push(chunk.text);
        }
        expect(said).toEqual(['one.', 'two.']);
        model.release();
        expect(pipeline.dispose).toHaveBeenCalledOnce();
    });
});

describe('loadVoice', () => {
    const cacheOf = (kept = new Map<string, Response>()) => ({
        kept,
        caches: { open: vi.fn(async () => ({ match: async (url: string) => kept.get(url)?.clone(), put: async (url: string, r: Response) => { kept.set(url, r); } }) as unknown as Cache) },
    });

    it('fetches a voice once, and reads it from the cache after', async () => {
        const { caches } = cacheOf();
        const fetch = vi.fn(async () => bytes());
        await expect(loadVoice('u', { fetch, caches })).resolves.toEqual(new Float32Array([1, 2]));
        await expect(loadVoice('u', { fetch, caches })).resolves.toEqual(new Float32Array([1, 2]));
        expect(fetch).toHaveBeenCalledOnce();
        expect(caches.open).toHaveBeenCalledWith('supertonic-voices');
    });

    it.each([['none', undefined], ['one that refuses', { open: async () => { throw new Error('private'); } }]])('works with %s of a cache', async (_what, caches) => {
        await expect(loadVoice('u', { fetch: async () => bytes(), caches })).resolves.toEqual(new Float32Array([1, 2]));
    });

    it('says why a voice could not be had, and does not keep the answer', async () => {
        const { caches, kept } = cacheOf();
        await expect(loadVoice('u', { fetch: async () => new Response('', { status: 404 }), caches })).rejects.toThrow('404');
        expect(kept.size).toBe(0);
    });
});
