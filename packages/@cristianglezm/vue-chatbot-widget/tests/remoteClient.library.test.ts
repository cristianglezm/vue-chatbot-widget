import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';

// No mock of the library here: the real client, with only the network stubbed. It says that what the widget sends to a server is
// what `new HfInference(key).endpoint(url)` sent, which is what the migration to `InferenceClient` must not change.
type Library = typeof import('@huggingface/inference');
let lib: Library;
let createRemoteClient: typeof import('../src/services/remoteClient').createRemoteClient;

beforeAll(async () => {
    vi.resetModules();
    vi.doUnmock('@huggingface/inference');
    lib = await import('@huggingface/inference');
    ({ createRemoteClient } = await import('../src/services/remoteClient'));
});
afterEach(() => vi.unstubAllGlobals());

interface Sent { url: string; method: string; authorization: string | null; contentType: string | null; body: unknown }

/** Runs `call` against a server that answers `answer` to anything, and says what it was sent. */
const sentBy = async (call: () => Promise<unknown>, answer: () => Response): Promise<Sent[]> => {
    const sent: Sent[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        sent.push({
            url: String(input), method: init?.method ?? 'GET', authorization: headers.get('authorization'),
            contentType: headers.get('content-type'), body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
        });
        return answer();
    }));
    await call();
    return sent;
};
const json = (value: unknown) => () => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });

const chat = { model: 'm', messages: [{ role: 'user', content: 'hi' }], max_tokens: 8, temperature: 0.5, top_k: 4, min_p: 0.1 };
const reply = { choices: [{ message: { role: 'assistant', content: 'ok' } }] };

describe('the client of a server sends what the old one sent', () => {
    it('a chat completion: to the url of the server, with its key, and the body as it is given', async () => {
        const old = await sentBy(() => new lib.HfInference('sk-1').endpoint('http://srv:8080').chatCompletion(chat), json(reply));
        const now = await sentBy(() => createRemoteClient('sk-1', 'http://srv:8080').chatCompletion(chat), json(reply));
        expect(now).toEqual(old);
        expect(now).toHaveLength(1);
        expect(now[0]).toMatchObject({ method: 'POST', authorization: 'Bearer sk-1' });
        expect(now[0].url).toContain('http://srv:8080');
        expect(now[0].body).toMatchObject({ model: 'm', max_tokens: 8, top_k: 4, min_p: 0.1 });
    });

    it('a streaming chat completion', async () => {
        const stream = () => new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
        const run = (client: InstanceType<Library['InferenceClient']>) => async () => { for await (const _ of client.chatCompletionStream(chat)) { /* read it all */ } };
        const old = await sentBy(run(new lib.HfInference('sk-1').endpoint('http://srv:8080')), stream);
        const now = await sentBy(run(createRemoteClient('sk-1', 'http://srv:8080')), stream);
        expect(now).toEqual(old);
        expect(now[0].body).toMatchObject({ stream: true });
    });

    it('embeddings: the url of the server and /v1/embeddings, whatever the model', async () => {
        const answer = json([{ index: 0, embedding: [[0.1, 0.2]] }]);
        const body = { model: 'm', content: 'text' };
        const old = await sentBy(() => new lib.HfInference('k').endpoint('http://srv/v1/embeddings').request(body as never), answer);
        const now = await sentBy(() => createRemoteClient('k', 'http://srv/v1/embeddings').request(body as never), answer);
        expect(now).toEqual(old);
        expect(now[0].url).toContain('http://srv/v1/embeddings');
    });

    it('speech: the url of the server and /v1/audio/speech', async () => {
        const audio = () => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { 'content-type': 'audio/wav' } });
        const body = { model: 'm', input: 'hello', voice: 'af_bella', stream: true, speed: 1.0, response_format: 'wav', lang_code: 'a' };
        const old = await sentBy(() => new lib.HfInference('k').endpoint('http://srv/v1/audio/speech').textToSpeech(body as never), audio);
        const now = await sentBy(() => createRemoteClient('k', 'http://srv/v1/audio/speech').textToSpeech(body as never), audio);
        expect(now).toEqual(old);
        expect(now[0].url).toContain('http://srv/v1/audio/speech');
    });

    it('an empty key is no Authorization header, in both', async () => {
        const old = await sentBy(() => new lib.HfInference('').endpoint('http://srv').chatCompletion(chat), json(reply));
        const now = await sentBy(() => createRemoteClient('', 'http://srv').chatCompletion(chat), json(reply));
        expect(now).toEqual(old);
    });
});
