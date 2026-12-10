<template>
  <ModalDialog :id="props.id" :title="data.title" closable @dismiss="nextItem()" @cancel="onCancel">
    <p>{{ data.message }}</p>
    <div class="actions">
      <SafeButton @click="nextItem()">{{ data.btnNo }}</SafeButton>
      <SafeButton @click="answerYes()">{{ data.btnYes }}</SafeButton>
    </div>
  </ModalDialog>
</template>

<script setup>
/**
 * ConfirmModal Component
 * Vue component for a confirmation modal dialog.
 * 
 * @prop {String} id - The unique identifier for the modal dialog.
 * @prop {Object} channel - The communication channel to listen for events.
 * @prop {String} on - The event to listen for on the channel.
 * 
 * @example
 * // component usage in another component, view etc
 * <template>
 *      <ConfirmModal :channel="emitter" :id="'globalConfirm'" :on="'showYesNo'" />
 * </template>
 * // some other component sending info
 *   emitter.emit('showYesNo', {
 *       title: 'Delete Action',
 *       message: 'Do you wanna delete flower ' + this.id + '?',
 *       btnNo: 'No',
 *       btnYes: 'Delete Flower',
 *       onConfirm: () => {
 *           this.deleteLocalFlower(this.id);
 *       },
 *   });
 */
import { reactive, onMounted, onBeforeUnmount } from 'vue';
import ModalDialog from './ui/ModalDialog.vue';
import SafeButton from './ui/SafeButton.vue';

const props = defineProps({
    id:{
        type: String,
        required: true,
    },
    channel:{
        type: Object,
        required: true,
    },
    on:{
        type: String,
        required: true,
    },
});
const data = reactive({});

const openModal = () => {
    if(!data.dialog.open){
        data.dialog.showModal();
    }
};

const closeModal = () => {
    if(data.dialog?.open){
        data.dialog.close();
    }
};
// shows the next request, in the order they arrived, or closes when there is none.
const nextItem = () => {
    if(data.queue.length > 0){
        let item = data.queue.shift();
        data.title = item.title;
        data.message = item.message;
        data.btnNo = item.btnNo;
        data.btnYes = item.btnYes;
        data.accept = item.onConfirm;
        data.showing = true;
    }else{
        data.showing = false;
        closeModal();
    }
};
// Esc is a no, as the x is: the next question, or the end
const onCancel = (event) => {
    event.preventDefault();
    nextItem();
};
const answerYes = () => {
    data.accept?.();
    nextItem();
};
const onRequest = (e) => {
    data.queue.push(e);
    // the one on screen is not replaced, the new request waits for its turn.
    if(!data.showing && data.timer === null){
        data.timer = setTimeout(() => {
            data.timer = null;
            nextItem();
            openModal();
        }, 20);
    }
};
onMounted(() => {
    data.dialog = document.getElementById(props.id);
    data.queue = new Array();
    data.showing = false;
    data.timer = null;
    props.channel.on(props.on, onRequest);
});

onBeforeUnmount(() => {
    clearTimeout(data.timer);
    props.channel.off(props.on, onRequest);
});

</script>

<style scoped>
    p{
        overflow: auto;
        overflow-wrap: break-word;
        font-size: 1.6rem;
    }
    .actions{
        --cw-button-margin: 0 0.31rem 0.6rem 0.31rem;
    }
    @media only screen and (max-width: 1280px){
        p{
            font-size: 0.9rem;
        }
    }
</style>
