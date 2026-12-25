import type { GenerationOptions } from './generation';
import type {
    ModelOptions, ProgressEvent, RemoteChatOptions, WireMessage, WireTool,
} from './types';

/** What goes with a request to answer: the conversation and what the model may use. `null` when the application gives none. */
export interface ChatRequest {
    messages: WireMessage[];
    tools: WireTool[] | null;
    /** the titles of the documents: the model asks for the page by its title (`getDocument`), the pages are not sent */
    documents: string[] | null;
    chat_template: string | null;
}

/**
 * What the main thread asks of the chat worker. The ones that start with `r` are answered by a server (`remoteOptions`),
 * the others by the model that the worker loaded, and those are told how to generate (`generation`; a server's options are in
 * `remoteOptions`).
 */
export type ChatJob =
    | { jobType: 'loadModel'; modelOptions: ModelOptions; force?: boolean }
    | { jobType: 'reset' }
    | { jobType: 'abort' }
    | ({ jobType: 'chat' | 'streaming'; generation: GenerationOptions } & ChatRequest)
    | ({ jobType: 'rChat' | 'rStreaming'; remoteOptions: RemoteChatOptions } & ChatRequest);

/** What a local model answers: the whole conversation, with its answer as the last message. */
export type LocalChatResult = Array<{ generated_text: WireMessage[] }>;

/**
 * What the chat worker says. A request to answer ends with `response` (a server answers with the text, a local model with
 * {@link LocalChatResult}) and then `done`; a streaming one sends `streaming` with the text so far before.
 */
export type ChatEvent =
    | { jobType: 'updateBtnTitle'; eventName: string; event: string }
    | { jobType: 'updateProgressBar'; eventName: string; event: ProgressEvent }
    | { jobType: 'error'; error: unknown; aborted?: boolean }
    | { jobType: 'response'; response: LocalChatResult | string }
    | { jobType: 'streaming'; response: string }
    | { jobType: 'done' };

/** Every job that the chat worker takes, so that a test can say that the worker takes exactly these. */
export const CHAT_JOBS = [
    'loadModel', 'reset', 'abort', 'chat', 'streaming', 'rChat', 'rStreaming',
] as const satisfies readonly ChatJob['jobType'][];

/** What the chat worker may add to what it says, when it has it: an error says `aborted` when the wasm runtime gave up. */
export const CHAT_OPTIONAL_EVENT_FIELDS = { error: ['aborted'] } as const;

/** What each thing that the chat worker says carries besides its `jobType`. */
export const CHAT_EVENT_FIELDS = {
    updateBtnTitle: ['eventName', 'event'],
    updateProgressBar: ['eventName', 'event'],
    error: ['error'],
    response: ['response'],
    streaming: ['response'],
    done: [],
} as const satisfies { [K in ChatEvent['jobType']]: readonly (keyof Omit<Extract<ChatEvent, { jobType: K }>, 'jobType'>)[] };
