<template>
  <div
    id="chatbot-grabbable"
    ref="chatBox" class="chatbot-widget-core" 
    :class="{'chatbot-widget-expanded': data.expanded, 'chatbot-widget-unexpanded': !data.expanded, 'chatbot-widget-chat-opened': data.chatOpened, 'chatbot-widget-chat-closed': !data.chatOpened }"
    :style="{ left: `${position.x}px`, top: `${position.y}px` }"
  >
    <div class="fill-content">
      <WidgetToolbar
        :editable="props.editable" :expanded="data.expanded" :chat-opened="data.chatOpened" :dragging="isDragging" :online="isChatBotOnline"
        @toggle-options="toggleOptions()" @fullscreen="FullScreenMode" @grab-mouse="onMouseDown" @grab-touch="onTouchStart"
        @load-model="loadChatBot()" @toggle-chat="toggleMessageWindow()"
      />
      <div v-if="data.chatOpened" class="chat-box">
        <div class="chat-messages">
          <div v-for="message in chatHistory" :key="message.id" class="fill-content">
            <div v-if="message.role !== 'system'" @mouseover="hoveredId = message.id" @mouseleave="hoveredId = null">
              <ChatMessage
                :role="message.role" :content="message.content"
                :reasoning="message.reasoning ? { text: message.reasoning.text, streaming: message.reasoning.status === 'streaming' } : null"
              />
              <MessageActions
                v-show="message.role === 'assistant' && hoveredId === message.id"
                :content="message.content" :audio-player="audioPlayer" :processing-audio="data.processingAudio" :busy="isBusy"
                @request-audio="requestAudio" @regenerate="regenerate(message.id)"
              />
            </div>
          </div>
          <ChatMessage
            v-if="pendingShown" role="assistant" :content="pending.content" follow
            :reasoning="pending.thinking || pending.reasoning ? { text: pending.reasoning ?? '', streaming: pending.thinking } : null"
          />
          <ChatMessage v-if="data.processingMessage && !pendingShown" id="pending-msg" v-scroll-into-view role="assistant">
            <TypingIndicator />
          </ChatMessage>
        </div>
        <ChatInput v-model="data.message" :busy="isBusy" @send="sendMessage()" />
      </div>
      <dialog id="ChatBot-dialog-options" v-toggle-dialog="data.openOptions" class="chatbot-Options">
        <div class="inlined">
          <h2>Options</h2>
          <span class="close" @click="toggleOptions()">&times;</span>
        </div>
        <div class="widget-options">
          <CheckboxField
            v-model="data.options.generateSpeech" class="option-box" input-id="generateSpeech" label="Generate Speech: "
            tooltip="if checked it will automatically generate text-to-speech for each message generated." @change="onChange"
          />
          <CheckboxField
            v-model="data.options.useEmbeddings" class="option-box" input-id="useEmbeddings" label="Use Embeddings: "
            tooltip="if checked it will use embeddings. (it can use a bit more memory)" @change="onChange"
          />
          <DetailsPanel summary="LLM Options">
            <SwitchPanel :mode="ChatBotStore.isLocal" :left="'Model Options'" :right="'Remote Options'" @on-change="togglePanelLLM">
              <template #left>
                <ChatBotModelOptions :emitter="emitter" />
              </template>
              <template #right>
                <LLMRemoteOptions />
              </template>
            </SwitchPanel>
          </DetailsPanel>
          <DetailsPanel summary="TTS Options">
            <SwitchPanel :mode="KokoroStore.isLocal" :left="'Model Options'" :right="'Remote Options'" @on-change="togglePanelKokoro">
              <template #left>
                <KokoroModelOptions :emitter="emitter" />
              </template>
              <template #right>
                <TTSRemoteOptions />
              </template>
            </SwitchPanel>
          </DetailsPanel>
        </div>
      </dialog>
    </div>
    <ConfirmModal :id="'chatbot-confirm-modal'" :channel="ChatBotStore.channel" :on="'ChatBotWidget#ConfirmModal'" />
    <MultiProgressNodal :id="'chatbot-multiProgressBar'" :channel="props.emitter" :on="'ChatBotWidget#requestMultiProgressBar'" />
    <ErrorModal />
    <audio ref="audioPlayer" hidden controls />
  </div>
</template>

