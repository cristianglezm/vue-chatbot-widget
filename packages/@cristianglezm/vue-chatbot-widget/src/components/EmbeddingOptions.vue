<template>
  <div class="embeddingOptions">
    <SwitchPanel :mode="store.isLocal" left="Model Options" right="Remote Options" @on-change="toggle">
      <template #left>
        <EmbeddingModelOptions :emitter="props.emitter" />
      </template>
      <template #right>
        <EmbeddingRemoteOptions />
      </template>
    </SwitchPanel>
    <NumberField
      v-model="threshold" class="labelInputArea" input-id="Embedding-threshold" label="Threshold: "
      tooltip="how alike a tool or document has to be to the message to be given to the model, from 0 to 1. It depends on the embedding model."
      :validate="asThreshold" min="0" max="1" step="0.01" @change="emit('change')"
    />
    <NumberField
      v-model="(maxResults as number)" class="labelInputArea" input-id="Embedding-maxResults" label="Max results: "
      tooltip="the most tools, and the most documents, given to the model for a message. Empty means all above the threshold."
      :validate="asMaxResults" min="1" step="1" @change="emit('change')"
    />
    <SafeButton class="forgetButton" data-testid="forget-vectors" :disabled="forgotten" @click="forget">
      {{ forgotten ? 'Cached vectors forgotten' : 'Forget cached vectors' }}
    </SafeButton>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import SwitchPanel from './SwitchPanel.vue';
import EmbeddingModelOptions from './EmbeddingModelOptions.vue';
import EmbeddingRemoteOptions from './EmbeddingRemoteOptions.vue';
import NumberField from './ui/NumberField.vue';
import SafeButton from './ui/SafeButton.vue';
import { useEmbeddingStore } from '../stores/EmbeddingStore';
import { DEFAULT_EMBEDDING_MODEL } from '../services/embeddingModels';
import type { Emitter, EventType } from 'mitt';

const props = defineProps<{ emitter: Emitter<Record<EventType, unknown>> }>();
// the widget keeps these two with its own options; `change` says that there is something to save
const threshold = defineModel<number>('threshold', { required: true });
const maxResults = defineModel<number | string>('maxResults', { default: '' });
const emit = defineEmits<{ change: [] }>();

const store = useEmbeddingStore();
const forgotten = ref(false);

const asThreshold = (value: unknown) => {
    const number = Number(value);
    if(value === '' || Number.isNaN(number)){
        return DEFAULT_EMBEDDING_MODEL.threshold;
    }
    return Math.min(Math.max(number, 0), 1);
};
// empty: no limit
const asMaxResults = (value: unknown) => {
    const number = Math.floor(Number(value));
    return number >= 1 ? number : '';
};

const toggle = async () => {
    await store.setLocal(!store.isLocal);
};
const forget = async () => {
    await store.forgetVectors();
    forgotten.value = true;
};
</script>

<style scoped>
    .embeddingOptions{
        text-align: start;
        --cw-field-label-width: 9.6rem;
    }
    .labelInputArea{
        margin: 0.3rem 0.6rem;
    }
    .forgetButton{
        display: block;
        margin: 0.6rem auto;
    }
</style>
