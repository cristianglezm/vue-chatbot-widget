<template>
  <button class="cw-button unsafe-button" :class="size === 'normal' ? null : size" type="button">
    <slot />
  </button>
</template>

<script setup lang="ts">
/**
 * The red button, for what deletes or cannot be undone. It is a button, as the green one is: `disabled`, `title`, `id`,
 * `data-testid` and `@click` go to it, and the margin is `--cw-button-margin`.
 *
 * `size`: `normal`, 1.25rem (0.9rem on a narrow screen), or `small`, 0.9rem on every screen.
 */
withDefaults(defineProps<{ size?: 'normal' | 'small' }>(), { size: 'normal' });
</script>

<style scoped src="./button.css"></style>
<style scoped>
    .unsafe-button{
        border-color: var(--cw-whitesmoke);
        background-color: var(--cw-danger);
        color: var(--cw-whitesmoke);
    }
    .unsafe-button:hover:not(:disabled){
        border-color: var(--cw-danger);
        background-color: var(--cw-whitesmoke);
        color: var(--cw-danger);
    }
</style>
