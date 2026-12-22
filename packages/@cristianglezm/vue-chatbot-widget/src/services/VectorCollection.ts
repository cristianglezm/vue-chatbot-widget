import type { CachedEmbedding, EmbeddingCache } from '../repositories/embeddingCache';
import { canonicalize, embeddingCacheKey, embeddingConfigId, normalizeText, textHash, type EmbeddingConfig } from './embeddingConfig';
import { cosineSimilarity } from './similarity';

/**
 * What makes vectors: a model of the browser or a server. Whoever builds one says in `config` what it is (it is what the cache is
 * keyed by), and it is the one that puts the prefixes of that configuration before a text, so that what the model sees is what the
 * config says.
 */
export interface EmbeddingProvider {
    /** what `embed` makes if it is called now: it can change between two calls, when the person chooses another model */
    readonly config: EmbeddingConfig;
    /** one vector for each text, in order, of `config.dimensions` numbers; `kind` says whether the texts are searched in or searched for */
    embed(kind: 'document' | 'query', texts: string[]): Promise<ArrayLike<number>[]>;
}

export interface CollectionOptions<T> {
    provider: EmbeddingProvider;
    cache: EmbeddingCache;
    /** what the app calls the item, the same every time (the name of a tool, the title of a document) */
    id: (item: T) => string;
    /** the texts that stand for the item: one for a tool, many for a long document; an empty one is left out */
    chunks: (item: T) => string[];
    /** an item that is always among the matches, found or not (the tools that the agent cannot do without) */
    always?: (item: T) => boolean;
    /** how many texts the provider is asked for at once */
    batchSize?: number;
    now?: () => number;
}

export interface Match<T> {
    item: T;
    id: string;
    /** the chunk of the item that was closest */
    chunk: number;
    score: number;
}

export interface SearchOptions {
    /** the least score that is a match; 0.8 if it is not said */
    threshold?: number;
    /** how many matches at most, not counting the items that are always there */
    maxResults?: number;
}

export interface SyncReport {
    items: number;
    chunks: number;
    /** vectors that were already made */
    reused: number;
    /** vectors that were made now */
    embedded: number;
}

interface Entry<T> {
    item: T;
    id: string;
    chunk: number;
    vector: Float32Array;
}

const DEFAULT_BATCH = 16;
/**
 * What the widget has always cut at. How alike two texts have to be to count as the same thing depends on the model (one that
 * is trained to spread them out gives 0.4 for texts that another gives 0.85), so this is where to start, not a value of the
 * collection: whoever uses a model measures it and says its own.
 */
const DEFAULT_THRESHOLD = 0.8;

/**
 * The items of one kind (tools, documents) that can be searched by meaning.
 *
 * The application says what items there are (`sync`) and the collection makes the vectors that it does not have yet, once: a text
 * that was embedded before, under the same configuration, is read from the cache and not embedded again, and the same text in two
 * items is embedded once. What the application no longer gives is no longer found. Searching is a scan of the vectors, which is
 * all that a few hundred of them need.
 *
 * The question is not embedded here: it is the same for every collection, so whoever asks embeds it once (`provider.embed('query')`)
 * and gives the vector to each.
 */
export class VectorCollection<T> {
    private entries: Entry<T>[] = [];
    private queue: Promise<unknown> = Promise.resolve();

    constructor(private readonly options: CollectionOptions<T>) {}

    /** how many chunks can be searched */
    get size(): number {
        return this.entries.length;
    }

    has(id: string): boolean {
        return this.entries.some((entry) => entry.id === id);
    }

    /**
     * Makes the collection what `items` is. Calls are served in order, one at a time. If the provider fails the collection stays as
     * it was (what was already embedded is in the cache, so the next try starts from there) and the error is the caller's.
     * It fails the same way if the provider's configuration changes before everything is asked for.
     * Two items with the same id are one: the last.
     */
    sync(items: T[]): Promise<SyncReport> {
        const run = this.queue.then(() => this.apply(items));
        this.queue = run.catch(() => undefined);
        return run;
    }

