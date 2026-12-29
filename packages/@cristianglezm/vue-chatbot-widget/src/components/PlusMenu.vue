<template>
  <div ref="root" class="plus-menu" @keydown.esc.stop="close">
    <SafeButton class="plus-button" aria-label="More options" title="More options" :aria-expanded="open" @click="open = !open">
      +
    </SafeButton>
    <Transition name="slide">
      <div v-if="open" class="plus-panel" role="group" aria-label="More options">
        <slot />
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
/** A `+` button that opens what else can be done with a message, above itself. */
import { onUnmounted, ref, watch } from 'vue';
import SafeButton from './ui/SafeButton.vue';

const root = ref<HTMLElement>();
const open = ref(false);
const close = () => { open.value = false; };

// (on the way down, before a click takes away what was pressed)
const outside = (event: Event) => {
    if(!root.value?.contains(event.target as Node)){
        close();
    }
};
const forget = () => document.removeEventListener('pointerdown', outside, true);
watch(open, (isOpen) => {
    if(isOpen){
        document.addEventListener('pointerdown', outside, true);
    }else{
        forget();
    }
});
onUnmounted(forget);
</script>

<style scoped>
    .plus-menu{
        position: relative;
        display: flex;
        --cw-button-margin: 0;
    }
    .plus-button{
        font-size: 1.5rem;
        line-height: 1;
        width: 2.75rem;
        height: 2.75rem;
        padding: 0;
    }
    .plus-panel{
        position: absolute;
        right: 0;
        bottom: calc(100% + 0.5rem);
        z-index: 2;
        display: flex;
        flex-flow: column nowrap;
        gap: 0.4rem;
        width: max-content;
        max-width: min(18rem, 80vw);
        max-height: 16rem;
        overflow-y: auto;
        padding: 0.6rem;
        color: var(--cw-lightgreen);
        background-color: var(--cw-green);
        border-radius: 1.25rem 1.25rem 0 0;
        box-shadow: 0 0 1rem 0.375rem var(--cw-black);
    }
    .slide-enter-active, .slide-leave-active{
        transition: opacity 0.2s ease, transform 0.2s ease;
    }
    .slide-enter-from, .slide-leave-to{
        opacity: 0;
        transform: translateY(0.5rem);
    }
</style>
