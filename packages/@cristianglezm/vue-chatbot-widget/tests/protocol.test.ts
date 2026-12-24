// The protocol of `src/protocol` against the workers that really speak it.
//
// Two checks in one file. `vue-tsc -b` checks that the typed fixtures below are what the types say (tsconfig.test.json
// includes this file); the run checks that the real workers answer with exactly those fixtures, that they take exactly the jobs
// of CHAT_JOBS and SPEECH_JOBS, and that everything they post is in CHAT_EVENT_FIELDS and SPEECH_EVENT_FIELDS, field by field.
// A job or a field that is added to a worker and not to the protocol fails here; the other way round fails too.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    CHAT_JOBS, CHAT_EVENT_FIELDS, CHAT_OPTIONAL_EVENT_FIELDS, SPEECH_JOBS, SPEECH_EVENT_FIELDS, SPEECH_OPTIONAL_EVENT_FIELDS,
    EMBEDDING_JOBS, EMBEDDING_EVENT_FIELDS, EMBEDDING_OPTIONAL_EVENT_FIELDS,
} from '../src/protocol';
import type {
    ChatEvent, ChatJob, EmbeddingEvent, EmbeddingJob, ModelOptions, RemoteChatOptions, RemoteSpeechOptions, SpeechEvent, SpeechJob, SpeechModelOptions, WireMessage,
} from '../src/protocol';
import fs from 'node:fs';

type Onmessage = (e: { data: unknown }) => Promise<void>;
const boom = new Error('boom');

// stands in for kokoro-js's TextSplitterStream
class FakeSplitter {
    text = '';
    push(text: string) { this.text = text; }
    close() { /* nothing to close */ }
    async *[Symbol.asyncIterator]() { for(const part of this.text.split('. ')) { yield part; } }
}

// The workers register `self.onmessage` when imported: each run imports a fresh copy with the loader functions mocked.
const harness = <E extends { jobType: string }>(loaderName: string, loaderPath: string, file: string) => {
    let posted: E[] = [];
    return {
        get posted() { return posted; },
        async setup(functions: Record<string, unknown>, loader: Record<string, unknown>) {
            posted = [];
            vi.spyOn(self, 'postMessage').mockImplementation(((m: E) => { posted.push(m); }) as never);
            vi.resetModules();
            vi.doMock(loaderPath, () => ({ [loaderName]: loader, ...functions }));
            vi.doMock('kokoro-js', () => ({ TextSplitterStream: FakeSplitter }));
            await import(/* @vite-ignore */ file);
        },
        run: (data: unknown) => (self as unknown as { onmessage: Onmessage }).onmessage({ data }),
        unmock() { vi.doUnmock(loaderPath); vi.doUnmock('kokoro-js'); },
    };
};
const loaderOf = (modelOptions: ModelOptions | SpeechModelOptions) => ({
    modelOptions: { ...modelOptions },
    reset: vi.fn(),
    setModelOptions: vi.fn(),
    // what transformers.js reports while a model downloads
    getInstance: vi.fn(async (onProgress: (d: unknown) => void) => {
        onProgress({ status: 'initiate', file: 'model.onnx' });
        onProgress({ status: 'progress', file: 'model.onnx', progress: 50 });
        return {};
    }),
});
const routesOf = (file: string) => {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    return [...source.slice(source.indexOf('.onmessage =')).matchAll(/case "(\w+)"/g)].map((m) => m[1]).sort();
};
// what a thing that a worker posts carries, without its jobType
const fieldsOf = (message: { jobType: string }, optional: Record<string, readonly string[]> = {}) =>
    Object.keys(message).filter((k) => k !== 'jobType' && !(optional[message.jobType] ?? []).includes(k)).sort();

