<template>
  <details class="cw-details" :open="open">
    <summary class="bubble-btn">
      {{ summary }}
    </summary>
    <slot />
  </details>
</template>

<script setup>
/**
 * A part of a panel that opens and closes, with a bubble for its heading: the "Advanced Options" and the like.
 *
 * It is a <details>, so the browser opens and closes it, and its attributes (`id`, `data-testid`) are the ones of the element.
 *
 * @component DetailsPanel
 * @prop {String} summary - the text of the bubble.
 * @prop {Boolean} open - it starts open.
 */
defineProps({
    summary: {
        type: String,
        required: true,
    },
    open: {
        type: Boolean,
        default: false,
    },
});
</script>

<style scoped src="./bubble.css"></style>
<style scoped>
    .cw-details{
        margin: 10px;
    }
</style>