<script setup>
/** 
 * @brief A draggable and interactive chatbot component for Vue 3.
 * @details
 * The `ChatBotWidget` component can be customized and used in different ways, including:
 * 
 * 1. Using System Only
 * 
 * This method focuses on setting up the chatbot with a system message.
 * 
 * <template>
 *   <ChatBotWidget
 *     :emitter="emitter"
 *     :system="'You are a helpful assistant to help the user.'"
 *     :greetings="'Hello! How can I assist you today?'"
 *   />
 * </template>
 * 
 * 2. Using Chat Template
 * 
 * If you want to use a custom chat template(from @huggingface/jinja), you can specify it using the `:chat-template` prop.
 * if tools and documents are provided, both will be injected into the chat_template
 * <template>
 *   <ChatBotWidget
 *     :emitter="emitter"
 *     :greetings="'Hello! How can I assist you today?'"
 *     :chat-template="'Your custom @huggingface/jinja template here...'"
 *     :tools="exampleTools"
 *     :documents="exampleDocuments"
 *     :executor="parseAndExecCommand"
 *   />
 * </template>
 * 
 * 3. Using Editable and Config
 * 
 * You can enable the `editable` mode and provide custom configurations using the `config` prop.
 * 
 * <template>
 *   <ChatBotWidget
 *     :emitter="emitter"
 *     :greetings="'Hello! How can I assist you today?'"
 *     :chat-template="'Your custom @huggingface/jinja template here...'"
 *     :tools="exampleTools"
 *     :documents="exampleDocuments"
 *     :executor="parseAndExecCommand"
 *     :editable="false"
 *     :config="exampleConfig"
 *   />
 * </template>
 * 
 * @usage
 * <template>
 *   <ChatBotWidget
 *     :emitter="emitter"
 *     :system="'You are a helpful assistant to help the user.'"
 *     :greetings="'Hello! How can I assist you today?'"
 *     :chat-template="'Your custom @huggingface/jinja template here...'"
 *     :tools="[
 *       { name: 'search', description: 'Search the database', parameters: { query: { description: 'query to look for', type: 'string', required: true } } },
 *       { name: 'translate', description: 'Translate text', parameters: {
 *          text: { description: 'text to translate', require: true, type:'string'}, 
 *          language: { description:'lang to translate to', require: true, type:'string'}
 *       }}
 *     ]"
 *     :documents="[{'title': 'title1', 'content':'content1'}, {'title': 'title2', 'content':'content2'}]"
 *     :executor="parseAndExecCommand"
 *     :editable="false",
 *     :config="{
 *          options:{
 *              generateSpeech: false,
 *              useEmbeddings: true,
 *              threshold: 0.75
 *          },
 *          llm:{
 *              isLocal: true, 
 *              modelOptions: {
 *                  host: "huggingface",
 *                  model: "HuggingFaceTB/SmolLM2-135M-Instruct",
 *                  device: "CPU",
 *                  dtype: "q4"
 *              },
 *              remoteOptions:{
 *                  url: "http://localhost:8080",
 *                  api_key: "sk-no-key-required",
 *                  model: "HuggingFaceTB/SmolLM2-135M-Instruct",
 *                  max_tokens: 256,
 *                  top_k: 40,
 *                  top_p: 0.95,
 *                  min_p: 0.05,
 *                  temperature: 0.8
 *              }
 *          },
 *          tts:{
 *              isLocal: true,
 *              modelOptions:{
 *                  host: "huggingface",
 *                  model: "onnx-community/Kokoro-82M-v1.0-ONNX",
 *                  device: "CPU",
 *                  dtype: "q8",
 *                  voice: "af_bella"
 *              },
 *              remoteOptions:{
 *                  url: "http://localhost:8880",
 *                  api_key: "sk-no-key-required",
 *                  model: "kokoro",
 *                  voice: "af_bella"
 *              }
 *          }
 *     }"
 *   />
 * </template>
 * // Example of loading the model from outside the ChatBotWidget
 *  emitter.emit('ChatBotWidget#loadChatBotModel'); // load the llm
 *  emitter.emit('ChatBotWidget#loadKokoroModel'); // load the tts
 * // Example of a custom executor function
 * const executeFunction = (text) => {
 *  // parse text from llm and process, whatever is returned will be shown on the chat
 *   console.log('Executing function with:', text);
 *   return {
 *      infoForUser: ['executed function with: ' + text]
 *      textForUser: [text], // parsed text that has no tool calls
 *      commandsToConfirm: [{
 *          "title":"title for ConfirmModal",
 *          "message":"message ...",
 *          "btnNo": "text for button no",
 *          "btnYes": "text for button yes",
 *          "onConfirm": () => { console.log("fn to execute when user clicks btnYes") }
 *      }]
 *   };
 * };
 * 
 * @props
 * - `emitter` (String, required): event bus to be able to load the model from outside the ChatBotWidget.
 *   Example: emitter.emit("ChatBotWidget#loadChatBotModel"); // this will load the model
 * - `system` (String, optional): Initial system message to set the chat context. (set this when not going to use tools)
 * - `greetings` (String, optional): Assistant's initial greeting message.
 * - `chatTemplate` (String, optional): Jinja template for formatting chat responses. (set this only when using tools, documents and executor)
 * - `tools` (Array<Object>, optional): Array of tool definitions for function prototypes. 
 *   Example: [{ "name": 'tool1', "description": 'description', "parameters": { "param1": {"description":'param1 desc', "require": true, "type":'string'} }}]
 * - `documents` (Array<Object>, optional): Array of documents for additional context.
 * - `executor` (Function, optional): A custom function to execute tasks when the chatbot calls a tool. it should return {infoForUser: [], textForUser: [], commandsToConfirm: []}
 * - `editable` (Boolean, optional): controls if settings can be edited or not if not you must give config prop.
 * - `config` (Object, optional): config object for ChatBotStore, more info on @usage
 * 
 * @example
 * The component can be embedded in a parent component with optional props:
 * <ChatBotWidget 
 *     :emitter="emitter" // this is a mitt() event bus
 *     :system="'You are a helpful assistant.'" 
 *     :greetings="'Hello, user!'" 
 *     :tools="[{ name: 'fetchData', description: 'Fetch data from API', parameters: { id:{ type: 'string', required:true, description: 'id paarameter'} } }]"
 *     :documents="[{'title': 'title1', 'content':'content1', {'title': 'title2', 'content':'content2'}}]"
 *     :executor="customExecutor"
 * />
 */