const messages: WireMessage[] = [{ role: 'user', content: 'hi' }];
const remoteChat: RemoteChatOptions = {
    url: 'http://srv', api_key: 'k', model: 'm', kind: 'llamacpp', max_tokens: 256, top_k: 40, top_p: 0.95, min_p: 0.05, temperature: 0.8,
};
const remoteSpeech: RemoteSpeechOptions = { url: 'http://tts', api_key: 'k', model: 'kokoro', voice: 'af_bella' };
const chatModel: ModelOptions = { host: 'huggingface', model: 'org/model', device: 'CPU', dtype: 'q4' };
const speechModel: SpeechModelOptions = { ...chatModel, dtype: 'q8', voice: 'af_bella' };

describe('the chat worker speaks the protocol', () => {
    const w = harness<ChatEvent>('ChatBot', '../src/stores/ChatBotStore/ChatBot', '../src/workers/chatbot.worker.ts');
    const request = { messages, tools: null, documents: null, chat_template: null };
    const generation = { max_tokens: 256, temperature: 0 };
    // one job of each kind, as the store sends them
    const jobs: ChatJob[] = [
        { jobType: 'loadModel', modelOptions: chatModel, force: false },
        { jobType: 'reset' },
        { jobType: 'abort' },
        { jobType: 'chat', ...request, generation },
        { jobType: 'streaming', ...request, generation },
        { jobType: 'rChat', ...request, remoteOptions: remoteChat },
        { jobType: 'rStreaming', ...request, remoteOptions: remoteChat },
        { jobType: 'embeddings', type: 'tool', texts: ['a'] },
        { jobType: 'rEmbeddings', type: 'user', texts: ['bb'], remoteOptions: remoteChat },
    ];
    const answer: ChatEvent = { jobType: 'response', response: [{ generated_text: [{ role: 'assistant', content: 'chat' }] }] };
    const functions = () => ({
        chat: vi.fn(async () => answer.jobType === 'response' ? answer.response : null),
        rChat: vi.fn(async () => 'remote chat'),
        interrupt: vi.fn(),
        streamingChat: vi.fn(async (_m: unknown, callback: (t: string) => void) => { callback('a'); return answer.jobType === 'response' ? answer.response : null; }),
        rStreamingChat: vi.fn(async (_m: unknown, callback: (t: string) => void) => { callback('x'); return 'xy'; }),
        getEmbeddings: vi.fn(async (text: string) => [text.length]),
        getREmbeddings: vi.fn(async (text: string) => [text.length, 0]),
    });
    afterEach(() => w.unmock());

    it('takes exactly the jobs of CHAT_JOBS', () => {
        expect(jobs.map((j) => j.jobType).sort()).toEqual([...CHAT_JOBS].sort());
        expect(routesOf('../src/workers/chatbot.worker.ts')).toEqual([...CHAT_JOBS].sort());
    });

    it('says only what CHAT_EVENT_FIELDS says, with those fields and no others, for every job', async () => {
        const seen = new Set<string>();
        for(const job of jobs) {
            await w.setup(functions(), loaderOf(chatModel));
            await w.run(job);
            for(const message of w.posted) {
                seen.add(message.jobType);
                expect(Object.keys(CHAT_EVENT_FIELDS), `${job.jobType} posted ${message.jobType}`).toContain(message.jobType);
                expect(fieldsOf(message, CHAT_OPTIONAL_EVENT_FIELDS), `${job.jobType} -> ${message.jobType}`)
                    .toEqual([...CHAT_EVENT_FIELDS[message.jobType]].sort());
            }
            w.unmock();
        }
        // a failure is the one thing that a run of the jobs above does not show
        const failing = { ...functions(), chat: vi.fn().mockRejectedValue(boom) };
        await w.setup(failing, loaderOf(chatModel));
        await w.run(jobs[3]);
        for(const message of w.posted) { seen.add(message.jobType); }
        expect([...seen].sort()).toEqual(Object.keys(CHAT_EVENT_FIELDS).sort());
    });

    it('answers a request with the typed events, in order', async () => {
        await w.setup(functions(), loaderOf(chatModel));
        await w.run(jobs[3]);
        const local: ChatEvent[] = [answer, { jobType: 'done' }];
        expect(w.posted).toEqual(local);
        await w.setup(functions(), loaderOf(chatModel));
        await w.run(jobs[6]);
        const streamed: ChatEvent[] = [
            { jobType: 'streaming', response: 'x' }, { jobType: 'response', response: 'xy' }, { jobType: 'done' },
        ];
        expect(w.posted).toEqual(streamed);
    });

    it('loads a model with the progress of each file and then the end of the load', async () => {
        await w.setup(functions(), loaderOf(chatModel));
        await w.run(jobs[0]);
        const modal = 'ChatBotWidget#requestMultiProgressBar';
        const loaded: ChatEvent[] = [
            { jobType: 'updateProgressBar', eventName: modal, event: { status: 'init', name: 'model.onnx', progress: 0, total: 100 } },
            { jobType: 'updateProgressBar', eventName: modal, event: { status: 'update', name: 'model.onnx', progress: 50 } },
            { jobType: 'updateBtnTitle', eventName: 'ChatBotModelOptions#updateBtnTitle', event: '' },
            { jobType: 'updateProgressBar', eventName: modal, event: { status: 'finish' } },
        ];
        expect(w.posted).toEqual(loaded);
    });

    it('says an embedding at a time, with the kind that was asked', async () => {
        await w.setup(functions(), loaderOf(chatModel));
        await w.run({ jobType: 'embeddings', type: 'document', texts: ['a', 'bb'] } satisfies ChatJob);
        const embedded: ChatEvent[] = [
            { jobType: 'embeddings', type: 'document', text: 'a', embeddings: [1] },
            { jobType: 'embeddings', type: 'document', text: 'bb', embeddings: [2] },
        ];
        expect(w.posted).toEqual(embedded);
    });
});

