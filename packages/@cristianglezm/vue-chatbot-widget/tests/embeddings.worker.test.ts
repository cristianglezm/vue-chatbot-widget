// The embeddings worker with the real loader, service and ModelService: only the library and the network are stand-ins.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { EmbeddingEvent, EmbeddingJob, EmbeddingModelOptions, RemoteEmbeddingOptions } from '../src/protocol';

const MODAL = 'ChatBotWidget#requestMultiProgressBar';
const options: EmbeddingModelOptions = { host: 'huggingface', model: 'Xenova/multilingual-e5-small', device: 'CPU', dtype: 'q8' };
const server: RemoteEmbeddingOptions = { url: 'http://vec', api_key: 'k', model: 'served', dimensions: 2, queryPrefix: 'q: ', documentPrefix: 'd: ' };

const vector = (first: number) => [first, ...new Array(383).fill(0)];
const gate = () => {
    let open!: () => void;
    const wait = new Promise<void>((resolve) => { open = resolve; });
    return { open, wait };
};

describe('the embeddings worker', () => {
    let posted: EmbeddingEvent[];
    let log: string[];
    let env: Record<string, unknown>;
    let pipeline: ReturnType<typeof vi.fn<(task: string, name: string, how: { progress_callback?: (e: unknown) => void }) => Promise<unknown>>>;
    let extract: ReturnType<typeof vi.fn<(texts: string[]) => Promise<void>>>;

    // a model that says what happens to it
    const model = () => {
        const run = vi.fn(async (texts: string[]) => {
            log.push(`embed ${texts.join(',')}`);
            await extract(texts);
            log.push(`embedded ${texts.join(',')}`);
            return { tolist: () => texts.map((text) => vector(text.length)) };
        });
        return Object.assign(run, { dispose: vi.fn(() => log.push('dispose')) });
    };
    const send = (job: EmbeddingJob) => (self as unknown as { onmessage(e: { data: EmbeddingJob }): Promise<void> }).onmessage({ data: job });
    const embed = (id: number, texts: string[], modelOptions = options): EmbeddingJob => ({ jobType: 'embed', id, kind: 'document', texts, modelOptions });
    const progress = () => posted.flatMap((m) => (m.jobType === 'updateProgressBar' ? [m.event] : []));
    const answers = () => posted.filter((m) => m.jobType === 'vectors');

    beforeEach(async () => {
        posted = [];
        log = [];
        env = {};
        extract = vi.fn(async (_texts: string[]) => {});
        pipeline = vi.fn(async (_task, name, how) => {
            log.push(`load ${name}`);
            how.progress_callback?.({ status: 'initiate', file: 'model.onnx' });
            how.progress_callback?.({ status: 'progress', file: 'model.onnx', progress: 50 });
            how.progress_callback?.({ status: 'done', file: 'model.onnx' });
            return model();
        });
        vi.spyOn(self, 'postMessage').mockImplementation(((m: EmbeddingEvent) => { posted.push(m); }) as never);
        vi.resetModules();
        vi.doMock('@huggingface/transformers', () => ({ pipeline, env }));
        await import('../src/workers/embeddings.worker');
    });
    afterEach(() => {
        vi.doUnmock('@huggingface/transformers');
        vi.unstubAllGlobals();
    });

    it('loads the feature extraction of the model when told to, with the progress and then that it is ready', async () => {
        await send({ jobType: 'loadModel', modelOptions: options });

        expect(pipeline).toHaveBeenCalledWith('feature-extraction', options.model, expect.objectContaining({ dtype: 'q8', device: 'wasm' }));
        expect((env.customCache as { cacheName: string }).cacheName).toBe('fe-embeddings-cache');
        expect(progress()).toEqual([
            { status: 'init', name: 'model.onnx', progress: 0, total: 100 },
            { status: 'update', name: 'model.onnx', progress: 50 },
            { status: 'finish' },
        ]);
        expect(posted.filter((m) => m.jobType === 'updateProgressBar').map((m) => m.eventName)).toEqual([MODAL, MODAL, MODAL]);
        expect(posted).toContainEqual({ jobType: 'updateBtnTitle', eventName: 'EmbeddingModelOptions#updateBtnTitle', event: '' });
    });

    it('uses the GPU when the options say so', async () => {
        await send({ jobType: 'loadModel', modelOptions: { ...options, device: 'GPU' } });
        expect(pipeline).toHaveBeenCalledWith('feature-extraction', options.model, expect.objectContaining({ device: 'webgpu' }));
    });

    it('loads for the first request only, and a later one says nothing about progress', async () => {
        await send(embed(1, ['a']));
        expect(progress().at(-1)).toEqual({ status: 'finish' });
        expect(answers()).toEqual([{ jobType: 'vectors', id: 1, vectors: [vector('passage: a'.length)] }]);

        posted = [];
        await send({ jobType: 'embed', id: 2, kind: 'query', texts: ['bb'], modelOptions: options });
        expect(pipeline).toHaveBeenCalledOnce();
        expect(posted).toEqual([{ jobType: 'vectors', id: 2, vectors: [vector('query: bb'.length)] }]);
    });

    it('loads nothing for no texts', async () => {
        await send(embed(1, []));
        expect(pipeline).not.toHaveBeenCalled();
        expect(posted).toEqual([{ jobType: 'vectors', id: 1, vectors: [] }]);
    });

    it.each(['host', 'model', 'device', 'dtype'] as const)('a request with another %s frees the model and loads that one', async (field) => {
        await send(embed(1, ['a']));
        log = [];
        await send(embed(2, ['b'], { ...options, [field]: field === 'host' ? 'localhost' : 'other' }));
        expect(log.map((line) => line.split(' ')[0])).toEqual(['dispose', 'load', 'embed', 'embedded']);
    });

    it('loads again when forced, ie: its files were deleted', async () => {
        await send({ jobType: 'loadModel', modelOptions: options });
        await send({ jobType: 'loadModel', modelOptions: options });
        expect(pipeline).toHaveBeenCalledOnce();
        await send({ jobType: 'loadModel', modelOptions: options, force: true });
        expect(pipeline).toHaveBeenCalledTimes(2);
    });

    it('a reset or other options wait for the vectors that are being made', async () => {
        const first = gate();
        extract.mockImplementationOnce(() => first.wait);
        const jobs = [send(embed(1, ['a'])), send(embed(2, ['b'], { ...options, dtype: 'fp32' })), send({ jobType: 'reset' })];
        await vi.waitFor(() => expect(log.at(-1)).toBe('embed passage: a'));
        expect(log).not.toContain('dispose');

        first.open();
        await Promise.all(jobs);
        expect(log).toEqual([
            `load ${options.model}`, 'embed passage: a', 'embedded passage: a', 'dispose',
            `load ${options.model}`, 'embed passage: b', 'embedded passage: b', 'dispose',
        ]);
        expect(answers().map((m) => m.id)).toEqual([1, 2]);
    });

    it('a failed load answers the request with its id, closes the progress, and the next request is served', async () => {
        pipeline.mockRejectedValueOnce(new Error('network down'));
        await send(embed(7, ['a']));
        const error = posted.find((m) => m.jobType === 'error');
        expect(error).toEqual({ jobType: 'error', error: new Error('network down'), id: 7 });
        expect(progress()).toEqual([{ status: 'finish' }]);
        expect(answers()).toEqual([]);

        await send(embed(8, ['a']));
        expect(answers().map((m) => m.id)).toEqual([8]);
    });

    it('a failed loadModel is reported', async () => {
        pipeline.mockRejectedValueOnce(new Error('network down'));
        await send({ jobType: 'loadModel', modelOptions: options });
        expect(posted).toContainEqual({ jobType: 'error', error: new Error('network down') });
    });

    it.each([
        ['loadModel', { jobType: 'loadModel', modelOptions: options } as EmbeddingJob],
        ['embed', embed(3, ['a'])],
    ])('%s: an abort of the wasm runtime says so, and what was loading', async (_name, job) => {
        pipeline.mockRejectedValueOnce(new Error('Aborted()'));
        await send(job);
        const error = posted.find((m) => m.jobType === 'error') as Extract<EmbeddingEvent, { jobType: 'error' }>;
        expect(error.aborted).toBe(true);
        expect((error.error as Error).message).toContain(`Model: ${options.model}`);
    });

    it('asks a server, with its prefixes, and loads nothing', async () => {
        const fetch = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ data: [{ index: 0, embedding: [3, 4] }] })));
        vi.stubGlobal('fetch', fetch);

        await send({ jobType: 'rEmbed', id: 4, kind: 'query', texts: ['a'], remoteOptions: server });

        expect(String(fetch.mock.calls[0][0])).toBe('http://vec/v1/embeddings');
        expect(JSON.parse((fetch.mock.calls[0][1] as { body: string }).body)).toEqual({ model: 'served', input: ['q: a'] });
        expect(posted).toEqual([{ jobType: 'vectors', id: 4, vectors: [[3, 4]] }]);
        expect(pipeline).not.toHaveBeenCalled();
    });

    it('a server is not held by a model that is busy', async () => {
        const busy = gate();
        extract.mockImplementationOnce(() => busy.wait);
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [{ embedding: [3, 4] }] }))));
        const local = send(embed(1, ['a']));
        await vi.waitFor(() => expect(log.at(-1)).toBe('embed passage: a'));

        await send({ jobType: 'rEmbed', id: 2, kind: 'query', texts: ['a'], remoteOptions: server });
        expect(answers().map((m) => m.id)).toEqual([2]);

        busy.open();
        await local;
        expect(answers().map((m) => m.id)).toEqual([2, 1]);
    });

    it('a slow server does not hold the model, and its failure is answered with the id', async () => {
        const slow = gate();
        vi.stubGlobal('fetch', vi.fn(async () => { await slow.wait; throw new Error('server off'); }));
        const remote = send({ jobType: 'rEmbed', id: 5, kind: 'query', texts: ['a'], remoteOptions: server });

        await send(embed(6, ['a']));
        expect(answers().map((m) => m.id)).toEqual([6]);

        slow.open();
        await remote;
        const error = posted.find((m) => m.jobType === 'error') as Extract<EmbeddingEvent, { jobType: 'error' }>;
        expect(error.id).toBe(5);
        expect(String((error.error as Error).message)).toContain('server off');
    });
});
