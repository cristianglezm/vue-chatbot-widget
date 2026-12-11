<template>
  <button class="bubble-btn" type="button">
    <slot />
  </button>
</template>

<script setup>
/**
 * A button in a bubble, for what opens or does something small. It is a button: `disabled`, `title`, `id`, `data-testid` and
 * `@click` go to it, and a button that is disabled does not click. The heading of a `DetailsPanel` has the same look.
 *
 * @component BubbleButton
 */
</script>

<style scoped src="./bubble.css"></style>
<style scoped>
    /* a button has its own colours and font, a heading takes them from what it is in */
    .bubble-btn{
        background-color: transparent;
        color: inherit;
        font-family: inherit;
    }
</style>