describe('the speech worker speaks the protocol', () => {
    const w = harness<SpeechEvent>('Kokoro', '../src/stores/KokoroStore/Kokoro', '../src/workers/kokoro.worker.ts');
    const jobs: SpeechJob[] = [
        { jobType: 'loadModel', modelOptions: speechModel, force: false },
        { jobType: 'reset' },
        { jobType: 'audioGen', text: 'hello' },
        { jobType: 'streamingAudio', text: 'one two' },
        { jobType: 'rAudioGen', text: 'hello', remoteOptions: remoteSpeech },
        { jobType: 'rStreamingAudio', text: 'First one. Second one', remoteOptions: remoteSpeech },
    ];
    const functions = () => ({
        audioGen: vi.fn(async () => ({ toBlob: vi.fn(async () => 'whole audio') })),
        rAudioGen: vi.fn(async (text: string) => `remote blob of ${text}`),
        streamingAudioGen: vi.fn(async (callback: (s: unknown, stream: AsyncIterable<unknown>) => Promise<void>) => {
            const stream = (async function* () { for(const c of ['one', 'two']) { yield { text: c, audio: { toBlob: () => `blob of ${c}` } }; } })();
            await callback({ push: vi.fn(), close: vi.fn() }, stream);
        }),
    });
    // the speech worker waits a moment before it says that a server's stream is done
    const run = async (job: SpeechJob) => {
        const done = w.run(job);
        await vi.advanceTimersByTimeAsync(300);
        await done;
    };
    beforeEach(() => {
        vi.useFakeTimers();
        let n = 0;
        URL.createObjectURL = vi.fn((blob: unknown) => `blob:${++n}:${String(blob)}`) as never;
    });
    afterEach(() => { w.unmock(); vi.useRealTimers(); delete (URL as { createObjectURL?: unknown }).createObjectURL; });

    it('takes exactly the jobs of SPEECH_JOBS', () => {
        expect(jobs.map((j) => j.jobType).sort()).toEqual([...SPEECH_JOBS].sort());
        expect(routesOf('../src/workers/kokoro.worker.ts')).toEqual([...SPEECH_JOBS].sort());
    });

    it('says only what SPEECH_EVENT_FIELDS says, with those fields and no others, for every job', async () => {
        const seen = new Set<string>();
        for(const job of jobs) {
            await w.setup(functions(), loaderOf(speechModel));
            await run(job);
            for(const message of w.posted) {
                seen.add(message.jobType);
                expect(Object.keys(SPEECH_EVENT_FIELDS), `${job.jobType} posted ${message.jobType}`).toContain(message.jobType);
                expect(fieldsOf(message, SPEECH_OPTIONAL_EVENT_FIELDS), `${job.jobType} -> ${message.jobType}`)
                    .toEqual([...SPEECH_EVENT_FIELDS[message.jobType]].sort());
            }
            w.unmock();
        }
        const failing = { ...functions(), audioGen: vi.fn().mockRejectedValue(boom) };
        await w.setup(failing, loaderOf(speechModel));
        await run(jobs[2]);
        for(const message of w.posted) { seen.add(message.jobType); }
        expect([...seen].sort()).toEqual(Object.keys(SPEECH_EVENT_FIELDS).sort());
    });

    it('answers the typed events: one audio, or a chunk per sentence and then the end', async () => {
        await w.setup(functions(), loaderOf(speechModel));
        await run(jobs[2]);
        const whole: SpeechEvent[] = [{ jobType: 'audioResp', audio: 'blob:1:whole audio', text: 'hello' }];
        expect(w.posted).toEqual(whole);
        await w.setup(functions(), loaderOf(speechModel));
        await run(jobs[3]);
        const streamed: SpeechEvent[] = [
            { jobType: 'streamingAudioChunk', audio: 'blob:2:blob of one', text: 'one' },
            { jobType: 'streamingAudioChunk', audio: 'blob:3:blob of two', text: 'two' },
            { jobType: 'streamingAudioChunk#done', text: 'one two' },
        ];
        expect(w.posted).toEqual(streamed);
    });
});

