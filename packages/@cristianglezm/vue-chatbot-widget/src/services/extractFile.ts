import { chunkText } from './chunker';

/** A file that the person gave, as it is kept: its name, and the pieces that it was cut into. */
export interface UploadedDocument {
    /** the name of the file: another of the same name replaces it */
    name: string;
    size: number;
    addedAt: number;
    chunks: string[];
}

/** A file that is not taken, with the reason said for the person. */
export class UnreadableFile extends Error {}

/** The biggest file that is taken, in bytes. */
export const MAX_FILE_BYTES = 1024 * 1024;
/** What a file input accepts. */
export const ACCEPTED_FILES = '.txt,.md,.markdown';

const MARKDOWN = /\.(md|markdown)$/i;
const TEXT = /\.txt$/i;

/** Reads a text or Markdown file and cuts it into pieces. */
export async function extractFile(file: File, now: () => number = Date.now): Promise<UploadedDocument> {
    const { name, size } = file;
    if(!MARKDOWN.test(name) && !TEXT.test(name)){
        throw new UnreadableFile(`${name}: only text and Markdown files can be added.`);
    }
    if(size > MAX_FILE_BYTES){
        throw new UnreadableFile(`${name}: the file is bigger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
    }
    // (the decoder takes away a byte order mark; bytes that are not UTF-8 are refused and not read as other letters)
    let text: string;
    try{
        text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    }catch{
        throw new UnreadableFile(`${name}: the file is not UTF-8 text.`);
    }
    if(text.includes('\u0000')){
        throw new UnreadableFile(`${name}: the file is not a text file.`);
    }
    const chunks = chunkText(text, { markdown: MARKDOWN.test(name) });
    if(chunks.length === 0){
        throw new UnreadableFile(`${name}: the file has no text.`);
    }
    return { name, size, addedAt: now(), chunks };
}
