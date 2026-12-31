import { ref, toRaw } from 'vue';
import { VectorCollection } from '../services/VectorCollection';
import { documentText, toolId, toolText } from '../services/embeddingText';
import { canonicalize, embeddingConfigId } from '../services/embeddingConfig';
import type { useEmbeddingStore } from '../stores/EmbeddingStore';
import type { useErrorStore } from '../stores/ErrorStore';
import type { WireTool } from '../protocol';
import type { useUploadStore } from '../stores/UploadStore';
import type { Passage } from '../services/passages';

/** As many pieces of the files of the person as go with a message: four are some 1,400 tokens. */
export const MAX_PASSAGES = 4;
/** how long a vector that nothing reads is kept: the tools of a page that was not visited lately are not made again */
export const KEEP_UNUSED_MS = 30 * 24 * 60 * 60 * 1000;
interface Piece extends Passage { id: string }

export interface RetrievalDeps {
    props: { tools?: unknown[] | null; documents?: unknown[] | null };
    options: { useEmbeddings: boolean; threshold: number; maxResults?: number | string };
    embeddingStore: ReturnType<typeof useEmbeddingStore>;
    errorStore: ReturnType<typeof useErrorStore>;
    /** the files that the person added */
    uploadStore: ReturnType<typeof useUploadStore>;
    /** whether the app and the chosen model take files */
    uploadsAllowed: () => boolean;
    /** tells the person something, in the chat */
    say: (text: string) => void;
}

/** What the model is told about: the tools, and the titles of the documents. `null` when the app gave none. */
export interface ChatContext {
    tools: WireTool[] | null;
    documents: string[] | null;
    /** pieces of the files that the person added, when there are any */
    passages?: Passage[];
}

/** an app marks with `always: true` what the model must be told about whatever the message is, ie: `getDocument` */
const isAlways = (item: unknown): boolean => (item as { always?: unknown }).always === true;

// the mark is for the widget: a tool is written into the prompt as it is
const unmarked = (tool: WireTool): WireTool => {
    if(!('always' in tool)){
        return tool;
    }
    const copy: Record<string, unknown> = { ...tool };
    delete copy.always;
    return copy as unknown as WireTool;
};

/**
 * The tools and documents that go to the model with a message: the ones whose vectors are close to the message's, and the ones
 * that the app marked `always`, or all of them when the option is off, when there is no embeddings worker, or when they could not
 * be searched.
 *
 * The vectors are brought up to date before every search: a text that was embedded before is read from the cache, and another
 * model or server gives another set. A model of the browser is never downloaded for a message: the person loads it.
 */
