import { describe, it, expect } from 'vitest';
import { formatToChatML, renderForServer, usesTemplate } from '../src/services/chatPrompt';

describe('usesTemplate', () => {
    it.each([
        ['a template and tools', 't', [{}], null, true],
        ['a template and documents', 't', null, ['d'], true],
        ['a template and both', 't', [{}], ['d'], true],
        ['a template and nothing to put in it', 't', null, null, false],
        ['a template and nothing but undefined', 't', undefined, undefined, false],
        ['tools and no template', null, [{}], ['d'], false],
        ['an empty template', '', [{}], null, false],
        ['an empty list of tools is something: the list is given to the template', 't', [], null, true],
    ])('%s', (_n, template, tools, documents, expected) => {
        expect(usesTemplate(template, tools, documents)).toBe(expected);
    });
});

describe('formatToChatML', () => {
    it('reads the turns of a template rendered with its special tokens, and drops the generation prompt', () => {
        const raw = '<|im_start|>system\nBe brief.<|im_end|>\n<|im_start|>user\nhello\nthere<|im_end|>\n<|im_start|>assistant\n';
        expect(formatToChatML(raw)).toEqual([
            { role: 'system', content: 'Be brief.' },
            { role: 'user', content: 'hello\nthere' },
        ]);
    });

    it('reads the turns of a template rendered without them: the role is alone on its line', () => {
        expect(formatToChatML('system\nBe brief.\nuser\nhello\nassistant\nhi')).toEqual([
            { role: 'system', content: 'Be brief.' },
            { role: 'user', content: 'hello' },
            { role: 'assistant', content: 'hi' },
        ]);
    });

    it('keeps the lines of a message, and a line that only starts with a role name is part of it', () => {
        expect(formatToChatML('user\n- one\n- two\nsystem requirements are:\n  indented  ')).toEqual([
            { role: 'user', content: '- one\n- two\nsystem requirements are:\n  indented' },
        ]);
    });

    it('drops the spaces that end each line of a message, not only the last', () => {
        expect(formatToChatML('user\none   \ntwo\t\nthree')).toEqual([{ role: 'user', content: 'one\ntwo\nthree' }]);
    });

    it('what comes before any role is a user message', () => {
        expect(formatToChatML('just text\nassistant\nanswer')).toEqual([
            { role: 'user', content: 'just text' },
            { role: 'assistant', content: 'answer' },
        ]);
    });

    it.each([[''], ['\n\n'], ['<|im_start|>assistant\n'], ['user\nassistant\n']])('has no messages in %j', (raw) => {
        expect(formatToChatML(raw)).toEqual([]);
    });
});

describe('renderForServer', () => {
    const messages = [{ role: 'user', content: 'hi' }];
    const template = "{% for m in messages %}<|im_start|>{{ m.role }}\n{{ m.content }}<|im_end|>\n{% endfor %}"
        + "<|im_start|>tools\n{% for t in tools %}{{ t }};{% endfor %}<|im_end|>\n"
        + "<|im_start|>docs\n{% for d in documents %}{{ d }};{% endfor %}<|im_end|>\n{% if add_generation_prompt %}<|im_start|>asked\nthe generation prompt{% endif %}";

    it('is the messages themselves when there is no template, or nothing to put in it', () => {
        expect(renderForServer(messages, null, ['t'], ['d'])).toBe(messages);
        expect(renderForServer(messages, template, null, null)).toBe(messages);
    });

    it('is the template rendered and read as messages, with the generation prompt asked for', () => {
        expect(renderForServer(messages, template, ['weather'], ['How?'])).toEqual([
            { role: 'user', content: 'hi' },
            { role: 'tools', content: 'weather;' },
            { role: 'docs', content: 'How?;' },
            { role: 'asked', content: 'the generation prompt' },
        ]);
    });

    it('gives the template an empty list for what is missing, not null (templates loop over them)', () => {
        expect(renderForServer(messages, template, null, ['How?'])).toEqual([
            { role: 'user', content: 'hi' },
            { role: 'docs', content: 'How?;' },
            { role: 'asked', content: 'the generation prompt' },
        ]);
        expect(renderForServer(messages, template, ['weather'], null)).toEqual([
            { role: 'user', content: 'hi' },
            { role: 'tools', content: 'weather;' },
            { role: 'asked', content: 'the generation prompt' },
        ]);
    });
});
