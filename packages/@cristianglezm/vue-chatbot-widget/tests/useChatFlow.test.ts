import { describe, it, expect, vi } from 'vitest';
import { useChatFlow } from '../src/composables/useChatFlow';

// the stores are what the flow talks to: fakes that say what they were asked
const make = ({ tools = [{ name: 't' }] as unknown[] | null, documents = ['d'] as unknown[] | null, useEmbeddings = false, length = 2, loaded = true } = {}) => {
    const history: { id: number; role: string; content: string; embeddings?: number[] }[] = [];
    const chatBotStore = {
        isModelLoaded: loaded,
        chatHistory: history,
        addMessage: vi.fn((role: string, content: string) => { history.push({ id: history.length + 1, role, content }); }),
        getLastMessage: () => history[history.length - 1],
        requestEmbeddings: vi.fn(),
        requestStreamingChat: vi.fn(),
        requestRegenerate: vi.fn(),
    };
    const vectorStore = {
        getLength: length,
        getTools: [{ name: 'all tools' }],
        documentsKeys: vi.fn(() => ['all documents']),
        toolsKeys: vi.fn(() => ['a tool']),
        retrieveTools: vi.fn(() => [{ name: 'close tool' }]),
        retrieveDocuments: vi.fn(() => ['close document']),
        addToolEmbeddings: vi.fn(),
        addDocumentEmbeddings: vi.fn(),
    };
    const errorStore = { push: vi.fn() };
    const props = { tools, documents, chatTemplate: 'the template' };
    const options = { useEmbeddings, threshold: 0.8 };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const flow = useChatFlow({ props, options, chatBotStore: chatBotStore as any, vectorStore: vectorStore as any, errorStore: errorStore as any });
    return { flow, chatBotStore, vectorStore, errorStore, history, options };
};

