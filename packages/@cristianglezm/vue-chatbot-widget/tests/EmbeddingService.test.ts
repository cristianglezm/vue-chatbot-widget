import { describe, it, expect, vi } from 'vitest';
import { EmbeddingService, vectorsOf, type EmbeddingServiceDeps, type FeatureExtractor } from '../src/services/EmbeddingService';
import { ModelService } from '../src/services/ModelService';
import { DEFAULT_EMBEDDING_MODEL, type EmbeddingModelPreset } from '../src/services/embeddingModels';
import { embeddingConfigId } from '../src/services/embeddingConfig';
import { defaultEmbeddingModelOptions, defaultRemoteEmbeddingOptions } from '../src/protocol/defaults';
import type { EmbeddingModelOptions, RemoteEmbeddingOptions } from '../src/protocol/embedding';

const small: EmbeddingModelPreset = {
    id: 'a/small', label: 'small', threshold: 0.8, maxTokens: 512,
    config: { model: 'a/small', pooling: 'mean', normalize: true, dimensions: 3, queryPrefix: 'query: ', documentPrefix: 'passage: ', preprocessing: 'p1' },
};
const bare: EmbeddingModelPreset = {
    id: 'a/bare', label: 'bare', threshold: 0.5, maxTokens: 256,
    config: { model: 'a/bare', pooling: 'cls', normalize: false, dimensions: 2, preprocessing: 'p1' },
};

const make = ({ options = {}, remote = null, presets = [small, bare], vectors = (texts: string[]) => texts.map(() => [1, 2, 3]), reply }: {
    options?: Partial<EmbeddingModelOptions>;
    remote?: RemoteEmbeddingOptions | null | (() => RemoteEmbeddingOptions | null);
    presets?: EmbeddingModelPreset[];
    vectors?: (texts: string[]) => unknown;
    reply?: unknown;
} = {}) => {
    const extract = vi.fn(async (texts: string[]) => ({ tolist: () => vectors(texts) })) as unknown as FeatureExtractor & ReturnType<typeof vi.fn>;
    const load = vi.fn(async () => extract);
    const model = new ModelService<FeatureExtractor, EmbeddingModelOptions>({
        defaults: { host: 'huggingface', model: 'a/small', device: 'CPU', dtype: 'q8', ...options }, env: {}, cache: () => ({}), load,
    });
    const embeddings = vi.fn(async (body: unknown) => reply ?? { data: (body as { input: string[] }).input.map((_, index) => ({ index, embedding: [1, 2, 3] })) });
    const remoteClient = vi.fn(() => ({ embeddings }));
    const deps: EmbeddingServiceDeps = {
        model, presets, remoteClient, remote: typeof remote === 'function' ? remote : () => remote,
    };
    return { service: new EmbeddingService(deps), extract, load, model, embeddings, remoteClient };
};

const server = (change: Partial<RemoteEmbeddingOptions> = {}): RemoteEmbeddingOptions => ({
    url: 'http://localhost:8081', api_key: 'sk', model: 'e5', dimensions: 3, queryPrefix: 'query: ', documentPrefix: 'passage: ', ...change,
});

