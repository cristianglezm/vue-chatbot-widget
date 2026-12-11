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

<style scoped>
    .cw-details{
        margin: 10px;
    }
    .bubble-btn{
        font-size: x-large;
        border: solid 1px var(--cw-lightgreen);
        border-radius: 25px;
        padding: 2px 5px 2px 5px;
        box-shadow: inset 1px 1px 10px 2px var(--cw-lightgreen);
        cursor: pointer;
        margin-bottom: 20px;
        margin-top: 20px;
    }
    .bubble-btn:hover{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
        border: solid 1px var(--cw-green);
        box-shadow: inset 1px 1px 10px 2px var(--cw-black);
    }
</style>
