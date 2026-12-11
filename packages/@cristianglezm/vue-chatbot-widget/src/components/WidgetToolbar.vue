<template>
  <div class="inlined-menu">
    <div class="v-inlined-menu">
      <div class="gear-button pointer" :class="{'disabled': !editable }" @click="emit('toggleOptions')">
        <svg version="1.1" viewBox="0 0 24 24" class="svg-icon animate-rotation" style="width: 36px;" stroke-width="2px" aria-label="Settings"><circle pid="0" cx="12" cy="12" r="3" /><path pid="1" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
      </div>
      <div v-if="!expanded" class="expand-button" @click="emit('fullscreen', true)">
        <svg height="100%" version="1.1" class="svg-icon pointer animate-expand" viewBox="0 0 36 36" width="60px" aria-label="expand-button"><g><path d="m 10,16 2,0 0,-4 4,0 0,-2 L 10,10 l 0,6 0,0 z" /></g><g><path d="m 20,10 0,2 4,0 0,4 2,0 L 26,10 l -6,0 0,0 z" /></g><g><path d="m 24,24 -4,0 0,2 L 26,26 l 0,-6 -2,0 0,4 0,0 z" /></g><g><path d="M 12,20 10,20 10,26 l 6,0 0,-2 -4,0 0,-4 0,0 z" /></g></svg>
      </div>
      <div v-else class="expand-button" @click="emit('fullscreen', false)">
        <svg height="100%" version="1.1" class="svg-icon pointer animate-unexpand" viewBox="0 0 36 36" width="60px" aria-label="unexpand-button"><g><path d="m 14,14 -4,0 0,2 6,0 0,-6 -2,0 0,4 0,0 z" /></g><g><path d="m 22,14 0,-4 -2,0 0,6 6,0 0,-2 -4,0 0,0 z" /></g><g><path d="m 20,26 2,0 0,-4 4,0 0,-2 -6,0 0,6 0,0 z" /></g><g><path d="m 10,22 4,0 0,4 2,0 0,-6 -6,0 0,2 0,0 z" /></g></svg>
      </div>
    </div>
    <div class="v-inlined-menu">
      <h2>ChatBot</h2>
      <div class="grab-hand" :class="{'grabbed': dragging}" @mousedown="emit('grabMouse', $event)" @touchstart="emit('grabTouch', $event)">
        <svg class="svg-icon-fill animate-expand" height="32px" width="32px" version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" xml:space="preserve"><g stroke-width="0" /><g stroke-linecap="round" stroke-linejoin="round" /><g> <g> <g> <path d="M316.02,187.316H195.971c-4.742,0-8.575,3.842-8.575,8.575V315.94c0,4.733,3.833,8.575,8.575,8.575H316.02 c4.742,0,8.575-3.842,8.575-8.575V195.891C324.595,191.158,320.762,187.316,316.02,187.316z M307.445,307.365H204.546V204.466 h102.899V307.365z" /> </g> </g> <g> <g> <path d="M341.882,102.098L262.701,3.135c-3.267-4.073-10.136-4.073-13.403,0l-79.172,98.963c-2.058,2.572-2.452,6.097-1.029,9.072 c1.432,2.975,4.433,4.862,7.726,4.862h40.911v40.911c0,4.733,3.833,8.575,8.575,8.575h59.39c4.742,0,8.575-3.842,8.575-8.575 v-40.911h40.911c3.301,0,6.294-1.886,7.726-4.862C344.335,108.204,343.94,104.671,341.882,102.098z M285.691,98.883 c-4.742,0-8.575,3.842-8.575,8.575v40.911h-42.24v-40.911c0-4.733-3.833-8.575-8.575-8.575h-31.633l61.328-76.668l61.328,76.668 H285.691z" /> </g> </g> <g> <g> <path d="M157.033,217.654h-40.911v-40.911c0-3.293-1.895-6.303-4.853-7.726c-2.984-1.423-6.508-1.029-9.081,1.038L3.216,249.218 C1.183,250.848,0,253.309,0,255.915c0,2.607,1.183,5.068,3.216,6.697l98.972,79.172c1.552,1.243,3.447,1.878,5.359,1.878 c1.26,0,2.538-0.283,3.721-0.849c2.967-1.432,4.853-4.433,4.853-7.726v-40.911h40.911c4.742,0,8.575-3.842,8.575-8.575V226.22 C165.607,221.487,161.766,217.654,157.033,217.654z M148.458,277.027h-40.911c-4.742,0-8.575,3.842-8.575,8.575v31.641 l-76.668-61.336l76.668-61.336v31.641c0,4.733,3.833,8.575,8.575,8.575h40.911V277.027z" /> </g> </g> <g> <g> <path d="M342.885,400.66c-1.415-2.975-4.408-4.862-7.709-4.862h-40.911v-40.911c0-4.733-3.833-8.575-8.575-8.575h-59.39 c-4.742,0-8.575,3.842-8.575,8.575v40.911h-40.911c-3.301,0-6.294,1.887-7.726,4.862c-1.423,2.967-1.029,6.5,1.029,9.072 l79.172,98.972c1.629,2.032,4.099,3.216,6.697,3.216c2.598,0,5.068-1.183,6.697-3.216l79.172-98.972 C343.914,407.16,344.309,403.636,342.885,400.66z M255.996,489.616l-61.328-76.668h31.633c4.742,0,8.575-3.842,8.575-8.575 v-40.911h42.24v40.911c0,4.733,3.833,8.575,8.575,8.575h31.633L255.996,489.616z" /> </g> </g> <g> <g> <path d="M508.784,249.218l-98.972-79.172c-2.581-2.067-6.122-2.461-9.081-1.038c-2.967,1.432-4.853,4.433-4.853,7.726v40.911 h-40.911c-4.742,0-8.575,3.842-8.575,8.575v59.381c0,4.733,3.833,8.575,8.575,8.575h40.911v40.911 c0,3.293,1.895,6.303,4.853,7.726c1.192,0.566,2.452,0.849,3.721,0.849c1.912,0,3.807-0.643,5.359-1.878l98.972-79.172 c2.032-1.621,3.216-4.09,3.216-6.697C512,253.309,510.817,250.848,508.784,249.218z M413.028,317.252V285.61 c0-4.733-3.833-8.575-8.575-8.575h-40.911v-42.231h40.911c4.742,0,8.575-3.842,8.575-8.575v-31.641l76.668,61.336L413.028,317.252 z" /> </g> </g></g></svg>
      </div>
    </div>
    <div class="v-inlined-menu">
      <div class="led-button" title="load chatbot model">
        <svg
          viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"
          class="pointer status-icon"
          @click="emit('loadModel')"
        >
          <circle
            :class="{'status-icon-online': online, 'status-icon-offline': !online}"
            cx="50" cy="50" r="50"
          />
        </svg>
      </div>
      <div>
        <div v-if="!chatOpened" class="drop-menu pointer" @click="emit('toggleChat')">
          <svg xmlns="http://www.w3.org/2000/svg" width="32px" height="32px" class="svg-icon svg-icon-fill" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" image-rendering="optimizeQuality" viewBox="0 0 512 299.283"><path d="M75.334 286.691c-64.764 36.929-96.186-15.595-60.203-51.975L215.997 25.104c33.472-33.472 46.534-33.472 80.006 0l200.866 209.612c35.983 36.38 4.561 88.904-60.203 51.975L256 189.339 75.334 286.691z" /></svg>
        </div>
        <div v-else class="drop-menu pointer" @click="emit('toggleChat')">
          <svg xmlns="http://www.w3.org/2000/svg" width="32px" height="32px" class="svg-icon svg-icon-fill" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" image-rendering="optimizeQuality" viewBox="0 0 512 299.283"><path d="M75.334 12.591C10.57-24.337-20.852 28.186 15.131 64.566l200.866 209.613c33.472 33.471 46.534 33.471 80.006 0L496.869 64.566c35.983-36.38 4.561-88.903-60.203-51.975L256 109.944 75.334 12.591z" /></svg>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
