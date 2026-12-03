import { configureModelEnv } from './modelEnv';
import type { ModelEnv } from './modelEnv';
import type { ModelOptions } from '../protocol';

/** What reports a download: the callback of transformers.js. */
export type ProgressCallback = (event: unknown) => void;

export interface ModelServiceConfig<M, O extends ModelOptions = ModelOptions> {
    /** What the options are until somebody sets them. The service keeps a copy. */
    defaults: O;
    /** The environment of the library that downloads the model (its `env`): the service sets it before every load. */
    env: Partial<ModelEnv>;
    /** Makes the cache that keeps the files. It is made again for each load, as it always was. */
    cache: () => unknown;
    /** Builds the model: a pipeline of transformers.js, `KokoroTTS.from_pretrained`. It is injected so that a test needs no library. */
    load: (options: O, progress: ProgressCallback | null) => Promise<M>;
    /** Frees a model that is let go. A model that cannot be freed has none: it is only forgotten. */
    dispose?: (model: M) => unknown;
}

/**
 * What every model of the widget shares, once: the options it was asked for, the one load that is shared by whoever asks while it
 * is under way, a load that fails is not kept (the next call tries again), and `reset` lets the model go. Each service has its own
 * state (the loaders were classes with static fields, so there could be only one of each, and a test could not have a clean one).
 */
export class ModelService<M, O extends ModelOptions = ModelOptions> {
    modelOptions: O;
    instance: Promise<M> | null = null;
    readonly #config: ModelServiceConfig<M, O>;

    constructor(config: ModelServiceConfig<M, O>) {
        this.#config = config;
        this.modelOptions = { ...config.defaults };
    }

    /** Changes the options of the next load. It does not touch a model that is loaded. */
    setModelOptions(modelOptions: O): void {
        this.modelOptions = modelOptions;
    }

    /** The model: the one that is loaded or loading, or a new one. `progress` only hears about the load that this call starts. */
    getInstance(progress: ProgressCallback | null = null): Promise<M> {
        if(this.instance === null){
            const { env, cache, load } = this.#config;
            configureModelEnv(env, this.modelOptions.host, cache());
            const instance = load(this.modelOptions, progress);
            this.instance = instance;
            // a failed load must not stay cached as a rejected promise, the next call has to try again
            instance.catch(() => {
                if(this.instance === instance){
                    this.instance = null;
                }
            });
        }
        return this.instance;
    }

    hasModelLoaded(): boolean {
        return this.instance !== null;
    }

    /** Lets the model go. If it is still loading it waits for it, to free it. A model that fails to be freed is forgotten all the same. */
    async reset(): Promise<void> {
        if(!this.hasModelLoaded()){
            return;
        }
        const { dispose } = this.#config;
        try{
            if(dispose){
                dispose(await (this.instance as Promise<M>));
            }
        }catch{
            // a load that failed has nothing to free, and a model that cannot be freed is not kept for that
        }finally{
            this.instance = null;
        }
    }
}
