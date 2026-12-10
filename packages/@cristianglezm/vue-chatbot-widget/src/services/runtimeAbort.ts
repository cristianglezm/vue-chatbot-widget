/**
 * What the wasm runtime of onnxruntime says when it gives up. After it the module refuses every call ("program has already aborted")
 * until it is made again, and a worker cannot make it again: the worker has to be.
 */
const ABORT = /\bAborted\(|\babort\(\)|program has already aborted/i;

const textOf = (error: unknown): string => {
    if(typeof error === 'string'){
        return error;
    }
    if(typeof error === 'object' && error !== null && 'message' in error){
        return String((error as { message: unknown }).message);
    }
    return '';
};

/** Whether an error is the wasm runtime giving up (an out of memory, an operator it lacks, a file it cannot run), not a failure of ours. */
export const isRuntimeAbort = (error: unknown): boolean => ABORT.test(textOf(error));

export interface LoadedWith {
    host?: string;
    model?: string;
    device?: string;
    dtype?: string;
}

/**
 * The error of a load that aborted, with what it was loading: the text of the runtime says little ("Aborted()"), and which model, on which
 * device and in which dtype is what tells an out of memory from a file that this device cannot run.
 */
export const describeAbort = (error: unknown, options: LoadedWith): Error => {
    const hint = options.device === 'CPU'
        ? 'Try another dtype (q8 loaded where q4 aborted; fp16 and q4f16 may not run on the CPU), the GPU, or a smaller model.'
        : 'Try another dtype, the CPU, or a smaller model.';
    return new Error(
        `The model stopped while loading (${textOf(error) || 'no message'}). ` +
        `Model: ${options.model ?? '?'}, host: ${options.host ?? '?'}, device: ${options.device ?? '?'}, dtype: ${options.dtype ?? '?'}. ${hint}`
    );
};

/**
 * The message that a worker posts for a job that failed: the error as it was, or, when the runtime aborted, the error that says what
 * was loaded and `aborted`, so that the store makes the worker again.
 */
export const errorEvent = (error: unknown, options: LoadedWith): { jobType: 'error'; error: unknown; aborted?: true } =>
    isRuntimeAbort(error) ? { jobType: 'error', error: describeAbort(error, options), aborted: true } : { jobType: 'error', error };
