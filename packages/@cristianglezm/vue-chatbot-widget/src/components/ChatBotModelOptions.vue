<template>
  <div class="ModelOptions-container">
    <h2> ChatBot Model Options</h2>
    <div id="chatbot-host-option" class="option-box labelInputArea">
      <ToolTip :info="'Host from which to download the model'" />
      <label for="chatbot-host-select"> Host: </label>
      <select id="chatbot-host-select" v-model="data.modelOptions.host" class="styled-select" name="hosts" @change="onChange()">
        <option value="huggingface"> https://huggingface.co </option>
        <option value="localhost"> http://localhost </option>
      </select>
    </div>
    <div id="chatbot-model-option" class="option-box labelInputArea">
      <ToolTip :info="'model to download'" />
      <label for="chatbot-model-id"> Model: </label>
      <!-- on the hub the model is one of the list of the app (a select); on the local host it is typed; with no list, or one model, it is fixed -->
      <select v-if="hasChoice" id="chatbot-model-id" v-model="data.modelOptions.model" class="styled-select" name="models" @change="onModelChange()">
        <option v-for="entry in models" :key="entry.id" :value="entry.id">{{ entry.label || entry.id }}</option>
      </select>
      <input v-else id="chatbot-model-id" v-model="data.modelOptions.model" type="text" :class="{'disabled': !isLocalHost}" :disabled="isLocalHost === false" :placeholder="data.defaultModel" @change="onChange()">
    </div>
    <div id="chatbot-device-option" class="option-box labelInputArea">
      <ToolTip :info="'where to run the model'" />
      <label for="chatbot-device-cpu"> Device: </label>
      <input id="chatbot-device-cpu" v-model="data.modelOptions.device" type="radio" name="chatbot-device" value="CPU" @change="onChange()"> CPU
      <input id="chatbot-device-gpu" v-model="data.modelOptions.device" type="radio" name="chatbot-device" :disabled="isGPUAvailable() === false" value="GPU" @change="onChange()"> GPU
    </div>
    <div id="chatbot-model-dtype" class="option-box labelInputArea">
      <ToolTip :info="'select which quantification the model will have.'" />
      <label for="chatbot-quant-select-dtype"> DType: </label>
      <select id="chatbot-quant-select-dtype" v-model="data.modelOptions.dtype" class="styled-select" name="quants-dtype" @change="onChange()">
        <option v-for="val in quants" :key="val" :value="val">
          {{ val }}
        </option>
      </select>
    </div>
    <div style="text-align: center;">
      <button class="safe-button" :class="{ 'disabled': isModelLoaded() }" @click="loadModel"> {{ data.btnTitle }}</button>
    </div>
    <div v-if="data.openCache && isModelDownloaded()" style="text-align: center;">
      <button class="safe-button" @click="data.openCache = false"> Close </button>
      <CacheManager :cacheName="data.cacheKey" @on-delete-host="reloadCache(); forceReload();" @on-delete-files="reloadCache()" />
    </div>
    <div v-else style="text-align: center;">
      <button class="safe-button" :class="{'disabled': !isModelDownloaded() }" :disabled="!isModelDownloaded()" @click="openCacheManager()"> Manage model cache </button>
    </div>
  </div>
</template>

