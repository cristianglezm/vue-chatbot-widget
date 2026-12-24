<template>
  <div class="tool-steps">
    <span role="status">Tool step {{ props.step }} of {{ props.max }}</span>
    <UnsafeButton size="small" data-testid="stop-tools" @click="emit('stop')">
      Stop
    </UnsafeButton>
  </div>
</template>

<script setup lang="ts">
import UnsafeButton from './ui/UnsafeButton.vue';

const props = defineProps<{ step: number; max: number }>();
const emit = defineEmits<{ stop: [] }>();
</script>

<style scoped>
    .tool-steps{
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 0.6rem;
        color: var(--cw-lightgreen);
    }
</style>
