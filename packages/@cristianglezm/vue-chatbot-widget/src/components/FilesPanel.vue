<template>
  <div class="files-panel">
    <SafeButton size="small" data-testid="add-files" @click="input?.click()">
      Add files
    </SafeButton>
    <input ref="input" type="file" multiple :accept="ACCEPTED_FILES" hidden @change="onPicked">
    <p v-if="store.files.length === 0">
      Text or Markdown, up to 1 MB each.
    </p>
    <ul v-else aria-label="Added files">
      <li v-for="file in store.files" :key="file.name">
        <span :title="file.name">{{ file.name }}</span>
        <UnsafeButton size="small" :aria-label="`Remove ${file.name}`" @click="store.remove(file.name)">
          ×
        </UnsafeButton>
      </li>
    </ul>
    <p v-if="props.sentToServer" class="server-note">
      The text of these files is sent to your server.
    </p>
  </div>
</template>

<script setup lang="ts">
/** The files that the person adds for the model to read. */
import { ref } from 'vue';
import SafeButton from './ui/SafeButton.vue';
import UnsafeButton from './ui/UnsafeButton.vue';
import { ACCEPTED_FILES } from '../services/extractFile';
import { useUploadStore } from '../stores/UploadStore';

const props = defineProps<{ sentToServer?: boolean }>();
const emit = defineEmits<{ added: [] }>();
const store = useUploadStore();
const input = ref<HTMLInputElement>();

const onPicked = async () => {
    const field = input.value!;
    const picked = [...field.files ?? []];
    // (so that the same file can be picked again)
    field.value = '';
    for(const file of picked){
        await store.add(file);
    }
    // (what is already there is cached: only what is new is embedded)
    emit('added');
};
</script>

<style scoped>
    .files-panel{
        display: flex;
        flex-flow: column nowrap;
        gap: 0.4rem;
        --cw-button-margin: 0;
    }
    ul{
        list-style: none;
        margin: 0;
        padding: 0;
    }
    li{
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.6rem;
        margin-bottom: 0.3rem;
    }
    li span{
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    p{
        margin: 0;
        font-size: 0.9rem;
    }
</style>