import { reactive, ref, computed, toRaw, onMounted, onBeforeUnmount, onUnmounted, nextTick } from 'vue';
import mitt from 'mitt';
import { useChatBotStore } from '../stores/ChatBotStore';
import { useKokoroStore } from '../stores/KokoroStore';
import { useErrorStore } from '../stores/ErrorStore';
import { useVectorStore } from '../stores/vectorStore';
import { useDraggable } from '../composables/useDraggable';
import SwitchPanel from './SwitchPanel.vue';
import ChatBotModelOptions from './ChatBotModelOptions.vue';
import KokoroModelOptions from './KokoroModelOptions.vue';
import LLMRemoteOptions from './LLMRemoteOptions.vue';
import TTSRemoteOptions from './TTSRemoteOptions.vue';
import MultiProgressNodal from './MultiProgressModal.vue';
import ConfirmModal from './ConfirmModal.vue';
import CheckboxField from './ui/CheckboxField.vue';
import ChatInput from './ChatInput.vue';
import WidgetToolbar from './WidgetToolbar.vue';
import ChatMessage from './ChatMessage.vue';
import MessageActions from './MessageActions.vue';
import { vScrollIntoView } from '../directives/scrollIntoView';
import TypingIndicator from './TypingIndicator.vue';
import DetailsPanel from './ui/DetailsPanel.vue';
import { splitReasoning } from '../services/reasoning';
import ErrorModal from './ErrorModal.vue';

const { position, onMouseDown, onTouchStart, isDragging, setPosition } = useDraggable();
const ErrorStore = useErrorStore();
const ChatBotStore = useChatBotStore();
const KokoroStore = useKokoroStore();
const vectorStore = useVectorStore();
/** 
 * @brief Custom directive to toggle the visibility of a dialog element based on a Boolean value. 
 * @param {Boolean} - The Boolean value to control the dialog's visibility. 
 * @throws Will throw an error if used on an element that is not an HTMLDialogElement. 
 * @example <dialog v-toggle-dialog="isDialogOpen">...</dialog>
 */
