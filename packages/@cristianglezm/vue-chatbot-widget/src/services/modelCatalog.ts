import { supportedOptions } from '../protocol/generation';
import type { GenerationKey, GenerationOptions } from '../protocol/generation';
import type { ChatModelEntry } from '../protocol/types';

/** The dtypes that a model can have its files in. */
export const CHAT_DTYPES = ['fp32', 'fp16', 'q8', 'int8', 'uint8', 'q4', 'q4f16', 'bnb4'] as const;

/**
 * The small models for the web that the widget offers when the app gives no list. The first is the one that the widget has always started
 * with. Qwen3 thinks: its model card says sampling with a temperature of 0.6, top p 0.95 and top k 20, and not greedy decoding, which makes
 * it repeat; and the 256 tokens of the default are spent on the thought before the answer begins. When the trained agent exists it is the
 * first of the list (or of the list of the app).
 */
export const BASE_CHAT_MODELS: readonly ChatModelEntry[] = [
    { id: 'HuggingFaceTB/SmolLM2-135M-Instruct', label: 'SmolLM2 135M (default)', dtype: 'q4' },
    {
        // q4 aborts in the wasm runtime on the CPU (reported on 10 Dec, "Aborted()" while loading); q8 loads
        id: 'onnx-community/Qwen3-0.6B-ONNX', label: 'Qwen3 0.6B (thinks)', dtype: 'q8',
        generation: { max_tokens: 2048, temperature: 0.6, top_p: 0.95, top_k: 20 },
    },
];

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

// the generation options of an entry that the browser takes and that are numbers; what is not usable is left out
const cleanGeneration = (value: unknown): Partial<GenerationOptions> | undefined => {
    if(typeof value !== 'object' || value === null){
        return undefined;
    }
    const allowed = new Set<string>(supportedOptions('local'));
    const kept: Partial<Record<GenerationKey, number>> = {};
    for(const [key, option] of Object.entries(value)){
        if(allowed.has(key) && typeof option === 'number' && Number.isFinite(option)){
            kept[key as GenerationKey] = option;
        }
    }
    // the options that the browser takes are all numbers: what is kept is a Partial of them
    return Object.keys(kept).length > 0 ? kept as Partial<GenerationOptions> : undefined;
};

/**
 * What an app gives as its list, as a list that can be used: an entry needs a text id (without the spaces around it), a model is there once
 * (the first), and what is not usable of an entry (a label that is not text, a dtype that does not exist, a generation option that is not a
 * number or that the browser does not take) is left out and the rest of it kept. It does not change what it was given.
 */
export const cleanModels = (models: readonly unknown[]): ChatModelEntry[] => {
    const seen = new Set<string>();
    const clean: ChatModelEntry[] = [];
    for(const entry of models){
        if(typeof entry !== 'object' || entry === null || !isText((entry as ChatModelEntry).id)){
            continue;
        }
        const { id: given, label, dtype, generation, uploads } = entry as Record<string, unknown>;
        const id = (given as string).trim();
        if(seen.has(id)){
            continue;
        }
        seen.add(id);
        const generationOptions = cleanGeneration(generation);
        clean.push({
            id,
            ...(isText(label) ? { label } : {}),
            ...(typeof dtype === 'string' && (CHAT_DTYPES as readonly string[]).includes(dtype) ? { dtype } : {}),
            ...(generationOptions ? { generation: generationOptions } : {}),
            ...(uploads === false ? { uploads: false } : {}),
        });
    }
    return clean;
};

const copy = (models: readonly ChatModelEntry[]): ChatModelEntry[] => structuredClone(models) as ChatModelEntry[];

// each pinia has the list of the app that made it; one that was never given one has the base selection
const registered = new WeakMap<object, ChatModelEntry[]>();

/**
 * Gives the stores of `pinia` the list of models of the app, before they are made. A list is an array, and it can be empty (the model is
 * then fixed, as it was before there were lists); anything else is no list, and the base selection stays.
 */
export const registerModels = (pinia: object, models: unknown): void => {
    if(Array.isArray(models)){
        registered.set(pinia, cleanModels(models));
    }
};

/** The models of `pinia`: the list of the app or the base selection, a copy each time. */
export const modelsFor = (pinia: object | null | undefined): ChatModelEntry[] =>
    copy((pinia && registered.get(pinia)) || BASE_CHAT_MODELS);

/** The model that the hub starts with: the first of the list, or `fallback` when there is none. */
export const defaultModelId = (models: readonly ChatModelEntry[], fallback: string): string => models[0]?.id ?? fallback;
