/**
 * How a model is asked to generate, in one vocabulary for the models in the browser and for the servers. The names are the wire
 * names of llama.cpp's server and of the OpenAI API, because most of the options are theirs. Each backend takes a part of them:
 * what it cannot take is not sent, and the panel shows it as not available there.
 *
 * Which options the browser takes was read in transformers.js 3.8.1 (its GenerationConfig and the warpers that exist): it applies
 * `max_new_tokens`, `temperature`, `top_k`, `top_p` and `repetition_penalty`, and has no `min_p`, no seed, no stop strings and no
 * presence or frequency penalty. tests/generation.library.test.ts fails when an upgrade changes that, so that this table is read again.
 */

/** Where a request goes: a model that runs in the browser, any server with the OpenAI API, or llama.cpp's server. */
export type Backend = 'local' | 'openai' | 'llamacpp';

export interface GenerationOptions {
    /** The most tokens that are generated. */
    max_tokens?: number;
    /** 0 is greedy (always the likeliest token); above it the answers vary. */
    temperature?: number;
    /** Only the k likeliest tokens are considered; 0 is no limit. */
    top_k?: number;
    /** Only the likeliest tokens whose chances add up to p are considered; 1 is no limit. */
    top_p?: number;
    /** Tokens less likely than min_p times the likeliest one are not considered; 0 is no limit. */
    min_p?: number;
    /** Above 1 a token that was already used is less likely; 1 is no penalty. */
    repeat_penalty?: number;
    /** A token that was used at all is less likely (a fixed amount). */
    presence_penalty?: number;
    /** A token that was used is less likely, the more it was used. */
    frequency_penalty?: number;
    /** The same seed gives the same answer; below 0 is a random one. */
    seed?: number;
    /** Generation ends when one of these appears. */
    stop?: string[];
}

/** The kinds of server a remote model can be: what the widget assumed before it was a setting is `llamacpp`. */
export type ServerKind = Exclude<Backend, 'local'>;
export const SERVER_KINDS = ['openai', 'llamacpp'] as const satisfies readonly ServerKind[];

/** The kind that a saved value is: an older save has none and a corrupt one can be anything, and both are llama.cpp. */
export const toServerKind = (value: unknown): ServerKind =>
    (SERVER_KINDS as readonly unknown[]).includes(value) ? (value as ServerKind) : 'llamacpp';

export type GenerationKey = keyof GenerationOptions;

export type OptionGroup = 'basic' | 'penalties' | 'output';

export interface OptionDef {
    key: GenerationKey;
    label: string;
    tooltip: string;
    type: 'int' | 'float' | 'list';
    min?: number;
    max?: number;
    step?: number;
    group: OptionGroup;
    /** The backends that take it. */
    backends: readonly Backend[];
}

const ALL: readonly Backend[] = ['local', 'openai', 'llamacpp'];
const SERVERS: readonly Backend[] = ['openai', 'llamacpp'];

