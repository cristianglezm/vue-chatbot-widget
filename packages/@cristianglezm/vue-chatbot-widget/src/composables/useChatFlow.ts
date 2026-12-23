import { computed, getCurrentScope, onScopeDispose, reactive, toRaw } from 'vue';
import { splitReasoning } from '../services/reasoning';
import { useChatBotStore } from '../stores/ChatBotStore';
import { useErrorStore } from '../stores/ErrorStore';
import type { ChatContext } from './useRetrieval';

/** What the flow reads of the props of the widget: the tools and documents that the app gives, and the template of the chat. */
export interface ChatFlowProps {
    tools?: unknown[] | null;
    documents?: unknown[] | null;
    chatTemplate?: string | null;
}

export interface ChatFlowDeps {
    props: ChatFlowProps;
    chatBotStore: ReturnType<typeof useChatBotStore>;
    errorStore: ReturnType<typeof useErrorStore>;
    /** the tools and documents that go to the model with a message (see `useRetrieval`). It does not reject. */
    contextFor: (message: string) => Promise<ChatContext>;
}

const NOT_LOADED = 'ChatBot not loaded, please load it by clicking the red dot.';

/**
 * What happens from the moment a message is written until its answer is there: the text in the box, sending it with the tools and
 * documents that are for it, asking for another answer, and the answer that is being streamed.
 *
 * Finding them can take a while (a model to load, texts to embed). A chat that is cleared, or a widget that is taken away,
 * meanwhile asks for nothing.
 *
 * It does not know about audio: the widget says when the answer is done (`finish`) and decides what to do with it.
 */
export function useChatFlow({ props, chatBotStore, errorStore, contextFor }: ChatFlowDeps) {
    const chat = reactive({
        /** the text in the box */
        message: '',
        /** a message was sent and its answer is not done */
        processingMessage: false,
        /** what has streamed of the answer so far */
        pendingMsg: '',
    });
    let gone = false;
    if(getCurrentScope()){
        onScopeDispose(() => { gone = true; });
    }

    // what is being written, split as it arrives: the thought of a model that thinks apart from its answer, and no tag that is cut in the middle
    const pending = computed(() => splitReasoning(chat.pendingMsg, { partial: true }));
    const pendingShown = computed(() => pending.value.content.length > 0 || pending.value.reasoning !== null || pending.value.thinking);
    /** the chat is working on something that the person has to wait for */
    const isChatBusy = computed(() => chat.processingMessage);

    /** the answer is done: the chat is free again */
    const finish = () => {
        chat.processingMessage = false;
        chat.pendingMsg = '';
    };

    // whether what was asked about is still there to be answered
    const isStillAsked = (id: number | undefined) => !gone && chatBotStore.chatHistory.some((m) => m.id === id);

    const sendMessage = async () => {
        if(!chatBotStore.isModelLoaded){
            errorStore.push(NOT_LOADED);
            return;
        }
        if(chat.message.trim().length === 0 || chat.processingMessage){
            return;
        }
        const message = toRaw(chat.message);
        chat.processingMessage = true;
        chat.message = '';
        chatBotStore.addMessage('user', message);
        const asked = chatBotStore.getLastMessage()?.id;
        const context = await contextFor(message);
        if(!isStillAsked(asked)){
            finish();
            return;
        }
        chatBotStore.requestStreamingChat({ chat_template: props.chatTemplate, ...context });
    };

    const regenerate = async (id: number) => {
        if(!chatBotStore.isModelLoaded){
            errorStore.push(NOT_LOADED);
            return;
        }
        if(chat.processingMessage){
            return;
        }
        chat.processingMessage = true;
        // what the person asked, to find the tools and documents of it again
        const before = chatBotStore.chatHistory.filter((m) => m.id < id && m.role === 'user').at(-1);
        const context = await contextFor(before?.content ?? '');
        if(!isStillAsked(id)){
            finish();
            return;
        }
        chatBotStore.requestRegenerate(id, { chat_template: props.chatTemplate, ...context });
    };

    /** a piece of the answer streamed in: what streams while nothing was asked is ignored */
    const onStream = (piece: string) => {
        if(chat.processingMessage){
            chat.pendingMsg += piece;
        }
    };

    return { chat, pending, pendingShown, isChatBusy, sendMessage, regenerate, onStream, finish };
}
