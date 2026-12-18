import { PREPROCESSING_VERSION, type EmbeddingConfig } from './embeddingConfig';

/** A model that can make the vectors, as the widget offers it: what it is, how it is used, and where to start with its scores. */
export interface EmbeddingModelPreset {
    id: string;
    label: string;
    /** what its vectors are: everything of the configuration that is the same wherever it runs */
    config: Omit<EmbeddingConfig, 'source'>;
    /** where to start cutting the scores of this model (see {@link EmbeddingModelPreset} users: it has to be measured) */
    threshold: number;
    /** the longest text that it reads, in tokens: a longer one is cut, so a chunk is shorter */
    maxTokens: number;
}

/**
 * The model that the widget starts with: the smallest that reads the languages of the people who use it (the questions are in
 * English and in Spanish, and an English-only model is smaller and does not).
 *
 * It is trained with "query: " and "passage: " before the texts, makes 384 numbers and is used with mean pooling and normalization.
 *
 * Its scores are not those of the chat model that the widget used before: its authors say that they are around 0.7 to 1.0 for
 * any pair of texts, also unrelated ones (a low temperature in training), so the 0.8 that the widget has always cut at lets a lot
 * through. It is the value to start with and it is to be measured on the tools and documents that are really used.
 * `dtype` is the quantized weights; whether this repository has that file is found out when it is loaded.
 */
export const MULTILINGUAL_E5_SMALL: EmbeddingModelPreset = {
    id: 'Xenova/multilingual-e5-small',
    label: 'Multilingual E5 small',
    config: {
        model: 'Xenova/multilingual-e5-small',
        dtype: 'q8',
        pooling: 'mean',
        normalize: true,
        dimensions: 384,
        queryPrefix: 'query: ',
        documentPrefix: 'passage: ',
        preprocessing: PREPROCESSING_VERSION,
    },
    threshold: 0.8,
    maxTokens: 512,
};

export const DEFAULT_EMBEDDING_MODEL = MULTILINGUAL_E5_SMALL;

/** The configuration of a model in a place: `local` for the browser, or the address of a server. */
export const embeddingConfigFor = (preset: EmbeddingModelPreset, source = 'local'): EmbeddingConfig => ({ ...preset.config, source });
