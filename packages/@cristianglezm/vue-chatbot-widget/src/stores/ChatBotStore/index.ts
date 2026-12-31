import { withPassages, type Passage } from '../../services/passages';
import { settingKey, settingsFor } from '../../repositories/storage';
import { splitReasoning } from '../../services/reasoning';
import { modelsFor } from '../../services/modelCatalog';
import { defaultChatModelOptions, defaultLocalGenerationOptions, defaultRemoteChatOptions } from '../../protocol/defaults';
import mitt from 'mitt';
import type {
    ChatEvent, ChatJob, ChatRequest, LocalChatResult, ModelOptions, RemoteChatOptions, Role, WireMessage,
} from '../../protocol';
import type { GenerationOptions } from '../../protocol';
import type { WorkerFactory } from '../../plugin';
import { defineStore, getActivePinia } from 'pinia';
import WorkerManager, { type Channel } from '../WorkerManager';
import { markRaw, toRaw } from 'vue';
import { useErrorStore } from '../ErrorStore';

/** What an answer is asked with: the template of the chat and the tools and documents that the model is told about. */
export type AskOptions = Partial<Omit<ChatRequest, 'messages'>> & {
    /** pieces of the files of the person, for this request only */
    passages?: Passage[];
};

/** What the widget shows of who said a message: the model, the person, the widget itself (`info`: it is never sent to the model). */
export type MessageRole = Role | 'info';

/** A message of the chat. */
export interface StoredMessage {
    id: number;
    role: MessageRole;
    content: string;
    reasoning?: { text: string; status: string };
}

/** Something that the person is asked before it is done. What `onConfirm` returns, if it is a result, is told to the person. */
export interface ConfirmRequest {
    title?: string;
    message?: string;
    btnNo?: string;
    btnYes?: string;
    onConfirm?: () => unknown;
}

/** What the executor of the application says about a command that the model wrote: what the person is told, and what they are asked. */
export interface ExecutorResult {
    textForUser?: string[];
    infoForUser?: string[];
    commandsToConfirm?: unknown[];
    /**
     * For work that goes on after this answer: what it came to. It is told to the person as info, the model never sees it, and
     * the chat does not wait for it.
     */
    done?: Promise<ExecutorResult | undefined | void>;
    /**
     * What came of the command, for the model: it is asked again with it, to call another tool or to answer. Keep it short, ie:
     * `selectSpecies: ok, species (2, 3)`. It is not shown and not kept. Only the result of the call itself is read for it.
     */
    observation?: string;
}

/**
 * The function of the application that runs what the model wrote (the `executor` prop of the widget). It may return a promise:
 * the answer is done when it resolves.
 */
export type Executor = (content: string) => ExecutorResult | undefined | void | Promise<ExecutorResult | undefined | void>;

const channel = mitt() as unknown as Channel;
const wm = new WorkerManager(channel);
wm.onError('chatbot', (e: unknown) => {
    const ErrorStore = useErrorStore();
    ErrorStore.push(e);
    // a worker that fails on its own never says that its load is over
    channel.emit('ChatBotWidget#ToEmitter', { eventName: 'ChatBotWidget#requestMultiProgressBar', event: { status: 'finish' } });
});
const send = (job: ChatJob) => wm.sendRequest('chatbot', job);

// what an executor says late is of the chat that it was asked in: clearing the chat starts another
let conversation = 0;
// the executor that has not answered yet: the turn is not done before it does
let running: Promise<void> | null = null;

const isPromise = (value: unknown): value is Promise<unknown> => typeof (value as Promise<unknown> | undefined)?.then === 'function';
const commandFailed = (error: unknown) => {
    useErrorStore().push(`The command could not be run: ${error instanceof Error ? error.message : String(error)}`);
};

// the request that is being answered: what was asked, to ask again with what a tool came to
interface Turn { messages: Asked[]; options: AskOptions; stream: boolean; rounds: number; calls: Set<string> }
type Asked = { role: string; content: string };
let turn: Turn | null = null;
// the next round of it, sent when the worker is done with this one
let next: (() => void) | null = null;
// the last turn, while a yes of the person can still take it up again: nothing else was said or went wrong since
let latest: Turn | null = null;
// the person stopped the tools: what the model is writing is not run
let stopped = false;