describe('the model in the browser', () => {
    it('is asked with the prefix of what the texts are for, and with the pooling and normalization of its preset', async () => {
        const { service, extract } = make();
        await service.embed('document', ['a flower', 'a garden']);
        expect(extract).toHaveBeenCalledWith(['passage: a flower', 'passage: a garden'], { pooling: 'mean', normalize: true });
        await service.embed('query', ['a flower']);
        expect(extract).toHaveBeenLastCalledWith(['query: a flower'], { pooling: 'mean', normalize: true });
    });

    it('gives one vector for each text, as plain numbers', async () => {
        const { service } = make({ vectors: (texts) => texts.map((_, i) => [i, 1, 2]) });
        expect(await service.embed('document', ['a', 'b'])).toEqual([[0, 1, 2], [1, 1, 2]]);
    });

    it('takes a model with no prefixes as it says', async () => {
        const { service, extract } = make({ options: { model: 'a/bare' }, vectors: (texts) => texts.map(() => [1, 2]) });
        await service.embed('query', ['x']);
        expect(extract).toHaveBeenCalledWith(['x'], { pooling: 'cls', normalize: false });
    });

    it('is loaded once, when it is first asked, and not for nothing', async () => {
        const { service, load } = make();
        expect(await service.embed('document', [])).toEqual([]);
        expect(load).not.toHaveBeenCalled();
        await service.embed('document', ['a']);
        await service.embed('query', ['b']);
        expect(load).toHaveBeenCalledOnce();
    });

    it('a model that is not a preset is taken to be like the first one', async () => {
        const { service, extract } = make({ options: { model: 'someone/else' } });
        await service.embed('document', ['a']);
        expect(extract).toHaveBeenCalledWith(['passage: a'], { pooling: 'mean', normalize: true });
        expect(service.config).toMatchObject({ model: 'someone/else', dimensions: 3 });
    });

    it('uses the default model of the widget when no presets are given', () => {
        const { service } = make({ presets: [], options: { model: DEFAULT_EMBEDDING_MODEL.config.model } });
        expect(service.config).toMatchObject({ dimensions: 384, queryPrefix: 'query: ' });
    });

    it('refuses vectors of a size that is not the one of the model, and says which and what was expected', async () => {
        const { service } = make({ vectors: (texts) => texts.map(() => [1, 2]) });
        await expect(service.embed('document', ['a'])).rejects.toThrow('a/small gave vectors of 2 numbers, and 3 were expected');
    });

    it.each([
        ['one vector for two texts', () => [[1, 2, 3]]],
        ['no list', () => 'nope'],
        ['a vector with a NaN', (texts: string[]) => texts.map(() => [1, NaN, 3])],
        ['an empty vector', (texts: string[]) => texts.map(() => [])],
        ['one vector that is not a list', (texts: string[]) => texts.map(() => 5)],
    ])('refuses %s', async (_, vectors) => {
        const { service } = make({ vectors });
        await expect(service.embed('document', ['a', 'b'])).rejects.toThrow(/did not|vectors for/);
    });
});

describe('a server', () => {
    it('is asked for the model of its options, with the prefixes on the input', async () => {
        const { service, embeddings, remoteClient, load } = make({ remote: server() });
        await service.embed('document', ['a', 'b']);
        expect(remoteClient).toHaveBeenCalledWith('sk', 'http://localhost:8081');
        expect(embeddings).toHaveBeenCalledWith({ model: 'e5', input: ['passage: a', 'passage: b'] });
        await service.embed('query', ['q']);
        expect(embeddings).toHaveBeenLastCalledWith({ model: 'e5', input: ['query: q'] });
        expect(load).not.toHaveBeenCalled();
    });

    it('with no prefixes is given the texts as they are', async () => {
        const { service, embeddings } = make({ remote: server({ queryPrefix: '', documentPrefix: '' }) });
        await service.embed('query', ['q']);
        expect(embeddings).toHaveBeenCalledWith({ model: 'e5', input: ['q'] });
    });

    it('gives the vectors in the order of the texts, however the server sends them', async () => {
        const { service } = make({ remote: server(), reply: { data: [{ index: 1, embedding: [0, 0, 1] }, { index: 0, embedding: [1, 0, 0] }] } });
        expect(await service.embed('document', ['a', 'b'])).toEqual([[1, 0, 0], [0, 0, 1]]);
    });

    it('a vector of another size than its options say is refused', async () => {
        const { service } = make({ remote: server({ dimensions: 4 }) });
        await expect(service.embed('document', ['a'])).rejects.toThrow('e5 gave vectors of 3 numbers, and 4 were expected');
    });

    it('a failure of the server is the caller\'s', async () => {
        const { service, embeddings } = make({ remote: server() });
        embeddings.mockRejectedValueOnce(new Error('The server answered with an error: model not found'));
        await expect(service.embed('document', ['a'])).rejects.toThrow('model not found');
    });

    it('is the one that the person chose at each call', async () => {
        let remote: RemoteEmbeddingOptions | null = null;
        const { service, extract, embeddings } = make({ remote: () => remote });
        await service.embed('query', ['a']);
        remote = server();
        await service.embed('query', ['b']);
        remote = null;
        await service.embed('query', ['c']);
        expect(extract).toHaveBeenCalledTimes(2);
        expect(embeddings).toHaveBeenCalledOnce();
    });

    // what was asked is read with the configuration that asked it, also if the person changes it while the server answers
    it('checks the answer against the configuration of the call, not the one of after', async () => {
        let remote: RemoteEmbeddingOptions | null = server();
        const { service, embeddings } = make({ remote: () => remote });
        embeddings.mockImplementationOnce(async () => {
            remote = server({ dimensions: 7 });
            return { data: [{ index: 0, embedding: [1, 2, 3] }] };
        });
        await expect(service.embed('document', ['a'])).resolves.toEqual([[1, 2, 3]]);
    });
});

