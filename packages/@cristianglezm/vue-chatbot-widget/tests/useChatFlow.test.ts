import { describe, it, expect, vi } from 'vitest';
import { effectScope } from 'vue';
import { useChatFlow } from '../src/composables/useChatFlow';

// the stores are what the flow talks to: fakes that say what they were asked
const make = ({ loaded = true } = {}) => {
    const history: { id: number; role: string; content: string }[] = [];
    const chatBotStore = {
        isModelLoaded: loaded,
        chatHistory: history,
        addMessage: vi.fn((role: string, content: string) => { history.push({ id: history.length + 1, role, content }); }),
        getLastMessage: () => history[history.length - 1],
        requestStreamingChat: vi.fn(),
        requestRegenerate: vi.fn(),
    };
    const errorStore = { push: vi.fn() };
    const found = { tools: [{ name: 'close tool', description: 'd' }], documents: ['close document'] };
    const contextFor = vi.fn(async (_message: string) => found);
    const props = { chatTemplate: 'the template' };
    const scope = effectScope();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const flow = scope.run(() => useChatFlow({ props, chatBotStore: chatBotStore as any, errorStore: errorStore as any, contextFor }))!;
    return { flow, chatBotStore, errorStore, history, contextFor, found, scope };
};
// the answer of `contextFor` that the test gives when it wants
const held = (contextFor: ReturnType<typeof make>['contextFor']) => {
    let give!: () => void;
    contextFor.mockImplementationOnce(() => new Promise((resolve) => { give = () => resolve({ tools: [], documents: [] }); }));
    return () => give();
};

describe('useChatFlow', () => {
    describe('sending', () => {
        it('says when the model is not loaded, and sends nothing', async () => {
            const { flow, chatBotStore, errorStore } = make({ loaded: false });
            flow.chat.message = 'hi';
            await flow.sendMessage();
            expect(errorStore.push).toHaveBeenCalledWith('ChatBot not loaded, please load it by clicking the red dot.');
            expect(chatBotStore.addMessage).not.toHaveBeenCalled();
            expect(flow.chat.message).toBe('hi');
        });

        it('ignores an empty message and one of spaces', async () => {
            const { flow, chatBotStore } = make();
            for(const text of ['', '   \n']){
                flow.chat.message = text;
                await flow.sendMessage();
            }
            expect(chatBotStore.addMessage).not.toHaveBeenCalled();
        });

        it('is busy and the box empty while the context is found, and asks with it', async () => {
            const { flow, chatBotStore, contextFor } = make();
            const give = held(contextFor);
            flow.chat.message = 'one';
            const sending = flow.sendMessage();
            expect(flow.isChatBusy.value).toBe(true);
            expect(flow.chat.message).toBe('');
            flow.chat.message = 'two';
            await flow.sendMessage();
            expect(chatBotStore.requestStreamingChat).not.toHaveBeenCalled();
            give();
            await sending;
            expect(contextFor).toHaveBeenCalledExactlyOnceWith('one');
            expect(chatBotStore.requestStreamingChat).toHaveBeenCalledExactlyOnceWith({ chat_template: 'the template', tools: [], documents: [] });
            expect(flow.chat.message).toBe('two');
        });

        it.each([
            ['the chat is cleared', (m: ReturnType<typeof make>) => { m.history.splice(0); }],
            ['the widget is taken away', (m: ReturnType<typeof make>) => { m.scope.stop(); }],
        ])('asks for nothing when %s meanwhile, and is free again', async (_when, happen) => {
            const m = make();
            const give = held(m.contextFor);
            m.flow.chat.message = 'hi';
            const sending = m.flow.sendMessage();
            happen(m);
            give();
            await sending;
            expect(m.chatBotStore.requestStreamingChat).not.toHaveBeenCalled();
            expect(m.flow.isChatBusy.value).toBe(false);
        });
    });

    describe('asking again', () => {
        const conversation = [{ id: 1, role: 'user', content: 'first' }, { id: 2, role: 'assistant', content: 'a' }, { id: 3, role: 'user', content: 'second' }, { id: 4, role: 'info', content: 'i' }, { id: 5, role: 'assistant', content: 'b' }];

        it('asks with what is for the question before that answer', async () => {
            const { flow, chatBotStore, contextFor, found, history } = make();
            history.push(...conversation);
            await flow.regenerate(2);
            expect(contextFor).toHaveBeenLastCalledWith('first');
            flow.finish();
            await flow.regenerate(5);
            expect(contextFor).toHaveBeenLastCalledWith('second');
            expect(chatBotStore.requestRegenerate).toHaveBeenLastCalledWith(5, { chat_template: 'the template', ...found });
        });

        it('asks for nothing when the chat is cleared meanwhile', async () => {
            const { flow, chatBotStore, contextFor, history } = make();
            history.push(...conversation);
            const give = held(contextFor);
            const asking = flow.regenerate(5);
            history.splice(0);
            give();
            await asking;
            expect(chatBotStore.requestRegenerate).not.toHaveBeenCalled();
            expect(flow.isChatBusy.value).toBe(false);
        });

        it('does not start when the model is not loaded or when it is busy', async () => {
            const unloaded = make({ loaded: false });
            await unloaded.flow.regenerate(1);
            expect(unloaded.errorStore.push).toHaveBeenCalledOnce();
            expect(unloaded.chatBotStore.requestRegenerate).not.toHaveBeenCalled();
            const busy = make();
            busy.flow.chat.processingMessage = true;
            await busy.flow.regenerate(1);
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
});
