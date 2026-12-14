import { settingKey, settingsFor } from '../../repositories/storage';
import { splitReasoning } from '../../services/reasoning';
import { modelsFor } from '../../services/modelCatalog';
import { defaultChatModelOptions, defaultLocalGenerationOptions, defaultRemoteChatOptions } from '../../protocol/defaults';
import mitt from 'mitt';
import { defineStore, getActivePinia } from 'pinia';
import WorkerManager from '../WorkerManager';
import { markRaw, toRaw } from 'vue';
import { useErrorStore } from '../ErrorStore';

/**
 * What an answer is asked with: the template of the chat and the tools and documents that the model is told about.
 * @typedef {object} AskOptions
 * @property {string|null|undefined} [chat_template]
 * @property {unknown} [tools]
 * @property {unknown} [documents]
 */

/**
 * A message of the chat. `embeddings` are those of the message, when they were computed.
 * @typedef {object} StoredMessage
 * @property {number} id
 * @property {string} role
 * @property {string} content
 * @property {{ text: string, status: string }} [reasoning]
 * @property {number[]} [embeddings]
 */

let channel = new mitt();
const wm = new WorkerManager(channel);
wm.onError('chatbot', (e) => {
    const ErrorStore = useErrorStore();
    ErrorStore.push(e);
});
wm.onResponse('chatbot', (data) => {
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
            /// pending message done
            channel.emit('ChatBotWidget#done');
        }
            break;
        case "updateProgressBar":{
            channel.emit('ChatBotWidget#ToEmitter', data);
        }
            break;
        case "response":{
            let message = {};
            if(chatbotStore.isLocal){
                let last = data.response[0].generated_text.length;
                message = data.response[0].generated_text[last - 1];
            }else{
                message.role = "assistant";
                message.content = data.response;
            }
            // what a model that thinks wrote while it thought is not the answer: the executor, the history and the voice get the answer
            // only (a tool call that it wrote in a thought is a thought), and the thought is kept on the message
            const { content: answer, reasoning } = splitReasoning(message.content);
            // an executor can leave out what it has nothing to say about
            const { commandsToConfirm = [], textForUser = [], infoForUser = [] } = chatbotStore.executor(answer) ?? {};
            for(const toConfirm of commandsToConfirm){
                channel.emit('ChatBotWidget#ConfirmModal', toConfirm);
            }
            const text = [...textForUser].join("\n");
            if(text.trim() !== ""){
                chatbotStore.addMessage(message.role, text, reasoning ? { text: reasoning, status: 'done' } : undefined);
            }
            const info = [...infoForUser].join("\n");
            if(info.trim() !== ""){
                chatbotStore.addMessage("info", info);
            }
        }
            break;
        case "streaming":{
            channel.emit('ChatBotWidget#stream', data.response);
        }
            break;
        case "embeddings":{
            let type = data.type;
            let embeddings = data.embeddings;
            let text = data.text;
            switch(type){
                case "user":{
                    channel.emit('ChatBotWidget#userEmbeddings', {
                        text: text,
                        embeddings: embeddings
                    });
                }
                    break;
                case "document":{
                    channel.emit('ChatBotWidget#documentEmbeddings', {
                        text: text,
                        embeddings: embeddings
                    });
                }
                    break;
                case "tool":{
                    channel.emit('ChatBotWidget#toolEmbeddings', {
                        text: text,
                        embeddings: embeddings
                    });
                }
                    break;
            }
        }
            break;
        case "done":{
            channel.emit('ChatBotWidget#done');
        }
            break;
    }
});

