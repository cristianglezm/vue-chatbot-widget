import { createPinia } from 'pinia';

import { SettingsRepository, registerSettings } from './repositories/storage';
import { registerModels } from './services/modelCatalog';
import type { ChatModelEntry } from './protocol/types';
import { useChatBotStore } from './stores/ChatBotStore';
import { useEmbeddingStore } from './stores/EmbeddingStore';
import { useErrorStore } from './stores/ErrorStore';
import { useKokoroStore } from './stores/KokoroStore';
import { useVectorStore } from './stores/vectorStore';

/**
 * Builds a worker. The library does not bundle its workers (they pull in onnxruntime, ~20 MB of wasm),
 * your bundler builds them: import the worker with `?worker` and wrap it in a function.
 *
 * ```ts
 * import ChatBotWorker from '@cristianglezm/vue-chatbot-widget/workers/chatbot.worker?worker';
 * const workers = { chatbot: () => new ChatBotWorker() };
 * ```
 */
export type WorkerFactory = () => Worker;

export interface ChatBotWorkers {
    /** needed to chat, local or remote. */
    chatbot?: WorkerFactory;
    /** needed for text to speech, local or remote. */
    kokoro?: WorkerFactory;
    /** makes the vectors of the tools and documents with a model of their own. The widget does not ask it for any yet. */
    embeddings?: WorkerFactory;
}

export interface ChatBotPluginOptions {
    pinia?: ReturnType<typeof createPinia>;
    workers?: ChatBotWorkers;
    /**
     * What the keys of the saved settings begin with (`FlowerEvolver`, the keys that the widget has always had). An app that has its
     * own settings picks its own, so that two apps on a page do not share them. It is read when the stores are made: a pinia that
     * already has them keeps the keys they were made with.
     */
    storagePrefix?: string;
    /**
     * The models that the person can choose for the chat on the Hugging Face host (a select, on the local host the model is typed). The base
     * selection of small models for the web if not given (`BASE_CHAT_MODELS`, which can be extended); an empty list keeps the model fixed.
     * Choosing a model applies its `dtype` and its `generation` (max tokens, sampling). The first is the one the widget starts with.
     */
    models?: ChatModelEntry[];
}

export const initStores = (options: ChatBotPluginOptions = {}) => {
    if(!options.pinia){
        options.pinia = createPinia();
    }
    registerSettings(options.pinia, new SettingsRepository({ prefix: options.storagePrefix }));
    registerModels(options.pinia, options.models);
    // @ts-ignore
    useErrorStore(options.pinia);
    // @ts-ignore
    const chatbot = useChatBotStore(options.pinia);
    // @ts-ignore
    useVectorStore(options.pinia);
    // @ts-ignore
    const kokoro = useKokoroStore(options.pinia);
    // @ts-ignore
    const embeddings = useEmbeddingStore(options.pinia);
    if(options.workers?.chatbot){
        chatbot.registerWorker(options.workers.chatbot);
    }
    if(options.workers?.kokoro){
        kokoro.registerWorker(options.workers.kokoro);
    }
    if(options.workers?.embeddings){
        embeddings.registerWorker(options.workers.embeddings);
    }
    return options.pinia;
};