const vToggleDialog = {
    updated: (el, binding) => {
        if(el instanceof HTMLDialogElement){
            if(binding.value){
                el.showModal();
            }else{
                el.close();
            }
        }else{
            throw new Error("v-toggle-dialog should only be used on a dialog element");
        }
    }
};
defineOptions({
    shadow: true
});
const props = defineProps({
    emitter:{
        type: Object,
        required: false,
        default: () => mitt()
    },
    system:{
        type: String,
        required: false,
        default: null
    },
    greetings:{
        type: String,
        required: false,
        default: "Hello, how can I help you?"
    },
    chatTemplate:{
        type: String,
        required: false,
        default: null
    },
    tools:{
        type: Array,
        required: false,
        default: null
    },
    documents:{
        type: Array,
        required: false,
        default: null
    },
    executor:{
        type: Function,
        required: false,
        default: (content) => { return {infoForUser: [], textForUser: [content], commandsToConfirm: []}; }
    },
    editable:{
        type: Boolean,
        required: false,
        default: true
    },
    config:{
        type: Object,
        required: false,
        default: null
    }
});
const chatBox = ref(null);
let parentElementDisplay = ref(null);
let observer;
const audioPlayer = ref(null);
// the message that the pointer is over, for the buttons that show on an answer
const hoveredId = ref(null);
let queue = ref([]);
const data = reactive({
    chatOpened: false,
    openOptions: false,
    expanded: false,
    processingMessage: false,
    processingAudio: false,
    computedEmbeddings: false,
    pendingEmbeddings: 0,
    // what the widget saved over the defaults: a save that is corrupt, or from a version with fewer options, is not a widget that fails
    options: ChatBotStore.settings.loadOptions(ChatBotStore.settings.widgetKey, {
        generateSpeech: false,
        useEmbeddings: true,
        threshold: 0.8,
    }),
    message: "",
    pendingMsg: ""
});

// what is being written, split as it arrives: the thought of a model that thinks apart from its answer, and no tag that is cut in the middle
const pending = computed(() => splitReasoning(data.pendingMsg, { partial: true }));
const pendingShown = computed(() => pending.value.content.length > 0 || pending.value.reasoning !== null || pending.value.thinking);
const chatHistory = computed(() => {
    return ChatBotStore.getChatHistory;
});
const isBusy = computed(() => {
    return data.processingAudio || data.processingMessage || (data.pendingEmbeddings > 0);
});
// What the widget registers is kept so unmounting removes only that: `off(type)` without the handler also removes the
// ones of the app and of other widgets, and the emitter is the app's.
const registered = [];
const listen = (channel, event, handler) => {
    channel.on(event, handler);
    registered.push([channel, event, handler]);
};
const timers = new Set();
const later = (fn, ms) => {
    const id = setTimeout(() => {
        timers.delete(id);
        fn();
    }, ms);
    timers.add(id);
};
const onChange = () => {
    ChatBotStore.settings.save(ChatBotStore.settings.widgetKey, toRaw(data.options));
}
const togglePanelLLM = () => {
    const wasLocal = ChatBotStore.isLocal;
    const wasLoaded = ChatBotStore.hasModelLoaded;
    if(wasLocal && wasLoaded){
        data.computedEmbeddings = false;
        // reset local model when user changes to remote, asked before the change: a store that is not local ignores it
        ChatBotStore.requestReset();
    }
    ChatBotStore.isLocal = !wasLocal;
    ChatBotStore.saveIsLocal();
    if(!wasLocal && wasLoaded){
        data.computedEmbeddings = false;
        // reload local model when user changes to local
        props.emitter.emit("ChatBotWidget#loadChatBotModel");
    }
};
const togglePanelKokoro = () => {
    const wasLocal = KokoroStore.isLocal;
    const wasLoaded = KokoroStore.hasModelLoaded;
    if(wasLocal && wasLoaded){
        // reset local model when user changes to remote, asked before the change: a store that is not local ignores it
        KokoroStore.requestReset();
    }
    KokoroStore.isLocal = !wasLocal;
    KokoroStore.saveIsLocal();
    if(!wasLocal && wasLoaded){
        // reload local model when user changes to local
        props.emitter.emit("ChatBotWidget#loadKokoroModel");
    }
};
const isChatBotOnline = computed(() => {
    return ChatBotStore.hasModelLoaded;
});
const loadChatBot = () => {
    if(ChatBotStore.isLocal){
        if(!ChatBotStore.hasModelLoaded){
            props.emitter.emit("ChatBotWidget#loadChatBotModel");
        }
    }else{
        ChatBotStore.requestModelLoad();
        computeEmbeddings();
    }
    if(!KokoroStore.hasModelLoaded && data.options.generateSpeech){
        KokoroStore.requestModelLoad();
    }
};
/**
 * @brief moves the widget up/left, only as much as needed, so it does not end outside of the window.
 * It starts in the bottom right corner, the chat grows down and right from there.
 */
