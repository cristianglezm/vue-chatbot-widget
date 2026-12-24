import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

const hf = vi.hoisted(() => ({ ctor: [], endpoints: [], streamers: [], client: {} }));

vi.mock('../src/services/remoteClient', () => ({
    // the client of a server is the one of the test: the key and the url are what was recorded
    createRemoteClient: (apiKey, url) => { hf.ctor.push(apiKey); hf.endpoints.push(url); return hf.client; },
}));
vi.mock('@huggingface/transformers', () => ({
    pipeline: vi.fn(), env: {}, mean_pooling: vi.fn(), RawAudio: class {},
    InterruptableStoppingCriteria: class { interrupt(){} },
    TextStreamer: class {
        constructor(tokenizer, options) { this.tokenizer = tokenizer; this.options = options; hf.streamers.push(this); }
    },
}));
vi.mock('../src/stores/AIUtils', () => ({ ModelCache: class {}, isGPUAvailable: vi.fn() }));

// the test files share one module registry: ChatBot.js is imported after a reset so it is bound to the mocks of THIS file
let ChatBot, fns, pipeline;
beforeAll(async () => {
    vi.resetModules();
    ({ pipeline } = await import('@huggingface/transformers'));
    ({ ChatBot, ...fns } = await import('../src/stores/ChatBotStore/ChatBot'));
});

const messages = [{ role: 'user', content: 'hi' }];
const tools = [{ name: 'weather', description: 'get the weather' }];

describe('the generation options reach the request', () => {
    let model;
    beforeEach(() => {
        Object.assign(hf, { ctor: [], endpoints: [], streamers: [] });
        hf.client = {
            chat: vi.fn().mockResolvedValue({ choices: [{ message: { content: 'ok' } }] }),
            chatStream: vi.fn().mockImplementation(async function* () { yield { choices: [{ delta: { content: 'ok' } }] }; }),
            embeddings: vi.fn(),
        };
        model = vi.fn(async () => [{ generated_text: 'x' }]);
        model.tokenizer = Object.assign(vi.fn(), { apply_chat_template: vi.fn(async () => 'RENDERED') });
        pipeline.mockReset();
        pipeline.mockResolvedValue(model);
        ChatBot.instance = null;
        ChatBot.setModelOptions({ host: 'huggingface', model: 'org/model', device: 'CPU', dtype: 'q4' });
    });

    describe('local', () => {
        const generation = { max_tokens: 64, temperature: 0.7, top_k: 20, top_p: 0.9, repeat_penalty: 1.2 };
        const sampled = { max_new_tokens: 64, do_sample: true, temperature: 0.7, top_k: 20, top_p: 0.9, repetition_penalty: 1.2 };

        it.each([
            ['chat', () => fns.chat(messages, { generation }), messages, {}],
            ['chat with a template', () => fns.chat(messages, { generation, tools, chat_template: 't' }), 'RENDERED', {}],
            ['streamingChat', () => fns.streamingChat(messages, vi.fn(), { generation }), messages, { streamer: expect.anything() }],
            ['streamingChat with a template', () => fns.streamingChat(messages, vi.fn(), { generation, tools, chat_template: 't' }), 'RENDERED', { streamer: expect.anything() }],
        ])('%s generates with them', async (_name, run, input, extra) => {
            await run();
            expect(model).toHaveBeenCalledWith(input, { ...sampled, ...extra, stopping_criteria: expect.anything() });
        });

        it('a temperature of 0 is greedy and the sampling options are not given', async () => {
            await fns.chat(messages, { generation: { temperature: 0, top_k: 20, max_tokens: 32 } });
            expect(model).toHaveBeenCalledWith(messages, { max_new_tokens: 32, do_sample: false, stopping_criteria: expect.anything() });
        });

        it('what is not given is what the browser did before it had options: greedy, 256 tokens', async () => {
            await fns.chat(messages, { generation: { top_k: 20 } });
            expect(model).toHaveBeenCalledWith(messages, { max_new_tokens: 256, do_sample: false, stopping_criteria: expect.anything() });
        });
    });

    describe('remote', () => {
        const sentBy = async (options) => {
            await fns.rChat(messages, options, {});
            const { model: _m, messages: _msgs, ...body } = hf.client.chat.mock.calls[0][0];
            return body;
        };

        it('a llama.cpp server also gets the options that only it takes', async () => {
            expect(await sentBy({ kind: 'llamacpp', repeat_penalty: 1.1, presence_penalty: 0.5, seed: 7, stop: ['END'] })).toEqual({
                max_tokens: 256, temperature: 0.8, top_k: 40, top_p: 0.95, min_p: 0.05,
                repeat_penalty: 1.1, presence_penalty: 0.5, seed: 7, stop: ['END'],
            });
        });

        it('an OpenAI server is not sent what it does not know (top k, min p, repeat penalty)', async () => {
            expect(await sentBy({ kind: 'openai', top_k: 40, min_p: 0.05, repeat_penalty: 1.1, seed: 7, frequency_penalty: 0.2 })).toEqual({
                max_tokens: 256, temperature: 0.8, top_p: 0.95, seed: 7, frequency_penalty: 0.2,
            });
        });

        it.each([['has none (an older save)', {}], ['is not one that exists', { kind: 'other' }]])('a server kind that %s is llama.cpp', async (_n, extra) => {
            expect(await sentBy({ ...extra, min_p: 0.1 })).toMatchObject({ min_p: 0.1, top_k: 40 });
        });

        it('a field that is not a number (an emptied input) is not sent, a 0 is', async () => {
            const body = await sentBy({ top_k: '', min_p: 0, seed: -1 });
            expect(body).not.toHaveProperty('top_k');
            expect(body).not.toHaveProperty('seed');
            expect(body.min_p).toBe(0);
        });

        it('the streaming request takes the same options', async () => {
            await fns.rStreamingChat(messages, vi.fn(), { kind: 'openai', min_p: 0.3, stop: ['x'] }, {});
            const { model: _m, messages: _msgs, ...body } = hf.client.chatStream.mock.calls[0][0];
            expect(body).toEqual({ max_tokens: 256, temperature: 0.8, top_p: 0.95, stop: ['x'] });
        });
    });
});
