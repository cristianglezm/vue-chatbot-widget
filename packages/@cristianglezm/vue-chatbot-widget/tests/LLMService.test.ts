import { describe, it, expect, vi } from 'vitest';
import { LLMService } from '../src/services/LLMService';
import type { LocalChatModel, RemoteClient } from '../src/services/LLMService';

const messages = [{ role: 'user', content: 'hi' }];
const tools = [{ name: 'weather' }];
const template = "{% for m in messages %}{{ m.role }}\n{{ m.content }}\n{% endfor %}{% for t in tools %}tool {{ t.name }}\n{% endfor %}assistant\n";

// a model in the browser that is a function with the parts of a pipeline that the service uses
const fakeModel = (reply: unknown = [{ generated_text: 'answer' }]) => {
    const model = vi.fn(async () => reply) as unknown as LocalChatModel & { mock: unknown };
    const tokenizer = Object.assign(vi.fn(async () => ({ attention_mask: 'mask' })), {
        apply_chat_template: vi.fn(async () => 'RENDERED'),
    });
    model.tokenizer = tokenizer as unknown as LocalChatModel['tokenizer'];
    model.model = vi.fn(async () => ({ last_hidden_states: { normalize: vi.fn(() => 'normalized') } })) as never;
    return { model, tokenizer };
};

const fakeServer = () => {
    const client = {
        chat: vi.fn(async () => ({ choices: [{ message: { content: 'from server' } }] })),
        chatStream: vi.fn(async function* () { yield { choices: [{ delta: { content: 'a' } }] }; }),
    } satisfies RemoteClient;
    const remoteClient = vi.fn(() => client);
    return { client, remoteClient };
};

const make = (over: { model?: LocalChatModel; remote?: ReturnType<typeof fakeServer> } = {}) => {
    const local = over.model ? { model: over.model } : fakeModel();
    const server = over.remote ?? fakeServer();
    const getInstance = vi.fn(async () => local.model);
    const streamers: Array<{ tokenizer: unknown; options: { skip_prompt: boolean; callback_function: (t: string) => void } }> = [];
    const service = new LLMService({
        model: { getInstance },
        library: {
            TextStreamer: class { constructor(tokenizer: unknown, options: never) { streamers.push({ tokenizer, options }); } } as never,
            InterruptableStoppingCriteria: class { interrupted = false; interrupt(){ this.interrupted = true; } },
        },
        remoteClient: server.remoteClient,
    });
    return { service, getInstance, streamers, ...server, ...('tokenizer' in local ? { tokenizer: local.tokenizer } : {}), model: local.model };
};

