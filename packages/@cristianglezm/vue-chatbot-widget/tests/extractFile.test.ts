import { describe, it, expect } from 'vitest';
import { extractFile, MAX_FILE_BYTES, UnreadableFile } from '../src/services/extractFile';

const file = (name: string, content: BlobPart) => new File([content], name);

describe('extractFile', () => {
    it('keeps the name and size of a text file, and its pieces', async () => {
        await expect(extractFile(file('Notes.TXT', '\ufeff# a\n\nb'), () => 5)).resolves
            .toEqual({ name: 'Notes.TXT', size: 9, addedAt: 5, chunks: ['# a\n\nb'] });
    });

    it.each(['readme.md', 'readme.Markdown'])('reads the headings of %s', async (name) => {
        expect((await extractFile(file(name, '# T\nbody'))).chunks).toEqual(['T\n\nbody']);
    });

    it.each([
        ['another kind of file', file('a.pdf', 'x'), 'only text and Markdown'],
        ['a file that is too big', file('a.txt', 'x'.repeat(MAX_FILE_BYTES + 1)), '1 MB'],
        ['bytes that are not UTF-8', file('a.txt', new Uint8Array([0xff, 0xfe, 0x41])), 'UTF-8'],
        ['a binary file', file('a.txt', 'a\u0000b'), 'not a text file'],
        ['a file with no text', file('a.md', ' \n\n'), 'no text'],
    ])('refuses %s, and says why', async (_what, given, reason) => {
        const failure = await extractFile(given).catch((error) => error);
        expect(failure).toBeInstanceOf(UnreadableFile);
        expect(failure.message).toContain(reason);
        expect(failure.message).toContain(given.name);
    });

    it('takes a file of exactly the biggest size', async () => {
        await expect(extractFile(file('a.txt', 'x'.repeat(MAX_FILE_BYTES)))).resolves.toMatchObject({ size: MAX_FILE_BYTES });
    });
});
