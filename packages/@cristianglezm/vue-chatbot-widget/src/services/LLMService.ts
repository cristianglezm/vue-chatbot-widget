import { defaultLocalGenerationOptions, defaultRemoteChatOptions } from '../protocol/defaults';
import { toLocalConfig, toRemoteBody, toServerKind } from '../protocol/generation';
import type { GenerationOptions } from '../protocol/generation';
import type { RemoteChatOptions } from '../protocol/types';
import { formatToChatML, renderForServer, usesTemplate } from './chatPrompt';
import { CLOSE_TAG, OPEN_TAG } from './reasoning';
import type { PromptMessage } from './chatPrompt';
import type { ModelService } from './ModelService';
import type { ServerClient } from './remoteClient';

type Config = Record<string, unknown>;

/** The model in the browser: a text-generation pipeline of transformers.js, as much of it as the widget uses. */
export interface LocalChatModel {
    (input: unknown, config: Config): Promise<Array<{ generated_text: unknown }>>;
    tokenizer: {
        apply_chat_template(messages: PromptMessage[], options: Config): Promise<string>;
    };
    model: {
        /** what generating runs for each token */
        forward?: (...inputs: unknown[]) => Promise<unknown>;
    };
}

/** The server of the options: the part of the client that the chat uses. */
export type RemoteClient = Pick<ServerClient, 'chat' | 'chatStream'>;


/** What generation takes from transformers.js: given, not imported, so that this service touches no library. */
export interface LLMLibrary {
    TextStreamer: new (tokenizer: unknown, options: { skip_prompt: boolean; callback_function: (text: string) => void }) => unknown;
    /** a criterion that ends generating when it is told to */
    InterruptableStoppingCriteria: new () => { interrupt(): void };
}

export interface LLMServiceDeps {
    /** The model in the browser, loaded when a request needs it. */
    model: Pick<ModelService<LocalChatModel>, 'getInstance'>;
    library: LLMLibrary;
    /** The client of a server: `createRemoteClient`. */
    remoteClient: (apiKey: string, url: string) => RemoteClient;
}

/** What a request may carry besides the messages. */
export interface ChatContext {
    tools?: unknown[] | null;
    documents?: string[] | null;
    chat_template?: string | null;
}
export interface LocalChatContext extends ChatContext {
    /** How the model in the browser generates. What is not given is greedy decoding and 256 tokens. */
    generation?: GenerationOptions;
}

type LocalResult = Array<{ generated_text: unknown }>;

// lets the messages that wait for this thread in. A message, not a timer: a timer is held back for milliseconds when it repeats
const breathe = () => new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
    };
    channel.port2.postMessage(null);
});

// generating awaits `forward` for each token, but on the CPU that never gives the thread back: nobody could say "stop"
const pausing = new WeakSet<object>();
const pauseBetweenTokens = ({ model }: LocalChatModel) => {
    const forward = model?.forward;
    if(!forward || pausing.has(model)){
        return;
    }
    model.forward = async (...inputs: unknown[]) => {
        await breathe();
        return forward.apply(model, inputs);
    };
    pausing.add(model);
};

const isAbort = (error: unknown) => (error as { name?: string } | null)?.name === 'AbortError';

/**
 * The chat, from the model in the browser and from a server. The model, the pieces of the library and the client of the
 * server are given, so a service can be built with fakes, and the loader of the model is the one place that imports transformers.js.
 */
export class LLMService {
    readonly #deps: LLMServiceDeps;
    // how to end each of the answers that are being written
    readonly #writing = new Set<() => void>();

    constructor(deps: LLMServiceDeps) {
        this.#deps = deps;
    }

    /** Ends what is being written: each answer is what it had. */
    interrupt(): void {
        this.#writing.forEach((stop) => stop());
    }