<script setup>
  import { computed, nextTick, onMounted, onUnmounted, reactive } from 'vue';
  import { ChatBot, isGPUAvailable, CACHE_KEY as CHATBOT_CACHE_KEY } from '../stores/ChatBotStore/ChatBot'
  import { useChatBotStore } from '../stores/ChatBotStore';
  import { CacheManager as CM } from '../stores/CacheManager';
  import CacheManager from './CacheManager.vue';
  import ToolTip from './ToolTip.vue';
  import { CHAT_DTYPES, defaultModelId } from '../services/modelCatalog';

  const props = defineProps({
      emitter: {
        type: Object,
        required: true,
      }
  });
  const emitter = props.emitter;
  const ChatBotStore = useChatBotStore();
  
  let data = reactive({
    modelOptions: ChatBotStore.modelOptions,
    openCache: false,
    cacheKey: CHATBOT_CACHE_KEY,
    forceReload: false,
    defaultModel: ChatBot.modelOptions.model,
    btnTitle: "download / load model"
  });
  let cm = new CM(data.cacheKey);
  const quants = CHAT_DTYPES;
  // the models that the app lets the person choose on the hub, and the one that gives way when a model is not in the list
  const models = ChatBotStore.models;
  const hubDefault = defaultModelId(models, data.defaultModel);
  const isLocalHost = computed(() => {
    return data.modelOptions.host === 'localhost';
  });
  const hasChoice = computed(() => !isLocalHost.value && models.length > 1);
  const reloadCache = () => {
    emitter.emit('AppOptions#recalcSpace');
    cm.reload();
  };
  const forceReload = () => {
    data.forceReload = true;
  };
  const isModelLoaded = () => {
    return ChatBotStore.hasModelLoaded && !data.forceReload;
  };
  const isModelDownloaded = () => {
    return cm.size() > 0;
  };
  const isModelInCache = () => {
    let host = "https://huggingface.co";
    if(ChatBotStore.modelOptions.host !== "huggingface"){
      host = "http://localhost";
    }
    const getQuantName = (quantType) => {
      ///@todo add conversions for missing types?
      switch(quantType){
        case "q8": return "_quantized";
        case "fp32": return "";
        default: return "_" + quantType;
      }
    };
    let dtype = "model" + getQuantName(ChatBotStore.modelOptions.dtype) + ".onnx";
    return cm.hasFiles(host, ["config.json", "tokenizer_config.json", 
                        "tokenizer.json", "generation_config.json", dtype]);
  };
  const loadModel = async () => {
    if(isModelLoaded()){
      return;
    }
    emitter.emit("ChatBotWidget#loadChatBotModel", { force: data.forceReload });
    data.forceReload = false;
  }
  const hasModelOptionsChanged = () => {
    return ChatBotStore.hasModelOptionsChanged;
  };
  const setCorrectBtnTitle = () => {
    if(isModelInCache()){
      data.btnTitle = "Load Model";
    }else{
      data.btnTitle = "Download Model";
    }
  };
  // a model of the list was chosen: it brings its dtype and the way of generating that suit it
  const onModelChange = () => {
    ChatBotStore.selectModel(data.modelOptions.model);
    onChange();
  };
  const onChange = () => {
    const listed = models.some((entry) => entry.id === data.modelOptions.model);
    if(data.modelOptions.model === "" || (data.modelOptions.host === "huggingface" && !listed)){
      // a model that the list does not have (or no model) gives way to the first one, with what suits it; with no list, to the default
      if(ChatBotStore.applyModel(hubDefault)){
        ChatBotStore.saveGenerationOptions();
      }else{
        data.modelOptions.model = hubDefault;
      }
    }
    if(hasModelOptionsChanged()){
      data.forceReload = true;
    }else{
      data.forceReload = false;
    }
    ChatBotStore.saveModelOptions();
    setCorrectBtnTitle();
  };
  const openCacheManager = () => {
    if(isModelDownloaded()){
      data.openCache = true;
    }
  }
  // the handlers are named so onUnmounted removes only these, `off(type)` would remove everybody's
  const onUpdateBtnTitle = () => {
    nextTick(() => {
      reloadCache();
      setCorrectBtnTitle();
    });
  };
  const onForceReload = () => {
    data.forceReload = true;
  };
  let titleTimer = null;
  onMounted(() => {
    ChatBotStore.saveModelOptions();
    titleTimer = setTimeout(() => {
      titleTimer = null;
      data.btnTitle = isModelDownloaded() ? "Load Model" : "Download Model";
    }, 500);
    emitter.on('ChatBotModelOptions#updateBtnTitle', onUpdateBtnTitle);
    emitter.on('modelOptions#forceReload', onForceReload);
  });
  onUnmounted(() => {
    clearTimeout(titleTimer);
    emitter.off('ChatBotModelOptions#updateBtnTitle', onUpdateBtnTitle);
    emitter.off('modelOptions#forceReload', onForceReload);
  });
</script>

