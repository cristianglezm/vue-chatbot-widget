<template>
  <div
    id="chatbot-grabbable"
    ref="chatBox" class="chatbot-widget-core" 
    :class="{'chatbot-widget-expanded': expanded, 'chatbot-widget-unexpanded': !expanded, 'chatbot-widget-chat-opened': chatOpened, 'chatbot-widget-chat-closed': !chatOpened }"
    :style="{ left: `${position.x}px`, top: `${position.y}px` }"
  >
    <div class="fill-content">
      <WidgetToolbar
        :editable="props.editable" :expanded="expanded" :chat-opened="chatOpened" :dragging="isDragging" :online="isChatBotOnline"
        @toggle-options="toggleOptions()" @fullscreen="FullScreenMode" @grab-mouse="onMouseDown" @grab-touch="onTouchStart"
        @load-model="loadChatBot()" @toggle-chat="toggleMessageWindow()"
      />
      <div v-if="chatOpened" class="chat-box">
        <div class="chat-messages">
          <div v-for="message in chatHistory" :key="message.id" class="fill-content">
            <div v-if="message.role !== 'system'" @mouseover="hoveredId = message.id" @mouseleave="hoveredId = null">
              <ChatMessage
                :role="message.role" :content="message.content"
                :reasoning="message.reasoning ? { text: message.reasoning.text, streaming: message.reasoning.status === 'streaming' } : null"
              />
              <MessageActions
                v-show="message.role === 'assistant' && hoveredId === message.id"
                :content="message.content" :audio-player="audioPlayer" :processing-audio="processingAudio" :busy="isBusy"
                @request-audio="requestAudio" @regenerate="regenerate(message.id)"
              />
            </div>
          </div>
          <ChatMessage
            v-if="pendingShown" role="assistant" :content="pending.content" follow
            :reasoning="pending.thinking || pending.reasoning ? { text: pending.reasoning ?? '', streaming: pending.thinking } : null"
          />
          <ChatMessage v-if="chat.processingMessage && !pendingShown" id="pending-msg" v-scroll-into-view role="assistant">
            <TypingIndicator />
          </ChatMessage>
        </div>
        <ToolSteps v-if="ChatBotStore.toolStep" :step="ChatBotStore.toolStep" :max="ChatBotStore.maxToolRounds" @stop="ChatBotStore.stopTools()" />
        <ChatInput v-model="chat.message" :busy="isBusy" @send="sendMessage()">
          <template #extras>
            <PlusMenu v-if="uploadsAllowed">
              <FilesPanel
                :sent-to-server="!ChatBotStore.isLocal || (data.options.useEmbeddings && !EmbeddingStore.isLocal)"
                @added="prepareEmbeddings()"
              />
            </PlusMenu>
          </template>
        </ChatInput>
      </div>
      <ModalDialog
        id="ChatBot-dialog-options" ref="optionsDialog" title="Options" closable size="fit"
        @dismiss="optionsDialog.close()" @close="data.openOptions = false"
      >
        <div class="widget-options">
          <CheckboxField
            v-model="data.options.generateSpeech" class="option-box" input-id="generateSpeech" label="Generate Speech: "
            tooltip="if checked it will automatically generate text-to-speech for each message generated." @change="onSpeechChange"
          />
          <CheckboxField
            v-model="data.options.useEmbeddings" class="option-box" input-id="useEmbeddings" label="Use Embeddings: "
            tooltip="if checked, only the tools and documents close to your message are given to the model. It uses a small model of its own." @change="onEmbeddingsChange"
          />
          <NumberField
            v-model="data.options.maxToolRounds" class="option-box" input-id="maxToolRounds" label="Max tool steps: "
            tooltip="how many times the model can be given what a tool did, to call another or to answer. 0 is never."
            :validate="asToolRounds" min="0" step="1" @change="onChange"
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
          <DetailsPanel v-if="data.options.generateSpeech" summary="TTS Options">
            <SwitchPanel :mode="KokoroStore.isLocal" :left="'Model Options'" :right="'Remote Options'" @on-change="togglePanelKokoro">
              <template #left>
                <KokoroModelOptions :emitter="emitter" />
              </template>
              <template #right>
                <TTSRemoteOptions />
              </template>
            </SwitchPanel>
          </DetailsPanel>
          <DetailsPanel v-if="data.options.useEmbeddings" summary="Embeddings Options">
            <EmbeddingOptions
              v-model:threshold="data.options.threshold" v-model:max-results="data.options.maxResults"
              :emitter="emitter" @change="onChange"
            />
          </DetailsPanel>
        </div>
      </ModalDialog>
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
 * - `executor` (Function, optional): A custom function to execute tasks when the chatbot calls a tool. it should return {infoForUser: [], textForUser: [], commandsToConfirm: []}, or a promise of it; add `done: Promise` for work that goes on (see the README)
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
import { reactive, ref, computed, toRaw, watch, onMounted, onBeforeUnmount, onUnmounted } from 'vue';
import mitt from 'mitt';
import { useChatBotStore } from '../stores/ChatBotStore';
import { useKokoroStore } from '../stores/KokoroStore';
import { useAudioQueue } from '../composables/useAudioQueue';
import { useListeners } from '../composables/useListeners';
import { useRestartOnShow } from '../composables/useRestartOnShow';
import { useModelLifecycle } from '../composables/useModelLifecycle';
import { applyWidgetConfig } from '../services/widgetConfig';
import { useErrorStore } from '../stores/ErrorStore';
import { useVectorStore } from '../stores/vectorStore';
import { useEmbeddingStore } from '../stores/EmbeddingStore';
import { useUploadStore } from '../stores/UploadStore';
import { useRetrieval } from '../composables/useRetrieval';
import EmbeddingOptions from './EmbeddingOptions.vue';
import NumberField from './ui/NumberField.vue';
import ToolSteps from './ToolSteps.vue';
import PlusMenu from './PlusMenu.vue';
import FilesPanel from './FilesPanel.vue';
import { useWidgetPlacement } from '../composables/useWidgetPlacement';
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
import ModalDialog from './ui/ModalDialog.vue';
import { useChatFlow } from '../composables/useChatFlow';
import ErrorModal from './ErrorModal.vue';