    // runs a request to a server that `interrupt` cancels; cancelled, it gives `sofar`
    async #cancellable(run: (signal: AbortSignal) => Promise<string>, sofar: () => string): Promise<string> {
        const controller = new AbortController();
        const stop = () => controller.abort();
        this.#writing.add(stop);
        try{
            return await run(controller.signal);
        }catch(error){
            if(controller.signal.aborted && isAbort(error)){
                return sofar();
            }
            throw error;
        }finally{
            this.#writing.delete(stop);
        }
    }

    /** What the model in the browser generates with: the options over what it did before it had any. */
    #localConfig(generation: GenerationOptions | undefined): Config {
        return toLocalConfig({ ...defaultLocalGenerationOptions(), ...generation });
    }

    /** The client of the server of the options, and what its request carries besides the messages. */
    #remote(remoteOptions: Partial<RemoteChatOptions> | undefined) {
        const options = { ...defaultRemoteChatOptions(), ...remoteOptions };
        return {
            client: this.#deps.remoteClient(options.api_key, options.url),
            body: { model: options.model, ...toRemoteBody(options, toServerKind(options.kind)) },
        };
    }

    /**
     * Runs the model of the browser. With a template and something to put in it the model is given the rendered template, and the
     * text that comes back is read as messages; otherwise it is given the messages and what comes back is as the model gave it.
     */
    async #generate(
        messages: PromptMessage[], { tools = null, documents = null, chat_template = null, generation }: LocalChatContext,
        streamer?: (model: LocalChatModel) => unknown,
    ): Promise<LocalResult> {
        const stopping = new this.#deps.library.InterruptableStoppingCriteria();
        const stop = () => stopping.interrupt();
        // (from here: a stop while the model is still loading counts too)
        this.#writing.add(stop);
        try{
            const model = await this.#deps.model.getInstance();
            pauseBetweenTokens(model);
            const config = { ...this.#localConfig(generation), stopping_criteria: stopping };
            const withStreamer = (): Config => streamer ? { ...config, streamer: streamer(model) } : config;
            if(!usesTemplate(chat_template, tools, documents)){
                return await model(messages, withStreamer());
            }
            const rendered = await model.tokenizer.apply_chat_template(messages, {
                chat_template, tokenize: false, add_generation_prompt: true, tools: tools ?? [], documents: documents ?? [],
            });
            const output = await model(rendered, withStreamer());
            return [{ generated_text: formatToChatML(output[0].generated_text as string) }];
        }finally{
            this.#writing.delete(stop);
        }
    }

    /** A reply from the model in the browser. */
    chat(messages: PromptMessage[], context: LocalChatContext = {}): Promise<LocalResult> {
        return this.#generate(messages, context);
    }

    /** A reply from the model in the browser, given to `callback` as it is written. */
    streamingChat(messages: PromptMessage[], callback: (text: string) => void, context: LocalChatContext = {}): Promise<LocalResult> {
        const { TextStreamer } = this.#deps.library;
        return this.#generate(messages, context, (model) => new TextStreamer(model.tokenizer, {
            skip_prompt: true,
            callback_function: callback,
        }));
    }

    /** A reply from a server: its text. */
    async rChat(messages: PromptMessage[], remoteOptions: Partial<RemoteChatOptions> | undefined, { tools = null, documents = null, chat_template = null }: ChatContext = {}): Promise<string> {
        const { client, body } = this.#remote(remoteOptions);
        return this.#cancellable(async (signal) => {
            const { content, reasoning_content, reasoning } = (await client.chat({ ...body, messages: renderForServer(messages, chat_template, tools, documents) }, { signal })).choices[0].message;
            // a server that sends the thinking apart: it is the <think> text that everything after this splits, so there is one way to carry it
            const thought = reasoning_content ?? reasoning;
            return (thought ? `${OPEN_TAG}${thought}${CLOSE_TAG}` : '') + (content ?? '');
        }, () => '');
    }

    /** A reply from a server, given to `callback` as it is written; it returns all of it. */
    async rStreamingChat(
        messages: PromptMessage[], callback: (text: string) => void, remoteOptions: Partial<RemoteChatOptions> | undefined,
        { tools = null, documents = null, chat_template = null }: ChatContext = {},
    ): Promise<string> {
        const { client, body } = this.#remote(remoteOptions);
        let out = '';
        // the thinking that a server sends apart is given as the <think> text: the tag that opens goes with the first piece of the thought,
        // and the one that closes with the first piece of the answer after it, so that what is shown is split as the pieces arrive
        let thinking = false;
        const give = (piece: string) => {
            out += piece;
            callback(piece);
        };
        return this.#cancellable(async (signal) => {
            for await(const chunk of client.chatStream({ ...body, messages: renderForServer(messages, chat_template, tools, documents) }, { signal })){
                const delta = chunk.choices?.[0]?.delta;
                const thought = delta?.reasoning_content ?? delta?.reasoning;
                if(thought){
                    give(thinking ? thought : OPEN_TAG + thought);
                    thinking = true;
                }
                const content = delta?.content;
                if(content){
                    give(thinking ? CLOSE_TAG + content : content);
                    thinking = false;
                }
            }
            return out;
        }, () => out);
    }
}
