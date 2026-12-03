import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

// what the mocked packages recorded, shared with the factories below
const hf = vi.hoisted(() => ({ ctor: [], endpoints: [], client: {} }));

vi.mock('@huggingface/inference', () => ({
    InferenceClient: class {
        // what a server is asked is the client of the test: the key and the endpoint are what was recorded
        constructor(apiKey, options) { hf.ctor.push(apiKey); hf.endpoints.push(options?.endpointUrl); return hf.client; }
    },
}));
vi.mock('@huggingface/transformers', () => ({ env: {}, RawAudio: class {} }));
vi.mock('kokoro-js', () => ({ KokoroTTS: class {}, TextSplitterStream: class FakeSplitter { push() {} close() {} async *[Symbol.asyncIterator]() {} } }));
vi.mock('../src/stores/AIUtils', () => ({ ModelCache: class {}, isGPUAvailable: vi.fn() }));

// the test files share one module registry (isolate: false): Kokoro.js is imported after a reset, bound to the mocks of THIS file
let fns, TextSplitterStream;
beforeAll(async () => {
    vi.resetModules();
    ({ TextSplitterStream } = await import('kokoro-js'));
    fns = await import('../src/stores/KokoroStore/Kokoro');
});

describe('Kokoro.js: the voice of a server', () => {
    beforeEach(() => {
        Object.assign(hf, { ctor: [], endpoints: [] });
        hf.client = { textToSpeech: vi.fn(async () => 'a blob') };
    });

    it('asks <url>/v1/audio/speech with the options it is given', async () => {
        const options = { url: 'http://srv', api_key: 'k', model: 'm', voice: 'v' };
        expect(await fns.rAudioGen('hello', options)).toBe('a blob');
        expect(hf.ctor).toEqual(['k']);
        expect(hf.endpoints).toEqual(['http://srv/v1/audio/speech']);
        expect(hf.client.textToSpeech).toHaveBeenCalledWith(expect.objectContaining({ model: 'm', input: 'hello', voice: 'v' }));
    });

    it('completes the options it is given with the defaults that a new store starts with', async () => {
        await fns.rAudioGen('hello', { voice: 'am_adam' });
        expect(hf.ctor).toEqual(['sk-no-key-required']);
        expect(hf.endpoints).toEqual(['http://localhost:8880/v1/audio/speech']);
        expect(hf.client.textToSpeech).toHaveBeenCalledWith(expect.objectContaining({ model: 'kokoro', voice: 'am_adam' }));
    });

    it('without options it asks localhost with the default voice', async () => {
        await fns.rAudioGen('hello');
        expect(hf.endpoints).toEqual(['http://localhost:8880/v1/audio/speech']);
        expect(hf.client.textToSpeech).toHaveBeenCalledWith(expect.objectContaining({ model: 'kokoro', voice: 'af_bella' }));
    });

    it('a value that was given is kept even when it is empty or 0-like', async () => {
        await fns.rAudioGen('hello', { api_key: '', voice: '' });
        expect(hf.ctor).toEqual(['']);
        expect(hf.client.textToSpeech).toHaveBeenCalledWith(expect.objectContaining({ voice: '' }));
    });
});

describe('Kokoro.js: the voice model in the browser', () => {
    let tts;
    beforeEach(() => {
        tts = { generate: vi.fn(async () => 'audio'), stream: vi.fn(() => 'the stream') };
        fns.Kokoro.instance = Promise.resolve(tts);
        fns.Kokoro.setModelOptions({ host: 'huggingface', model: 'm', device: 'CPU', dtype: 'q8', voice: 'bf_emma' });
    });

    it('audioGen speaks the text with the voice of the options of the loader', async () => {
        expect(await fns.audioGen('hello there')).toBe('audio');
        expect(tts.generate).toHaveBeenCalledWith('hello there', { voice: 'bf_emma' });
    });

    it('streamingAudioGen gives the callback a splitter of the library and the stream of the model for it, and waits for it', async () => {
        const seen = [];
        let ended = false;
        await fns.streamingAudioGen(async (splitter, stream) => {
            seen.push(splitter, stream);
            await new Promise((resolve) => setTimeout(resolve, 5));
            ended = true;
        });
        expect(seen[0]).toBeInstanceOf(TextSplitterStream);
        expect(seen[1]).toBe('the stream');
        expect(tts.stream).toHaveBeenCalledWith(seen[0], { voice: 'bf_emma' });
        expect(ended).toBe(true);
    });
});