describe('useChatFlow', () => {
    describe('sending', () => {
        it('says when the model is not loaded, and sends nothing', () => {
            const { flow, chatBotStore, errorStore } = make({ loaded: false });
            flow.chat.message = 'hi';
            flow.sendMessage();
            expect(errorStore.push).toHaveBeenCalledWith('ChatBot not loaded, please load it by clicking the red dot.');
            expect(chatBotStore.addMessage).not.toHaveBeenCalled();
            expect(flow.chat.message).toBe('hi');
        });

        it('ignores an empty message and one of spaces', () => {
            const { flow, chatBotStore } = make();
            for(const text of ['', '   \n']){
                flow.chat.message = text;
                flow.sendMessage();
            }
            expect(chatBotStore.addMessage).not.toHaveBeenCalled();
        });

        it('sends once: while an answer is awaited another message is not sent', () => {
            const { flow, chatBotStore } = make();
            flow.chat.message = 'one';
            flow.sendMessage();
            flow.chat.message = 'two';
            flow.sendMessage();
            expect(chatBotStore.requestStreamingChat).toHaveBeenCalledTimes(1);
            expect(chatBotStore.addMessage).toHaveBeenCalledTimes(1);
            expect(flow.chat.message).toBe('two');
            expect(flow.isChatBusy.value).toBe(true);
        });

        it('asks with the template, and with every tool and document when there are no embeddings', () => {
            const { flow, chatBotStore, vectorStore } = make();
            flow.chat.message = 'hi';
            flow.sendMessage();
            expect(chatBotStore.requestStreamingChat).toHaveBeenCalledWith({ chat_template: 'the template', tools: vectorStore.getTools, documents: ['all documents'] });
            expect(flow.chat.message).toBe('');
        });

        it('asks for no tools or documents that the app did not give', () => {
            const { flow, chatBotStore } = make({ tools: null, documents: null });
            flow.chat.message = 'hi';
            flow.sendMessage();
            expect(chatBotStore.requestStreamingChat).toHaveBeenCalledWith({ chat_template: 'the template', tools: null, documents: null });
        });
    });

    describe('the answer', () => {
        it('is asked for with the template and what is close to the message, once its embeddings are there', () => {
            const { flow, chatBotStore, vectorStore, history } = make({ useEmbeddings: true });
            history.push({ id: 1, role: 'user', content: 'hi' });
            flow.onUserEmbeddings({ embeddings: [1, 0] });
            expect(chatBotStore.requestStreamingChat).toHaveBeenCalledWith({ chat_template: 'the template', tools: [{ name: 'close tool' }], documents: ['close document'] });
            expect(history[0].embeddings).toEqual([1, 0]);
            expect(vectorStore.retrieveTools).toHaveBeenCalledWith([1, 0], 0.8);
            expect(vectorStore.retrieveDocuments).toHaveBeenCalledWith([1, 0], 0.8);
        });

        it('is asked for again with the template and what is close to the message before it', () => {
            const { flow, chatBotStore, history } = make({ useEmbeddings: true });
            history.push({ id: 1, role: 'user', content: 'hi', embeddings: [1, 0] }, { id: 2, role: 'assistant', content: 'hello' });
            flow.regenerate(2);
            expect(chatBotStore.requestRegenerate).toHaveBeenCalledWith(2, { chat_template: 'the template', tools: [{ name: 'close tool' }], documents: ['close document'] });
        });

        it('is asked for again with every tool when the message has no embeddings, or they are off', () => {
            const { flow, chatBotStore, vectorStore, history } = make({ useEmbeddings: true });
            history.push({ id: 1, role: 'user', content: 'hi' }, { id: 2, role: 'assistant', content: 'hello' });
            flow.regenerate(2);
            expect(chatBotStore.requestRegenerate).toHaveBeenCalledWith(2, { chat_template: 'the template', tools: vectorStore.getTools, documents: ['all documents'] });
        });

        it('takes the last message as the one before when the one to redo is not there', () => {
            const { flow, vectorStore, history } = make({ useEmbeddings: true });
            history.push({ id: 1, role: 'user', content: 'hi', embeddings: [1, 0] }, { id: 2, role: 'assistant', content: 'hello', embeddings: [0, 1] });
            flow.regenerate(99);
            expect(vectorStore.retrieveTools).toHaveBeenCalledWith([0, 1], 0.8);
        });

        it('does not start when the model is not loaded or when it is busy', () => {
            const unloaded = make({ loaded: false });
            unloaded.flow.regenerate(1);
            expect(unloaded.errorStore.push).toHaveBeenCalledOnce();
            expect(unloaded.chatBotStore.requestRegenerate).not.toHaveBeenCalled();
            const busy = make();
            busy.flow.chat.processingMessage = true;
            busy.flow.regenerate(1);
            expect(busy.chatBotStore.requestRegenerate).not.toHaveBeenCalled();
        });
    });

    describe('what streams', () => {
        it('is kept while an answer is awaited, shown, and cleared when it is done', () => {
            const { flow } = make();
            flow.chat.processingMessage = true;
            flow.onStream('Hel');
            flow.onStream('lo');
            expect(flow.chat.pendingMsg).toBe('Hello');
            expect(flow.pendingShown.value).toBe(true);
            expect(flow.pending.value.content).toBe('Hello');
            flow.finish();
            expect(flow.chat.pendingMsg).toBe('');
            expect(flow.chat.processingMessage).toBe(false);
            expect(flow.pendingShown.value).toBe(false);
        });

        it('is ignored when nothing was asked', () => {
            const { flow } = make();
            flow.onStream('stray');
            expect(flow.chat.pendingMsg).toBe('');
        });

        it('is shown when the model has thought and said nothing yet, and while it is still thinking', () => {
            const { flow } = make();
            flow.chat.processingMessage = true;
            flow.onStream('<think>hmm</think>');
            expect(flow.pending.value.content).toBe('');
            expect(flow.pending.value.thinking).toBe(false);
            expect(flow.pendingShown.value).toBe(true);
            flow.finish();
            flow.chat.processingMessage = true;
            flow.onStream('<think>still');
            expect(flow.pending.value.thinking).toBe(true);
            expect(flow.pendingShown.value).toBe(true);
        });
    });

    describe('the embeddings of the tools and documents', () => {
        it('count down as they arrive, and the chat is busy until the last one', () => {
            const { flow, vectorStore } = make({ useEmbeddings: true });
            flow.computeEmbeddings();
            expect(flow.chat.pendingEmbeddings).toBe(2);
            expect(flow.isChatBusy.value).toBe(true);
            flow.onToolEmbeddings({ text: 'a tool', embeddings: [1] });
            flow.onDocumentEmbeddings({ text: 'd', embeddings: [1] });
            expect(vectorStore.addToolEmbeddings).toHaveBeenCalledWith('a tool', [1]);
            expect(vectorStore.addDocumentEmbeddings).toHaveBeenCalledWith('d', [1]);
            expect(flow.isChatBusy.value).toBe(false);
        });

        it('are computed once, until they are forgotten', () => {
            const { flow, chatBotStore } = make({ useEmbeddings: true });
            flow.computeEmbeddings();
            flow.computeEmbeddings();
            expect(chatBotStore.requestEmbeddings).toHaveBeenCalledTimes(2); // tools and documents, once
            flow.forgetEmbeddings();
            flow.computeEmbeddings();
            expect(chatBotStore.requestEmbeddings).toHaveBeenCalledTimes(4);
        });

        it('are not computed when the option is off', () => {
            const { flow, chatBotStore } = make({ useEmbeddings: false });
            flow.computeEmbeddings();
            expect(chatBotStore.requestEmbeddings).not.toHaveBeenCalled();
            expect(flow.chat.computedEmbeddings).toBe(false);
        });
    });
});
