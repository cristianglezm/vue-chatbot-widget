<template>
  <FieldRow :label="label" :tooltip="tooltip" :input-id="inputId">
    <input
      :id="inputId" v-model="model" class="text-input" type="text" :placeholder="placeholder"
      :disabled="disabled" :title="title" :data-testid="testid" @change="emit('change', $event.target.value)"
    >
  </FieldRow>
</template>

<script setup>
/**
 * A line of text in a pill, with its tooltip and its label.
 *
 * `v-model` is updated as the text is typed, and `change` is emitted when the field is left, with the text, for what is to be
 * done with a value that is final (saving it).
 *
 * The width of the field is `--cw-text-width` (50%), `--cw-text-width-narrow` (up to 1280px, 48%) and `--cw-text-width-tiny` (up
 * to 448px, 38%) on any element above it.
 *
 * @component TextField
 * @prop {String} modelValue - the text, with `v-model`.
 * @prop {String} label - the text of the label.
 * @prop {String} inputId - the id of the input.
 * @prop {String} tooltip - what the tooltip says, none when it is empty.
 * @prop {String} placeholder - what the empty field says.
 * @prop {String} title - the title of the input.
 * @prop {String} testid - the data-testid of the input.
 * @prop {Boolean} disabled - the input cannot be used.
 * @emits change - (text) the text, when the field is left.
 */
import FieldRow from './FieldRow.vue';

const model = defineModel({ type: String, default: '' });

defineProps({
    label: {
        type: String,
        required: true,
    },
    inputId: {
        type: String,
        required: true,
    },
    tooltip: {
        type: String,
        default: '',
    },
    placeholder: {
        type: String,
        default: undefined,
    },
    title: {
        type: String,
        default: undefined,
    },
    testid: {
        type: String,
        default: undefined,
    },
    disabled: {
        type: Boolean,
        default: false,
    },
});
const emit = defineEmits(['change']);
</script>

<style scoped>
    .text-input{
        vertical-align: top;
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        border: solid var(--cw-lightgreen);
        border-radius: 8rem;
        margin: 0.125rem 0rem 0rem 0.125rem;
        text-align: center;
        box-shadow: inset 0rem 0rem 0.3rem 0.125rem var(--cw-black);
        width: var(--cw-text-width, 50%);
        font-size: 1.25rem;
    }
    @media only screen and (max-width: 1280px){
        .text-input{
            width: var(--cw-text-width-narrow, 48%);
            font-size: 0.9rem;
        }
    }
    @media only screen and (max-width: 448px){
        .text-input{
            width: var(--cw-text-width-tiny, 38%);
        }
    }
</style>