const ErrorStore = useErrorStore();
const ChatBotStore = useChatBotStore();
const KokoroStore = useKokoroStore();
const vectorStore = useVectorStore();
const EmbeddingStore = useEmbeddingStore();
const UploadStore = useUploadStore();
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
const {
    position, onMouseDown, onTouchStart, isDragging, chatOpened, expanded, resetPosition, toggleChat: toggleMessageWindow, fullScreen: FullScreenMode,
} = useWidgetPlacement(chatBox);
const audioPlayer = ref(null);
const optionsDialog = ref(null);
// the message that the pointer is over, for the buttons that show on an answer
const hoveredId = ref(null);
const data = reactive({
    openOptions: false,
    // what the widget saved over the defaults: a save that is corrupt, or from a version with fewer options, is not a widget that fails
    options: ChatBotStore.settings.loadOptions(ChatBotStore.settings.widgetKey, {
        generateSpeech: false,
        useEmbeddings: true,
        threshold: 0.7,
        maxResults: '',
        maxToolRounds: 10,
    }),
});

// the app can take the files away, for all or for a model of its list (that a server runs is not in the list)
const uploadsAllowed = computed(() => props.config?.uploads !== false &&
    !(ChatBotStore.isLocal && ChatBotStore.models.find((model) => model.id === ChatBotStore.modelOptions.model)?.uploads === false));
const { contextFor, prepare: prepareEmbeddings, computing } = useRetrieval({
    props, options: data.options, embeddingStore: EmbeddingStore, errorStore: ErrorStore, uploadStore: UploadStore,
    uploadsAllowed: () => uploadsAllowed.value,
    say: (text) => ChatBotStore.addMessage('info', text),
});
// a model of the browser that the chat cannot search without
const embeddingsNeeded = () => data.options.useEmbeddings && EmbeddingStore.isLocal && EmbeddingStore.hasWorker() &&
    Boolean(props.tools?.length || props.documents?.length || (uploadsAllowed.value && UploadStore.files.length));
