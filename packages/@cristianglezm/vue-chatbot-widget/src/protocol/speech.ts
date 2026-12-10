import type { ModelOptions, ProgressEvent, RemoteSpeechOptions, SpeechModelOptions } from './types';

/**
 * What the main thread asks of the speech worker. `audioGen` makes one audio of the text and `streamingAudio` one per sentence as they
 * are ready; the ones that start with `r` are made by a server (`remoteOptions`).
 */
export type SpeechJob =
    | { jobType: 'loadModel'; modelOptions: SpeechModelOptions | ModelOptions; force?: boolean }
    | { jobType: 'reset' }
    | { jobType: 'audioGen' | 'streamingAudio'; text: string }
    | { jobType: 'rAudioGen' | 'rStreamingAudio'; text: string; remoteOptions: RemoteSpeechOptions };

/**
 * What the speech worker says. `audio` is the URL of a blob (it is the main thread that revokes it). A streaming request sends
 * `streamingAudioChunk` for each sentence and then `streamingAudioChunk#done` with the whole text that was asked for.
 */
export type SpeechEvent =
    | { jobType: 'updateBtnTitle'; eventName: string; event: string }
    | { jobType: 'updateProgressBar'; eventName: string; event: ProgressEvent }
    | { jobType: 'error'; error: unknown; aborted?: boolean }
    | { jobType: 'audioResp'; audio: string; text: string }
    | { jobType: 'streamingAudioChunk'; audio: string; text: string }
    | { jobType: 'streamingAudioChunk#done'; text: string };

/** Every job that the speech worker takes. */
export const SPEECH_JOBS = [
    'loadModel', 'reset', 'audioGen', 'streamingAudio', 'rAudioGen', 'rStreamingAudio',
] as const satisfies readonly SpeechJob['jobType'][];

/** What the speech worker may add to what it says, when it has it: an error says `aborted` when the wasm runtime gave up. */
export const SPEECH_OPTIONAL_EVENT_FIELDS = { error: ['aborted'] } as const;

/** What each thing that the speech worker says carries besides its `jobType`. */
export const SPEECH_EVENT_FIELDS = {
    updateBtnTitle: ['eventName', 'event'],
    updateProgressBar: ['eventName', 'event'],
    error: ['error'],
    audioResp: ['audio', 'text'],
    streamingAudioChunk: ['audio', 'text'],
    'streamingAudioChunk#done': ['text'],
} as const satisfies { [K in SpeechEvent['jobType']]: readonly (keyof Omit<Extract<SpeechEvent, { jobType: K }>, 'jobType'>)[] };
