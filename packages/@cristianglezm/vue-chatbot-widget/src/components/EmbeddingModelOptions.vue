<template>
  <div class="ModelOptions-container">
    <h2>Embeddings Options</h2>
    <SelectField
      v-model="store.modelOptions.host" class="labelInputArea" input-id="Embedding-hostSelect" label="Host: " tooltip="Host to use for downloading models"
      :options="HOSTS" @change="onChange"
    />
    <TextField
      v-model="store.modelOptions.model" class="labelInputArea" input-id="Embedding-model" label="Model: "
      tooltip="embedding model used to find the tools and documents of a message" :disabled="store.modelOptions.host !== 'localhost'" @change="onChange"
    />
    <div class="labelInputArea deviceRow">
      <ToolTip info="run model using device" />
      <label>Device: </label>
      <div class="deviceSelect">
        <RadioField v-model="(store.modelOptions.device as never)" input-id="Embedding-cpu" name="embeddingDevice" value="CPU" label="CPU" @change="onChange" />
        <RadioField v-model="(store.modelOptions.device as never)" input-id="Embedding-gpu" name="embeddingDevice" value="GPU" label="GPU" :disabled="!isGPUAvailable()" @change="onChange" />
      </div>
    </div>
    <SelectField
      v-model="store.modelOptions.dtype" class="labelInputArea" input-id="Embedding-dtype" label="dtype: " tooltip="model weights dtype to download, use, etc"
      :options="DTYPES" @change="onChange"
    />
    <SafeButton class="loadButton" data-testid="load-embedding-model" :disabled="!canLoad" @click="loadModel">
      {{ btnTitle }}
    </SafeButton>
    <div class="cacheRow">
      <template v-if="cacheOpen && hasCachedFiles">
        <SafeButton data-testid="close-embedding-cache" @click="cacheOpen = false">
          Close
        </SafeButton>
        <CacheManager :cache-name="CACHE_KEY" @on-delete-host="onDeleteHost" @on-delete-files="onDeleteFiles" />
      </template>
      <SafeButton v-else data-testid="open-embedding-cache" :disabled="!hasCachedFiles" @click="cacheOpen = true">
        Manage model cache
      </SafeButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import CacheManager from './CacheManager.vue';
import SafeButton from './ui/SafeButton.vue';
import ToolTip from './ToolTip.vue';
import RadioField from './ui/RadioField.vue';
import SelectField from './ui/SelectField.vue';
import TextField from './ui/TextField.vue';
import { CacheManager as CacheStore } from '../stores/CacheManager';
import { isGPUAvailable } from '../stores/AIUtils';
import { CACHE_KEY } from '../stores/EmbeddingStore/Embeddings';
import { useEmbeddingStore } from '../stores/EmbeddingStore';
import { defaultEmbeddingModelOptions } from '../protocol/defaults';
import type { Emitter, EventType } from 'mitt';
import { useListeners } from '../composables/useListeners';

const HOSTS = [{ value: 'huggingface', label: 'Hugging Face' }, { value: 'localhost', label: 'Localhost' }];
const DTYPES = ['fp32', 'fp16', 'q8', 'int8', 'uint8', 'q4', 'q4f16', 'bnb4'].map((value) => ({ value }));
// what the file of the weights of each dtype ends with, where it is not `_<dtype>`
const WEIGHTS_SUFFIX: Record<string, string> = { fp32: '', q8: '_quantized' };

const props = defineProps<{ emitter: Emitter<Record<EventType, unknown>> }>();
const store = useEmbeddingStore();
const btnTitle = ref('Download Model');
const forceReload = ref(false);
const cache = new CacheStore(CACHE_KEY);
const cacheOpen = ref(false);
const hasCachedFiles = ref(false);

// another model or other options than the loaded ones can be loaded too
const canLoad = computed(() => forceReload.value || !store.hasModelLoaded || store.hasModelOptionsChanged);
const listeners = useListeners();

const onChange = () => {
    if(store.modelOptions.host !== 'localhost'){
        store.modelOptions.model = defaultEmbeddingModelOptions().model;
    }
    store.saveModelOptions();
    updateBtnTitle();
};

const loadModel = () => {
    // `force` downloads it again even if the worker has these options loaded, i.e. its cache was deleted
    props.emitter.emit('ChatBotWidget#loadEmbeddingModel', { force: forceReload.value });
    forceReload.value = false;
};

const updateBtnTitle = async () => {
    const weights = store.modelOptions.dtype;
    const files = ['config.json', 'tokenizer.json', 'tokenizer_config.json', `model${WEIGHTS_SUFFIX[weights] ?? `_${weights}`}.onnx`];
    // (on a page with no Cache Storage nothing is known to be there: the cache store says so itself)
    await cache.reload();
    hasCachedFiles.value = cache.size() > 0;
    const host = store.modelOptions.host === 'huggingface' ? 'https://huggingface.co' : 'http://localhost';
    btnTitle.value = cache.hasFiles(host, files) ? 'Load Model' : 'Download Model';
};
// what was deleted has to be downloaded again, even by a worker that has the model loaded
const onDeleteHost = () => {
    forceReload.value = true;
    onDeleteFiles();
};
const onDeleteFiles = () => {
    props.emitter.emit('AppOptions#recalcSpace', undefined);
    updateBtnTitle();
};
const titleLater = () => listeners.later(updateBtnTitle, 500);

onMounted(() => {
    updateBtnTitle();
    listeners.listen(props.emitter, 'EmbeddingModelOptions#updateBtnTitle', titleLater);
    listeners.listen(props.emitter, 'modelOptions#forceReload', () => {
        forceReload.value = true;
        titleLater();
    });
});

onUnmounted(() => {
    listeners.dispose();
});
</script>

<style scoped>
    .ModelOptions-container{
        padding: 0.6rem;
        margin: 0.6rem;
        --cw-field-label-width: 9.6rem;
        --cw-field-width: 50%;
        --cw-field-width-narrow: 50%;
    }
    h2{
        text-align: center;
    }
    .labelInputArea{
        margin: 0.3rem 0;
    }
    .deviceRow label{
        display: inline-block;
        width: var(--cw-field-label-width, 9.6rem);
        margin-right: 0.3rem;
    }
    .deviceSelect{
        display: inline-block;
    }
    .loadButton{
        display: block;
        margin: 0.6rem auto;
    }
    .cacheRow{
        text-align: center;
    }
</style>
