import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRemoteClient, ServerError } from '../src/services/remoteClient';

// The server is `fetch`: what the client sends is what the test sees, and what the server answers is what the test says.
interface Sent { url: string; method: string; headers: Record<string, string>; body: unknown; signal: AbortSignal | undefined }
const serve = (answer: (sent: Sent) => Response | Promise<Response>) => {
    const sent: Sent[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers: Record<string, string> = {};
        new Headers(init?.headers).forEach((value, key) => { headers[key] = value; });
        const request: Sent = {
            url: String(input), method: init?.method ?? 'GET', headers,
            body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body, signal: init?.signal ?? undefined,
        };
        sent.push(request);
        return answer(request);
    }));
    return sent;
};
const json = (value: unknown, init: ResponseInit = {}) => () => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' }, ...init });
afterEach(() => vi.unstubAllGlobals());

const chat = { model: 'm', messages: [{ role: 'user', content: 'hi' }], max_tokens: 8, temperature: 0.5 };
const reply = { choices: [{ message: { role: 'assistant', content: 'ok' } }] };

describe('the client of a server: what it sends', () => {
    it.each([
        ['chat', (c: ReturnType<typeof createRemoteClient>) => c.chat(chat), '/v1/chat/completions', json(reply)],
        ['embeddings', (c: ReturnType<typeof createRemoteClient>) => c.embeddings({ model: 'm', content: 't' }), '/v1/embeddings', json([{ index: 0, embedding: [[1]] }])],
        ['speech', (c: ReturnType<typeof createRemoteClient>) => c.speech({ model: 'm', input: 'x', voice: 'v' }), '/v1/audio/speech', () => new Response(new Uint8Array([1]))],
    ])('%s: a POST of JSON to its path on the server, with the key as a bearer token', async (_n, call, path, answer) => {
        const sent = serve(answer);
        await call(createRemoteClient('sk-secret', 'http://srv:8080'));
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({
            url: `http://srv:8080${path}`, method: 'POST',
            headers: { authorization: 'Bearer sk-secret', 'content-type': 'application/json' },
        });
    });

    it('a url that ends with a slash does not make a double one', async () => {
        const sent = serve(json(reply));
        await createRemoteClient('k', 'http://srv:8080/').chat(chat);
        await createRemoteClient('k', 'http://srv:8080///').chat(chat);
        expect(sent.map((s) => s.url)).toEqual(['http://srv:8080/v1/chat/completions', 'http://srv:8080/v1/chat/completions']);
    });

    it('a server on a path keeps it', async () => {
        const sent = serve(json(reply));
        await createRemoteClient('k', 'https://example.com/llama').chat(chat);
        expect(sent[0].url).toBe('https://example.com/llama/v1/chat/completions');
    });

    it('an empty key is no Authorization header at all', async () => {
        const sent = serve(json(reply));
        await createRemoteClient('', 'http://srv').chat(chat);
        expect(sent[0].headers).not.toHaveProperty('authorization');
        expect(sent[0].headers['content-type']).toBe('application/json');
    });

    it.each([
        ['the placeholder that the options start with', 'sk-no-key-required'],
        ['spaces', '   '],
        ['the placeholder between spaces', ' sk-no-key-required '],
    ])('%s is no key: no Authorization header (a server with no key does not need it, and the browser asks the server to allow it first)', async (_n, key) => {
        const sent = serve(json(reply));
        await createRemoteClient(key, 'http://srv').chat(chat);
        expect(sent[0].headers).not.toHaveProperty('authorization');
    });

    it('a key that was pasted with spaces or a line end around it is sent without them', async () => {
        const sent = serve(json(reply));
        await createRemoteClient('  sk-real-key\n', 'http://srv').chat(chat);
        expect(sent[0].headers.authorization).toBe('Bearer sk-real-key');
    });

    it('a key that only begins like the placeholder is a key', async () => {
        const sent = serve(json(reply));
        await createRemoteClient('sk-no-key-required-2', 'http://srv').chat(chat);
        expect(sent[0].headers.authorization).toBe('Bearer sk-no-key-required-2');
    });

    it('the body is what it was given, as it is, and the caller\'s object is not touched', async () => {
        const sent = serve(json(reply));
        const body = { ...chat, top_k: 40, stop: ['END'] };
        const before = JSON.stringify(body);
        await createRemoteClient('k', 'http://srv').chat(body);
        expect(sent[0].body).toEqual(body);
        expect(JSON.stringify(body)).toBe(before);
    });

    it('the model is sent for embeddings and for speech: servers that choose by it (and OpenAI, which needs it) get it', async () => {
        const sent = serve((s) => s.url.endsWith('embeddings') ? json([{ index: 0, embedding: [[1]] }])() : new Response(new Uint8Array([1])));
        const client = createRemoteClient('k', 'http://srv');
        await client.embeddings({ model: 'embed-model', content: 'text' });
        await client.speech({ model: 'kokoro', input: 'say', voice: 'af_bella', stream: true });
        expect(sent[0].body).toEqual({ model: 'embed-model', content: 'text' });
        expect(sent[1].body).toEqual({ model: 'kokoro', input: 'say', voice: 'af_bella', stream: true });
    });

    it('a signal that is given goes to the request, so that it can be cancelled; without one there is none', async () => {
        const sent = serve(json(reply));
        const controller = new AbortController();
        await createRemoteClient('k', 'http://srv').chat(chat, { signal: controller.signal });
        await createRemoteClient('k', 'http://srv').chat(chat);
        expect(sent[0].signal).toBe(controller.signal);
        expect(sent[1].signal).toBeUndefined();
    });
});

