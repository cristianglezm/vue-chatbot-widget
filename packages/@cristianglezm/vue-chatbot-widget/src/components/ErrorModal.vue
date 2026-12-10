<template>
  <dialog v-if="ErrorStore.getLength" :ref="openModal" class="ErrorModal center" @cancel.prevent="popError()">
    <span class="close" @click="clearErrors()">&times;</span>
    <div v-for="(error, id) in errors" :key="id">
      <div v-if="id === (ErrorStore.getLength - 1)" class="ErrorModal-content">
        <p>
          {{ error }}
          <span style="border-radius: 128px; background-color: red; padding: 2px;">
            {{ ErrorStore.getLength }}
          </span>
        </p>
        <button @click="popError()">Ok.</button>
      </div>
    </div>
  </dialog>
</template>

<script setup>
/**
 * ErrorModal Component
 * 
 * @example
 * // usage in a parent component:
 * <template>
 *   <ErrorModal />
 * </template>
 *
 * @example
 * // usage in another component, view or store actions.
 * const ErrorStore = useErrorStore();
 * ErrorStore.push("error 1");
 * ErrorStore.push("error 2");
 */
import { computed } from 'vue';
import { useErrorStore } from '../stores/ErrorStore';

const ErrorStore = useErrorStore();

const errors = computed(() => {
    return ErrorStore.getErrors;
})
const clearErrors = () => {
    ErrorStore.clear();
};
const popError = () => {
    ErrorStore.pop();
};
// a modal dialog (the options of the widget) covers everything else and makes it inert: the error has to be a modal
// dialog too, opened after it, to be seen and answered. Called with the element when it is created.
const openModal = (el) => {
    if(el && !el.open && typeof el.showModal === 'function'){
        el.showModal();
    }
};

</script>

<style scoped>
    .center{
        position: absolute;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
    }
    .ErrorModal{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        position: fixed;
        border: solid;
        border-color: var(--cw-lightgreen);
        border-radius: 0.31rem;
        box-shadow: 0rem 1rem 2rem 0rem var(--cw-black);
        overflow: auto;
        z-index: 11;
        /* a dialog is placed by the browser (inset 0 and auto margins): centered by .center instead */
        inset: auto;
        left: 50%;
        top: 50%;
        margin: 0;
        padding: 0;
        box-sizing: content-box;
    }
    p{
        font-size: 1.6rem;
        overflow: auto;
    }
    @media only screen and (max-width: 1280px){
        p{
            font-size: 0.9rem;
        }
    }
    .ErrorModal-content{
        margin: 15% auto;
        padding: 1.25rem;
        width: 80%;
        overflow: auto;
    }
    .ErrorModal button{
        background-color: var(--cw-green);
        color: var(--cw-lightgreen);
        border-color: var(--cw-lightgreen);
        position: relative;
        left: 45%;
        margin-bottom: 0.6rem;
        cursor: pointer;
    }
    .ErrorModal button:hover{
        color: var(--cw-green);
        border-color: var(--cw-green);
        background-color: var(--cw-lightgreen);
    }
    .close{
        color: var(--cw-lightgreen);
        margin-right: 0.31rem;
        float: right;
        font-size: 2.3rem;
        font-weight: bold;
    }
    .close:hover,
    .close:focus{
        color: var(--cw-black);
        text-decoration: none;
        cursor: pointer;
    }
</style>
