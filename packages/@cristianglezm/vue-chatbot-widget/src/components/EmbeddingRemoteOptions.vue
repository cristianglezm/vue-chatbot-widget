<template>
  <div class="remoteOptions-container">
    <h2>Embeddings Options</h2>
    <TextField
      v-model="store.remoteOptions.url" class="labelInputArea" input-id="Embedding-url" label="Url: "
      tooltip="Url of the server, without /v1/embeddings." @change="onChange"
    />
    <TextField
      v-model="store.remoteOptions.api_key" class="labelInputArea" input-id="Embedding-apiKey" label="Api Key: "
      tooltip="leave empty if the server does not ask for one. The texts of your tools and documents are sent to the server." @change="onChange"
    />
    <TextField
      v-model="store.remoteOptions.model" class="labelInputArea" input-id="Embedding-remoteModel" label="Model: "
      tooltip="name of the model as the server knows it." @change="onChange"
    />
    <NumberField
      v-model="store.remoteOptions.dimensions" class="labelInputArea" input-id="Embedding-dimensions" label="Dimensions: "
      tooltip="how many numbers each vector of the model has." :validate="dimensions" min="1" step="1" @change="onChange"
    />
    <TextField
      v-model="store.remoteOptions.queryPrefix" class="labelInputArea" input-id="Embedding-queryPrefix" label="Query prefix: "
      tooltip="written before a question, as the model asks (e5: 'query: '). It can be empty." @change="onChange"
    />
    <TextField
      v-model="store.remoteOptions.documentPrefix" class="labelInputArea" input-id="Embedding-documentPrefix" label="Document prefix: "
      tooltip="written before a tool or a document, as the model asks (e5: 'passage: '). It can be empty." @change="onChange"
    />
  </div>
</template>

<script setup lang="ts">
import NumberField from './ui/NumberField.vue';
import TextField from './ui/TextField.vue';
import { useEmbeddingStore } from '../stores/EmbeddingStore';
import { defaultRemoteEmbeddingOptions } from '../protocol/defaults';

const store = useEmbeddingStore();

const dimensions = (value: unknown) => {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : defaultRemoteEmbeddingOptions().dimensions;
};
const onChange = () => store.saveRemoteOptions();
</script>

<style scoped>
    .remoteOptions-container{
        padding: 0.6rem;
        margin: 0.6rem;
        --cw-field-width: 50%;
        --cw-field-width-narrow: 50%;
    }
    h2{
        text-align: center;
    }
    .labelInputArea{
        margin: 0.3rem 0;
    }
</style>
