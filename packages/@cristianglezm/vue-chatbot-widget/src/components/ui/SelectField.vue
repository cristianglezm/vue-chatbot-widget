<template>
  <FieldRow :label="label" :tooltip="tooltip" :input-id="inputId">
    <select
      :id="inputId" v-model="model" class="styled-select" :name="name" :disabled="disabled" :title="title"
      :data-testid="testid" @change="emit('change', $event.target.value)"
    >
      <option v-for="option in options" :key="option.value" :value="option.value">
        {{ option.label ?? option.value }}
      </option>
    </select>
  </FieldRow>
</template>

<script setup>
/**
 * A choice among a list, in a pill, with its tooltip and its label.
 *
 * `v-model` is the `value` of the chosen option, and `change` is emitted with it when the person chooses, for what is to be done with
 * a choice that is final (saving it). It is the value of the select itself: the one of a parent that controls `v-model` reaches the
 * component a render later. An option is `{ value, label }`, and the label is the value when it is not given.
 *
 * The width of the field is `--cw-select-width` (as wide as its longest option) and `--cw-select-width-narrow` (up to 1280px, the same
 * when it is not given) on any element above it.
 *
 * @component SelectField
 * @prop {String} modelValue - the value of the chosen option, with `v-model`.
 * @prop {Array} options - [{ value, label }]
 * @prop {String} label - the text of the label.
 * @prop {String} inputId - the id of the select.
 * @prop {String} tooltip - what the tooltip says, none when it is empty.
 * @prop {String} name - the name of the select.
 * @prop {String} title - the title of the select.
 * @prop {String} testid - the data-testid of the select.
 * @prop {Boolean} disabled - the select cannot be used.
 * @emits change - (value) the value that was chosen.
 */
import FieldRow from './FieldRow.vue';

const model = defineModel({ type: String, default: '' });

defineProps({
    options: {
        type: Array,
        required: true,
    },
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
    name: {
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
    .styled-select{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        border: solid var(--cw-lightgreen);
        padding: 0.5rem;
        font-size: 1.25rem;
        cursor: pointer;
        box-shadow: inset 0rem 0rem 0.3rem 0.125rem var(--cw-black);
        border-radius: 1.25rem;
        text-align: center;
        width: var(--cw-select-width, auto);
    }
    .styled-select:hover{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
    }
    .styled-select:focus{
        background-color: var(--cw-lightgreen);
        color: var(--cw-green);
        border-radius: 2.5em;
    }
    .styled-select option:checked{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
    }
    .styled-select option:hover{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        cursor: pointer;
    }
    .styled-select:disabled{
        opacity: 0.5;
        cursor: not-allowed;
    }
    @media only screen and (max-width: 1280px){
        .styled-select{
            padding: 0.2rem;
            font-size: 0.9rem;
            width: var(--cw-select-width-narrow, var(--cw-select-width, auto));
        }
    }
</style>
