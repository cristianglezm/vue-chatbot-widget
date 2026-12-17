import { defaultRemoteSpeechOptions } from '../protocol/defaults';
import type { RemoteSpeechOptions, SpeechModelOptions } from '../protocol/types';
import type { ModelService } from './ModelService';
import type { ServerClient } from './remoteClient';

/** Cuts a text into the sentences that are spoken one by one: pushed to, closed, and read. */
export interface SentenceSplitter extends AsyncIterable<string> {
    push(text: string): void;
    close(): void;
}

/** Speech from the model in the browser (kokoro-js gives a RawAudio): the widget only turns it into a file. */
export interface SpeechAudio {
    toBlob(options?: { type: string }): Blob;
}

/** One sentence of a stream: what was said and its audio. */
export interface SpeechChunk {
    text: string;
    audio: SpeechAudio;
}

/** The voice model in the browser: as much of it as the widget uses. */
export interface LocalSpeechModel {
    generate(text: string, options: { voice: string }): Promise<SpeechAudio>;
    stream(splitter: SentenceSplitter, options: { voice: string }): AsyncIterable<SpeechChunk>;
}

/** The part of the client of a server that speech uses: the audio of a text. */
export type SpeechClient = Pick<ServerClient, 'speech'>;

export interface TTSLibrary {
    /** What cuts a text into sentences: the one of kokoro-js. It is given so that this service touches no library. */
    TextSplitterStream: new () => SentenceSplitter;
}

export interface TTSServiceDeps {
    /** The voice model in the browser (loaded when a request needs it) and the options it was set with, which say the voice. */
    model: Pick<ModelService<LocalSpeechModel, SpeechModelOptions>, 'getInstance' | 'modelOptions'>;
    library: TTSLibrary;
    /** The client of a server: `createRemoteClient`. */
    remoteClient: (apiKey: string, url: string) => SpeechClient;
}

/**
 * Text to speech, from the voice model in the browser and from a server. The model, the sentence splitter and the client of the
 * server are given, so a service can be built with fakes, and the loader of the model is the one place that imports kokoro-js.
 */
export class TTSService {
    readonly #deps: TTSServiceDeps;

    constructor(deps: TTSServiceDeps) {
        this.#deps = deps;
    }

    /** The audio of a text, from the model in the browser, with the voice that its options say. */
    async generate(text: string): Promise<SpeechAudio> {
        const model = await this.#deps.model.getInstance();
        return model.generate(text, { voice: this.#deps.model.modelOptions.voice });
    }

    /**
     * Lets `callback` speak a text sentence by sentence: it is given the splitter to push the text to and the stream of audio that
     * comes out of it, and what it does with them is its own. It ends when `callback` does.
     */
    async stream(callback: (splitter: SentenceSplitter, stream: AsyncIterable<SpeechChunk>) => unknown): Promise<void> {
        const model = await this.#deps.model.getInstance();
        const splitter = new this.#deps.library.TextSplitterStream();
        const stream = model.stream(splitter, { voice: this.#deps.model.modelOptions.voice });
        await callback(splitter, stream);
    }

    /** The sentences of a text, in order: what a server is asked to speak one at a time. */
    async *sentences(text: string): AsyncGenerator<string> {
        const splitter = new this.#deps.library.TextSplitterStream();
        splitter.push(text);
        splitter.close();
        yield* splitter;
    }

    /** The audio of a text from a server (`/v1/audio/speech` of the url of the options). */
    rGenerate(text: string, remoteOptions?: Partial<RemoteSpeechOptions>): Promise<Blob> {
        const { url, api_key, model, voice } = { ...defaultRemoteSpeechOptions(), ...remoteOptions };
        return this.#deps.remoteClient(api_key, url).speech({
            model,
            input: text,
            voice,
            stream: true,
            speed: 1.0,
            response_format: 'wav',
            lang_code: 'a',
            return_download_link: false,
        });
    }
}
