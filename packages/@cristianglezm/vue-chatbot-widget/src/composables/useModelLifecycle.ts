import { computed } from 'vue';
import type { useChatBotStore } from '../stores/ChatBotStore';
import type { useKokoroStore } from '../stores/KokoroStore';
import type { Channel } from './useListeners';

/** how long the app has to be done with what it is showing before the progress dialog takes the screen */
const LOAD_DELAY = 2000;

export interface ModelLifecycleDeps {
    /** the emitter of the app: it is where the loads are asked for and where the progress dialog is asked for */
    emitter: Channel & { emit(event: string, payload?: unknown): void };
    chatBotStore: ReturnType<typeof useChatBotStore>;
    kokoroStore: ReturnType<typeof useKokoroStore>;
    options: { generateSpeech: boolean };
    /** the embeddings of the tools and documents are made by the model that is loaded: they are asked for again with a remote one */
    computeEmbeddings: () => void;
    /** and they are forgotten when the model that made them goes */
    forgetEmbeddings: () => void;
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
export function useModelLifecycle({ emitter, chatBotStore, kokoroStore, options, computeEmbeddings, forgetEmbeddings, listen, later }: ModelLifecycleDeps) {
    const isChatBotOnline = computed(() => chatBotStore.hasModelLoaded);

    /** the chat: from the browser to a server and back */
    const togglePanelLLM = () => {
        const wasLocal = chatBotStore.isLocal;
        const wasLoaded = chatBotStore.hasModelLoaded;
        if(wasLocal && wasLoaded){
            forgetEmbeddings();
            // reset local model when user changes to remote, asked before the change: a store that is not local ignores it
            chatBotStore.requestReset();
        }
        chatBotStore.isLocal = !wasLocal;
        chatBotStore.saveIsLocal();
        if(!wasLocal && wasLoaded){
            forgetEmbeddings();
            // reload local model when user changes to local
            emitter.emit('ChatBotWidget#loadChatBotModel');
        }
    };

    /** the voice, the same way (it has no embeddings) */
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
            computeEmbeddings();
        }
        if(!kokoroStore.hasModelLoaded && options.generateSpeech){
            kokoroStore.requestModelLoad();
        }
    };

    /** the app (or the options of a model) asks for a load: `{ force: true }` loads it again over what is cached */
    const listenForLoads = () => {
        const progressFor = (title: string, load: (force: boolean) => void) => (e?: { force?: boolean }) => {
            later(() => {
                emitter.emit('ChatBotWidget#requestMultiProgressBar', {
                    status: 'setup',
                    title,
                    onLoad: async () => {
                        load(e?.force === true);
                    },
                });
            }, LOAD_DELAY);
        };
        listen(emitter, 'ChatBotWidget#loadChatBotModel', progressFor('downloading or loading chatbot model', (force) => chatBotStore.requestModelLoad(force)));
        listen(emitter, 'ChatBotWidget#loadKokoroModel', progressFor('downloading or loading Kokoro model', (force) => kokoroStore.requestModelLoad(force)));
    };

    return { isChatBotOnline, togglePanelLLM, togglePanelKokoro, loadChatBot, listenForLoads };
}