// What the model gets of a message is its role and its text. The widget keeps more on a message (its id, `hover` that the
// template writes, the embeddings of the text), and none of it is for the model: it spends the context and a template can print it.
// It is a copy, so what the worker does with it does not touch the history.
const toWire = (messages) => messages.map(({ role, content }) => ({ role, content }));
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
        const modelOptions = settings.loadOptions(settings.key(SETTING_MODEL_OPTIONS), defaultChatModelOptions());
        // how the model in the browser generates; a server's options are in remoteOptions
        let generationOptions = settings.loadOptions(settings.key(SETTING_GENERATION_OPTIONS), defaultLocalGenerationOptions());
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
            isLocal: settings.loadFlag(settings.key(SETTING_IS_LOCAL), true),
            modelOptions,
            oldModelOptions: null,
            remoteOptions: settings.loadOptions(settings.key(SETTING_REMOTE_OPTIONS), defaultRemoteChatOptions()),
            generationOptions,
            /** @type {StoredMessage[]} */
            chatHistory: [],
            executor: (content) => { return {textForUser: [content], infoForUser: [], commandsToConfirm: []}; }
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
        registerWorker(factory){
            this.wm.registerFactory('chatbot', factory);
        },
        async addMessage(role, message, reasoning){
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
            this.chatHistory = [];
        },
        __filterInfo(){
            return toRaw(this.chatHistory).filter(conv => conv.role !== "info");
        },
        async requestChat({chat_template = null, tools = null, documents = null}){
            let filteredInfoChat = this.__filterInfo();
            if(this.isLocal){
                this.wm.sendRequest('chatbot', {
                    jobType: "chat",
                    messages: toWire(filteredInfoChat),
                    generation: structuredClone(toRaw(this.generationOptions)),
                    chat_template,
                    tools,
                    documents
                });
            }else{
                this.wm.sendRequest('chatbot', {
                    jobType: "rChat",
                    messages: toWire(filteredInfoChat),
                    remoteOptions: structuredClone(toRaw(this.remoteOptions)),
                    chat_template,
                    tools,
                    documents
                });
            }
        },
        /** @param {AskOptions} options */
        async requestStreamingChat({chat_template = null, tools = null, documents = null}){
            let filteredInfoChat = this.__filterInfo();
            if(this.isLocal){
                this.wm.sendRequest('chatbot', {
                    jobType: "streaming",
                    messages: toWire(filteredInfoChat),
                    generation: structuredClone(toRaw(this.generationOptions)),
                    chat_template,
                    tools,
                    documents
                });
            }else{
                this.wm.sendRequest('chatbot', {
                    jobType: "rStreaming",
                    messages: toWire(filteredInfoChat),
                    remoteOptions: structuredClone(toRaw(this.remoteOptions)),
                    chat_template,
                    tools,
                    documents
                });
            }
        },
        async requestEmbeddings(type, texts){
            if(this.isLocal){
                this.wm.sendRequest('chatbot', {
                    jobType: "embeddings",
                    type: type,
                    texts: texts
                });
            }else{
                this.wm.sendRequest('chatbot', {
                    jobType: "rEmbeddings",
                    type: type,
                    texts: texts,
                    remoteOptions: structuredClone(toRaw(this.remoteOptions)),
                });
            }
        },
        /**
         * @param {number} id
         * @param {AskOptions} options
         */
        async requestRegenerate(id, {chat_template = null, tools = null, documents = null}){
            // what the model gets has no info messages, what the user sees keeps them.
            let filteredChat = this.__filterInfo().filter(conv => conv.id  < id);
            this.chatHistory = toRaw(this.chatHistory).filter(conv => conv.id  < id);
            if(this.isLocal){
                this.wm.sendRequest('chatbot', {
                    jobType: "streaming",
                    messages: toWire(filteredChat),
                    generation: structuredClone(toRaw(this.generationOptions)),
                    chat_template,
                    tools,
                    documents
                });
            }else{
                this.wm.sendRequest('chatbot', {
                    jobType: "rStreaming",
                    messages: toWire(filteredChat),
                    remoteOptions: structuredClone(toRaw(this.remoteOptions)),
                    chat_template,
                    tools,
                    documents
                });
            }
        },
        /**
         * @brief Asks the worker to load the model (or checks the remote server).
         * @param force {Boolean} Reload the model even if it is already loaded with the same options, ie: its cache was deleted.
         */
        async requestModelLoad(force = false){
            if(this.isLocal){
                this.oldModelOptions = structuredClone(toRaw(this.modelOptions));
                this.wm.sendRequest('chatbot', {
                    jobType: "loadModel",
                    modelOptions: structuredClone(toRaw(this.modelOptions)),
                    force: force
                });
            }else{
                fetch(this.remoteOptions.url + "/health")
                .then(response => {
                    if(!response.ok){
                        throw Error("health endpoint not available.");
                    }
                    return response.json();
                })
                .then((server) => {
                    this.isModelLoaded = server.status === "ok";
                }) // it doesn't support /health, assume is ok (openAI, hf, etc)
                .catch((_) => this.isModelLoaded = true)
            }
        },
        async requestReset(){
            if(!this.isLocal){
                return;
            }
            this.isModelLoaded = false;
            this.wm.sendRequest('chatbot', {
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
         * @returns {boolean} - If the model is in the list (when it is not, nothing changes).
         */
        applyModel(id){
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
         * @returns {Promise<boolean>} - If the model was chosen.
         */
        async selectModel(id){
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