const dispatch = ({ options, stream }: Turn, messages: Asked[]) => {
    const store = useChatBotStore();
    const { chat_template = null, tools = null, documents = null } = options;
    const request = { messages: toWire(messages as Parameters<typeof toWire>[0]), chat_template, tools, documents };
    if(store.isLocal){
        send({ jobType: stream ? "streaming" : "chat", ...request, generation: structuredClone(toRaw(store.generationOptions)) });
    }else{
        send({ jobType: stream ? "rStreaming" : "rChat", ...request, remoteOptions: structuredClone(toRaw(store.remoteOptions)) });
    }
};
const startTurn = (messages: Asked[], options: AskOptions, stream: boolean) => {
    next = null;
    stopped = false;
    useChatBotStore().toolStep = 0;
    turn = { messages, options, stream, rounds: 0, calls: new Set() };
    latest = turn;
    dispatch(turn, messages);
};
const dropTurn = () => {
    turn = null;
    next = null;
    useChatBotStore().toolStep = 0;
};

// a tool was called and there is something to tell the model about it
const goOn = (call: string, observation: string) => {
    const current = turn;
    const store = useChatBotStore();
    if(!current || !store.maxToolRounds){
        return;
    }
    if(current.calls.has(call)){
        store.addMessage('info', 'The model asked for the same thing again, so it was stopped.');
    }else if(current.rounds >= store.maxToolRounds){
        store.addMessage('info', `Stopped after ${current.rounds} tool steps.`);
    }else{
        current.rounds++;
        store.toolStep = current.rounds;
        current.calls.add(call);
        // only this round's: a small model repeats what it has been told before
        next = () => dispatch(current, [
            ...current.messages,
            { role: 'assistant', content: call },
            { role: 'user', content: `<tool_response>\n${observation}\n</tool_response>` },
        ]);
    }
};

// a turn that stopped for a confirmation goes on with what the command came to
const resume = (waiting: Paused, observation: string) => {
    const { paused, call } = waiting;
    // once, and only while nothing else was said or went wrong
    if(waiting.taken || paused !== latest){
        return;
    }
    waiting.taken = true;
    const answering = turn === paused;
    turn = paused;
    goOn(call, observation);
    if(!answering){
        // the turn had ended: the chat is taken again, unless the loop stops here
        if(next){
            channel.emit('ChatBotWidget#resume');
            endRound();
        }else{
            turn = null;
        }
    }
};

// the worker is done: with the turn, unless there is another round
const endRound = () => {
    const again = next;
    next = null;
    if(again){
        channel.emit('ChatBotWidget#round');
        again();
    }else{
        dropTurn();
        channel.emit('ChatBotWidget#done');
    }
};

/** How what a result says is shown: the answer of a turn as the model's role, what comes later as `info`, which is not sent back. */
/** a turn that waits for the person to confirm what `call` asked */
interface Paused { paused: Turn; call: string; taken?: boolean }
interface Said { asked: number; role: MessageRole; reasoning?: string; call?: string; paused?: Paused }

const tell = (result: unknown, { asked, role, reasoning, call, paused }: Said) => {
    // an executor can leave out what it has nothing to say about
    const { commandsToConfirm = [], textForUser = [], infoForUser = [], done, observation } = (result ?? {}) as ExecutorResult;
    if(asked !== conversation){
        return;
    }
    const chatbotStore = useChatBotStore();
    // with one thing to confirm, the turn can go on after a yes
    const wait = call !== undefined && turn && commandsToConfirm.length === 1 ? { paused: turn, call } : undefined;
    for(const toConfirm of commandsToConfirm){
        channel.emit('ChatBotWidget#ConfirmModal', reporting(toConfirm as ConfirmRequest, asked, wait));
    }
    const text = [...textForUser].join("\n");
    if(text.trim() !== ""){
        chatbotStore.addMessage(role, text, reasoning ? { text: reasoning, status: 'done' } : undefined);
    }
    const info = [...infoForUser].join("\n");
    if(info.trim() !== ""){
        chatbotStore.addMessage("info", info);
    }
    if(done){
        done.then((later) => tell(later, { asked, role: 'info' })).catch(commandFailed);
    }
    // what has to be confirmed is the person's to decide: the model is not asked to go on
    if(observation && call !== undefined && commandsToConfirm.length === 0){
        goOn(call, observation);
    }
    // (only the result of the command itself, not of what it reports later)
    if(observation && paused && commandsToConfirm.length === 0){
        resume(paused, observation);
    }
};