export function useRetrieval({ props, options, embeddingStore, errorStore, uploadStore, uploadsAllowed, say }: RetrievalDeps) {
    /** the vectors of tools and documents are being made: it can take a while on a slow machine */
    const computing = ref(false);
    let told = false;
    // the collections only make vectors of what they do not have yet: the first one of an update is what says that there is work
    const provider = {
        get config(){ return embeddingStore.config; },
        embed: (kind: 'document' | 'query', texts: string[]) => {
            computing.value = true;
            if(!told){
                told = true;
                say('I am computing the embeddings, please wait.');
            }
            return embeddingStore.embed(kind, texts);
        },
    };
    const tools = new VectorCollection<WireTool>({ provider, cache: embeddingStore.vectors, id: toolId, chunks: (tool) => [toolText(tool)], always: isAlways });
    const documents = new VectorCollection<{ title: string; always: boolean }>({
        provider, cache: embeddingStore.vectors, id: (document) => document.title, chunks: (document) => [documentText(document)],
        always: isAlways,
    });
    const passages = new VectorCollection<Piece>({ provider, cache: embeddingStore.vectors, id: (piece) => piece.id, chunks: (piece) => [piece.text] });
    let toldLeftOut = false;
    const files = () => (uploadsAllowed() ? uploadStore.files : []);
    const pieces = (): Piece[] => files().flatMap((file) => file.chunks.map((text, i) => ({ id: `${file.name}#${i}`, file: file.name, text })));
    const asPassage = ({ file, text }: Piece): Passage => ({ file, text });
    // with no search there is no choosing: the first pieces go, and the person is told when that is not all
    const firstPassages = (context: ChatContext): ChatContext => {
        const all = pieces();
        if(all.length > MAX_PASSAGES && !toldLeftOut){
            toldLeftOut = true;
            say(`The files are too long to give whole without a search: only their first ${MAX_PASSAGES} pieces are used.`);
        }
        return all.length ? { ...context, passages: all.slice(0, MAX_PASSAGES).map(asPassage) } : context;
    };
    // the configuration that the cache was last cleared of the others for
    let prunedFor = '';
    let swept = false;
    let warned = false;
    let toldNotLoaded = false;

    // read from the props each time: an app changes them, ie: with its route. A tool of a name, or a document of a title, once.
    const once = <T>(items: T[], id: (item: T) => string): T[] => {
        const seen = new Set<string>();
        return items.filter((item) => !seen.has(id(item)) && Boolean(seen.add(id(item))));
    };
    const everything = (): ChatContext => ({
        tools: props.tools ? once((props.tools as WireTool[]).map((tool) => toRaw(tool)), toolId) : null,
        documents: props.documents ? once((props.documents as Array<{ title: string }>).map((document) => document.title), (title) => title) : null,
    });

    // the titles of the documents that the app marked (the store keeps the titles and the content only)
    const pinnedTitles = () => new Set((props.documents as Array<{ title: string }> | null | undefined)?.filter(isAlways).map((d) => d.title));
    const forModel = (context: ChatContext): ChatContext => ({ ...context, tools: context.tools?.map(unmarked) ?? null });

    const sync = async () => {
        const all = everything();
        const pinned = pinnedTitles();
        told = false;
        try{
            await tools.sync(all.tools ?? []);
            await documents.sync((all.documents ?? []).map((title) => ({ title, always: pinned.has(title) })));
            await passages.sync(pieces());
        }finally{
            computing.value = false;
        }
    };
    // one at a time: two at once would say that they are computing twice
    let syncing: Promise<unknown> = Promise.resolve();
    const update = (): Promise<void> => {
        const run = syncing.then(sync);
        syncing = run.catch(() => {});
        return run;
    };

    const search = async (message: string): Promise<ChatContext> => {
        const all = everything();
        const config = embeddingStore.config;
        const named = canonicalize(config);
        await update();
        // the question has to be embedded by what embedded the rest (nothing is awaited between this and the call)
        if(canonicalize(embeddingStore.config) !== named){
            throw new Error('the options of the embeddings changed while the tools and documents were embedded');
        }
        const [vector] = await embeddingStore.embed('query', [message]);
        const configId = await embeddingConfigId(config);
        if(configId !== prunedFor){
            await embeddingStore.vectors.pruneConfigs([configId]);
            prunedFor = configId;
        }
        // once a visit, after the lists above were read and so marked: what nothing has asked for in a month goes
        if(!swept){
            swept = true;
            await embeddingStore.vectors.pruneUnused(Date.now() - KEEP_UNUSED_MS);
        }
        const limits = { threshold: options.threshold, maxResults: Number(options.maxResults) || undefined };
        const closeTools = new Set(tools.search(vector, limits).map((match) => match.id));
        const closeDocuments = new Set(documents.search(vector, limits).map((match) => match.id));
        // in the order that the app gave them, not by score
        const found: ChatContext = {
            tools: all.tools?.filter((tool) => closeTools.has(toolId(tool))).map((tool) => toRaw(tool)) ?? null,
            documents: all.documents?.filter((title) => closeDocuments.has(title)) ?? null,
        };
        const closePassages = passages.search(vector, { threshold: options.threshold, maxResults: MAX_PASSAGES }).map((match) => asPassage(match.item));
        return closePassages.length ? { ...found, passages: closePassages } : found;
    };

    // whether there is anything to search, and someone to ask
    const canSearch = (all: ChatContext) => {
        if(!options.useEmbeddings || !(all.tools?.length || all.documents?.length || files().length)){
            return false;
        }
        if(!embeddingStore.hasWorker()){
            if(!warned){
                warned = true;
                console.warn('vue-chatbot-widget: no embeddings worker was given (`workers.embeddings` of the plugin), every tool and document is used.');
            }
            return false;
        }
        return true;
    };
    // a server has nothing to download; the model of the browser is only loaded when the person asks for it
    const isAsked = () => !embeddingStore.isLocal || embeddingStore.isAvailable;
    const failed = (error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        errorStore.push(`The tools and documents could not be searched, every one of them is used: ${reason}`);
    };

    /** makes the vectors of the tools and documents ahead of the first message, when the model is ready */
    const prepare = async () => {
        await uploadStore.load();
        if(canSearch(everything()) && isAsked()){
            await update().catch(failed);
        }
    };

    const find = async (message: string): Promise<ChatContext> => {
        const all = everything();
        if(!canSearch(all)){
            return firstPassages(all);
        }
        if(!isAsked()){
            if(!toldNotLoaded){
                toldNotLoaded = true;
                say('The embeddings are not loaded, so every tool and document is used. Click the red dot to load them.');
            }
            return firstPassages(all);
        }
        toldNotLoaded = false;
        try{
            return await search(message);
        }catch(error){
            failed(error);
            return firstPassages(all);
        }
    };

    /** what goes to the model with this message. It does not reject: a search that fails is said, and gives everything. */
    const contextFor = async (message: string): Promise<ChatContext> => {
        if(!uploadStore.loaded){
            await uploadStore.load();
        }
        return forModel(await find(message));
    };

    return { contextFor, prepare, computing };
}
