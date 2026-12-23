<template>
  <ModalDialog :id="props.id" size="fit" tall aria-labelledby="modalTitle" role="dialog" aria-modal="true">
    <div>
      <h1 id="modalTitle">{{ data.title }}</h1>
    </div>
    <div v-if="data.items.size">
      <div v-for="[key, item] of data.items" :key="key" role="region" :aria-labelledby="'progress-title-' + key">
        <h2 :id="'progress-title-' + key"> {{ item.name }} </h2>
        <div :id="'multiProgress-bar-' + key" class="bar-background" role="progressbar" :aria-valuenow="getProgress(key)" :aria-valuemin="0" :aria-valuemax="item.total" :aria-labelledby="'progress-title-' + key">
          <div :id="'Bar-' + key" :style="barStyle(item)" />
        </div>
        <div>
          <h1> {{ getProgress(key).toFixed(2) }} / {{ item.total }}</h1>
        </div>
      </div>
    </div>
  </ModalDialog>
</template>

<script setup>
/**
 * MultiProgressModal Component
 * Vue component for displaying and tracking multiple progress bars within a modal dialog.
 * 
 * @component MultiProgressModal
 * @prop {String} id - The unique identifier for the modal dialog.
 * @prop {Object} channel - The communication channel (e.g., an event emitter) to listen for events.
 * @prop {String} on - The event to listen for when opening the modal and initializing progress items.
 * 
 * @example
 * // Usage in another component or view
 * <template>
 *    <MultiProgressModal :channel="emitter" :id="'multiProgressBar'" :on="'showMultiProgress'" />
 * </template>
 * 
 * // Emitting events to manage the progress bars
 * emitter.emit('showMultiProgress', {
 *    status: 'setup',
 *    title: 'Processing Multiple Tasks',
 *    onLoad: () => {
 *        // Function to execute when the modal is opened
 *        // This could involve processing data or other setup tasks
 *    },
 * });
 * 
 * emitter.emit('showMultiProgress', {
 *    status: 'init',
 *    name: 'Task 1',
 *    progress: 0,
 *    total: 100, // Total steps for Task 1
 * });
 * emitter.emit('showMultiProgress', {
 *    status: 'init',
 *    name: 'Task 2',
 *    progress: 0,
 *    total: 100, // Total steps for Task 2
 * });
 * emitter.emit('showMultiProgress', {
 *    status: 'update',
 *    name: 'Task 1',
 *    progress: 50, // Update the progress for Task 1
 * });
 * emitter.emit('showMultiProgress', {
 *    status: 'update',
 *    name: 'Task 2',
 *    progress: 50, // Update the progress for Task 2
 * });
 * // the modal closes itself shortly after all the tasks are completed, unless a new task is initialized meanwhile
 * // (a loader can start its biggest file after the small ones are done).
 * emitter.emit('showMultiProgress', {
 *    status: 'update',
 *    name: 'Task 1',
 *    progress: 100, // Final progress value for Task 1
 * });
 *
 * // or close it right away when the work is over, whatever is still pending (also after an error).
 * emitter.emit('showMultiProgress', { status: 'finish' });
 *
 * // several loads can share the dialog: each event says its `source`, a `finish` ends that load only, and the dialog closes
 * // when the last one has finished.
 * emitter.emit('showMultiProgress', { status: 'finish', source: 'chat' });
 */
import { reactive, onMounted, onBeforeUnmount } from 'vue';
import ModalDialog from './ui/ModalDialog.vue';

const props = defineProps({
    id: {
        type: String,
        required: true
    },
    channel: {
        type: Object,
        required: true
    },
    on: {
        type: String,
        required: true
    }
});
// how long to wait before closing when everything known is done, a new `init` cancels it.
const CLOSE_DELAY_MS = 750;
let closeTimer = null;
const cancelClose = () => {
    clearTimeout(closeTimer);
    closeTimer = null;
};
const scheduleClose = () => {
    cancelClose();
    closeTimer = setTimeout(closeModal, CLOSE_DELAY_MS);
};
const data = reactive({
    title: "loading title..",
    items: new Map()
});
// what is loading and has not said that it is done, by the `source` of its events: its title, and whether it has had a file
const loads = new Map();

const sourceOf = (e) => e.source ?? '';
// two models have files of the same name: a bar is of a source and a file
const keyOf = (e) => e.source ? `${e.source}-${e.name}` : e.name;
const forget = (source) => {
    data.items.forEach((item, key) => {
        if(sourceOf(item) === source){
            data.items.delete(key);
        }
    });
};
const forgetAll = () => {
    loads.clear();
    data.items = new Map();
};

const getProgress = (key) => {
    return data.items.get(key)?.progress ?? 0;
};
const barStyle = (item) => `width: ${(item.progress / item.total) * 100}%; background-color: lightgreen; height: 3.125rem;`;

// every file of every load is there: close in a moment, unless another file starts
const closeIfDone = () => {
    data.items.forEach((item, key) => {
        if(item.progress == item.total){
            data.items.delete(key);
        }
    });
    if(data.items.size === 0 && [...loads.values()].every((load) => load.started)){
        scheduleClose();
    }else{
        cancelClose();
    }
};

const onEvent = (e) => {
    switch(e.status){
        case "setup":{
            cancelClose();
            forget(sourceOf(e));
            loads.set(sourceOf(e), { title: e.title, started: false });
            data.title = e.title;
            openModal();
            e.onLoad();
        }
            break;
        case "init":{
            cancelClose();
            const load = loads.get(sourceOf(e)) ?? { title: null };
            loads.set(sourceOf(e), { ...load, started: true });
            data.items.set(keyOf(e), { ...e, key: keyOf(e) });
        }
            break;
        case "update":{
            const item = data.items.get(keyOf(e));
            if(item !== undefined){
                item.progress = e.progress;
                closeIfDone();
            }
        }
            break;
        case "finish":{
            // with no source, everything is over
            if(e.source === undefined){
                loads.clear();
            }else{
                loads.delete(e.source);
                forget(e.source);
            }
            if(loads.size === 0){
                cancelClose();
                forgetAll();
                closeModal();
            }else{
                data.title = [...loads.values()].findLast((load) => load.title)?.title ?? data.title;
                closeIfDone();
            }
        }
            break;
    }
};

onMounted(() => {
    data.items = new Map();
    data.dialog = document.getElementById(props.id);
    props.channel.on(props.on, onEvent);
});

onBeforeUnmount(() => {
    cancelClose();
    props.channel.off(props.on, onEvent);
});

const openModal = () => {
    data.dialog.showModal();
};

function closeModal(){
    closeTimer = null;
    forgetAll();
    if(data.dialog?.open){
        data.dialog.close();
    }
}

</script>

<style scoped>
    @media only screen and (max-width: 1280px){
        h1, h2{
            font-size: 0.9rem;
        }
    }
    .bar-background{
        background-color: var(--cw-progress-track);
        box-shadow: inset 0rem 0rem 0.6rem 0.125rem var(--cw-black);
        margin: 0.6rem;
    }
</style>