describe('LLMService: the model in the browser', () => {
    it('loads nothing until a request needs it, and a request to a server never loads it', async () => {
        const { service, getInstance } = make();
        expect(getInstance).not.toHaveBeenCalled();
        await service.rChat(messages, {});
        expect(getInstance).not.toHaveBeenCalled();
        await service.chat(messages, {});
        expect(getInstance).toHaveBeenCalledOnce();
    });

    it('chat: the model is given the messages, greedy and 256 tokens, and its output is returned as it is', async () => {
        const { service, model } = make();
        expect(await service.chat(messages, {})).toEqual([{ generated_text: 'answer' }]);
        expect(model).toHaveBeenCalledWith(messages, { max_new_tokens: 256, do_sample: false, stopping_criteria: expect.anything() });
    });

    it('chat with no context at all is a chat with an empty one (it was a TypeError)', async () => {
        const { service, model } = make();
        await expect(service.chat(messages)).resolves.toEqual([{ generated_text: 'answer' }]);
        expect(model).toHaveBeenCalledWith(messages, { max_new_tokens: 256, do_sample: false, stopping_criteria: expect.anything() });
    });

    it('chat with a template: the model is given the template rendered by its tokenizer, and the text is read as messages', async () => {
        const fake = fakeModel([{ generated_text: 'system\nBe brief.\nassistant\nok' }]);
        const { service } = make({ model: fake.model });
        const out = await service.chat(messages, { tools, documents: null, chat_template: template, generation: { temperature: 0 } });
        expect(fake.tokenizer.apply_chat_template).toHaveBeenCalledWith(messages, {
            chat_template: template, tokenize: false, add_generation_prompt: true, tools, documents: [],
        });
        expect(fake.model).toHaveBeenCalledWith('RENDERED', { max_new_tokens: 256, do_sample: false, stopping_criteria: expect.anything() });
        expect(out).toEqual([{ generated_text: [{ role: 'system', content: 'Be brief.' }, { role: 'assistant', content: 'ok' }] }]);
    });

    it('chat with only documents gives the template an empty list of tools', async () => {
        const fake = fakeModel();
        const { service } = make({ model: fake.model });
        await service.chat(messages, { documents: ['How?'], chat_template: template });
        expect(fake.tokenizer.apply_chat_template).toHaveBeenCalledWith(messages, expect.objectContaining({ tools: [], documents: ['How?'] }));
    });

    it('generates with the options that it is given', async () => {
        const { service, model } = make();
        await service.chat(messages, { generation: { max_tokens: 32, temperature: 0.7, top_k: 20 } });
        expect(model).toHaveBeenCalledWith(messages, expect.objectContaining({ max_new_tokens: 32, do_sample: true, temperature: 0.7, top_k: 20 }));
    });

    it('streamingChat: the streamer is made of the tokenizer of the model, skips the prompt and gives the callback each piece', async () => {
        const { service, model, streamers } = make();
        const callback = vi.fn();
        await service.streamingChat(messages, callback);
        expect(streamers).toHaveLength(1);
        expect((streamers[0].tokenizer as unknown)).toBe((model as LocalChatModel).tokenizer);
        expect(streamers[0].options.skip_prompt).toBe(true);
        streamers[0].options.callback_function('piece');
        expect(callback).toHaveBeenCalledWith('piece');
        expect(model).toHaveBeenCalledWith(messages, expect.objectContaining({ max_new_tokens: 256, do_sample: false, streamer: expect.anything() }));
    });

    it('streamingChat with a template renders it, then generates with the streamer and reads the text as messages', async () => {
        const fake = fakeModel([{ generated_text: 'user\nhi\nassistant\nhello' }]);
        const { service } = make({ model: fake.model });
        const out = await service.streamingChat(messages, vi.fn(), { tools, chat_template: template });
        expect(fake.model).toHaveBeenCalledWith('RENDERED', expect.objectContaining({ streamer: expect.anything() }));
        expect(out).toEqual([{ generated_text: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] }]);
    });

    it('a chat has no streamer', async () => {
        const { service, model, streamers } = make();
        await service.chat(messages, {});
        expect(streamers).toHaveLength(0);
        expect((model as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][1]).not.toHaveProperty('streamer');
    });
});