const keepInViewport = () => {
    if(!chatBox.value){
        return;
    }
    const rect = chatBox.value.getBoundingClientRect();
    const x = Math.max(0, Math.min(position.value.x, window.innerWidth - rect.width - 20));
    const y = Math.max(0, Math.min(position.value.y, window.innerHeight - rect.height - 20));
    if(x !== position.value.x || y !== position.value.y){
        setPosition({ x, y });
    }
};
const toggleMessageWindow = () => {
    data.chatOpened = !data.chatOpened;
    data.expanded = false;
    // the size is known after the render
    nextTick(keepInViewport);
};
const resetPosition = () => {
    const pos = { x: 0, y: 0 };
    if(chatBox.value){
        let rect = chatBox.value.getBoundingClientRect();
        pos.x = window.innerWidth - rect.width - 20;
        pos.y = window.innerHeight - rect.height - 20;
        setPosition(pos);
    }
}
const FullScreenMode = (expanded) => {
    if(expanded){
        data.expanded = true;
        data.chatOpened = true;
        const pos = { 
            x: 20,
            y: 20
        };
        setPosition(pos);
    }else{
        data.expanded = false;
        data.chatOpened = false;
        // we use nextTick as resetPosition would get the old width and height values.
        nextTick(() => {
            resetPosition();
        });
    }
};
const toggleOptions = () => {
    if(!props.editable){
        return;
    }
    data.openOptions = !data.openOptions;
};
// the tools and documents that are close to the embeddings of a message. Embeddings of another size than the stored ones (another
// model made them) cannot be compared: every tool and document is used, the error is said, and they are computed again at the next send
const retrieveFor = (embeddings) => {
    try{
        return {
            tools: props.tools ? vectorStore.retrieveTools(embeddings, data.options.threshold) : null,
            documents: props.documents ? vectorStore.retrieveDocuments(embeddings, data.options.threshold) : null,
        };
    }catch(_){
        ErrorStore.push("The embeddings of the message do not match the ones of the tools and documents (another model made them). Every tool and document is used, and the embeddings will be computed again.");
        data.computedEmbeddings = false;
        return {
            tools: props.tools ? vectorStore.getTools : null,
            documents: props.documents ? vectorStore.documentsKeys() : null,
        };
    }
};
const sendMessage = () => {
    if(!ChatBotStore.isModelLoaded){
        ErrorStore.push("ChatBot not loaded, please load it by clicking the red dot.");
        return;
    }
    if(data.message.trim().length === 0 || data.processingMessage){
        return;
    }
    if(!data.computedEmbeddings && data.options.useEmbeddings){
        computeEmbeddings();
        if(data.pendingEmbeddings > 0){
            // the message waits in the box until they are computed; with nothing to compute it is sent now
            return;
        }
    }
    data.processingMessage = true;
    ChatBotStore.addMessage("user", toRaw(data.message));
    // with nothing to retrieve from there is nothing to gain from embedding the message
    if(data.options.useEmbeddings && vectorStore.getLength > 0){
        ChatBotStore.requestEmbeddings("user", [data.message]);
    }else{
        let tools = null;
        let documents = null;
        if(props.tools){
            tools = vectorStore.getTools;
        }
        if(props.documents){
            documents = vectorStore.documentsKeys();
        }
        ChatBotStore.requestStreamingChat({
            chat_template: props.chatTemplate, 
            tools: tools, 
            documents: documents
        });
    }
    data.message = "";
};
const regenerate = (id) => {
    if(!ChatBotStore.isModelLoaded){
        ErrorStore.push("ChatBot not loaded, please load it by clicking the red dot.");
        return;
    }
    if(data.processingMessage){
        return;
    }
    data.processingMessage = true;
    const getMessageBeforeID = (id) => {
        let previousMessage = null;
        for(const m of ChatBotStore.chatHistory){
            if(id === m.id){
                return previousMessage;
            }
            previousMessage = m;
        }
        return previousMessage;
    };
    let message = getMessageBeforeID(id);
    let tools = props.tools ? vectorStore.getTools : null;
    let documents = props.documents ? vectorStore.documentsKeys() : null;
    if(data.options.useEmbeddings && message && message.embeddings){
        ({ tools, documents } = retrieveFor(message.embeddings));
    }
    ChatBotStore.requestRegenerate(id, 
    {
        chat_template: props.chatTemplate, 
        tools: tools, 
        documents: documents
    });
};
const resetChat = () => {
    ChatBotStore.clearMessages();
    if(props.system){
        ChatBotStore.addMessage("system", props.system);
    }
    ChatBotStore.addMessage("assistant", props.greetings);
};
const requestAudio = async (text) => {
    if(!KokoroStore.hasModelLoaded){
        ErrorStore.push("The Speech generation model is not loaded, please load it first.");
        return;
    }
    if(data.processingAudio){
        // one at a time, the play buttons are disabled meanwhile
        return;
    }
    data.processingAudio = true;
    KokoroStore.requestAudioGen(text);
}
const playNextAudio = () => {
    if(queue.value.length){
        let item = queue.value.shift();
        audioPlayer.value.src = item.audio;
        audioPlayer.value.play();
    }
};
const computeEmbeddings = () => {
    if(data.options.useEmbeddings && !data.computedEmbeddings){
        data.computedEmbeddings = true;
        const tools = vectorStore.toolsKeys();
        const documents = vectorStore.documentsKeys();
        if(tools.length === 0 && documents.length === 0){
            // nothing to compute: nothing to ask, nothing to say, and nobody waits
            return;
        }
        if(tools.length){
            ChatBotStore.requestEmbeddings('tool', tools);
        }
        if(documents.length){
            ChatBotStore.requestEmbeddings('document', documents);
        }
        data.pendingEmbeddings = vectorStore.getLength;
        ChatBotStore.addMessage("info", "I am computing the embeddings, please wait.");
    }
};
onMounted(() => {
    // once for the life of the widget: it moves the queue of chunks, and does nothing when the queue is empty
    audioPlayer.value.addEventListener('ended', playNextAudio);
    if(props.tools){
        vectorStore.mapTools(props.tools);
    }
    if(props.documents){
        vectorStore.mapDocuments(props.documents);
    }
    listen(props.emitter, 'ChatBotWidget#loadChatBotModel', (e) => {
        later(() => {
            props.emitter.emit('ChatBotWidget#requestMultiProgressBar', {
                status: "setup",
                title: "downloading or loading chatbot model",
                onLoad: async () => {
                    ChatBotStore.requestModelLoad(e?.force === true);
                }
            });
        }, 2000);
    });
    listen(props.emitter, 'ChatBotWidget#loadKokoroModel', (e) => {
        later(() => {
            props.emitter.emit('ChatBotWidget#requestMultiProgressBar', {
                status: "setup",
                title: "downloading or loading Kokoro model",
                onLoad: async () => {
                    KokoroStore.requestModelLoad(e?.force === true);
                }
            });
        }, 2000);
    });
    listen(KokoroStore.channel, 'ChatBotWidget#audioResp', (_) => {
        data.processingAudio = false;
    });
    listen(KokoroStore.channel, 'ChatBotWidget#AudioChunkDone', (_) => {
        // the chunks that still wait keep playing, `ended` moves the queue until it is empty
        data.processingAudio = false;
    });
    listen(KokoroStore.channel, 'ChatBotWidget#AudioChunk', (e) => {
        data.processingAudio = true;
        // not paused is playing from the moment play() is called, the time does not move until it starts
        if(!audioPlayer.value.paused){
            queue.value.push({
                text: e.text,
                audio: e.audio
            });
        }else{
            audioPlayer.value.src = e.audio;
            audioPlayer.value.play();
        }
    });
    listen(KokoroStore.channel, 'ChatBotWidget#ToEmitter', (e) => {
        props.emitter.emit(e.eventName, e.event);
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#ToEmitter', (e) => {
        if("ChatBotModelOptions#updateBtnTitle" === e.eventName){
            computeEmbeddings();
        }
        props.emitter.emit(e.eventName, e.event);
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#userEmbeddings', (e) => {
        const { tools, documents } = retrieveFor(e.embeddings);
        ChatBotStore.requestStreamingChat({
            chat_template: props.chatTemplate, 
            tools: tools, 
            documents: documents
        });
        let lastMessage = ChatBotStore.getLastMessage();
        lastMessage.embeddings = e.embeddings;
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#documentEmbeddings', (e) => {
        vectorStore.addDocumentEmbeddings(e.text, e.embeddings);
        --data.pendingEmbeddings;
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#toolEmbeddings', (e) => {
        vectorStore.addToolEmbeddings(e.text, e.embeddings);
        --data.pendingEmbeddings;
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#done', async () => {
        data.processingMessage = false;
        data.pendingMsg = "";
        if(KokoroStore.hasModelLoaded && data.options.generateSpeech && !data.processingAudio){
            data.processingAudio = true;
            let message = ChatBotStore.getLastMessage();
            let audio = await KokoroStore.getAudio(message.content);
            // make audio for message.role 'assistant' and 'info'
            if(message.role !== 'user'){
                if(audio){
                    // emit event so AudioPlayer component can play it.
                    KokoroStore.channel.emit('ChatBotWidget#audioResp', { audio: audio, text: message.content });
                    data.processingAudio = false;
                }else{
                    KokoroStore.requestStreamingAudioGen(message.content);
                }
            }else{
                data.processingAudio = false;
            }
        }
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#stream', (e) => {
        if(data.processingMessage){
            data.pendingMsg += e;
        }
    });
    ChatBotStore.executor = props.executor;
    const applyConfig = (config, store) => {
        for(const key in config){
            if(Object.prototype.hasOwnProperty.call(config, key) && 
                config[key] !== undefined){
                if(typeof config[key] === 'object' && 
                    !Array.isArray(config[key])){
                        if(store[key] !== undefined){
                            applyConfig(config[key], store[key]);
                        }
                }else{
                    if(store[key] !== undefined){
                        store[key] = config[key];
                    }
                }
            }
        }
    };
    if(!props.editable && props.config === null){
        throw Error("props.config is null, if props.editable is false, you need to provide a valid props.config");
    }
    if(props.config){
        if(props.config.generateSpeech !== undefined){
            data.options.generateSpeech = props.config.generateSpeech;
        }
        if(props.config.threshold !== undefined){
            data.options.threshold = props.config.threshold;
        }
        if(props.config.useEmbeddings !== undefined){
            data.options.useEmbeddings = props.config.useEmbeddings;
        }
        applyConfig(props.config.llm, ChatBotStore);
        applyConfig(props.config.tts, KokoroStore);
    }
    later(() => {
        resetChat();
        nextTick(() => {
            resetPosition();
        });
    }, 50);
    const parentElement = chatBox.value.parentElement;
    parentElementDisplay.value = getComputedStyle(parentElement).display;
    observer = new MutationObserver(() => {
        const wasHidden = parentElementDisplay.value === 'none';
        parentElementDisplay.value = getComputedStyle(parentElement).display;
        // it starts again when the parent is shown after being hidden, any other change of its style is not that
        if (wasHidden && parentElementDisplay.value !== 'none') {
            later(() => {
                resetChat();
                nextTick(() => {
                    resetPosition();
                });
            }, 50);
        }
    });
    observer.observe(parentElement, { attributes: true, attributeFilter: ['style'] });
});

