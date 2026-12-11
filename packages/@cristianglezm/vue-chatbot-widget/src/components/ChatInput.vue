<template>
  <div class="chat-textarea">
    <textarea
      v-model="model"
      v-focus="!busy" type="textarea" :class="{'disabled': busy}"
      :disabled="busy"
      placeholder="Type a message..."
      @keydown="handleEnter"
    />
    <div class="chat-buttons">
      <SafeButton :disabled="busy" @click="emit('send')">
        Send
      </SafeButton>
    </div>
  </div>
</template>

<script setup>
/**
 * Where the person writes a message: a text area and the button that sends it.
 *
 * Enter sends and Shift+Enter makes a new line, but Enter while an input method (Chinese, Japanese, Korean) is composing text
 * only confirms the text. While the chat is busy the field and the button are disabled, and the field takes the focus back when
 * it is free again.
 *
 * @component ChatInput
 * @prop {String} modelValue - the text, with `v-model`.
 * @prop {Boolean} busy - the chat is working on an answer.
 * @emits send - the person asked to send what is written.
 */
import SafeButton from './ui/SafeButton.vue';

const model = defineModel({ type: String, default: '' });

defineProps({
    busy: {
        type: Boolean,
        default: false,
    },
});
const emit = defineEmits(['send']);

const vFocus = {
    updated: (el, binding) => {
        if(binding.value){
            el.focus();
        }
    },
};

const handleEnter = (event) => {
    // Enter confirms the text being composed with an input method, it is not "send"
    if(event.isComposing || event.keyCode === 229){
        return;
    }
    if(event.key === 'Enter' && event.shiftKey){
        event.preventDefault();
        model.value += '\n';
    }else if(event.key === 'Enter'){
        event.preventDefault();
        emit('send');
    }
};
</script>

<style scoped>
    .chat-textarea{
        display: flex;
        flex-flow: row nowrap;
        flex-grow: 1;
        width: 100%;
        justify-content: space-between;
        padding-top: 0.30rem;
        max-width: inherit;
        max-height: inherit;
        border-top: solid var(--cw-lightgreen);
        padding-bottom: 0.5em;
    }
    .chat-textarea textarea{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        margin: 0.125em 0em 0em 0.125em;
        box-shadow: inset 0em 0em 0.3em 0.125em var(--cw-black);
        width: 80%;
        font-size: 1.25rem;
        resize: vertical;
        border: none;
        overflow-y: scroll;
        word-wrap: break-word;
        max-width: inherit;
    }
    .chat-textarea textarea::placeholder{
        color: var(--cw-lightgreen);
        opacity: 0.5;
    }
    .chat-textarea textarea.disabled{
        opacity: 0.5;
        cursor: not-allowed !important;
    }
    .chat-buttons{
        --cw-button-margin: 0rem 0.5rem 0rem 0.5rem;
    }
</style>