/** Every option, in the order that a panel shows them. */
export const GENERATION_OPTIONS = [
    { key: 'max_tokens', label: 'Max tokens', tooltip: 'The most tokens that the model generates in an answer.', type: 'int', min: 1, max: 131072, step: 1, group: 'basic', backends: ALL },
    { key: 'temperature', label: 'Temperature', tooltip: '0 always takes the likeliest token (the same answer each time); higher values vary more.', type: 'float', min: 0, max: 5, step: 0.05, group: 'basic', backends: ALL },
    { key: 'top_k', label: 'Top K', tooltip: 'Only the K likeliest tokens are considered. 0 turns it off.', type: 'int', min: 0, max: 1000, step: 1, group: 'basic', backends: ['local', 'llamacpp'] },
    { key: 'top_p', label: 'Top P', tooltip: 'Only the likeliest tokens whose chances add up to P are considered. 1 turns it off.', type: 'float', min: 0, max: 1, step: 0.01, group: 'basic', backends: ALL },
    { key: 'min_p', label: 'Min P', tooltip: 'Tokens less than this fraction as likely as the likeliest one are not considered. 0 turns it off.', type: 'float', min: 0, max: 1, step: 0.01, group: 'basic', backends: ['llamacpp'] },
    { key: 'repeat_penalty', label: 'Repeat penalty', tooltip: 'Above 1 a token that was already used is less likely. 1 turns it off.', type: 'float', min: 0, max: 2, step: 0.01, group: 'penalties', backends: ['local', 'llamacpp'] },
    { key: 'presence_penalty', label: 'Presence penalty', tooltip: 'A token that was used at all is less likely, by a fixed amount.', type: 'float', min: -2, max: 2, step: 0.01, group: 'penalties', backends: SERVERS },
    { key: 'frequency_penalty', label: 'Frequency penalty', tooltip: 'A token that was used is less likely, the more it was used.', type: 'float', min: -2, max: 2, step: 0.01, group: 'penalties', backends: SERVERS },
    { key: 'seed', label: 'Seed', tooltip: 'The same seed gives the same answer. Below 0 is a random one.', type: 'int', min: -1, max: 4294967295, step: 1, group: 'output', backends: SERVERS },
    { key: 'stop', label: 'Stop', tooltip: 'Generation ends when one of these texts appears.', type: 'list', group: 'output', backends: SERVERS },
] as const satisfies readonly OptionDef[];

/**
 * What each backend starts with. A model in the browser starts **greedy** (temperature 0 and 256 tokens), which is what it was
 * hard-coded to do before it had options, and what a model trained to call tools needs; the servers start with their own defaults.
 */
export const GENERATION_DEFAULTS = {
    local: { max_tokens: 256, temperature: 0, top_k: 50, top_p: 1, repeat_penalty: 1 },
    llamacpp: {
        max_tokens: 256, temperature: 0.8, top_k: 40, top_p: 0.95, min_p: 0.05, repeat_penalty: 1,
        presence_penalty: 0, frequency_penalty: 0, seed: -1,
    },
    openai: { max_tokens: 256, temperature: 1, top_p: 1, presence_penalty: 0, frequency_penalty: 0, seed: -1 },
} as const satisfies Record<Backend, GenerationOptions>;

/** The options that a backend takes. */
export const supportedOptions = (backend: Backend): GenerationKey[] =>
    GENERATION_OPTIONS.filter((o) => (o.backends as readonly Backend[]).includes(backend)).map((o) => o.key);

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * What a model in the browser is given to generate with (the `generation_config` of transformers.js). It samples when the
 * temperature is above 0 and is greedy otherwise, and then it is not given the sampling options, which it would warn about.
 */
export const toLocalConfig = (options: GenerationOptions): Record<string, number | boolean> => {
    const config: Record<string, number | boolean> = {};
    if(isNumber(options.max_tokens)) { config.max_new_tokens = options.max_tokens; }
    const sampling = isNumber(options.temperature) && options.temperature > 0;
    config.do_sample = sampling;
    if(sampling) {
        config.temperature = options.temperature as number;
        if(isNumber(options.top_k)) { config.top_k = options.top_k; }
        if(isNumber(options.top_p)) { config.top_p = options.top_p; }
    }
    // 1 is no penalty: it is not given, so that the default is exactly what a model without options did
    if(isNumber(options.repeat_penalty) && options.repeat_penalty !== 1) { config.repetition_penalty = options.repeat_penalty; }
    return config;
};

/**
 * What goes in the body of a request to a server: the options that the backend takes and that are set. A value of 0, an empty
 * text and `false` are values; a missing one, an empty list of stop texts and a seed below 0 (a random one) are not sent.
 */
export const toRemoteBody = (options: GenerationOptions, backend: Exclude<Backend, 'local'>): Record<string, number | string[]> => {
    const body: Record<string, number | string[]> = {};
    for(const key of supportedOptions(backend)) {
        const value = options[key];
        if(key === 'stop') {
            if(Array.isArray(value) && value.length > 0) { body.stop = [...value]; }
        } else if(isNumber(value) && !(key === 'seed' && value < 0)) {
            body[key] = value;
        }
    }
    return body;
};
