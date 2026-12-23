import { computed } from 'vue';
import type { useChatBotStore } from '../stores/ChatBotStore';
import type { useKokoroStore } from '../stores/KokoroStore';
import type { useEmbeddingStore } from '../stores/EmbeddingStore';
import type { Channel } from './useListeners';

/** how long the app has to be done with what it is showing before the progress dialog takes the screen */
const LOAD_DELAY = 2000;

export interface ModelLifecycleDeps {
    /** the emitter of the app: it is where the loads are asked for and where the progress dialog is asked for */
    emitter: Channel & { emit(event: string, payload?: unknown): void };
    chatBotStore: ReturnType<typeof useChatBotStore>;
    kokoroStore: ReturnType<typeof useKokoroStore>;
    options: { generateSpeech: boolean };
    embeddingStore: Pick<ReturnType<typeof useEmbeddingStore>, 'requestModelLoad' | 'isReady' | 'isLocal'>;
    /** whether the chat needs an embedding model in the browser: the option is on and there is something to search */
    embeddingsNeeded: () => boolean;
    listen: <E>(channel: Channel, event: string, handler: (payload: E) => void) => void;
    later: (fn: () => void, ms: number) => void;
}

/**
 * Which model the chat and the voice use (the one of the browser or a server), and loading them.
 *
 * Changing to a server resets the model of the browser; changing back loads it again, but only if it was loaded, so the person is
 * not made to download a model that they had not asked for. A load goes through the progress dialog of the app (it asks for
 * `ChatBotWidget#requestMultiProgressBar` and the dialog calls back), a moment after it is asked for.
 */
export function useModelLifecycle({ emitter, chatBotStore, kokoroStore, options, embeddingStore, embeddingsNeeded, listen, later }: ModelLifecycleDeps) {
    const embeddingsMissing = () => embeddingsNeeded() && !embeddingStore.isReady;
    /** green when everything that the chat needs is loaded */
    const isChatBotOnline = computed(() => chatBotStore.hasModelLoaded && !embeddingsMissing());
    // the embeddings are asked for after the chat model: the progress of one load must not close the other's
    let embeddingsWait = false;
    const loadEmbeddings = () => emitter.emit('ChatBotWidget#loadEmbeddingModel');
    /** the chat model is ready */
    const onChatReady = () => {
        if(embeddingsWait){
            embeddingsWait = false;
            if(embeddingsMissing()){
                loadEmbeddings();
            }
        }
    };

    /** the chat: from the browser to a server and back */
    const togglePanelLLM = () => {
        const wasLocal = chatBotStore.isLocal;
        const wasLoaded = chatBotStore.hasModelLoaded;
        if(wasLocal && wasLoaded){
            // reset local model when user changes to remote, asked before the change: a store that is not local ignores it
            chatBotStore.requestReset();
        }
        chatBotStore.isLocal = !wasLocal;
        chatBotStore.saveIsLocal();
        if(!wasLocal && wasLoaded){
            // reload local model when user changes to local
            emitter.emit('ChatBotWidget#loadChatBotModel');
        }
    };

    /** the voice, the same way */
    const togglePanelKokoro = () => {
        const wasLocal = kokoroStore.isLocal;
        const wasLoaded = kokoroStore.hasModelLoaded;
        if(wasLocal && wasLoaded){
            kokoroStore.requestReset();
        }
        kokoroStore.isLocal = !wasLocal;
        kokoroStore.saveIsLocal();
        if(!wasLocal && wasLoaded){
            emitter.emit('ChatBotWidget#loadKokoroModel');
        }
    };

    /** the button of the toolbar: the model of the browser goes through the dialog of the app, a server is only told to load */
    const loadChatBot = () => {
        if(chatBotStore.isLocal){
            if(!chatBotStore.hasModelLoaded){
                emitter.emit('ChatBotWidget#loadChatBotModel');
            }
        }else{
            chatBotStore.requestModelLoad();
        }
        if(!kokoroStore.hasModelLoaded && options.generateSpeech){
            kokoroStore.requestModelLoad();
        }
        embeddingsWait = false;
        if(embeddingsMissing()){
            if(chatBotStore.isLocal && !chatBotStore.hasModelLoaded){
                embeddingsWait = true;
            }else{
                loadEmbeddings();
            }
        }
    };

    /** the app (or the options of a model) asks for a load: `{ force: true }` loads it again over what is cached */
    const listenForLoads = () => {
        const progressFor = (source: string, store: { isLocal: boolean }, title: string, load: (force: boolean) => void) => (e?: { force?: boolean }) => {
            later(() => {
                // a server has nothing to download: it says no progress, and no `finish` that would close the dialog
                if(!store.isLocal){
                    load(e?.force === true);
                    return;
                }
                emitter.emit('ChatBotWidget#requestMultiProgressBar', {
                    status: 'setup',
                    source,
                    title,
                    onLoad: async () => {
                        load(e?.force === true);
                    },
                });
            }, LOAD_DELAY);
        };
        listen(emitter, 'ChatBotWidget#loadChatBotModel', progressFor('chat', chatBotStore, 'downloading or loading chatbot model', (force) => chatBotStore.requestModelLoad(force)));
        listen(emitter, 'ChatBotWidget#loadKokoroModel', progressFor('speech', kokoroStore, 'downloading or loading Kokoro model', (force) => kokoroStore.requestModelLoad(force)));
        listen(emitter, 'ChatBotWidget#loadEmbeddingModel', progressFor('embeddings', embeddingStore, 'downloading or loading embeddings model', (force) => embeddingStore.requestModelLoad(force)));
    };

    return { isChatBotOnline, togglePanelLLM, togglePanelKokoro, loadChatBot, onChatReady, listenForLoads };
}