const {
    chat, pending, pendingShown, isChatBusy, sendMessage, regenerate, onStream, finish,
} = useChatFlow({ props, chatBotStore: ChatBotStore, errorStore: ErrorStore, contextFor });
const {
    processing: processingAudio, requestAudio, onResponse: onAudioResponse, onChunk: onAudioChunk, onChunkDone: onAudioChunkDone,
    speakAnswer, attach: attachAudioPlayer, detach: detachAudioPlayer,
} = useAudioQueue({ player: () => audioPlayer.value, options: data.options, kokoroStore: KokoroStore, chatBotStore: ChatBotStore, errorStore: ErrorStore });
const chatHistory = computed(() => {
    return ChatBotStore.getChatHistory;
});
const isBusy = computed(() => {
    return processingAudio.value || isChatBusy.value || computing.value;
});
// what the widget registers is taken away when it is unmounted, and nothing else (the emitter is the app's)
const { listen, later, dispose } = useListeners();
const { isChatBotOnline, togglePanelLLM, togglePanelKokoro, loadChatBot, listenForLoads } = useModelLifecycle({
    emitter: props.emitter, chatBotStore: ChatBotStore, kokoroStore: KokoroStore, options: data.options, embeddingStore: EmbeddingStore, embeddingsNeeded, listen, later,
});
const onChange = () => {
    ChatBotStore.settings.save(ChatBotStore.settings.widgetKey, toRaw(data.options));
}
watch(() => data.options.maxToolRounds, (rounds) => { ChatBotStore.maxToolRounds = rounds; });
const asToolRounds = (value) => {
    const number = Number(value);
    return value !== '' && Number.isInteger(number) && number >= 0 ? number : 10;
};
// the store is where the app's executor reads documents from: it is given what the app has, also when that changes
watch(() => [...(props.tools ?? []), ...(props.documents ?? [])], () => {
    if(props.tools){
        vectorStore.mapTools(props.tools);
    }
    if(props.documents){
        vectorStore.mapDocuments(props.documents);
    }
}, { immediate: true });
// a model that is not used does not stay in memory
const onSpeechChange = () => {
    onChange();
    if(!data.options.generateSpeech){
        KokoroStore.requestReset();
    }
};
const onEmbeddingsChange = () => {
    onChange();
    if(!data.options.useEmbeddings){
        EmbeddingStore.requestReset();
    }
};
const toggleOptions = () => {
    if(!props.editable){
        return;
    }
    // `openOptions` follows what the dialog says (`close`), also when Esc closed it
    if(data.openOptions){
        optionsDialog.value.close();
    }else{
        optionsDialog.value.open();
        data.openOptions = true;
    }
};
const resetChat = () => {
    ChatBotStore.clearMessages();
    if(props.system){
        ChatBotStore.addMessage("system", props.system);
    }
    ChatBotStore.addMessage("assistant", props.greetings);
};
// a new conversation when the widget is mounted and when the element that holds it is shown again
const { watch: watchParent, stop: stopWatchingParent } = useRestartOnShow({ element: chatBox, restart: resetChat, place: resetPosition, later });
onMounted(() => {
    UploadStore.load();
    attachAudioPlayer();
    listenForLoads();
    listen(KokoroStore.channel, 'ChatBotWidget#audioResp', onAudioResponse);
    listen(KokoroStore.channel, 'ChatBotWidget#AudioChunkDone', onAudioChunkDone);
    listen(KokoroStore.channel, 'ChatBotWidget#AudioChunk', onAudioChunk);
    // the progress of a load says whose it is: the dialog waits for every one of them
    const relay = (source, e) => {
        props.emitter.emit(e.eventName, e.eventName === 'ChatBotWidget#requestMultiProgressBar' ? { ...e.event, source } : e.event);
    };
    listen(KokoroStore.channel, 'ChatBotWidget#ToEmitter', (e) => {
        relay('speech', e);
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#ToEmitter', (e) => {
        relay('chat', e);
    });
    listen(EmbeddingStore.channel, 'ChatBotWidget#ToEmitter', (e) => {
        if(e.eventName === 'EmbeddingModelOptions#updateBtnTitle'){
            prepareEmbeddings();
        }
        relay('embeddings', e);
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#done', async () => {
        finish();
        await speakAnswer();
    });
    listen(ChatBotStore.channel, 'ChatBotWidget#stream', onStream);
    // what streamed was a tool call: the next round writes from the start
    listen(ChatBotStore.channel, 'ChatBotWidget#round', () => { chat.pendingMsg = ''; });
    // a confirmed command goes on with its turn: the chat is busy again until it is done
    listen(ChatBotStore.channel, 'ChatBotWidget#resume', () => { chat.processingMessage = true; });
    ChatBotStore.executor = props.executor;
    if(!props.editable && props.config === null){
        throw Error("props.config is null, if props.editable is false, you need to provide a valid props.config");
    }
    if(props.config){
        applyWidgetConfig(props.config, data.options, ChatBotStore, KokoroStore);
    }
    watchParent();
});

onBeforeUnmount(() => {
    detachAudioPlayer();
});

onUnmounted(() => {
    dispose();
    stopWatchingParent();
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
    .fill-content{
        display: flex;
        flex-flow: column nowrap;
        flex-grow: 1;
        height: inherit;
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
        /* the dialog centres what it holds: a row of options whose control is as wide as its text would be centred as a whole */
        text-align: start;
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