describe('the client of a server: what comes back', () => {
    it('a chat reply is the JSON of the server', async () => {
        serve(json(reply));
        expect(await createRemoteClient('k', 'http://srv').chat(chat)).toEqual(reply);
    });

    it('embeddings are the JSON of the server, whatever its shape (the caller reads it)', async () => {
        serve(json({ data: [{ embedding: [0.1], index: 0 }] }));
        expect(await createRemoteClient('k', 'http://srv').embeddings({ model: 'm', content: 't' })).toEqual({ data: [{ embedding: [0.1], index: 0 }] });
    });

    it('speech is the audio, as a Blob, with the type that the server said', async () => {
        serve(() => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { 'content-type': 'audio/wav' } }));
        const audio = await createRemoteClient('k', 'http://srv').speech({ model: 'm', input: 'x', voice: 'v' });
        // a Blob of Node, which is not the Blob of jsdom: it is what a Blob does that is checked
        expect(typeof audio.arrayBuffer).toBe('function');
        expect(audio.type).toBe('audio/wav');
        expect(audio.size).toBe(4);
        expect(new Uint8Array(await audio.arrayBuffer())).toEqual(new Uint8Array([82, 73, 70, 70]));
    });
});

describe('the client of a server: when it goes wrong', () => {
    const failing = (status: number, statusText: string, body: string, type = 'application/json') =>
        () => new Response(body, { status, statusText, headers: { 'content-type': type } });
    const failure = async (answer: () => Response) => {
        serve(answer);
        return createRemoteClient('k', 'http://srv').chat(chat).then(() => null, (error: unknown) => error as ServerError);
    };

    it('says what the server said: the message of an OpenAI error', async () => {
        const error = await failure(failing(404, 'Not Found', '{"error":{"message":"model not found","type":"invalid_request_error"}}'));
        expect(error).toBeInstanceOf(ServerError);
        expect(error?.status).toBe(404);
        expect(error?.message).toBe('The server answered 404 Not Found: model not found');
    });

    it.each([
        ['an error that is a text', '{"error":"no slots available"}', 'no slots available'],
        ['a message at the top', '{"message":"rate limited"}', 'rate limited'],
        ['a body that is not JSON', 'plain text boom', 'plain text boom'],
        ['a body that is JSON with no message', '{"code":7}', '{"code":7}'],
    ])('and %s', async (_n, body, detail) => {
        const error = await failure(failing(500, 'Internal Server Error', body, 'text/plain'));
        expect(error?.message).toBe(`The server answered 500 Internal Server Error: ${detail}`);
        expect(error?.status).toBe(500);
    });

    it('with no body, or no status text, it still says the status', async () => {
        expect((await failure(failing(503, '', '')))?.message).toBe('The server answered 503');
        expect((await failure(failing(401, 'Unauthorized', '')))?.message).toBe('The server answered 401 Unauthorized');
    });

    it('a body that is very long is cut', async () => {
        const error = await failure(failing(500, 'Error', 'x'.repeat(5000), 'text/plain'));
        expect(error?.message.length).toBeLessThan(400);
        expect(error?.message.endsWith('…')).toBe(true);
    });

    it('keeps the body for who wants all of it', async () => {
        const error = await failure(failing(500, 'Error', 'x'.repeat(5000), 'text/plain'));
        expect(error?.body).toBe('x'.repeat(5000));
    });

    it('a server that cannot be reached is the error of the network, as it came', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        await expect(createRemoteClient('k', 'http://srv').chat(chat)).rejects.toThrow(new TypeError('Failed to fetch'));
    });

    it('an answer that is not JSON when it should be says so', async () => {
        serve(() => new Response('<html>a proxy page</html>', { headers: { 'content-type': 'text/html' } }));
        await expect(createRemoteClient('k', 'http://srv').chat(chat)).rejects.toThrow(/not JSON.*<html>a proxy page<\/html>/);
    });

    it('the same for embeddings and speech', async () => {
        serve(failing(400, 'Bad Request', '{"error":{"message":"unsupported voice"}}'));
        const client = createRemoteClient('k', 'http://srv');
        await expect(client.speech({ model: 'm', input: 'x', voice: 'v' })).rejects.toThrow('The server answered 400 Bad Request: unsupported voice');
        await expect(client.embeddings({ model: 'm', content: 't' })).rejects.toThrow('The server answered 400 Bad Request: unsupported voice');
    });
});

