import { Embeddings, embeddingsFrom } from '../stores/EmbeddingStore/Embeddings';
import { errorEvent } from '../services/runtimeAbort';
import type { EmbeddingJob, EmbeddingEvent, EmbeddingModelOptions } from '../protocol';

/**
 * The worker that makes the vectors of texts: it takes an `EmbeddingJob` and answers with `EmbeddingEvent`s (see `protocol/embedding`).
 * The model in the browser is loaded by `loadModel`, or by the first `embed` that needs it.
 */

/** what the library says while a model downloads */
type LibraryProgress = { status: string; file?: string; progress?: number };
type Job<T extends EmbeddingJob['jobType']> = Extract<EmbeddingJob, { jobType: T }>;

// `self` is read when it is used, not when this is loaded: a test gives the worker a scope of its own before it imports it
const post = (event: EmbeddingEvent) => (self as unknown as { postMessage(event: EmbeddingEvent): void }).postMessage(event);
const progressBar = (event: Extract<EmbeddingEvent, { jobType: 'updateProgressBar' }>['event']) =>
    post({ jobType: 'updateProgressBar', eventName: 'ChatBotWidget#requestMultiProgressBar', event });

const onProgress = (event: unknown) => {
    const data = event as LibraryProgress;
    if(data.status === 'initiate'){
        progressBar({ status: 'init', name: data.file as string, progress: 0, total: 100 });
    }else if(data.status === 'progress'){
        progressBar({ status: 'update', name: data.file as string, progress: data.progress as number });
    }
};

const hasModelOptionsChanged = (modelOptions: EmbeddingModelOptions) => {
    const current = Embeddings.modelOptions;
    return current.host !== modelOptions.host || current.model !== modelOptions.model ||
        current.device !== modelOptions.device || current.dtype !== modelOptions.dtype;
};

/** Loads the model of these options. `force` loads it again even if they did not change, ie: its cache was deleted. */
const loadModel = async (modelOptions: EmbeddingModelOptions, force = false) => {
    if(force || hasModelOptionsChanged(modelOptions)){
        await Embeddings.reset();
    }
    Embeddings.setModelOptions(modelOptions);
    try{
        await Embeddings.getInstance(onProgress);
        post({ jobType: 'updateBtnTitle', eventName: 'EmbeddingModelOptions#updateBtnTitle', event: '' });
    }finally{
        // the modal also has to close when the load failed, the error itself is reported by the caller.
        progressBar({ status: 'finish' });
    }
};

const embed = async (job: Job<'embed'>) => {
    // only a request that loads says so: `finish` closes the progress of whatever else is downloading
    if(job.texts.length > 0 && (hasModelOptionsChanged(job.modelOptions) || !Embeddings.hasModelLoaded())){
        await loadModel(job.modelOptions);
    }
    post({ jobType: 'vectors', id: job.id, vectors: await embeddingsFrom(null).embed(job.kind, job.texts) });
};

const rEmbed = async (job: Job<'rEmbed'>) => {
    post({ jobType: 'vectors', id: job.id, vectors: await embeddingsFrom(job.remoteOptions).embed(job.kind, job.texts) });
};

// what touches the model is done one job at a time: a reset, or other options, must not free a model that is making vectors.
// A job reports its own failure, so the queue never rejects.
let turn: Promise<void> = Promise.resolve();
const inTurn = (run: () => Promise<unknown>, failed: (error: unknown) => void): Promise<void> => {
    turn = turn.then(async () => {
        try{
            await run();
        }catch(error){
            failed(error);
        }
    });
    return turn;
};

(self as unknown as { onmessage: (e: MessageEvent<EmbeddingJob>) => unknown }).onmessage = async (e) => {
    const job = e.data;
    switch(job.jobType){
        case "loadModel":
            await inTurn(() => loadModel(job.modelOptions, job.force), (error) => post(errorEvent(error, job.modelOptions)));
            break;
        case "reset":
            await inTurn(() => Embeddings.reset(), (error) => post({ jobType: 'error', error }));
            break;
        case "embed":
            await inTurn(() => embed(job), (error) => post({ ...errorEvent(error, job.modelOptions), id: job.id }));
            break;
        // a server needs no turn: a slow one does not hold the model in the browser
        case "rEmbed":
            try{
                await rEmbed(job);
            }catch(error){
                post({ jobType: 'error', error, id: job.id });
            }
            break;
    }
};
