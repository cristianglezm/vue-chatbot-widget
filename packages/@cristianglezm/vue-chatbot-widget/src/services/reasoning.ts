/**
 * What a model that thinks writes before its answer: its reasoning, between `<think>` and `</think>` (the models of the Qwen3 family
 * and most others that think). This splits a text into the answer and the reasoning, for a text that is complete and for one that
 * is still being written. It is a function of the whole text, so how the text arrived in chunks does not matter, and a tag that is
 * cut in the middle by two chunks is never shown.
 *
 * It matters beyond looks: only the answer is spoken, sent back to the model and given to the executor of the app. A tool call that the
 * model wrote while thinking ("I could call ...") is a thought, and must not be run.
 */

export const OPEN_TAG = '<think>';
export const CLOSE_TAG = '</think>';

export interface SplitText {
    /** The answer: what is outside the thoughts. */
    content: string;
    /** What was thought, the thoughts one after the other; `null` if there is none. */
    reasoning: string | null;
    /** The text ends inside a thought: it has not been closed (yet). */
    thinking: boolean;
}

/** The reasoning of a message, as the message keeps it. */
export interface Reasoning {
    text: string;
    status: 'streaming' | 'done';
}

// how much of the end of `text` is the start of a tag that has not arrived (a proper prefix of either tag)
const heldBack = (text: string): number => {
    for(const tag of [OPEN_TAG, CLOSE_TAG]){
        for(let length = Math.min(tag.length - 1, text.length); length > 0; length--){
            if(text.endsWith(tag.slice(0, length))){
                return length;
            }
        }
    }
    return 0;
};

/**
 * @param text - What the model has written.
 * @param options.partial - The text is not finished: what could be the start of a tag at the end is left out for now.
 *
 * - A text with no tags is the answer as it is (not trimmed).
 * - With tags, what is outside the thoughts is the answer, joined and trimmed, and the thoughts are trimmed and joined by a blank line.
 * - A thought that is not closed runs to the end of the text.
 * - A text that starts inside a thought (a template that opens it for the model) is reasoning up to the first closing tag.
 * - Inside a thought only the closing tag means anything.
 */
export const splitReasoning = (text: string, { partial = false }: { partial?: boolean } = {}): SplitText => {
    const source = partial ? text.slice(0, text.length - heldBack(text)) : text;
    const firstOpen = source.indexOf(OPEN_TAG);
    const firstClose = source.indexOf(CLOSE_TAG);
    let inside = firstClose !== -1 && (firstOpen === -1 || firstClose < firstOpen);
    let sawTag = false;
    let content = '';
    const thoughts: string[] = [];
    let at = 0;
    while(at < source.length){
        if(inside){
            const end = source.indexOf(CLOSE_TAG, at);
            if(end === -1){
                thoughts.push(source.slice(at));
                break;
            }
            thoughts.push(source.slice(at, end));
            at = end + CLOSE_TAG.length;
            inside = false;
            sawTag = true;
        }else{
            const start = source.indexOf(OPEN_TAG, at);
            if(start === -1){
                content += source.slice(at);
                break;
            }
            content += source.slice(at, start);
            at = start + OPEN_TAG.length;
            inside = true;
            sawTag = true;
        }
    }
    const reasoning = thoughts.map((thought) => thought.trim()).filter(Boolean).join('\n\n');
    return {
        content: sawTag ? content.trim() : content,
        reasoning: reasoning || null,
        thinking: inside,
    };
};