describe('the client of a server: a reply that is streamed', () => {
    const encoder = new TextEncoder();
    // the server's answer, cut into the pieces that the network delivers
    const sse = (pieces: Array<string | Uint8Array>, init: ResponseInit = {}) => () => new Response(new ReadableStream({
        start(controller) {
            for(const piece of pieces){ controller.enqueue(typeof piece === 'string' ? encoder.encode(piece) : piece); }
            controller.close();
        },
    }), { headers: { 'content-type': 'text/event-stream' }, ...init });
    const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    const read = async (client: ReturnType<typeof createRemoteClient>, body = chat) => {
        const chunks: unknown[] = [];
        for await (const chunk of client.chatStream(body)){ chunks.push(chunk); }
        return chunks;
    };
    const texts = (chunks: unknown[]) => chunks.map((c) => (c as { choices: Array<{ delta: { content: string } }> }).choices[0].delta.content);

    it('asks for a stream: stream is true in the body, and the caller\'s body is not changed', async () => {
        const sent = serve(sse([delta('a'), 'data: [DONE]\n\n']));
        const body = { ...chat };
        await read(createRemoteClient('k', 'http://srv'), body);
        expect(sent[0].body).toEqual({ ...chat, stream: true });
        expect(sent[0].url).toBe('http://srv/v1/chat/completions');
        expect(body).not.toHaveProperty('stream');
    });

    it('gives each chunk as it arrives, parsed, until [DONE]', async () => {
        serve(sse([delta('He'), delta('llo'), 'data: [DONE]\n\n']));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['He', 'llo']);
    });

    it('does not read what comes after [DONE]', async () => {
        serve(sse([delta('a'), 'data: [DONE]\n\n', delta('never')]));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['a']);
    });

    it('a line that is cut in two pieces by the network is one line', async () => {
        const whole = delta('Hello there');
        serve(sse([whole.slice(0, 9), whole.slice(9, 30), whole.slice(30), 'data: [DONE]\n\n']));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['Hello there']);
    });

    it('a character of many bytes that is cut in two pieces is one character', async () => {
        const bytes = encoder.encode(delta('añ€😀'));
        const cut = bytes.indexOf(0xe2) + 1; // inside the euro sign
        serve(sse([bytes.slice(0, cut), bytes.slice(cut), 'data: [DONE]\n\n']));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['añ€😀']);
    });

    it('one byte at a time is still the same text', async () => {
        const bytes = encoder.encode(delta('añ€😀') + delta('!') + 'data: [DONE]\n\n');
        serve(sse(Array.from(bytes, (b) => new Uint8Array([b]))));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['añ€😀', '!']);
    });

    it('is the same with \\r\\n line ends, comments, events and blank lines', async () => {
        serve(sse([
            ': keep-alive\r\n\r\n', 'event: message\r\n', delta('a').replace(/\n/g, '\r\n'), '\n\n', 'id: 7\n', delta('b'), 'data: [DONE]\r\n\r\n',
        ]));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['a', 'b']);
    });

    it('the space after data: is optional', async () => {
        serve(sse(['data:{"choices":[{"delta":{"content":"x"}}]}\n\n', 'data: [DONE]\n\n']));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['x']);
    });

    it('a last line that has no line end is read', async () => {
        serve(sse([delta('a'), 'data: {"choices":[{"delta":{"content":"b"}}]}']));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['a', 'b']);
    });

    it('a stream that ends with no [DONE] ends', async () => {
        serve(sse([delta('a')]));
        expect(texts(await read(createRemoteClient('k', 'http://srv')))).toEqual(['a']);
    });

    it('a chunk that is not JSON is an error that says what it was', async () => {
        serve(sse([delta('a'), 'data: this is not json\n\n']));
        const client = createRemoteClient('k', 'http://srv');
        await expect(read(client)).rejects.toThrow(/not JSON.*this is not json/);
    });

    it('an error that the server sends in the middle of the stream is the error of the server', async () => {
        serve(sse([delta('a'), 'data: {"error":{"message":"context length exceeded"}}\n\n', delta('never')]));
        const client = createRemoteClient('k', 'http://srv');
        const chunks: unknown[] = [];
        const error = await (async () => { try { for await (const c of client.chatStream(chat)){ chunks.push(c); } } catch (e) { return e as Error; } })();
        expect(texts(chunks)).toEqual(['a']);
        expect(error).toBeInstanceOf(ServerError);
        expect(error?.message).toBe('The server answered with an error: context length exceeded');
    });

    it('an error before the stream starts is the error of the server', async () => {
        serve(() => new Response('{"error":{"message":"model not loaded"}}', { status: 503, statusText: 'Service Unavailable' }));
        await expect(read(createRemoteClient('k', 'http://srv'))).rejects.toThrow('The server answered 503 Service Unavailable: model not loaded');
    });

    it('an answer with no body is an error', async () => {
        serve(() => ({ ok: true, status: 200, body: null }) as unknown as Response);
        await expect(read(createRemoteClient('k', 'http://srv'))).rejects.toThrow(/no stream/);
    });

    it('stops reading the server when who reads stops', async () => {
        let cancelled = false;
        serve(() => new Response(new ReadableStream({
            start(controller) { controller.enqueue(encoder.encode(delta('a') + delta('b'))); },
            cancel() { cancelled = true; },
        })));
        for await (const _ of createRemoteClient('k', 'http://srv').chatStream(chat)){ break; }
        expect(cancelled).toBe(true);
    });

    it('a signal that is given goes to the request', async () => {
        const sent = serve(sse(['data: [DONE]\n\n']));
        const controller = new AbortController();
        for await (const _ of createRemoteClient('k', 'http://srv').chatStream(chat, { signal: controller.signal })){ /* nothing */ }
        expect(sent[0].signal).toBe(controller.signal);
    });
});
