/** A piece of a file that the person added, as it goes to the model. */
export interface Passage { file: string; text: string }

// what would be read as the start of a turn when a rendered template is read back: a special token, or a role alone on its line
const harmless = (text: string): string => text
    .replace(/<\|[^|<>\n]*\|>/g, '')
    .replace(/^[ \t]*(system|user|assistant)[ \t\r]*$/gm, '> $1');

/**
 * The messages with the passages ahead of the last thing that the person asked. It is for one request: the history does not
 * keep it. The messages given are not changed.
 */
export function withPassages<M extends { role: string; content: string }>(messages: M[], passages: Passage[] | undefined): M[] {
    const last = messages.map((m) => m.role).lastIndexOf('user');
    if(!passages?.length || last === -1){
        return messages;
    }
    const files = passages.map(({ file, text }) => `<file name="${harmless(file).replace(/["\n<>]/g, ' ')}">\n${harmless(text).replace(/<\/(file|context)>/gi, '')}\n</file>`);
    return messages.map((m, i) => (i === last ? { ...m, content: `<context>\n${files.join('\n')}\n</context>\n\n${m.content}` } : m));
}
