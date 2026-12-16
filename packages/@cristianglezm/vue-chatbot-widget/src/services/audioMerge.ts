/** What a chunk of speech is once it is decoded: one channel of samples and how many of them make a second. */
export interface Samples {
    samples: Float32Array;
    sampleRate: number;
}

/** What the merge needs of the browser; the tests give others. */
export interface MergeDeps {
    fetch: (url: string) => Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
    createAudioContext: () => Pick<AudioContext, 'decodeAudioData' | 'close'>;
}

const browser: MergeDeps = {
    fetch: (url) => fetch(url),
    createAudioContext: () => new AudioContext(),
};

/**
 * Joins the audio of the chunks of a speech into one: the first channel of each, one after the other, at the rate of the last one
 * (a speech has one rate, the chunks come from one model).
 *
 * One `AudioContext` for all of them: browsers only allow a few open, and it is closed when the chunks are decoded or one fails.
 * The samples are copied into the result before it is returned, so nothing of the decoder's buffers is kept.
 */
export async function mergeChunks(urls: string[], deps: MergeDeps = browser): Promise<Samples> {
    const parts: Float32Array[] = [];
    let sampleRate = 44100;
    const audioContext = deps.createAudioContext();
    try{
        for(const url of urls){
            const response = await deps.fetch(url);
            const audioBuffer = await audioContext.decodeAudioData(await response.arrayBuffer());
            parts.push(audioBuffer.getChannelData(0));
            sampleRate = audioBuffer.sampleRate;
        }
    }finally{
        await audioContext.close();
    }
    const samples = new Float32Array(parts.reduce((length, part) => length + part.length, 0));
    let offset = 0;
    for(const part of parts){
        samples.set(part, offset);
        offset += part.length;
    }
    return { samples, sampleRate };
}

/** `RIFF` `WAVE`, one channel of 32-bit floats (format 3): what the browsers play and what the widget has always made. */
export function encodeWav({ samples, sampleRate }: Samples): Blob {
    const HEADER = 44;
    const buffer = new ArrayBuffer(HEADER + samples.length * 4);
    const view = new DataView(buffer);
    const text = (offset: number, value: string) => {
        for(let i = 0; i < value.length; i++){
            view.setUint8(offset + i, value.charCodeAt(i));
        }
    };
    text(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 4, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 3, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 32, true);
    text(36, 'data');
    view.setUint32(40, samples.length * 4, true);
    samples.forEach((sample, i) => view.setFloat32(HEADER + i * 4, sample, true));
    return new Blob([buffer], { type: 'audio/wav' });
}
