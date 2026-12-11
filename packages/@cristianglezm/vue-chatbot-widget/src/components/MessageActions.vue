<template>
  <div class="reg-btn">
    <AudioPlayer
      :audio-key="content"
      :audio-player="audioPlayer"
      :is-audio-playing="processingAudio"
      :mode="'wf'"
      :render-mode="'bars'"
      :render-sample-range="5"
      :max-width="200"
      :height="32"
      @on-request-audio="emit('requestAudio', $event)"
    />
    <SafeButton size="small" :disabled="busy" @click="emit('regenerate')">
      Regenerate
    </SafeButton>
  </div>
</template>

<script setup>
/**
 * What can be done with an answer: hear it, and ask for another one.
 *
 * @component MessageActions
 * @prop {String} content - the text of the answer, which is what is spoken.
 * @prop {HTMLAudioElement} audioPlayer - the element that plays the audio.
 * @prop {Boolean} processingAudio - audio is being generated.
 * @prop {Boolean} busy - the chat is working on an answer, so it cannot be asked for another.
 * @emits requestAudio - (text) the person asked to hear it.
 * @emits regenerate - the person asked for another answer.
 */
import AudioPlayer from './AudioPlayer.vue';
import SafeButton from './ui/SafeButton.vue';

defineProps({
    content: {
        type: String,
        default: '',
    },
    audioPlayer: {
        type: Object,
        default: null,
    },
    processingAudio: {
        type: Boolean,
        default: false,
    },
    busy: {
        type: Boolean,
        default: false,
    },
});
const emit = defineEmits(['requestAudio', 'regenerate']);
</script>

<style scoped>
    .reg-btn{
        justify-content: flex-end;
        display: flex;
        flex-flow: row nowrap;
        font-size: 0.9rem;
        margin-top: 2px;
        --cw-button-margin: 2px 0.5rem 0rem 0.5rem;
    }
</style>