describe('LLMService: a server', () => {
    it('rChat: the client has the key and the url of the options, and the body their generation and the model', async () => {
        const { service, remoteClient, client } = make();
        const text = await service.rChat(messages, { url: 'http://srv', api_key: 'k', model: 'm', kind: 'openai', top_k: 10, max_tokens: 5 });
        expect(text).toBe('from server');
        expect(remoteClient).toHaveBeenCalledWith('k', 'http://srv');
        const body = (client.chat.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
        expect(body).toMatchObject({ model: 'm', messages, max_tokens: 5 });
        expect(body).not.toHaveProperty('top_k');
    });

    it('rChat with nothing is the server that the options start with, and with no context at all', async () => {
        const { service, remoteClient } = make();
        await expect(service.rChat(messages, undefined)).resolves.toBe('from server');
        expect(remoteClient).toHaveBeenCalledWith('sk-no-key-required', 'http://localhost:8080');
    });

    it('rChat with a template sends the template rendered here, as messages', async () => {
        const { service, client } = make();
        await service.rChat(messages, {}, { tools, chat_template: template });
        const sent = ((client.chat.mock.calls[0] as unknown[])[0] as { messages: unknown }).messages;
        expect(sent).toEqual([{ role: 'user', content: 'hi\ntool weather' }]);
    });

    it('rStreamingChat gives the callback the pieces that have text, and returns them all', async () => {
        const server = fakeServer();
        server.client.chatStream = vi.fn(async function* () {
            yield { choices: [{ delta: { content: 'He' } }] };
            yield { choices: [] };
            yield { choices: [{ delta: {} }] };
            yield { choices: [{ finish_reason: 'stop' } as never] };
            yield {};
            yield { choices: [{ delta: { content: 'llo' } }] };
        }) as never;
        const { service } = make({ remote: server });
        const callback = vi.fn();
        expect(await service.rStreamingChat(messages, callback, {})).toBe('Hello');
        expect(callback.mock.calls).toEqual([['He'], ['llo']]);
    });

    it('rChat gives an empty text for a reply that has no text at all, not "null"', async () => {
        const server = fakeServer();
        server.client.chat = vi.fn(async () => ({ choices: [{ message: { content: null } }] })) as never;
        const { service } = make({ remote: server });
        expect(await service.rChat(messages, {})).toBe('');
    });
});

describe('LLMService: a server that sends the thinking apart (llama.cpp does, for a model that thinks)', () => {
    const delta = (d: Record<string, string>) => ({ choices: [{ delta: d }] });
    const stream = (chunks: unknown[]) => {
        const server = fakeServer();
        server.client.chatStream = vi.fn(async function* () { yield* chunks as never[]; }) as never;
        return server;
    };
    const run = async (chunks: unknown[]) => {
        const { service } = make({ remote: stream(chunks) });
        const pieces: string[] = [];
        const out = await service.rStreamingChat(messages, (t) => pieces.push(t), {});
        return { pieces, out };
    };

    it('rChat: the thinking is the <think> text that the rest of the widget splits, before the answer', async () => {
        const server = fakeServer();
        server.client.chat = vi.fn(async () => ({ choices: [{ message: { content: 'Hi!', reasoning_content: 'The user greets me.' } }] })) as never;
        expect(await make({ remote: server }).service.rChat(messages, {})).toBe('<think>The user greets me.</think>Hi!');
    });

    it.each([
        ['an empty thought', { content: 'Hi!', reasoning_content: '' }, 'Hi!'],
        ['a thought that is null', { content: 'Hi!', reasoning_content: null }, 'Hi!'],
        ['no thought', { content: 'Hi!' }, 'Hi!'],
        ['only a thought', { content: null, reasoning_content: 'plan' }, '<think>plan</think>'],
    ])('rChat with %s', async (_n, message, expected) => {
        const server = fakeServer();
        server.client.chat = vi.fn(async () => ({ choices: [{ message }] })) as never;
        expect(await make({ remote: server }).service.rChat(messages, {})).toBe(expected);
    });

    it('rChat: servers that call it `reasoning` (vLLM, OpenRouter) are the same', async () => {
        const server = fakeServer();
        server.client.chat = vi.fn(async () => ({ choices: [{ message: { content: 'Hi!', reasoning: 'plan' } }] })) as never;
        expect(await make({ remote: server }).service.rChat(messages, {})).toBe('<think>plan</think>Hi!');
    });

    it('a stream: the tag that opens goes with the first piece of the thought, the one that closes with the first piece of the answer', async () => {
        const { pieces, out } = await run([
            delta({ reasoning_content: 'pl' }), delta({ reasoning_content: 'an' }), delta({ content: 'Hel' }), delta({ content: 'lo' }),
        ]);
        expect(pieces).toEqual(['<think>pl', 'an', '</think>Hel', 'lo']);
        expect(out).toBe('<think>plan</think>Hello');
    });

    it('a stream that ends while the model is thinking ends with the thought open, which is what it is', async () => {
        const { pieces, out } = await run([delta({ reasoning_content: 'pl' }), delta({ reasoning_content: 'an' })]);
        expect(pieces).toEqual(['<think>pl', 'an']);
        expect(out).toBe('<think>plan');
    });

    it('a stream with no thinking is the same as it was', async () => {
        const { pieces, out } = await run([delta({ content: 'He' }), delta({ content: 'llo' })]);
        expect(pieces).toEqual(['He', 'llo']);
        expect(out).toBe('Hello');
    });

    it('a piece with the end of a thought and the start of the answer is both, in order', async () => {
        const { pieces } = await run([delta({ reasoning_content: 'a' }), { choices: [{ delta: { reasoning_content: 'b', content: 'C' } }] }]);
        expect(pieces).toEqual(['<think>a', 'b', '</think>C']);
    });

    it('a model that thinks again after it spoke opens a new thought', async () => {
        const { pieces, out } = await run([
            delta({ reasoning_content: 'one' }), delta({ content: 'A' }), delta({ reasoning_content: 'two' }), delta({ content: 'B' }),
        ]);
        expect(pieces).toEqual(['<think>one', '</think>A', '<think>two', '</think>B']);
        expect(out).toBe('<think>one</think>A<think>two</think>B');
    });

    it('pieces with nothing in them are not given', async () => {
        const { pieces } = await run([delta({ reasoning_content: '' }), delta({ content: '' }), delta({ reasoning_content: 'a' }), delta({ content: 'B' }), { choices: [] }, {}]);
        expect(pieces).toEqual(['<think>a', '</think>B']);
    });

    it('the `reasoning` of vLLM and OpenRouter is the same in a stream', async () => {
        const { out } = await run([delta({ reasoning: 'plan' }), delta({ content: 'Hi' })]);
        expect(out).toBe('<think>plan</think>Hi');
    });

    it('what comes out is what splitReasoning reads back: the thought and the answer', async () => {
        const { splitReasoning } = await import('../src/services/reasoning');
        const { out } = await run([delta({ reasoning_content: 'plan' }), delta({ content: 'Hi' })]);
        expect(splitReasoning(out)).toEqual({ content: 'Hi', reasoning: 'plan', thinking: false });
    });
});

describe('LLMService: services are their own', () => {
    it('two services use the models that they were given', async () => {
        const a = fakeModel([{ generated_text: 'a' }]);
        const b = fakeModel([{ generated_text: 'b' }]);
        const one = make({ model: a.model }).service;
        const two = make({ model: b.model }).service;
        expect(await one.chat(messages, {})).toEqual([{ generated_text: 'a' }]);
        expect(await two.chat(messages, {})).toEqual([{ generated_text: 'b' }]);
    });
});

describe('LLMService: stopping what is being written', () => {
    // a model that writes token by token as the library does: it awaits `forward` for each, and ends when a criterion says so
    const writing = () => {
        const written: number[] = [];
        const forward = vi.fn(async () => ({}));
        const inner = Object.assign(vi.fn(), { forward });
        const model = vi.fn(async (_input: unknown, config: { stopping_criteria: { interrupted: boolean } }) => {
            for(let i = 0; i < 50 && !config.stopping_criteria.interrupted; i++){
                await inner.forward();
                written.push(i);
            }
            return [{ generated_text: `${written.length} tokens` }];
        }) as unknown as LocalChatModel & ReturnType<typeof vi.fn>;
        model.model = inner as never;
        return { model, written, forward };
    };
    // as a message from the main thread does: it is only read when the thread is free
    const later = (run: () => void) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => { channel.port1.close(); run(); };
        channel.port2.postMessage(null);
    };

    it('a model in the browser lets a message in between tokens, and ends the answer with what it has', async () => {
        const { model, written, forward } = writing();
        const { service } = make({ model });
        const reply = service.chat(messages, {});
        later(() => service.interrupt());
        await reply;
        expect(written.length).toBeLessThan(5);
        expect(forward).toHaveBeenCalledTimes(written.length);
    });

    it('an interrupt ends only what was being written: the next answer is whole, and the model is paused once per token', async () => {
        const { model, written } = writing();
        const { service } = make({ model });
        const first = service.streamingChat(messages, () => {}, {});
        service.interrupt();
        await first;
        expect(written).toHaveLength(0);
        const paused = model.model.forward;
        await service.chat(messages, {});
        expect(written).toHaveLength(50);
        expect(model.model.forward).toBe(paused);
    });

    it.each(['rChat', 'rStreamingChat'] as const)('%s: the request to a server is cancelled and what had arrived is the answer', async (method) => {
        const server = fakeServer();
        let signal: AbortSignal | undefined;
        const cancelled = (given: AbortSignal) => new Promise<never>((_resolve, reject) => {
            signal = given;
            given.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        });
        server.client.chat = vi.fn((_body: unknown, options: { signal: AbortSignal }) => cancelled(options.signal)) as never;
        server.client.chatStream = vi.fn(async function* (_body: unknown, options: { signal: AbortSignal }) {
            yield { choices: [{ delta: { content: 'so far' } }] };
            await cancelled(options.signal);
        }) as never;
        const { service } = make({ remote: server });
        const pieces: string[] = [];
        const reply = method === 'rChat' ? service.rChat(messages, {}) : service.rStreamingChat(messages, (t) => pieces.push(t), {});
        await vi.waitFor(() => expect(signal).toBeDefined());
        service.interrupt();
        await expect(reply).resolves.toBe(method === 'rChat' ? '' : 'so far');
    });

    it('any other failure of a server is still a failure', async () => {
        const server = fakeServer();
        server.client.chat = vi.fn(async () => { throw new Error('down'); }) as never;
        await expect(make({ remote: server }).service.rChat(messages, {})).rejects.toThrow('down');
    });
});
