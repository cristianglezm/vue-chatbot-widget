/**
 * Cuts a text into the pieces that are embedded and given to the model. A piece is what an embedding model can read (512 tokens
 * for the default one), and says under which headings it was.
 */

/** As many tokens as a piece is meant to have at most: under what the model reads, with room for its prefix and the headings. */
export const CHUNK_TOKENS = 350;
// the last block of a piece is said again at the start of the next when it is short, so that a sentence keeps its context
const OVERLAP_TOKENS = 60;

// Chinese, Japanese and Korean characters: about a token each
const WIDE = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/g;

/** About how many tokens a text is. There is no tokenizer on this thread: it errs on the high side for Latin text. */
export const estimateTokens = (text: string): number => {
    const wide = text.match(WIDE)?.length ?? 0;
    return wide + Math.ceil((text.length - wide) / 3);
};

// a block that is too big is cut at the ends of sentences, then at spaces, then wherever it must
const split = (text: string, max: number): string[] => {
    if(estimateTokens(text) <= max){
        return [text];
    }
    for(const boundary of [/(?<=[.!?。！？])\s+|\n/, /\s+/]){
        const parts = text.split(boundary).filter(Boolean);
        if(parts.length > 1){
            return pack(parts.flatMap((part) => split(part, max)), max, ' ');
        }
    }
    const characters = [...text];
    const half = Math.ceil(characters.length / 2);
    return [characters.slice(0, half).join(''), characters.slice(half).join('')].flatMap((part) => split(part, max));
};

// puts consecutive parts together while they fit
const pack = (parts: string[], max: number, joiner: string): string[] => {
    const packed: string[] = [];
    for(const part of parts){
        const last = packed.at(-1);
        if(last !== undefined && estimateTokens(last + joiner + part) <= max){
            packed[packed.length - 1] = last + joiner + part;
        }else{
            packed.push(part);
        }
    }
    return packed;
};

interface Section { headings: string[]; blocks: string[] }

// the blocks (paragraphs, lists, fenced code) of each section of a text; `#` headings start a section in Markdown
const sections = (text: string, markdown: boolean): Section[] => {
    const all: Section[] = [{ headings: [], blocks: [] }];
    const path: string[] = [];
    let block: string[] = [];
    let fenced = false;
    const end = () => {
        const joined = block.join('\n').trim();
        if(joined){
            all.at(-1)!.blocks.push(joined);
        }
        block = [];
    };
    for(const line of text.split(/\r\n?|\n/)){
        if(markdown && /^\s*(```|~~~)/.test(line)){
            fenced = !fenced;
        }
        const heading = markdown && !fenced ? /^(#{1,6})\s+(.*)$/.exec(line) : null;
        if(heading){
            end();
            path.length = heading[1].length - 1;
            path[heading[1].length - 1] = heading[2].trim();
            all.push({ headings: path.filter(Boolean), blocks: [] });
        }else if(!fenced && line.trim() === ''){
            end();
        }else{
            block.push(line);
        }
    }
    end();
    return all;
};

/** The pieces of a text, in order. A piece starts with the headings that it is under, when there are any. */
export function chunkText(text: string, { markdown = false, maxTokens = CHUNK_TOKENS } = {}): string[] {
    return sections(text, markdown).flatMap(({ headings, blocks }) => {
        const title = headings.join(' > ');
        const room = Math.max(maxTokens - estimateTokens(title), Math.ceil(maxTokens / 2));
        const chunks: string[] = [];
        let current: string[] = [];
        for(const part of blocks.flatMap((block) => split(block, room))){
            if(current.length && estimateTokens([...current, part].join('\n\n')) > room){
                chunks.push(current.join('\n\n'));
                const last = current.at(-1)!;
                current = estimateTokens(last) <= OVERLAP_TOKENS && estimateTokens(`${last}\n\n${part}`) <= room ? [last] : [];
            }
            current.push(part);
        }
        if(current.length){
            chunks.push(current.join('\n\n'));
        }
        return chunks.map((chunk) => (title ? `${title}\n\n${chunk}` : chunk));
    });
}