// shows what `run` comes to. A result that is there is shown at once; a promise is returned, to be waited for.
const follow = (run: () => unknown, said: Said): Promise<void> | null => {
    try{
        const result = run();
        if(isPromise(result)){
            return result.then((value) => tell(value, said)).catch(commandFailed);
        }
        tell(result, said);
    }catch(error){
        commandFailed(error);
    }
    return null;
};

// a confirmed command says what it came to, the same way
const reporting = (request: ConfirmRequest, asked: number, paused?: Paused) => {
    const { onConfirm } = request;
    if(typeof onConfirm !== 'function'){
        return request;
    }
    return { ...request, onConfirm: () => { follow(() => onConfirm(), { asked, role: 'info', paused }); } };
};

wm.onResponse('chatbot', (data: ChatEvent) => {
    const chatbotStore = useChatBotStore();
    const jobType = data.jobType;
    switch(jobType){
        case "updateBtnTitle":{
            chatbotStore.isModelLoaded = true;
            channel.emit('ChatBotWidget#ToEmitter', data);
        }
            break;
        case "error":{
            const ErrorStore = useErrorStore();
            ErrorStore.push(data.error);
            if(data.aborted){
                // a wasm runtime that aborted refuses every call until it is made again: a new worker, and the model has to be loaded again
                wm.restartWorker('chatbot');
                chatbotStore.isModelLoaded = false;
            }
            latest = null;
            dropTurn();
            /// pending message done
            channel.emit('ChatBotWidget#done');
        }
            break;
        case "updateProgressBar":{
            channel.emit('ChatBotWidget#ToEmitter', data);
        }
            break;
        case "response":{
            let message: { role: string; content: string };
            if(chatbotStore.isLocal){
                const { generated_text } = (data.response as LocalChatResult)[0];
                message = generated_text[generated_text.length - 1];
            }else{
                message = { role: "assistant", content: data.response as string };
            }
            // what a model that thinks wrote while it thought is not the answer: the executor, the history and the voice get the answer
            // only (a tool call that it wrote in a thought is a thought), and the thought is kept on the message
            const { content: answer, reasoning } = splitReasoning(message.content);
            if(stopped){
                break;
            }
            const pending = follow(() => chatbotStore.executor(answer), { asked: conversation, role: message.role as MessageRole, reasoning: reasoning ?? undefined, call: answer });
            if(pending){
                running = pending;
                pending.then(() => {
                    if(running === pending){
                        running = null;
                    }
                });
            }
        }
            break;
        case "streaming":{
            channel.emit('ChatBotWidget#stream', data.response);
        }
            break;
        case "done":{
            if(running){
                running.then(endRound);
            }else{
                endRound();
            }
        }
            break;
    }
});

// What the model gets of a message is its role and its text. The widget keeps more on a message (its id, `hover` that the
// template writes, what it thought), and none of it is for the model: it spends the context and a template can print it.
// It is a copy, so what the worker does with it does not touch the history.
const toWire = (messages: Array<StoredMessage & { role: Role }>): WireMessage[] => messages.map(({ role, content }) => ({ role, content }));
// what each setting is called, under the prefix of the app (FlowerEvolver unless it says otherwise)
const SETTING_MODEL_OPTIONS = "ChatBotModelOptions";
const SETTING_REMOTE_OPTIONS = "ChatBotRemoteOptions";
const SETTING_IS_LOCAL = "ChatBotIsLocal";
const SETTING_GENERATION_OPTIONS = "ChatBotGenerationOptions";
// the keys under the default prefix, which are the ones that an app that does not say has always had
export const STORAGE_KEY_CHATBOT_MODEL_OPTIONS = settingKey(SETTING_MODEL_OPTIONS);
export const STORAGE_KEY_CHATBOT_REMOTE_OPTIONS = settingKey(SETTING_REMOTE_OPTIONS);
export const STORAGE_KEY_CHATBOT_IS_LOCAL = settingKey(SETTING_IS_LOCAL);
export const STORAGE_KEY_CHATBOT_GENERATION_OPTIONS = settingKey(SETTING_GENERATION_OPTIONS);

