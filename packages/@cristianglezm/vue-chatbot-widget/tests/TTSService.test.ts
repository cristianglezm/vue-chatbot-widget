import { describe, it, expect, vi } from 'vitest';
import { TTSService } from '../src/services/TTSService';
import type { LocalSpeechModel, SentenceSplitter, SpeechAudio, SpeechChunk, SpeechClient } from '../src/services/TTSService';

// stands in for the splitter of the library: it says what it was given and in which order
class FakeSplitter implements SentenceSplitter {
    static made: FakeSplitter[] = [];
    calls: string[] = [];
    text = '';
    constructor() { FakeSplitter.made.push(this); }
    push(text: string) { this.calls.push('push'); this.text = text; }
    close() { this.calls.push('close'); }
    async *[Symbol.asyncIterator]() { this.calls.push('read'); yield* this.text.split('. '); }
}

const make = (voice = 'af_bella') => {
    FakeSplitter.made = [];
    const audio = { audio: 'of the model' } as unknown as SpeechAudio;
    const local: LocalSpeechModel = {
        generate: vi.fn(async () => audio),
        stream: vi.fn(() => (async function* () { yield 'chunk' as unknown as SpeechChunk; })()),
    };
    const model = { modelOptions: { host: 'huggingface', model: 'm', device: 'CPU', dtype: 'q8', voice }, getInstance: vi.fn(async () => local) };
    const client: SpeechClient = { speech: vi.fn(async () => 'from server' as unknown as Blob) };
    const remoteClient = vi.fn(() => client);
    const service = new TTSService({ model, library: { TextSplitterStream: FakeSplitter }, remoteClient });
    return { service, model, local, client, remoteClient, audio };
};

describe('TTSService: the voice model in the browser', () => {
    it('loads nothing until a request needs it, and a request to a server never loads it', async () => {
        const { service, model } = make();
        expect(model.getInstance).not.toHaveBeenCalled();
        await service.rGenerate('hi');
        for await (const _ of service.sentences('a. b')) { /* read it */ }
        expect(model.getInstance).not.toHaveBeenCalled();
        await service.generate('hi');
        expect(model.getInstance).toHaveBeenCalledOnce();
    });

    it('generate: the model speaks the text with the voice of its options, and the audio is returned as it is', async () => {
        const { service, local, audio } = make('bf_emma');
        expect(await service.generate('hello there')).toBe(audio);
        expect(local.generate).toHaveBeenCalledWith('hello there', { voice: 'bf_emma' });
    });

    it('the voice is the one that the options have when the request is made, not when the service was', async () => {
        const { service, model, local } = make('af_bella');
        await service.generate('one');
        model.modelOptions.voice = 'am_adam';
        await service.generate('two');
        expect((local.generate as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[1])).toEqual([{ voice: 'af_bella' }, { voice: 'am_adam' }]);
    });

    it('stream: the callback is given a new splitter and the stream that the model makes of it, with the voice', async () => {
        const { service, local } = make('bf_emma');
        const callback = vi.fn();
        await service.stream(callback);
        expect(FakeSplitter.made).toHaveLength(1);
        expect(local.stream).toHaveBeenCalledWith(FakeSplitter.made[0], { voice: 'bf_emma' });
        const [splitter, stream] = callback.mock.calls[0];
        expect(splitter).toBe(FakeSplitter.made[0]);
        const chunks: unknown[] = [];
        for await (const c of stream) { chunks.push(c); }
        expect(chunks).toEqual(['chunk']);
    });

    it('stream ends when the callback does, and a callback that fails fails it', async () => {
        const { service } = make();
        let ended = false;
        await service.stream(async () => { await new Promise((r) => setTimeout(r, 5)); ended = true; });
        expect(ended).toBe(true);
        await expect(service.stream(async () => { throw new Error('while streaming'); })).rejects.toThrow('while streaming');
    });

    it('each stream has a splitter of its own', async () => {
        const { service } = make();
        await service.stream(vi.fn());
        await service.stream(vi.fn());
        expect(FakeSplitter.made).toHaveLength(2);
        expect(FakeSplitter.made[0]).not.toBe(FakeSplitter.made[1]);
    });
});

describe('TTSService: sentences', () => {
    it('are those of the text, in order', async () => {
        const { service } = make();
        const sentences: string[] = [];
        for await (const s of service.sentences('First one. Second one. Third')) { sentences.push(s); }
        expect(sentences).toEqual(['First one', 'Second one', 'Third']);
    });

    it('the text is pushed and the splitter closed before it is read (or it would wait for more)', async () => {
        const { service } = make();
        for await (const _ of service.sentences('a. b')) { /* read it */ }
        expect(FakeSplitter.made[0].calls).toEqual(['push', 'close', 'read']);
        expect(FakeSplitter.made[0].text).toBe('a. b');
    });

    it('each text has a splitter of its own', async () => {
        const { service } = make();
        for await (const _ of service.sentences('a')) { /* read it */ }
        for await (const _ of service.sentences('b')) { /* read it */ }
        expect(FakeSplitter.made.map((s) => s.text)).toEqual(['a', 'b']);
    });
});

describe('TTSService: a server', () => {
    it('rGenerate: the client has the key and the url of the server, and the request is the one the servers know', async () => {
        const { service, remoteClient, client } = make();
        const out = await service.rGenerate('say this', { url: 'http://srv:8880', api_key: 'k', model: 'kokoro-x', voice: 'bf_emma' });
        expect(out).toBe('from server');
        expect(remoteClient).toHaveBeenCalledWith('k', 'http://srv:8880');
        expect(client.speech).toHaveBeenCalledWith({
            model: 'kokoro-x', input: 'say this', voice: 'bf_emma', stream: true, speed: 1.0,
            response_format: 'wav', lang_code: 'a', return_download_link: false,
        });
    });

    it('rGenerate with nothing is the server and the voice that the options start with', async () => {
        const { service, remoteClient, client } = make();
        await service.rGenerate('hi');
        expect(remoteClient).toHaveBeenCalledWith('sk-no-key-required', 'http://localhost:8880');
        expect(client.speech).toHaveBeenCalledWith(expect.objectContaining({ model: 'kokoro', voice: 'af_bella' }));
    });

    it('rGenerate: an option that is given wins over its default and the others stay', async () => {
        const { service, remoteClient, client } = make();
        await service.rGenerate('hi', { voice: 'am_adam' });
        expect(remoteClient).toHaveBeenCalledWith('sk-no-key-required', 'http://localhost:8880');
        expect(client.speech).toHaveBeenCalledWith(expect.objectContaining({ voice: 'am_adam', model: 'kokoro' }));
    });

    it('a failure of the server is the caller\'s', async () => {
        const { service, client } = make();
        (client.speech as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('server down'));
        await expect(service.rGenerate('hi')).rejects.toThrow('server down');
    });
});

describe('TTSService: services are their own', () => {
    it('two services speak with the models that they were given', async () => {
        const a = make();
        const b = make();
        (b.local.generate as ReturnType<typeof vi.fn>).mockResolvedValue('other');
        expect(await a.service.generate('x')).toBe(a.audio);
        expect(await b.service.generate('x')).toBe('other');
    });
});