describe('the configuration', () => {
    it('is the preset of the model with its dtype and where it is from', () => {
        expect(make({ options: { dtype: 'fp32' } }).service.config).toEqual({ ...small.config, source: 'local', dtype: 'fp32' });
    });

    it('a local folder is not the hub: the same name may be other weights', () => {
        expect(make({ options: { host: 'localhost' } }).service.config.source).toBe('local:localhost');
    });

    it('a server is what its options say', () => {
        expect(make({ remote: server({ url: 'http://x:9', model: 'm', dimensions: 1024, documentPrefix: 'd: ' }) }).service.config).toEqual({
            model: 'm', source: 'http://x:9', pooling: 'server', normalize: false, dimensions: 1024, queryPrefix: 'query: ', documentPrefix: 'd: ', preprocessing: 'p1',
        });
    });

    it.each([
        ['model', { options: { model: 'a/other' } }],
        ['dtype', { options: { dtype: 'fp32' } }],
        ['host', { options: { host: 'localhost' } }],
        ['server', { remote: server() }],
    ])('is another when the %s is another, so nothing of one is compared with the other', async (_, change) => {
        const before = await embeddingConfigId(make().service.config);
        expect(await embeddingConfigId(make(change).service.config)).not.toBe(before);
    });

    it('two servers, and the same server with another model or prefix, are different', async () => {
        const id = (change: Partial<RemoteEmbeddingOptions>) => embeddingConfigId(make({ remote: server(change) }).service.config);
        const ids = await Promise.all([id({}), id({ url: 'http://other' }), id({ model: 'x' }), id({ queryPrefix: '' }), id({ documentPrefix: '' }), id({ dimensions: 4 })]);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('does not depend on the key of the server', async () => {
        const id = (api_key: string) => embeddingConfigId(make({ remote: server({ api_key }) }).service.config);
        expect(await id('one')).toBe(await id('two'));
    });

    it('does not depend on the device: the same model gives the same vectors on a CPU and a GPU', async () => {
        expect(await embeddingConfigId(make({ options: { device: 'GPU' } }).service.config)).toBe(await embeddingConfigId(make().service.config));
    });
});

describe('vectorsOf', () => {
    it('reads the shape of OpenAI, sorted by index', () => {
        expect(vectorsOf({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] })).toEqual([[1], [2]]);
    });

    it('reads it without an index, in the order it comes', () => {
        expect(vectorsOf({ data: [{ embedding: [1] }, { embedding: [2] }] })).toEqual([[1], [2]]);
    });

    it('reads the list that llama.cpp\'s own endpoint gives, with the vector in a list', () => {
        expect(vectorsOf([{ index: 0, embedding: [[1, 2]] }])).toEqual([[1, 2]]);
        expect(vectorsOf([{ embedding: [3] }])).toEqual([[3]]);
    });

    it.each([
        ['nothing', undefined], ['null', null], ['a string', 'x'], ['an object with no data', { a: 1 }], ['data that is not a list', { data: 1 }],
        ['an entry with no embedding', { data: [{}] }], ['a base64 embedding', { data: [{ embedding: 'AAAA' }] }],
        ['a null entry', { data: [null] }], ['an empty vector', { data: [{ embedding: [] }] }],
    ])('refuses %s', (_, reply) => {
        expect(() => vectorsOf(reply)).toThrow('did not answer with embeddings');
    });
});

describe('the defaults', () => {
    it('the model in the browser is the one of the presets', () => {
        expect(defaultEmbeddingModelOptions().model).toBe(DEFAULT_EMBEDDING_MODEL.config.model);
        expect(defaultEmbeddingModelOptions().dtype).toBe(DEFAULT_EMBEDDING_MODEL.config.dtype);
    });

    it('a server is asked the way the default model is used, on a port that is not the one of the chat', () => {
        const options = defaultRemoteEmbeddingOptions();
        const { config } = DEFAULT_EMBEDDING_MODEL;
        expect(options).toMatchObject({ dimensions: config.dimensions, queryPrefix: config.queryPrefix, documentPrefix: config.documentPrefix });
        expect(options.url).toBe('http://localhost:8081');
    });
});