export const useChatBotStore = defineStore('ChatBotStore', {
    state: () => {
        // the settings of the app that made this pinia: where they are kept, and under which keys
        const settings = settingsFor(getActivePinia());
        // the models that the app lets the person choose on the hub (a copy of its list, not saved: it is the app's every time)
        const models = modelsFor(getActivePinia());
        const modelOptions = settings.loadOptions<ModelOptions>(settings.key(SETTING_MODEL_OPTIONS), defaultChatModelOptions());
        // how the model in the browser generates; a server's options are in remoteOptions
        let generationOptions = settings.loadOptions<GenerationOptions>(settings.key(SETTING_GENERATION_OPTIONS), defaultLocalGenerationOptions());
        // on the hub only the models of the list can be used: one that is saved and is not in it (the list changed) is the first, with what
        // suits it. Nothing is saved until something is, so opening the page writes nothing. With no list the model is as it was saved.
        if(modelOptions.host === "huggingface" && models.length > 0 && !models.some((entry) => entry.id === modelOptions.model)){
            const [first] = models;
            modelOptions.model = first.id;
            if(first.dtype){
                modelOptions.dtype = first.dtype;
            }
            generationOptions = { ...defaultLocalGenerationOptions(), ...first.generation };
        }
        return {
            wm,
            channel,
            settings: markRaw(settings),
            models: markRaw(models),
            isModelLoaded: false,
            // how many times in a turn the model is asked again with what a tool came to; 0 is never
            maxToolRounds: 10,
            // the round of the tools that is under way, 0 when there is none
            toolStep: 0,
            isLocal: settings.loadFlag(settings.key(SETTING_IS_LOCAL), true),
            modelOptions,
            oldModelOptions: null as ModelOptions | null,
            remoteOptions: settings.loadOptions<RemoteChatOptions>(settings.key(SETTING_REMOTE_OPTIONS), defaultRemoteChatOptions()),
            generationOptions,
            chatHistory: [] as StoredMessage[],
            executor: ((content: string) => { return {textForUser: [content], infoForUser: [], commandsToConfirm: []}; }) as Executor
        };
    },
    getters: {
        getChatHistory: (state) => {
            return state.chatHistory;
        },
        getLastMessage: (state) => () => {
            let size = state.chatHistory.length;
            return state.chatHistory[size - 1];
        },
        hasModelLoaded: (state) => {
            return state.isModelLoaded;
        },
        hasModelOptionsChanged: (state) => {
            if(state.oldModelOptions === null) return true;
            return ((state.oldModelOptions.host !== state.modelOptions.host) ||
                    (state.oldModelOptions.model !== state.modelOptions.model) ||
                    (state.oldModelOptions.device !== state.modelOptions.device) ||
                    (state.oldModelOptions.dtype !== state.modelOptions.dtype));
        }
    },
    actions: {
        /**
         * @brief Tells the store how to build its worker (it is created on the first request).
         * @param factory {Function} () => new Worker, ie: () => new ChatBotWorker()
         */
        registerWorker(factory: WorkerFactory){
            this.wm.registerFactory('chatbot', factory);
        },
        async addMessage(role: MessageRole, message: string, reasoning?: { text: string; status: string }){
            if(role === 'user'){
                latest = null;
            }
            // the ids follow the clock (requestRegenerate compares them) and are unique,
            // several messages can be added in the same millisecond.
            const last = this.chatHistory.at(-1)?.id ?? 0;
            this.chatHistory.push({
                "id": Math.max(Date.now() + 1, last + 1),
                "role": role,
                "content": message,
                // what a model that thinks thought: kept for the person to read, never sent back to the model
                ...(reasoning ? { "reasoning": reasoning } : {})
            });
        },
        async clearMessages(){
            conversation++;
            dropTurn();
            this.chatHistory = [];
        },
        /** what the model may be given: the messages that are not the widget's own */
        __filterInfo(){
            return toRaw(this.chatHistory).filter((conv): conv is StoredMessage & { role: Role } => conv.role !== "info");
        },
        /** Ends the turn of tools: the model is not asked again, and the tool that it may be writing is not run. */
        stopTools(){
            if(!this.toolStep){
                return;
            }
            stopped = true;
            latest = null;
            send({ jobType: 'abort' });
            dropTurn();
            this.addMessage('info', 'Stopped.');
        },
        async requestChat(options: AskOptions){
            startTurn(withPassages(this.__filterInfo(), options.passages), options, false);
        },
        async requestStreamingChat(options: AskOptions){
            startTurn(withPassages(this.__filterInfo(), options.passages), options, true);
        },
        /** Asks again for the answer that came after the message with that id (it and what followed are dropped). */
        async requestRegenerate(id: number, options: AskOptions){
            // what the model gets has no info messages, what the user sees keeps them.
            const before = this.__filterInfo().filter(conv => conv.id  < id);
            this.chatHistory = toRaw(this.chatHistory).filter(conv => conv.id  < id);
            startTurn(withPassages(before, options.passages), options, true);
        },
        /**
         * @brief Asks the worker to load the model (or checks the remote server).
         * @param force {Boolean} Reload the model even if it is already loaded with the same options, ie: its cache was deleted.
         */
        async requestModelLoad(force = false){
            if(this.isLocal){
                this.oldModelOptions = structuredClone(toRaw(this.modelOptions));
                send({
                    jobType: "loadModel",
                    modelOptions: structuredClone(toRaw(this.modelOptions)),
                    force: force
                });
            }else{
                fetch(this.remoteOptions.url + "/health")
                .then((response) => {
                    if(!response.ok){
                        throw Error("health endpoint not available.");
                    }
                    return response.json();
                })
                .then((server: { status?: string }) => {
                    this.isModelLoaded = server.status === "ok";
                }) // it doesn't support /health, assume is ok (openAI, hf, etc)
                .catch(() => { this.isModelLoaded = true; })
            }
        },
        async requestReset(){
            if(!this.isLocal){
                return;
            }
            this.isModelLoaded = false;
            send({
                jobType: "reset",
            });
        },
        async saveModelOptions(){
            this.settings.save(this.settings.key(SETTING_MODEL_OPTIONS), this.modelOptions);
        },
        async saveRemoteOptions(){
            this.settings.save(this.settings.key(SETTING_REMOTE_OPTIONS), this.remoteOptions);
        },
        /**
         * Makes a model of the list the model, with the dtype and the way of generating that suit it (what the entry does not say is the
         * dtype that was chosen and greedy decoding with 256 tokens). It does not save: it is for what must happen at once.
         * @returns If the model is in the list (when it is not, nothing changes).
         */
        applyModel(id: string){
            const entry = this.models.find((model) => model.id === id);
            if(!entry){
                return false;
            }
            this.modelOptions.model = entry.id;
            if(entry.dtype){
                this.modelOptions.dtype = entry.dtype;
            }
            this.generationOptions = { ...defaultLocalGenerationOptions(), ...entry.generation };
            return true;
        },
        /**
         * Chooses a model of the list, and saves the model and the way of generating. A model that is not in the list is not chosen.
         * @returns If the model was chosen.
         */
        async selectModel(id: string){
            if(!this.applyModel(id)){
                return false;
            }
            await this.saveModelOptions();
            await this.saveGenerationOptions();
            return true;
        },
        async saveGenerationOptions(){
            this.settings.save(this.settings.key(SETTING_GENERATION_OPTIONS), this.generationOptions);
        },
        async saveIsLocal(){
            this.settings.save(this.settings.key(SETTING_IS_LOCAL), this.isLocal);
        }
    }
});
