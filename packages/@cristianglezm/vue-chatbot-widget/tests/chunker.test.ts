import { describe, it, expect } from 'vitest';
import { chunkText, estimateTokens, CHUNK_TOKENS } from '../src/services/chunker';

const words = (n: number, word = 'word') => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ');

describe('estimateTokens', () => {
    it('counts three Latin characters as a token, and a Chinese, Japanese or Korean one as one', () => {
        expect(estimateTokens('abcdef')).toBe(2);
        expect(estimateTokens('abcdefg')).toBe(3);
        expect(estimateTokens('天气很好')).toBe(4);
        expect(estimateTokens('날씨ab')).toBe(3);
        expect(estimateTokens('')).toBe(0);
    });
});

describe('chunkText', () => {
    it('keeps a short text whole, and has nothing for an empty one', () => {
        expect(chunkText('one\n\ntwo')).toEqual(['one\n\ntwo']);
        expect(chunkText('  \n\n ')).toEqual([]);
    });

    it.each([
        ['paragraphs', Array.from({ length: 12 }, (_, i) => words(30, `p${i}w`)).join('\n\n')],
        ['one long paragraph of sentences', Array.from({ length: 80 }, (_, i) => `Sentence ${i} says ${words(8)}.`).join(' ')],
        ['words with no sentence', words(2000)],
        ['one run of letters', 'x'.repeat(5000)],
        ['Chinese', '天气很好。'.repeat(500)],
    ])('cuts %s into pieces that fit, losing nothing', (_name, text) => {
        const chunks = chunkText(text);
        expect(chunks.length).toBeGreaterThan(1);
        for(const chunk of chunks){
            expect(estimateTokens(chunk)).toBeLessThanOrEqual(CHUNK_TOKENS);
        }
        const squashed = (s: string) => s.replace(/\s/g, '');
        const all = squashed(chunks.join(''));
        // every part of the text is in some piece
        for(let i = 0; i < squashed(text).length; i += 97){
            expect(all).toContain(squashed(text).slice(i, i + 20));
        }
    });

    it('cuts between sentences when it can', () => {
        const chunks = chunkText(Array.from({ length: 80 }, (_, i) => `Sentence ${i} is here to fill the room.`).join(' '));
        expect(chunks.every((chunk) => chunk.startsWith('Sentence') && chunk.endsWith('.'))).toBe(true);
    });

    it('says a short last block again at the start of the next piece, and not a long one', () => {
        const long = words(100);
        expect(chunkText(`${long}\n\nshort one\n\n${long}`, { maxTokens: 250 })).toEqual([`${long}\n\nshort one`, `short one\n\n${long}`]);
        expect(chunkText(`a\n\n${long}\n\n${long}`, { maxTokens: 250 })).toEqual([`a\n\n${long}`, long]);
        // a block that would fit again is not repeated when it is long
        const [first, middle, last] = [words(40, 'alpha'), words(30, 'bravo'), words(40, 'delta')];
        expect(chunkText(`${first}\n\n${middle}\n\n${last}`, { maxTokens: 250 })).toEqual([`${first}\n\n${middle}`, last]);
    });

    it('starts each piece of Markdown with the headings it is under', () => {
        const text = '# Guide\nintro\n## Install\nrun it\n### Linux\napt\n## Use\ntype\n# Other\nend';
        expect(chunkText(text, { markdown: true })).toEqual([
            'Guide\n\nintro', 'Guide > Install\n\nrun it', 'Guide > Install > Linux\n\napt', 'Guide > Use\n\ntype', 'Other\n\nend',
        ]);
        expect(chunkText('### Deep\nx', { markdown: true })).toEqual(['Deep\n\nx']);
    });

    it('does not take a comment in fenced code for a heading, and keeps the code together', () => {
        const code = '```sh\n# not a heading\n\necho hi\n```';
        expect(chunkText(`# Title\n${code}`, { markdown: true })).toEqual([`Title\n\n${code}`]);
    });

    it('does not read headings in plain text', () => {
        expect(chunkText('# one\ntwo')).toEqual(['# one\ntwo']);
    });

    it('leaves room for the headings', () => {
        const title = words(30, 'h');
        const chunks = chunkText(`# ${title}\n${words(600)}`, { markdown: true });
        expect(chunks.every((chunk) => estimateTokens(chunk) <= CHUNK_TOKENS + 1)).toBe(true);
    });
});
