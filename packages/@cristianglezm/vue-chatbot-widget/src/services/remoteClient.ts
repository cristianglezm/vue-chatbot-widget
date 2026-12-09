import { NO_API_KEY } from '../protocol/defaults';

/**
 * The client of a server that speaks the OpenAI protocol (llama.cpp, vLLM, Kokoro-FastAPI, a hosted one): chat, a chat that is
 * streamed, embeddings and speech. It is `fetch` and a parser of the stream, and nothing else: the widget only ever talked to these four
 * paths, and a library for the Hugging Face inference providers did the same with more code, a deprecated `request`, and two things
 * that were wrong for a server of our own: it left the model out of embeddings and speech, and it turned the message of an error
 * ("model not found") into "an HTTP error occurred".
 */

export interface CallOptions {
    /** Cancels the request (and a stream that is being read). */
    signal?: AbortSignal;
}

/** A body of a request: what the server is sent, as it is. */
export type RequestBody = Record<string, unknown>;

export interface ChatBody extends RequestBody {
    model: string;
    messages: Array<{ role: string; content: string }>;
}

/**
 * What a chat completion answers: the text of the reply. A server that separates the thinking of a model that thinks sends it as
 * `reasoning_content` (llama.cpp, DeepSeek) or `reasoning` (vLLM, OpenRouter).
 */
export interface ChatReply {
    choices: Array<{ message: { role?: string; content: string | null; reasoning_content?: string | null; reasoning?: string | null } }>;
}

/** A piece of a reply that is streamed. */
export interface ChatChunk {
    choices?: Array<{ delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null } }>;
}

export interface ServerClient {
    /** POST /v1/chat/completions */
    chat(body: ChatBody, options?: CallOptions): Promise<ChatReply>;
    /** POST /v1/chat/completions with `stream: true`: the pieces of the reply, as they come. */
    chatStream(body: ChatBody, options?: CallOptions): AsyncGenerator<ChatChunk>;
    /** POST /v1/embeddings: what the server answers, in the shape that it has (the caller reads it). */
    embeddings(body: RequestBody, options?: CallOptions): Promise<unknown>;
    /** POST /v1/audio/speech: the audio. */
    speech(body: RequestBody, options?: CallOptions): Promise<Blob>;
}

/** The server answered, and said no. */
export class ServerError extends Error {
    readonly status: number;
    /** All that the server said, which the message only has the start of. */
    readonly body: string;

    constructor(message: string, status: number, body = '') {
        super(message);
        this.name = 'ServerError';
        this.status = status;
        this.body = body;
    }
}

const MESSAGE_LENGTH = 300;
const clip = (text: string): string => text.length > MESSAGE_LENGTH ? `${text.slice(0, MESSAGE_LENGTH)}…` : text;

// what the server said is wrong, from the body of an answer: the message of an OpenAI error, or the body itself
const detailOf = (body: string): string => {
    const text = body.trim();
    if(!text){
        return '';
    }
    try{
        const parsed = JSON.parse(text);
        if(typeof parsed?.error === 'string'){
            return parsed.error;
        }
        if(typeof parsed?.error?.message === 'string'){
            return parsed.error.message;
        }
        if(typeof parsed?.message === 'string'){
            return parsed.message;
        }
    }catch{
        // it is not JSON: it is the text
    }
    return text;
};

const notJson = (text: string) => new Error(`The server answered with something that is not JSON: ${clip(text.trim())}`);

const failure = async (response: Response): Promise<ServerError> => {
    let body = '';
    try{
        body = await response.text();
    }catch{
        // the answer has no readable body: the status is what there is
    }
    const detail = clip(detailOf(body));
    const status = `${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
    return new ServerError(`The server answered ${status}${detail ? `: ${detail}` : ''}`, response.status, body);
};

const parse = (text: string): unknown => {
    try{
        return JSON.parse(text);
    }catch{
        throw notJson(text);
    }
};

// the payload of a line of a stream (`data: ...`), or null for what is not data: comments, events, ids and blank lines
const dataOf = (line: string): string | null => line.startsWith('data:') ? line.slice(5).replace(/^ /, '') : null;

// the payloads of the lines of a stream, as they arrive: a line can come in pieces, and so can a character
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try{
        for(;;){
            const { done, value } = await reader.read();
            if(done){
                break;
            }
            buffer += decoder.decode(value, { stream: true });
            let end = buffer.indexOf('\n');
            while(end !== -1){
                const data = dataOf(buffer.slice(0, end).replace(/\r$/, ''));
                buffer = buffer.slice(end + 1);
                if(data !== null){
                    yield data;
                }
                end = buffer.indexOf('\n');
            }
        }
        buffer += decoder.decode();
        const data = dataOf(buffer.replace(/\r$/, ''));
        if(data !== null){
            yield data;
        }
    }finally{
        // whoever reads can stop before the end: the server is not read any more
        await reader.cancel().catch(() => undefined);
    }
}

/**
 * @param apiKey - Sent as a bearer token; no key (nothing, spaces, or the placeholder that the options start with), no header.
 * @param url - The server, with no path: the paths of the protocol are added (`http://localhost:8080`).
 */
export const createRemoteClient = (apiKey: string, url: string): ServerClient => {
    const base = url.replace(/\/+$/, '');
    const post = async (path: string, body: RequestBody, options?: CallOptions): Promise<Response> => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const key = apiKey.trim();
        if(key && key !== NO_API_KEY){
            headers.Authorization = `Bearer ${key}`;
        }
        const response = await globalThis.fetch(`${base}${path}`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            ...(options?.signal ? { signal: options.signal } : {}),
        });
        if(!response.ok){
            throw await failure(response);
        }
        return response;
    };
    const json = async (path: string, body: RequestBody, options?: CallOptions): Promise<unknown> =>
        parse(await (await post(path, body, options)).text());

    return {
        chat: async (body, options) => await json('/v1/chat/completions', body, options) as ChatReply,
        async *chatStream(body, options) {
            const response = await post('/v1/chat/completions', { ...body, stream: true }, options);
            if(!response.body){
                throw new Error('The server answered with no stream.');
            }
            for await(const data of lines(response.body)){
                if(data.trim() === '[DONE]'){
                    return;
                }
                const chunk = parse(data) as ChatChunk & { error?: unknown };
                if(chunk && typeof chunk === 'object' && 'error' in chunk && chunk.error){
                    throw new ServerError(`The server answered with an error: ${clip(detailOf(JSON.stringify(chunk)))}`, response.status, data);
                }
                yield chunk;
            }
        },
        embeddings: (body, options) => json('/v1/embeddings', body, options),
        speech: async (body, options) => (await post('/v1/audio/speech', body, options)).blob(),
    };
};
