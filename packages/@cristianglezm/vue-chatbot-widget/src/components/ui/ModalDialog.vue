<template>
  <dialog ref="element" class="cw-modal" :class="[size, { tall }]" @cancel="onCancel($event)" @close="emit('close')">
    <div v-if="title !== ''" class="cw-modal-header">
      <h2>{{ title }}</h2>
      <button v-if="closable" class="cw-modal-close" type="button" aria-label="Close" :disabled="locked" @click="emit('dismiss')">
        &times;
      </button>
    </div>
    <slot />
  </dialog>
</template>

<script setup>
/**
 * The dialog of the application: a green box over a pale backdrop, that holds what it is given.
 *
 * It does not know what it is for. The one that has it opens it with `open()` and closes it with `close()`, and it
 * says `close` when it was closed, in any way (Esc included), so that what has to be put back is put back in one place.
 * Its attributes (`id`, `data-testid`) are the ones of the <dialog>.
 *
 * With a `title` it has a header, and with `closable` the header has a × that says `dismiss`: it does not close the
 * dialog itself, because what dismissing is (the next question of a queue, a reset) is for the one that has it.
 *
 * While it is `locked` Esc does not close it and the × cannot be pressed. It is for what is running behind it. `close()`
 * still closes it, the one that has it knows when it can.
 *
 * @component ModalDialog
 * @prop {String} title - the heading, none when it is not said.
 * @prop {Boolean} closable - a × in the header, it needs a title.
 * @prop {Boolean} locked - Esc and the × do not close it.
 * @prop {String} size - `wide`, half of the window (most of it on a narrow one); `fit`, as wide as what it holds;
 *   `form`, a narrow one for a few fields.
 * @prop {Boolean} tall - as high as the window allows.
 * @emits cancel - (event) Esc was pressed, after a locked dialog kept itself open: the one that has it can `preventDefault()` to
 *   keep it open and do something else (a queue goes on to its next question).
 * @emits close - it was closed, by whatever.
 * @emits dismiss - the × was pressed.
 * @expose open, close
 */
import { ref } from 'vue';

const props = defineProps({
    title: {
        type: String,
        default: '',
    },
    closable: {
        type: Boolean,
        default: false,
    },
    locked: {
        type: Boolean,
        default: false,
    },
    size: {
        type: String,
        default: 'wide',
        validator: (value) => ['wide', 'fit', 'form'].includes(value),
    },
    tall: {
        type: Boolean,
        default: false,
    },
});
const emit = defineEmits(['cancel', 'close', 'dismiss']);

const element = ref(null);
const open = () => {
    element.value.showModal();
};
const close = () => {
    element.value.close();
};
// Esc closes a dialog, and what is running would go on behind it
const onCancel = (event) => {
    if(props.locked){
        event.preventDefault();
    }
    emit('cancel', event);
};

defineExpose({ open, close });
</script>

<style scoped>
    .cw-modal{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        border: solid var(--cw-lightgreen);
        border-radius: 0.31rem;
        box-shadow: 0rem 2rem 4rem 0rem rgba(0, 0, 0, 1);
        overflow: auto;
        overflow-wrap: break-word;
        padding: 0.125rem;
        text-align: center;
        box-sizing: content-box;
    }
    /* only when it is open: a display of its own would show a dialog that is closed */
    .cw-modal[open]{
        display: flex;
        flex-flow: column nowrap;
    }
    .wide{
        width: 50%;
        max-width: 90%;
        max-height: 90%;
    }
    .fit{
        width: fit-content;
    }
    .form{
        width: min(36rem, 92vw);
    }
    .tall{
        height: 90%;
    }
    .cw-modal-header{
        display: flex;
        flex-flow: row nowrap;
    }
    .cw-modal-header h2{
        width: 100%;
        align-self: center;
    }
    .cw-modal-close{
        color: var(--cw-lightgreen);
        background: none;
        border: none;
        padding: 0;
        margin-right: 1%;
        font-size: 2.3rem;
        font-weight: bold;
        line-height: 1;
        cursor: pointer;
    }
    .cw-modal-close:hover:not(:disabled),
    .cw-modal-close:focus-visible{
        color: var(--cw-black);
    }
    .cw-modal-close:disabled{
        opacity: 0.5;
        cursor: not-allowed;
    }
    @media only screen and (max-width: 1280px){
        .wide, .fit{
            width: 90%;
        }
        .cw-modal-header h2{
            font-size: 1.2rem;
        }
    }
    /* a literal: the custom properties of the dialog do not always reach its backdrop */
    .cw-modal::backdrop{
        background-color: var(--cw-white, white);
        opacity: 0.55;
    }
</style>
