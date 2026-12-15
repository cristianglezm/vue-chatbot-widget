import { nextTick, type Ref } from 'vue';

/** how long after it is shown the widget starts again: the browser has to lay the page out first */
const RESTART_DELAY = 50;

export interface RestartOnShowDeps {
    /** the element of the widget; what is watched is its parent */
    element: Ref<HTMLElement | null>;
    /** what starts the widget again: a new conversation */
    restart: () => void;
    /** where it is placed once it has started, after the render so that it has the size of the new conversation */
    place: () => void;
    later: (fn: () => void, ms: number) => void;
}

/**
 * The widget starts a new conversation when it appears: when it is mounted, and again when the element that holds it goes from
 * `display: none` to shown (a host that hides the chat in a tab or a panel, and shows it again, does not find the old
 * conversation there).
 *
 * Only a change of the `style` attribute of the parent is looked at, and only the one that shows it after it was hidden: any other
 * change of its style is not a reason to lose the conversation.
 */
export function useRestartOnShow({ element, restart, place, later }: RestartOnShowDeps) {
    let observer: MutationObserver | undefined;

    const start = () => {
        restart();
        nextTick(place);
    };

    /** to be called when the widget is mounted */
    const watch = () => {
        later(start, RESTART_DELAY);
        const parent = element.value?.parentElement;
        if(!parent){
            return;
        }
        let display = getComputedStyle(parent).display;
        observer = new MutationObserver(() => {
            const wasHidden = display === 'none';
            display = getComputedStyle(parent).display;
            if(wasHidden && display !== 'none'){
                later(start, RESTART_DELAY);
            }
        });
        observer.observe(parent, { attributes: true, attributeFilter: ['style'] });
    };

    const stop = () => {
        observer?.disconnect();
        observer = undefined;
    };

    return { watch, stop };
}
