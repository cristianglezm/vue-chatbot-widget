import { toRaw } from 'vue';
import { VectorCollection } from '../services/VectorCollection';
import { documentText, toolId, toolText } from '../services/embeddingText';
import { canonicalize, embeddingConfigId } from '../services/embeddingConfig';
import type { useEmbeddingStore } from '../stores/EmbeddingStore';
import type { useVectorStore } from '../stores/vectorStore';
import type { useErrorStore } from '../stores/ErrorStore';
import type { WireTool } from '../protocol';

export interface RetrievalDeps {
    props: { tools?: unknown[] | null; documents?: unknown[] | null };
    options: { useEmbeddings: boolean; threshold: number; maxResults?: number | string };
    /** the tools and documents that the app gave */
    vectorStore: ReturnType<typeof useVectorStore>;
    embeddingStore: ReturnType<typeof useEmbeddingStore>;
    errorStore: ReturnType<typeof useErrorStore>;
    /** the emitter of the app: where the progress dialog is asked for */
    emitter: { emit(event: string, payload?: unknown): void };
}

/** What the model is told about: the tools, and the titles of the documents. `null` when the app gave none. */
export interface ChatContext {
    tools: WireTool[] | null;
    documents: string[] | null;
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
 * model or server gives another set. The embedding model is loaded when a message first needs it.
 */
export function useRetrieval({ props, options, vectorStore, embeddingStore, errorStore, emitter }: RetrievalDeps) {
    const provider = embeddingStore;
    const tools = new VectorCollection<WireTool>({ provider, cache: embeddingStore.vectors, id: toolId, chunks: (tool) => [toolText(tool)], always: isAlways });
    const documents = new VectorCollection<{ title: string; always: boolean }>({
        provider, cache: embeddingStore.vectors, id: (document) => document.title, chunks: (document) => [documentText(document)],
        always: isAlways,
    });
    // the configuration that the cache was last cleared of the others for
    let prunedFor = '';
    let warned = false;

    const everything = (): ChatContext => ({
        tools: props.tools ? vectorStore.getTools as unknown as WireTool[] : null,
        documents: props.documents ? vectorStore.documentsKeys() : null,
    });

    // the titles of the documents that the app marked (the store keeps the titles and the content only)
    const pinnedTitles = () => new Set((props.documents as Array<{ title: string }> | null | undefined)?.filter(isAlways).map((d) => d.title));
    const forModel = ({ tools, documents }: ChatContext): ChatContext => ({ tools: tools?.map(unmarked) ?? null, documents });

    const search = async (message: string): Promise<ChatContext> => {
        const all = everything();
        const config = embeddingStore.config;
        const named = canonicalize(config);
        await tools.sync(all.tools ?? []);
        const pinned = pinnedTitles();
        await documents.sync((all.documents ?? []).map((title) => ({ title, always: pinned.has(title) })));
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
        const limits = { threshold: options.threshold, maxResults: Number(options.maxResults) || undefined };
        const closeTools = new Set(tools.search(vector, limits).map((match) => match.id));
        const closeDocuments = new Set(documents.search(vector, limits).map((match) => match.id));
        // in the order that the app gave them, not by score
        return {
            tools: all.tools?.filter((tool) => closeTools.has(toolId(tool))).map((tool) => toRaw(tool)) ?? null,
            documents: all.documents?.filter((title) => closeDocuments.has(title)) ?? null,
        };
    };

    const find = async (message: string): Promise<ChatContext> => {
        const all = everything();
        if(!options.useEmbeddings || !(all.tools?.length || all.documents?.length)){
            return all;
        }
        if(!embeddingStore.hasWorker()){
            if(!warned){
                warned = true;
                console.warn('vue-chatbot-widget: no embeddings worker was given (`workers.embeddings` of the plugin), every tool and document is used.');
            }
            return all;
        }
        // a model that is not loaded may have to be downloaded: the progress dialog of the app shows it
        const opened = embeddingStore.isLocal && !embeddingStore.hasModelLoaded;
        if(opened){
            emitter.emit('ChatBotWidget#requestMultiProgressBar', {
                status: 'setup',
                title: 'downloading or loading embeddings model',
                onLoad: () => embeddingStore.requestModelLoad(),
            });
        }
        try{
            return await search(message);
        }catch(error){
            if(opened){
                // (a worker that fails to start never says that it is done)
                emitter.emit('ChatBotWidget#requestMultiProgressBar', { status: 'finish' });
            }
            const reason = error instanceof Error ? error.message : String(error);
            errorStore.push(`The tools and documents could not be searched, every one of them is used: ${reason}`);
            return all;
        }
    };

    /** what goes to the model with this message. It does not reject: a search that fails is said, and gives everything. */
    const contextFor = async (message: string): Promise<ChatContext> => forModel(await find(message));

    return { contextFor };
}
