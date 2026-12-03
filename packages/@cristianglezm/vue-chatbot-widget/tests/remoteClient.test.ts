import { describe, it, expect, vi, beforeAll } from 'vitest';

const made = vi.hoisted(() => [] as unknown[][]);
vi.mock('@huggingface/inference', () => ({
    InferenceClient: class { constructor(...args: unknown[]) { made.push(args); } },
}));

let createRemoteClient: typeof import('../src/services/remoteClient').createRemoteClient;
let InferenceClient: new (...a: never[]) => object;
beforeAll(async () => {
    vi.resetModules();
    ({ InferenceClient } = await import('@huggingface/inference') as never);
    ({ createRemoteClient } = await import('../src/services/remoteClient'));
});

describe('createRemoteClient', () => {
    it('is a client of the library, with the key as its token and the url as its endpoint', () => {
        made.length = 0;
        const client = createRemoteClient('sk-key', 'http://srv:8080');
        expect(client).toBeInstanceOf(InferenceClient);
        expect(made).toEqual([['sk-key', { endpointUrl: 'http://srv:8080' }]]);
    });

    it('is a new client each time: the endpoint of one is not the endpoint of the next', () => {
        made.length = 0;
        const a = createRemoteClient('k', 'http://a');
        const b = createRemoteClient('k', 'http://b');
        expect(a).not.toBe(b);
        expect(made.map((m) => (m[1] as { endpointUrl: string }).endpointUrl)).toEqual(['http://a', 'http://b']);
    });
});