describe('the embeddings worker speaks the protocol', () => {
    const w = harness<EmbeddingEvent>('Embeddings', '../src/stores/EmbeddingStore/Embeddings', '../src/workers/embeddings.worker.ts');
    const remoteOptions = { url: 'http://vec', api_key: 'k', model: 'm', dimensions: 1, queryPrefix: '', documentPrefix: '' };
    const jobs: EmbeddingJob[] = [
        { jobType: 'loadModel', modelOptions: chatModel, force: false },
        { jobType: 'reset' },
        { jobType: 'embed', id: 1, kind: 'document', texts: ['a'], modelOptions: chatModel },
        { jobType: 'rEmbed', id: 2, kind: 'query', texts: ['b'], remoteOptions },
    ];
    const functions = (embed = vi.fn(async () => [[1]])) => ({ embeddingsFrom: vi.fn(() => ({ embed })) });
    const loader = () => ({ ...loaderOf(chatModel), hasModelLoaded: () => false });
    afterEach(() => w.unmock());

    it('takes exactly the jobs of EMBEDDING_JOBS', () => {
        expect(jobs.map((j) => j.jobType).sort()).toEqual([...EMBEDDING_JOBS].sort());
        expect(routesOf('../src/workers/embeddings.worker.ts')).toEqual([...EMBEDDING_JOBS].sort());
    });

    it('says only what EMBEDDING_EVENT_FIELDS says, with those fields and no others, for every job', async () => {
        const seen = new Set<string>();
        const runs = [...jobs.map((job) => [job, functions()] as const), [jobs[2], functions(vi.fn().mockRejectedValue(boom))] as const];
        for(const [job, mocked] of runs) {
            await w.setup(mocked, loader());
            await w.run(job);
            for(const message of w.posted) {
                seen.add(message.jobType);
                expect(Object.keys(EMBEDDING_EVENT_FIELDS), `${job.jobType} posted ${message.jobType}`).toContain(message.jobType);
                expect(fieldsOf(message, EMBEDDING_OPTIONAL_EVENT_FIELDS), `${job.jobType} -> ${message.jobType}`)
                    .toEqual([...EMBEDDING_EVENT_FIELDS[message.jobType]].sort());
            }
            w.unmock();
        }
        expect([...seen].sort()).toEqual(Object.keys(EMBEDDING_EVENT_FIELDS).sort());
    });
});
