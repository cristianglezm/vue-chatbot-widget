import { defaultRemoteSpeechOptions } from '../protocol/defaults';
import type { RemoteSpeechOptions, SpeechModelOptions } from '../protocol/types';
import type { ModelService } from './ModelService';

/** Cuts a text into the sentences that are spoken one by one: pushed to, closed, and read. */
export interface SentenceSplitter extends AsyncIterable<string> {
    push(text: string): void;
    close(): void;
}

/** The voice model in the browser: as much of it as the widget uses. */
export interface LocalSpeechModel {
    generate(text: string, options: { voice: string }): Promise<unknown>;
    stream(splitter: SentenceSplitter, options: { voice: string }): AsyncIterable<unknown>;
}

/** The part of the client of a server that speech uses: the audio of a text. */
export interface SpeechClient {
    textToSpeech(args: Record<string, unknown>): Promise<unknown>;
}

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
    async generate(text: string): Promise<unknown> {
        const model = await this.#deps.model.getInstance();
        return model.generate(text, { voice: this.#deps.model.modelOptions.voice });
    }

    /**
     * Lets `callback` speak a text sentence by sentence: it is given the splitter to push the text to and the stream of audio that
     * comes out of it, and what it does with them is its own. It ends when `callback` does.
     */
    async stream(callback: (splitter: SentenceSplitter, stream: AsyncIterable<unknown>) => unknown): Promise<void> {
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
    rGenerate(text: string, remoteOptions?: Partial<RemoteSpeechOptions>): Promise<unknown> {
        const { url, api_key, model, voice } = { ...defaultRemoteSpeechOptions(), ...remoteOptions };
        return this.#deps.remoteClient(api_key, url + '/v1/audio/speech').textToSpeech({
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