/**
 * The bar at the top of the widget: the gear for the options, the button that expands it, the handle to drag it, the light that
 * says whether the chat model is loaded (and loads it when it is pressed) and the button that opens and closes the chat.
 *
 * It does nothing by itself: what is pressed is said, and the widget decides.
 *
 * @component WidgetToolbar
 * @prop {Boolean} editable - the person may change the options, so the gear works.
 * @prop {Boolean} expanded - the widget fills the window.
 * @prop {Boolean} chatOpened - the chat is open.
 * @prop {Boolean} dragging - the handle is being dragged.
 * @prop {Boolean} online - the chat model is loaded.
 * @emits toggleOptions - the gear was pressed.
 * @emits fullscreen - (expand) the button to expand or to shrink was pressed.
 * @emits grabMouse - (event) the handle was pressed with the mouse.
 * @emits grabTouch - (event) the handle was touched.
 * @emits loadModel - the light was pressed.
 * @emits toggleChat - the button that opens or closes the chat was pressed.
 */
defineProps({
    editable: {
        type: Boolean,
        default: true,
    },
    expanded: {
        type: Boolean,
        default: false,
    },
    chatOpened: {
        type: Boolean,
        default: false,
    },
    dragging: {
        type: Boolean,
        default: false,
    },
    online: {
        type: Boolean,
        default: false,
    },
});
const emit = defineEmits(['toggleOptions', 'fullscreen', 'grabMouse', 'grabTouch', 'loadModel', 'toggleChat']);
</script>

