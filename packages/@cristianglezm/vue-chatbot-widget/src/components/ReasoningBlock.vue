<template>
  <details class="reasoning-block" :open="isOpen" :data-state="streaming ? 'thinking' : 'done'">
    <summary class="reasoning-summary" @click.prevent="toggle">
      {{ streaming ? 'Thinking…' : 'Thought' }}
    </summary>
    <div class="reasoning-text">{{ text }}</div>
  </details>
</template>

<script setup>
import { ref, computed, watch } from 'vue';

/**
 * What a model that thinks thought, apart from its answer: open while it thinks, so that the person sees it work, and closed when it is
 * done, so that the answer is what is read. The person can open and close it; what they chose is kept while the model goes on thinking, and
 * forgotten when the thinking ends or begins again.
 */
const props = defineProps({
    /** The thought, as text: it is shown as it is, with its lines. */
    text: { type: String, required: true },
    /** The model is still thinking. */
    streaming: { type: Boolean, default: false },
});

// what the person chose (null: nobody chose, and it follows the thinking)
const chosen = ref(null);
const isOpen = computed(() => chosen.value ?? props.streaming);
watch(() => props.streaming, () => { chosen.value = null; });
// the click is taken over: the details would open and close by themselves, and the state is ours
const toggle = () => { chosen.value = !isOpen.value; };
</script>

<style scoped>
.reasoning-block {
  margin: 0 0 0.4rem 0;
  padding-left: 0.6rem;
  border-left: 2px solid var(--cw-lightgreen);
  font-size: 0.85em;
  opacity: 0.8;
}
.reasoning-summary {
  cursor: pointer;
  user-select: none;
  font-style: italic;
}
.reasoning-text {
  margin-top: 0.3rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
