<template>
  <button class="cw-button safe-button" :class="size === 'normal' ? null : size" type="button">
    <slot />
  </button>
</template>

<script setup lang="ts">
/**
 * The green button, for what does no harm.
 *
 * It is a button: `disabled`, `title`, `id`, `data-testid` and `@click` go to it, and a button that is disabled does not click.
 * The margin is `--cw-button-margin` (the one of the settings when it is not given), set on any element above it.
 *
 * `size`: `normal`, 1.25rem (0.9rem on a narrow screen), or `small`, 0.9rem on every screen.
 */
withDefaults(defineProps<{ size?: 'normal' | 'small' }>(), { size: 'normal' });
</script>

<style scoped src="./button.css"></style>
<style scoped>
    .safe-button{
        border-color: var(--cw-lightgreen);
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
    }
    .safe-button:hover:not(:disabled){
        background-color: var(--cw-lightgreen);
        border-color: var(--cw-green);
        color: var(--cw-green);
    }
</style>