    private async apply(items: T[]): Promise<SyncReport> {
        const { provider, cache, id, chunks } = this.options;
        const batchSize = this.options.batchSize ?? DEFAULT_BATCH;
        // the configuration that everything of this sync is named after
        const config = provider.config;
        const named = canonicalize(config);
        const configId = await embeddingConfigId(config);

        const byId = new Map<string, T>();
        items.forEach((item) => byId.set(id(item), item));

        // (the prefixes that the provider adds are in the configuration, so they are in its id: the key does not need them twice)
        const wanted: Array<{ item: T; id: string; chunk: number; text: string; key: string }> = [];
        for(const [itemId, item] of byId){
            let chunk = 0;
            for(const raw of chunks(item)){
                const text = normalizeText(raw);
                if(text){
                    wanted.push({ item, id: itemId, chunk: chunk++, text, key: embeddingCacheKey(configId, await textHash(text)) });
                }
            }
        }

        const unique = [...new Set(wanted.map((w) => w.key))];
        const known = await cache.getMany(unique);
        const vectors = new Map<string, Float32Array>();
        for(const [key, row] of known){
            // the cache only keeps what a configuration made, but a row of another size would be compared with nothing
            if(row.dimensions === config.dimensions){
                vectors.set(key, row.vector);
            }
        }

        const reused = vectors.size;
        const missing = new Map<string, string>();
        wanted.forEach((w) => {
            if(!vectors.has(w.key)){
                missing.set(w.key, w.text);
            }
        });
        const missingKeys = [...missing.keys()];
        for(let start = 0; start < missingKeys.length; start += batchSize){
            const keys = missingKeys.slice(start, start + batchSize);
            // (nothing is awaited between this and the call, which takes the options that the provider has now)
            if(canonicalize(provider.config) !== named){
                throw new Error('the options of the embeddings changed while the texts were embedded: sync again');
            }
            const made = await provider.embed('document', keys.map((key) => missing.get(key) as string));
            if(made.length !== keys.length){
                throw new Error(`the embedding provider gave ${made.length} vectors for ${keys.length} texts`);
            }
            const rows: CachedEmbedding[] = keys.map((key, i) => {
                const vector = Float32Array.from(made[i]);
                if(vector.length !== config.dimensions){
                    throw new Error(`the embedding provider gave a vector of ${vector.length} numbers, its configuration says ${config.dimensions}`);
                }
                vectors.set(key, vector);
                return {
                    key, configId, textHash: key.slice(configId.length + 1), dimensions: vector.length, vector, createdAt: (this.options.now ?? Date.now)(),
                };
            });
            // kept as each batch is done: a failure later does not lose it
            await cache.putMany(rows);
        }

        this.entries = wanted.map((w) => ({ item: w.item, id: w.id, chunk: w.chunk, vector: vectors.get(w.key) as Float32Array }));
        return { items: byId.size, chunks: wanted.length, reused, embedded: missingKeys.length };
    }

    private check(vector: ArrayLike<number>) {
        if(vector.length !== this.options.provider.config.dimensions){
            throw new Error(`a vector of ${vector.length} numbers cannot be compared with ones of ${this.options.provider.config.dimensions}`);
        }
    }

    /**
     * The items closest to the question, the best first, each once (by its best chunk). What is `always` is among them whatever its
     * score, and is not counted in `maxResults`.
     */
    search(vector: ArrayLike<number>, { threshold = DEFAULT_THRESHOLD, maxResults }: SearchOptions = {}): Match<T>[] {
        this.check(vector);
        const best = new Map<string, Match<T>>();
        for(const entry of this.entries){
            const score = cosineSimilarity(vector, entry.vector);
            const current = best.get(entry.id);
            if(!current || score > current.score){
                best.set(entry.id, { item: entry.item, id: entry.id, chunk: entry.chunk, score });
            }
        }
        const always = this.options.always;
        const matches = [...best.values()].sort((a, b) => b.score - a.score);
        const pinned = matches.filter((m) => always?.(m.item));
        let found = matches.filter((m) => !always?.(m.item) && m.score >= threshold);
        if(maxResults !== undefined){
            found = found.slice(0, Math.max(0, maxResults));
        }
        return [...pinned, ...found].sort((a, b) => b.score - a.score);
    }

    /** The chunks of one item closest to the question (a long document: where in it), the best first. */
    searchWithin(id: string, vector: ArrayLike<number>, { threshold = DEFAULT_THRESHOLD, maxResults }: SearchOptions = {}): Match<T>[] {
        this.check(vector);
        const matches = this.entries
            .filter((entry) => entry.id === id)
            .map((entry) => ({ item: entry.item, id: entry.id, chunk: entry.chunk, score: cosineSimilarity(vector, entry.vector) }))
            .filter((m) => m.score >= threshold)
            .sort((a, b) => b.score - a.score);
        return maxResults === undefined ? matches : matches.slice(0, Math.max(0, maxResults));
    }
}
