/**
 * The shapes that the main thread and the workers share. Nothing here has logic: it says what travels.
 * The names are the ones on the wire, which is why `api_key`, `top_k` and `chat_template` are not camel case.
 */

import type { GenerationOptions, ServerKind } from './generation';

/** What a person says (`user`), what the model says (`assistant`) and the instructions (`system`). The `info` messages
 * of the widget are for the person only and never reach a worker. */
export type Role = 'system' | 'user' | 'assistant';

/** A message as the model gets it: the role and the text, nothing else. */
export interface WireMessage {
    role: Role;
    content: string;
}

/** One parameter of a tool, as the application describes it. */
export interface ToolParameter {
    type: string;
    description?: string;
    required?: boolean;
    enum?: string[];
}

/** A function that the application lets the model call. */
export interface Tool {
    name: string;
    description: string;
    parameters?: Record<string, ToolParameter>;
}

/** A page of the application's help that the model can ask for by its title. */
export interface ChatDocument {
    title: string;
    content: string;
}

/**
 * A tool as it goes to the model: what the application gave (a `Tool`) is passed on as it is, and the only thing that the widget
 * itself relies on is its `description`, which is what the embeddings of the tools are made of.
 */
export type WireTool = Partial<Tool> & { description: string };

/** How a local model is loaded. `host` is where its files come from (`huggingface`, or `localhost` for the files of the application). */
export interface ModelOptions {
    host: string;
    model: string;
    device: string;
    dtype: string;
}

/** A local voice also says which voice it speaks with. */
export interface SpeechModelOptions extends ModelOptions {
    voice: string;
    /** the language of the text, for a voice model that speaks several (Supertonic): `en` when not said */
    language?: string;
}

/** The server of a remote chat model (llama.cpp's, OpenAI's, ...) and how it is asked to sample. */
/**
 * A model that the person can choose on the Hugging Face host, as the app lists it. `dtype` and `generation` are what suits that model: its
 * files exist only in some dtypes, and a model that thinks needs room to think and sampling instead of greedy decoding.
 * Choosing the model applies them.
 */
export interface ChatModelEntry {
    /** The id on Hugging Face (`onnx-community/Qwen3-0.6B-ONNX`). */
    id: string;
    /** What the person reads (the id if there is none). */
    label?: string;
    dtype?: string;
    /** How the model in the browser generates with this model: over greedy decoding and 256 tokens, which is what it does without. */
    generation?: Partial<GenerationOptions>;
    /** `false`: files cannot be added while this model is the chosen one */
    uploads?: boolean;
}

export interface RemoteChatOptions extends GenerationOptions {
    url: string;
    api_key: string;
    model: string;
    /** What the server is, which says what it is sent. An older save has none: it is llama.cpp. */
    kind?: ServerKind;
}

/** The server of a remote voice. */
export interface RemoteSpeechOptions {
    url: string;
    api_key: string;
    model: string;
    voice: string;
}

/**
 * What the progress modal is told while a model downloads: a file starts (`init`), moves (`update`) or everything ends (`finish`),
 * also when the load failed.
 */
export type ProgressEvent =
    | { status: 'init'; name: string; progress: number; total: number }
    | { status: 'update'; name: string; progress: number }
    | { status: 'finish' };
