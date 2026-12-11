import type { Directive } from 'vue';

const scroll = (el: HTMLElement) => {
    el.scrollIntoView({
        block: 'end',
        behavior: 'smooth',
    });
};

/**
 * Scrolls the element into view when it is rendered or updated, so that a message that is being written stays in sight.
 *
 * @example <div v-scroll-into-view>...</div>
 */
export const vScrollIntoView: Directive<HTMLElement> = {
    mounted: scroll,
    updated: scroll,
};
