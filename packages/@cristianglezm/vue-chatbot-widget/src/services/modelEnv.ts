/**
 * Where a library that downloads models looks for them and keeps them. It is one function because it was the same ten lines in each
 * loader, and because a library can bring a copy of its own of transformers.js (kokoro-js does): the environment is an argument, so
 * every copy can be set the same way, and a copy that is not set is the one thing that would download without the widget's cache.
 */

/** The fields of the environment of transformers.js that the widget sets. */
export interface ModelEnv {
    useBrowserCache: boolean;
    useCustomCache: boolean;
    customCache: unknown;
    localModelPath: string;
    allowLocalModels: boolean;
    allowRemoteModels: boolean;
}

/** The host whose models are the files of the application's own machine (served at `http://localhost/`), never downloaded. */
export const LOCAL_HOST = 'localhost';

/**
 * Sets `env` so that the models come from `host` and the files are kept in `customCache`, which the cache manager lists and deletes.
 * The cache of the browser is off: it would keep them where the widget cannot see them. A host that is not the local one is the hub.
 */
export const configureModelEnv = (env: Partial<ModelEnv>, host: string, customCache: unknown): void => {
    env.useBrowserCache = false;
    env.useCustomCache = true;
    env.customCache = customCache;
    if(host === LOCAL_HOST){
        env.localModelPath = 'http://localhost/';
        env.allowLocalModels = true;
        env.allowRemoteModels = false;
    }else{
        env.localModelPath = '/models/';
        env.allowLocalModels = false;
        env.allowRemoteModels = true;
    }
};
