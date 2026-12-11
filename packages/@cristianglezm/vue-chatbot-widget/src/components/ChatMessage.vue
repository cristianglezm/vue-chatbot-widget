<template>
  <div class="chat-message">
    <div class="chat-role">
      <span>
        {{ role }}
      </span>
    </div>
    <slot>
      <div v-scroll-into-view="follow" class="message-bubble">
        <ReasoningBlock v-if="reasoning" :text="reasoning.text" :streaming="reasoning.streaming" />
        <span class="message-text">{{ content }}</span>
      </div>
    </slot>
  </div>
</template>

<script setup>
/**
 * One line of the chat: who says it and what they say, with what a model that thinks thought above it.
 *
 * With something in the slot, that is what is shown in place of the bubble (the dots of a message that has not started).
 *
 * @component ChatMessage
 * @prop {String} role - who says it: `user`, `assistant`, `info`.
 * @prop {String} content - what is said.
 * @prop {Object} reasoning - what a model that thinks thought, `{ text, streaming }`, none when it did not think.
 * @prop {Boolean} follow - keep the bubble in sight while it is written (the answer that is being streamed).
 */
import ReasoningBlock from './ReasoningBlock.vue';
import { vScrollIntoView as scrollIntoView } from '../directives/scrollIntoView';

defineProps({
    role: {
        type: String,
        required: true,
    },
    content: {
        type: String,
        default: '',
    },
    reasoning: {
        type: Object,
        default: null,
    },
    follow: {
        type: Boolean,
        default: false,
    },
});

// a directive is only run for the one that is asked to follow
const vScrollIntoView = {
    mounted: (el, binding) => binding.value && scrollIntoView.mounted(el),
    updated: (el, binding) => binding.value && scrollIntoView.updated(el),
};
</script>

<style scoped>
    .chat-message{
        display: flex;
        align-items: center;
        gap: 10px;
        width: inherit;
        height: inherit;
        flex-flow: row nowrap;
        padding-top: 20px;
    }
    .chat-role{
        font-size: 0.9rem;
        color: var(--cw-lightgreen);
        background: var(--cw-green);
        border-radius: 0em 50% 50% 0%;
        box-shadow: inset 0px 2px 8px 2px var(--cw-lightgreen);
        padding: 1.5em;
        opacity: 0.8;
    }
    .chat-role::selection, span::selection{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
    }
    .message-bubble{
        color: var(--cw-lightgreen);
        border-radius: 15px;
        padding: 5px 10px;
        box-shadow: inset 0px 2px 8px 2px var(--cw-lightgreen);
        opacity: 0.8;
        white-space: pre-wrap;
        word-wrap: break-word;
        width: fit-content;
        margin-right: 1em;
    }
    .message-bubble::selection{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
    }
</style>