<style scoped>
    .inlined-menu{
        display: inline-flex;
        flex-flow: row nowrap;
        width: 100%;
        justify-content: space-between;
    }
    .v-inlined-menu{
        display: inline-flex;
        flex-flow: column nowrap;
        justify-content: space-evenly;
        gap: 2px;
        margin: 0.5em;
    }
    .v-inlined-menu h2{
        margin: 0em;
        padding: 0em;
    }
    .drop-menu{
        position: relative;
        display: inline-block;
    }
    .pointer{
        cursor: pointer;
    }
    .grab-hand{
        cursor: grab;
        text-align: center;
        margin: 0.5em;
    }
    .grabbed{
        cursor: grabbing;
    }
    .status-icon{
        fill: currentColor;
    }
    .status-icon-online{
        box-shadow: 0 0 5px 8px lime;
        color: lime;
        animation: pulse-lime 2s infinite;
    }
    .status-icon-online::after{
        content: "";
        background: radial-gradient(circle, var(--cw-white) 0%, transparent 60%);
    }
    .status-icon-offline{
        box-shadow: 0 0 5px 8px var(--cw-danger);
        color: var(--cw-danger);
        animation: pulse-red 2s infinite;
    }
    .status-icon-offline:after{
        content: "";
        background: radial-gradient(circle, var(--cw-white) 0%, transparent 60%);
    }
    svg{
        filter: drop-shadow(3px 5px 2px rgb(0 0 0 / 0.4));
    }
    .svg-icon{
        display: inline-block;
        color: inherit;
        vertical-align: middle;
        fill: none;
        stroke: currentColor;
    }
    .svg-icon-fill{
        display: inline-block;
        color: inherit;
        vertical-align: middle;
        fill: currentColor;
        stroke: currentColor;
    }
    .animate-rotation:hover {
        animation-name: spin;
        animation-duration: 3s;
        animation-iteration-count: infinite;
        transform-origin: 50% 50%;
        display: inline-block;
    }
    @keyframes spin{
        0% {
            transform: rotate(0deg);
        }
        20%{
            transform: rotate(40deg);
        }
        40%{
            transform: rotate(80deg);
        }
        60%{
            transform: rotate(160deg);
        }
        80%{
            transform: rotate(200deg);
        }
        100% {
            transform: rotate(240deg);
        }
    }
    .gear-button{
        text-align: center;
    }
    .led-button{
        text-align: center;
    }
    .animate-expand:hover{
        animation-name: expand;
        animation-duration: 2s;
        animation-iteration-count: infinite;
        transform-origin: 50% 50%;
        display: inline-block;
    }
    .animate-unexpand:hover{
        animation-name: expand;
        animation-duration: 2s;
        animation-iteration-count: infinite;
        animation-direction: reverse;
        transform-origin: 50% 50%;
        display: inline-block;
    }
    @keyframes expand{
        0%{
            transform: scale(1.0);
        }
        50%{
            transform: scale(1.25);
        }
        100%{
            transform: scale(1.5);
        }
    }
    .expand-button{
        text-align: center;
    }
    .disabled{
        opacity: 0.5;
        cursor: not-allowed !important;
    }
</style>