onBeforeUnmount(() => {
    audioPlayer.value?.removeEventListener('ended', playNextAudio);
});

onUnmounted(() => {
    registered.forEach(([channel, event, handler]) => channel.off(event, handler));
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    if(observer){
        observer.disconnect();
    }
});
  /*!
   * @license SIL Open Font License 1.1 - Copyright (c) 2023, GitHub
   * https://github.com/githubnext/monaspace
   * with Reserved Font Name "Monaspace", including subfamilies: "Argon", "Neon", "Xenon", "Radon", and "Krypton"
   */
</script>

<style scoped>
    @font-face{
        font-family: 'MonaspaceRadon-Regular';
        src: url('../assets/MonaspaceRadon-Regular.otf') format('opentype');
        font-weight: normal;
        font-style: normal;
    }
    .chatbot-widget-core{
        all: initial;
        position: fixed;
        display: flex;
        flex-flow: column nowrap;
        box-sizing: border-box;
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        border: solid var(--cw-lightgreen);
        border-radius: 0.6em;
        z-index: 10;
        box-shadow: 10px 10px 4px 3px rgba(0, 0, 0, 0.4);
        scrollbar-color: var(--cw-lightgreen) var(--cw-scrollbar-track);
        font-family: 'MonaspaceRadon-Regular', Arial, Helvetica, sans-serif;
        font-weight: normal;
    }
    .chatbot-widget-expanded{
        width: 98% !important;
        height: 95% !important;
    }
    .chatbot-widget-unexpanded{
        max-width: 25% !important;
        max-height: 80% !important;
        height: auto;
    }
    .chatbot-widget-chat-closed{
        height: auto;
    }
    .chatbot-widget-chat-opened{
        height: 80%;
    }
    @media only screen and (max-width: 1280px){
        .chatbot-widget-expanded{
            width: 95% !important;
            height: 95% !important;
        }
        .chatbot-widget-unexpanded{
            max-width: 95% !important;
            max-height: 80% !important;
            height: auto;
        }
        .chatbot-widget-chat-closed{
            height: auto;
        }
        .chatbot-widget-chat-opened{
            height: 80%;
        }
    }
    ::backdrop{
        background-color: var(--cw-white);
        opacity: 0.55;
    }
    .chatbot-Options{
        background-color: var(--cw-green);
        border-radius: 1em;
        border: solid var(--cw-lightgreen);
        color: var(--cw-lightgreen);
        box-shadow: 10px 10px 4px 3px rgba(0, 0, 0, 0.4);
        box-sizing: inherit;
        margin: auto;
        font-weight: normal;
    }
    .close{
        color: var(--cw-lightgreen);
        font-size: 2.3rem;
        font-weight: bold;
        cursor: pointer;
        display: inline-flex;
        flex-flow: row nowrap;
        justify-content: end;
    }
    .close:hover{
        color: var(--cw-black);
    }
    .fill-content{
        display: flex;
        flex-flow: column nowrap;
        flex-grow: 1;
        height: inherit;
    }
    .inlined{
        display: flex;
        flex-flow: row nowrap;
    }
    .inlined h2{
        width: 100%;
        text-align: center;
    }
    .inlined-message{
        display: inline-flex;
        flex-flow: row nowrap;
        width: 100%;
        justify-content: space-evenly;
    }
    .chat-box{
        background-color: var(--cw-surface);
        overflow-y: auto;
        height: fit-content;
        display: flex;
        flex-flow: column nowrap;
        flex-grow: 1;
        border-top: solid var(--cw-lightgreen);
        border-bottom-right-radius: 0.5em;
        border-bottom-left-radius: 0.5em;
    }
    .vertical-center{
        transform: translate(0%, 50%);
    }
    .horizontal-center{
        transform: translate(50%, 0%);
    }
    .chat-messages{
        width: inherit;
        height: inherit;
        display: flex;
        flex-flow: column nowrap;
        flex-grow: 1;
        overflow-y: auto;
        scrollbar-color:  var(--cw-lightgreen) var(--cw-green);
    }
    span::selection{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
    }
    /* the widths of the rows of the fields in the options of the widget */
    .widget-options{
        --cw-field-label-width: 10.3rem;
        --cw-field-label-width-narrow: 10.6rem;
        --cw-field-label-width-tiny: 10.6rem;
    }
    .option-box {
        text-align: center;
        margin-bottom: 0.6rem;
    }
    @keyframes pulse{
        0%, 100% {
            box-shadow: 0 0 7.5px 2px var(--cw-whitesmoke);
            opacity: 1;
        }
        50% {
            box-shadow: 0 0 10px 4px var(--cw-whitesmoke);
            opacity: 0.8;
        }
    }
    @keyframes pulse-lime{
        0%, 100% {
            box-shadow: 0 0 7.5px 2px lime;
            opacity: 1;
        }
        50% {
            box-shadow: 0 0 10px 4px lime;
            opacity: 0.8;
        }
    }
    @keyframes pulse-red{
        0%, 100% {
            box-shadow: 0 0 7.5px 2px var(--cw-danger);
            opacity: 1;
        }
        50% {
            box-shadow: 0 0 10px 4px var(--cw-danger);
            opacity: 0.8;
        }
    }
</style>
