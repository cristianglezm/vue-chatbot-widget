import { nextTick, ref, type Ref } from 'vue';
import { useDraggable } from './useDraggable';

/** what is left between the widget and the edge of the window */
const MARGIN = 20;

/**
 * Where the widget is and how big it is: the corner it starts in, whether the chat is open or the widget is expanded to the window,
 * and the drag by its handle.
 *
 * It starts in the bottom right corner, and the chat grows down and right from there, so opening it moves the widget up and left
 * only as much as needed to keep it inside the window. The size is only known after the render, hence the `nextTick`s.
 *
 * `chatBox` is the element of the widget; with none there is nothing to measure and the position is left as it is.
 */
export function useWidgetPlacement(chatBox: Ref<HTMLElement | null>) {
    const { position, onMouseDown, onTouchStart, isDragging, setPosition } = useDraggable();
    const chatOpened = ref(false);
    const expanded = ref(false);

    /** moves the widget up and left, only as much as needed, so it does not end outside of the window */
    const keepInViewport = () => {
        if(!chatBox.value){
            return;
        }
        const rect = chatBox.value.getBoundingClientRect();
        const x = Math.max(0, Math.min(position.value.x, window.innerWidth - rect.width - MARGIN));
        const y = Math.max(0, Math.min(position.value.y, window.innerHeight - rect.height - MARGIN));
        if(x !== position.value.x || y !== position.value.y){
            setPosition({ x, y });
        }
    };

    /** puts the widget in the bottom right corner, with the size that it has now */
    const resetPosition = () => {
        if(chatBox.value){
            const rect = chatBox.value.getBoundingClientRect();
            setPosition({ x: window.innerWidth - rect.width - MARGIN, y: window.innerHeight - rect.height - MARGIN });
        }
    };

    /** opens or closes the chat, which is never expanded when it just changed */
    const toggleChat = () => {
        chatOpened.value = !chatOpened.value;
        expanded.value = false;
        nextTick(keepInViewport);
    };

    /** the whole window with the chat open, or back to the corner with it closed */
    const fullScreen = (on: boolean) => {
        if(on){
            expanded.value = true;
            chatOpened.value = true;
            setPosition({ x: MARGIN, y: MARGIN });
        }else{
            expanded.value = false;
            chatOpened.value = false;
            // resetPosition would get the old width and height before the render
            nextTick(resetPosition);
        }
    };

    return { position, onMouseDown, onTouchStart, isDragging, chatOpened, expanded, keepInViewport, resetPosition, toggleChat, fullScreen };
}
