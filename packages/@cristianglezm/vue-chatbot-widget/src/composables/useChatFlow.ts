import { computed, reactive, toRaw } from 'vue';
import { splitReasoning } from '../services/reasoning';
import { useChatBotStore } from '../stores/ChatBotStore';
import { useErrorStore } from '../stores/ErrorStore';
import { useVectorStore } from '../stores/vectorStore';

/** What the flow reads of the props of the widget: the tools and documents that the app gives, and the template of the chat. */
export interface ChatFlowProps {
    tools?: unknown[] | null;
    documents?: unknown[] | null;
    chatTemplate?: string | null;
}

/** What the flow reads of the options of the widget. */
export interface ChatFlowOptions {
    useEmbeddings: boolean;
    threshold: number;
}

export interface ChatFlowDeps {
    props: ChatFlowProps;
    options: ChatFlowOptions;
    chatBotStore: ReturnType<typeof useChatBotStore>;
    vectorStore: ReturnType<typeof useVectorStore>;
    errorStore: ReturnType<typeof useErrorStore>;
}

const NOT_LOADED = 'ChatBot not loaded, please load it by clicking the red dot.';

/**
 * What happens from the moment a message is written until its answer is there: the text in the box, sending it (embedding it first
 * when the option is on), asking for another answer, and the answer that is being streamed.
 *
 * The embeddings of the tools and documents are computed before the first message is sent and again when the model changes. With
 * nothing to compute nothing is asked and nothing is said. Embeddings that do not match the stored ones cannot be compared: every
 * tool and document is used, the error is said, and they are computed again at the next send.
 *
 * It does not know about audio: the widget says when the answer is done (`finish`) and decides what to do with it.
 */
