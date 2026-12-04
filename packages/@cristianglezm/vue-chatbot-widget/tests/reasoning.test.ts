import { describe, it, expect } from 'vitest';
import { splitReasoning, CLOSE_TAG, OPEN_TAG } from '../src/services/reasoning';

describe('splitReasoning: a text that is complete', () => {
    it('a text with no tags is the answer as it is: not trimmed, not changed', () => {
        const text = '  Hello,\n\n  a < b and </ that.  ';
        expect(splitReasoning(text)).toEqual({ content: text, reasoning: null, thinking: false });
        expect(splitReasoning('')).toEqual({ content: '', reasoning: null, thinking: false });
    });

    it('a thought and then the answer', () => {
        expect(splitReasoning('<think>The user greets me.</think>\n\nHello!')).toEqual({
            content: 'Hello!', reasoning: 'The user greets me.', thinking: false,
        });
    });

    it('the text around a thought is the answer, joined', () => {
        expect(splitReasoning('Intro <think>x</think>tail').content).toBe('Intro tail');
        expect(splitReasoning('<think>x</think>').content).toBe('');
    });

    it('two thoughts are one reasoning, in order, a blank line between them', () => {
        expect(splitReasoning('<think>first</think>A<think>second</think>B')).toEqual({
            content: 'AB', reasoning: 'first\n\nsecond', thinking: false,
        });
    });

    it('a thought that is empty is no reasoning', () => {
        expect(splitReasoning('<think></think>Hi')).toEqual({ content: 'Hi', reasoning: null, thinking: false });
        expect(splitReasoning('<think>  \n </think>Hi').reasoning).toBeNull();
    });

    it('an empty thought among others adds nothing: no blank lines in the reasoning', () => {
        expect(splitReasoning('<think></think>A<think>x</think>B<think> </think>C')).toEqual({ content: 'ABC', reasoning: 'x', thinking: false });
    });

    it('a text that starts inside a thought can have a thought of its own later', () => {
        expect(splitReasoning('plan</think>Hi<think>more</think>Bye')).toEqual({ content: 'HiBye', reasoning: 'plan\n\nmore', thinking: false });
    });

    it('a thought that never closes is all that follows, and the model is still thinking', () => {
        expect(splitReasoning('Start <think>still thinking')).toEqual({
            content: 'Start', reasoning: 'still thinking', thinking: true,
        });
        expect(splitReasoning('<think>')).toEqual({ content: '', reasoning: null, thinking: true });
    });

    it('a text that starts inside a thought (the template opened it) ends it at the first closing tag', () => {
        expect(splitReasoning('I should say hi.</think>Hi!')).toEqual({ content: 'Hi!', reasoning: 'I should say hi.', thinking: false });
        expect(splitReasoning('</think>Hi!')).toEqual({ content: 'Hi!', reasoning: null, thinking: false });
    });

    it('a closing tag after an opening one is the end of that thought, and not of a thought that began before the text', () => {
        expect(splitReasoning('<think>a</think>b</think>c')).toEqual({ content: 'b</think>c', reasoning: 'a', thinking: false });
    });

    it('what is inside a thought is kept as it is: a < is not a tag, an opening tag inside is text', () => {
        expect(splitReasoning('<think>a < b</think>x').reasoning).toBe('a < b');
        expect(splitReasoning('<think>a<think>b</think>c')).toEqual({ content: 'c', reasoning: 'a<think>b', thinking: false });
    });

    it('a tool call inside a thought is reasoning, and not part of the answer', () => {
        const call = '<tool_call>{"name":"deleteAllFlowers"}</tool_call>';
        const out = splitReasoning(`<think>I could ${call}</think>Done.`);
        expect(out.content).toBe('Done.');
        expect(out.content).not.toContain('tool_call');
        expect(out.reasoning).toContain(call);
    });

    it('the tags are lowercase, as the models that think write them', () => {
        expect(splitReasoning('<THINK>x</THINK>y')).toEqual({ content: '<THINK>x</THINK>y', reasoning: null, thinking: false });
        expect([OPEN_TAG, CLOSE_TAG]).toEqual(['<think>', '</think>']);
    });
});

describe('splitReasoning: a text that is still being written', () => {
    const partial = (text: string) => splitReasoning(text, { partial: true });

    it.each([
        ['<', '<'], ['<t', '<t'], ['<thin', '<thin'], ['<think', '<think'],
    ])('does not show the start of an opening tag: %j', (text) => {
        expect(partial(`Hello ${text}`)).toEqual({ content: 'Hello ', reasoning: null, thinking: false });
    });

    it.each(['</', '</t', '</thin', '</think'])('does not show the start of a closing tag in a thought: %j', (tail) => {
        expect(partial(`<think>plan ${tail}`)).toEqual({ content: '', reasoning: 'plan', thinking: true });
    });

    it('shows what is not a tag once it is known not to be one', () => {
        expect(partial('a <b').content).toBe('a <b');
        expect(partial('<think>a </x').reasoning).toBe('a </x');
    });

    it('a complete text is not held back: a < at the end is kept', () => {
        expect(splitReasoning('a <').content).toBe('a <');
        expect(splitReasoning('<think>x</thi').reasoning).toBe('x</thi');
    });

    it('says that the model is thinking until the closing tag has arrived', () => {
        expect(partial('<think>plan').thinking).toBe(true);
        expect(partial('<think>plan</think').thinking).toBe(true);
        expect(partial('<think>plan</think>').thinking).toBe(false);
        expect(partial('<think>plan</think>An').thinking).toBe(false);
    });

    it('a text that is written one character at a time never shows a tag, and ends as the complete text does', () => {
        const full = 'Sure.<think>Let me check < 5 and </ that.</think>Here is <b>the</b> answer.<think>again</think>Bye';
        for(let i = 1; i <= full.length; i++){
            const seen = partial(full.slice(0, i));
            expect(seen.content, `at ${i}`).not.toMatch(/<\/?think|<\/?thin?k?$/);
            expect(`${seen.content} ${seen.reasoning ?? ''}`, `at ${i}`).not.toMatch(/<\/?think>/);
        }
        expect(partial(full)).toEqual(splitReasoning(full));
    });

    // the only thing that is taken back is the whitespace at the end, which is trimmed once a tag has been seen
    it('what has been shown is only added to: the answer and the thought do not change under the reader as more arrives', () => {
        const full = 'Sure. <think>Let me check < 5 and </ that.</think> Here is <b>the</b> answer. <think>again</think>Bye';
        let before = partial('');
        for(let i = 1; i <= full.length; i++){
            const now = partial(full.slice(0, i));
            expect(now.content.startsWith(before.content.trimEnd()), `content at ${i}: ${JSON.stringify(before.content)} then ${JSON.stringify(now.content)}`).toBe(true);
            expect((now.reasoning ?? '').startsWith((before.reasoning ?? '').trimEnd()), `reasoning at ${i}`).toBe(true);
            before = now;
        }
    });
});