<style scoped>
  .ModelOptions-container{
    background-color: var(--cw-green);
    border: solid var(--cw-lightgreen);
    border-radius: 2rem;
    margin: 1em 1em;
    padding: 1em 1em;
  }
  .ModelOptions-container h2{
    text-align: center;
  }
  .safe-button{
      position: relative;
      font-size: 1.25rem;
      border-radius: 19.6rem 20.9rem 9.6rem 8.4rem;
      margin: 0.6rem 0.6rem 0rem 1.25rem;
      cursor: pointer;
      border-color: var(--cw-lightgreen);
      background-color: var(--cw-green);
      color: var(--cw-lightgreen);
  }
  .safe-button:hover{
      background-color: var(--cw-lightgreen);
      border-color: var(--cw-green);
      color: var(--cw-green);
  }
  .option-box {
      margin-bottom: 0.6rem;
  }
  .labelInputArea {
      display: block;
      padding-top: 0.31rem;
  }
  .labelInputArea label{
      width: 10rem;
      display: inline-block;
      margin: 0rem 0rem 0rem 0.93rem;
  }
  .labelInputArea input[type=text]{
        vertical-align:top;
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        border: solid var(--cw-lightgreen);
        border-radius: 8rem;
        margin: 0.125rem 0rem 0rem 0.125rem;
        text-align: center;
        box-shadow: inset 0rem 0rem 0.3rem 0.125rem var(--cw-black);
        width: 50%;
        font-size: 1.25rem;
    }
    .labelInputArea input[type=radio]{
        background-color: var(--cw-green);
        color:var(--cw-lightgreen);
        border: solid var(--cw-lightgreen);
        border-radius: 1.25rem;
        cursor: pointer;
        display: inline-grid;
        place-content: center;
        grid-template-columns: 0.5em auto;
        gap: 0.1em;
        font-size: 2rem;
        font-weight: bold;
        -webkit-appearance: none;
        appearance: none;
        box-shadow: inset 0rem 0rem 0.2rem 0.125rem var(--cw-black);
    }
    .labelInputArea input[type="radio"]::before{
        content: "";
        width: 0.60em;
        height: 0.65em;
        transform: scale(0);
        transition: 120ms transform cubic-bezier(0.175, 0.885, 0.32, 1.275);
        box-shadow: inset 2em 2em var(--cw-lightgreen);
        transform-origin: top left;
        clip-path: circle(9px);
    }
    .labelInputArea input[type="radio"]:checked::before{
        transform: scale(1);
    }
    .labelInputArea input[type="radio"]:disabled{
      opacity: 0.5;
      cursor: not-allowed;
    }
    .styled-select{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        border: solid var(--cw-lightgreen);
        padding: 0.5rem;
        font-size: 1.25rem;
        cursor: pointer;
        box-shadow: inset 0rem 0rem 0.3rem 0.125rem var(--cw-black);
        border-radius: 1.25rem;
        text-align: center;
    }
    .styled-select::selection{
      background-color: var(--cw-green);
      color:var(--cw-lightgreen);
      cursor: pointer;
    }
    .styled-select:hover{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
    }
    .styled-select:focus{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
        border-radius: 2.5em;
        cursor: pointer;
    }
    .styled-select::after{
        content: '▼';
        position: absolute;
        right: 0.625rem;
        pointer-events: none;
        transition: 0.2s ease;
    }
    .styled-select:focus-within::after {
      transform: rotateX(0.5turn) translateY(-2px);
    }
    .styled-select select::selection, .styled-select option:checked{
      background-color: var(--cw-green);
      color: var(--cw-lightgreen);
    }
    .styled-select option:hover{
      background-color: var(--cw-green);
      color:var(--cw-lightgreen);
      cursor: pointer;
    }
    .disabled{
      cursor: not-allowed;
      opacity: 0.5;
    }
    @media only screen and (max-width: 1280px){
      .safe-button{
          font-size: 0.9rem;
          margin: 0.6rem 0.6rem 0rem 1.25rem;
      }
      .labelInputArea label{
          width: 5rem;
          display: inline-block;
          margin: 0rem 0rem 0rem 0.93rem;
      }
      .labelInputArea input[type=text]{
          width: 48%;
          font-size: 0.9rem;
      }
      .labelInputArea input[type=radio]{
          font-size: 0.9rem;
      }
      .labelInputArea input[type="radio"]::before{
          clip-path: circle(3px);
      }
      .styled-select{
          padding: 0.2rem;
          font-size: 0.9rem;
      }
      .labelInputArea select{
          width: 50%;
      }
    }
    @media only screen and (max-width: 448px){
      .ModelOptions-container{
        font-size: 0.75rem;
      }
      .labelInputArea label{
          width: 5rem;
          display: inline-block;
          margin: 0rem 0rem 0rem 0.93rem;
      }
      .labelInputArea input[type=text]{
          width: 48%;
          font-size: 0.9rem;
      }
      .labelInputArea select{
          width: 50%;
      }
    }
</style>