export function useChatFlow({ props, options, chatBotStore, vectorStore, errorStore }: ChatFlowDeps) {
    const chat = reactive({
        /** the text in the box */
        message: '',
        /** a message was sent and its answer is not done */
        processingMessage: false,
        /** the embeddings of the tools and documents were asked for (and may be still coming) */
        computedEmbeddings: false,
        /** how many of them are still to come */
        pendingEmbeddings: 0,
        /** what has streamed of the answer so far */
        pendingMsg: '',
    });

    // what is being written, split as it arrives: the thought of a model that thinks apart from its answer, and no tag that is cut in the middle
    const pending = computed(() => splitReasoning(chat.pendingMsg, { partial: true }));
    const pendingShown = computed(() => pending.value.content.length > 0 || pending.value.reasoning !== null || pending.value.thinking);
    /** the chat is working on something that the person has to wait for */
    const isChatBusy = computed(() => chat.processingMessage || chat.pendingEmbeddings > 0);

    /** they are computed again at the next send, because what was computed is of another model */
    const forgetEmbeddings = () => {
        chat.computedEmbeddings = false;
    };

    // the tools and documents that are close to the embeddings of a message. Embeddings of another size than the stored ones (another
    // model made them) cannot be compared: every tool and document is used, the error is said, and they are computed again at the next send
    const retrieveFor = (embeddings: number[]) => {
        try{
            return {
                tools: props.tools ? vectorStore.retrieveTools(embeddings, options.threshold) : null,
                documents: props.documents ? vectorStore.retrieveDocuments(embeddings, options.threshold) : null,
            };
        }catch(_){
            errorStore.push('The embeddings of the message do not match the ones of the tools and documents (another model made them). Every tool and document is used, and the embeddings will be computed again.');
            forgetEmbeddings();
            return {
                tools: props.tools ? vectorStore.getTools : null,
                documents: props.documents ? vectorStore.documentsKeys() : null,
            };
        }
    };

    const computeEmbeddings = () => {
        if(options.useEmbeddings && !chat.computedEmbeddings){
            chat.computedEmbeddings = true;
            const tools = vectorStore.toolsKeys();
            const documents = vectorStore.documentsKeys();
            if(tools.length === 0 && documents.length === 0){
                // nothing to compute: nothing to ask, nothing to say, and nobody waits
                return;
            }
            if(tools.length){
                chatBotStore.requestEmbeddings('tool', tools);
            }
            if(documents.length){
                chatBotStore.requestEmbeddings('document', documents);
            }
            chat.pendingEmbeddings = vectorStore.getLength;
            chatBotStore.addMessage('info', 'I am computing the embeddings, please wait.');
        }
    };

    const sendMessage = () => {
        if(!chatBotStore.isModelLoaded){
            errorStore.push(NOT_LOADED);
            return;
        }
        if(chat.message.trim().length === 0 || chat.processingMessage){
            return;
        }
        if(!chat.computedEmbeddings && options.useEmbeddings){
            computeEmbeddings();
            if(chat.pendingEmbeddings > 0){
                // the message waits in the box until they are computed; with nothing to compute it is sent now
                return;
            }
        }
        chat.processingMessage = true;
        chatBotStore.addMessage('user', toRaw(chat.message));
        // with nothing to retrieve from there is nothing to gain from embedding the message
        if(options.useEmbeddings && vectorStore.getLength > 0){
            chatBotStore.requestEmbeddings('user', [chat.message]);
        }else{
            chatBotStore.requestStreamingChat({
                chat_template: props.chatTemplate,
                tools: props.tools ? vectorStore.getTools : null,
                documents: props.documents ? vectorStore.documentsKeys() : null,
            });
        }
        chat.message = '';
    };

    const regenerate = (id: number) => {
        if(!chatBotStore.isModelLoaded){
            errorStore.push(NOT_LOADED);
            return;
        }
        if(chat.processingMessage){
            return;
        }
        chat.processingMessage = true;
        const messageBefore = (id: number) => {
            let previous = null;
            for(const m of chatBotStore.chatHistory){
                if(id === m.id){
                    return previous;
                }
                previous = m;
            }
            return previous;
        };
        const message = messageBefore(id);
        let tools = props.tools ? vectorStore.getTools : null;
        let documents = props.documents ? vectorStore.documentsKeys() : null;
        if(options.useEmbeddings && message && message.embeddings){
            ({ tools, documents } = retrieveFor(message.embeddings));
        }
        chatBotStore.requestRegenerate(id, {
            chat_template: props.chatTemplate,
            tools,
            documents,
        });
    };

    /** the embeddings of the message arrived: the answer is asked for with the tools and documents that are close to it */
    const onUserEmbeddings = (e: { embeddings: number[] }) => {
        const { tools, documents } = retrieveFor(e.embeddings);
        chatBotStore.requestStreamingChat({
            chat_template: props.chatTemplate,
            tools,
            documents,
        });
        const lastMessage = chatBotStore.getLastMessage();
        lastMessage.embeddings = e.embeddings;
    };
    const onDocumentEmbeddings = (e: { text: string; embeddings: number[] }) => {
        vectorStore.addDocumentEmbeddings(e.text, e.embeddings);
        --chat.pendingEmbeddings;
    };
    const onToolEmbeddings = (e: { text: string; embeddings: number[] }) => {
        vectorStore.addToolEmbeddings(e.text, e.embeddings);
        --chat.pendingEmbeddings;
    };
    /** a piece of the answer streamed in: what streams while nothing was asked is ignored */
    const onStream = (piece: string) => {
        if(chat.processingMessage){
            chat.pendingMsg += piece;
        }
    };
    /** the answer is done: the chat is free again */
    const finish = () => {
        chat.processingMessage = false;
        chat.pendingMsg = '';
    };

    return {
        chat, pending, pendingShown, isChatBusy,
        sendMessage, regenerate, computeEmbeddings, forgetEmbeddings,
        onUserEmbeddings, onDocumentEmbeddings, onToolEmbeddings, onStream, finish,
    };
}
