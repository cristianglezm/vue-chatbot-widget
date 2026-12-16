import { describe, it, expect, vi } from 'vitest';
import { encodeWav, mergeChunks, type MergeDeps } from '../src/services/audioMerge';

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
// jsdom's Blob has no arrayBuffer(): read it the way the browser does
const bytesOf = (blob: Blob) => new Promise<Uint8Array>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
});

describe('encodeWav', () => {
    // what `new RawAudio(samples, 22050).toBlob()` of transformers.js 3.8.1 wrote for these samples, taken with the real package
    const GOLDEN = '524946463c00000057415645666d742010000000030001002256000088580100040020006461746118000000'
        + '000000000000003f000080be0000803f000080bfcdcccc3d';

    it('writes the same file that RawAudio wrote, byte for byte', async () => {
        const blob = encodeWav({ samples: new Float32Array([0, 0.5, -0.25, 1, -1, 0.1]), sampleRate: 22050 });
        expect(hex(await bytesOf(blob))).toBe(GOLDEN);
    });

    it('is audio/wav', () => {
        expect(encodeWav({ samples: new Float32Array(1), sampleRate: 8000 }).type).toBe('audio/wav');
    });

    it('says how long it is: the header, 4 bytes for each sample', async () => {
        const blob = encodeWav({ samples: new Float32Array(1000), sampleRate: 44100 });
        expect(blob.size).toBe(44 + 4000);
        const view = new DataView((await bytesOf(blob)).buffer);
        expect(view.getUint32(4, true)).toBe(36 + 4000);
        expect(view.getUint32(40, true)).toBe(4000);
        expect(view.getUint32(24, true)).toBe(44100);
        expect(view.getUint32(28, true)).toBe(44100 * 4);
    });

    it('with no samples it is only the header', async () => {
        const bytes = await bytesOf(encodeWav({ samples: new Float32Array(0), sampleRate: 24000 }));
        expect(bytes).toHaveLength(44);
        expect(new DataView(bytes.buffer).getUint32(40, true)).toBe(0);
    });

    it('keeps every sample as a float32, the last ones too', async () => {
        const samples = Float32Array.from({ length: 100_000 }, (_, i) => Math.sin(i));
        const bytes = await bytesOf(encodeWav({ samples, sampleRate: 24000 }));
        const view = new DataView(bytes.buffer);
        for(const i of [0, 1, 50_000, 99_999]){
            expect(view.getFloat32(44 + i * 4, true)).toBe(samples[i]);
        }
    });
});

describe('mergeChunks', () => {
    const make = (decoded: Record<string, { data: number[]; rate: number }>, failOn?: string) => {
        const close = vi.fn(async () => undefined);
        let created = 0;
        const deps: MergeDeps = {
            fetch: vi.fn(async (url: string) => ({ arrayBuffer: async () => new TextEncoder().encode(url).buffer as ArrayBuffer })),
            createAudioContext: () => {
                created++;
                return {
                    close,
                    decodeAudioData: vi.fn(async (buffer: ArrayBuffer) => {
                        const url = new TextDecoder().decode(buffer);
                        if(url === failOn){
                            throw new Error('cannot decode');
                        }
                        const { data, rate } = decoded[url];
                        // only the first channel is read: the speech is mono, and another channel is not what was asked for
                        return { sampleRate: rate, getChannelData: (channel: number) => {
                            if(channel !== 0){ throw new Error(`channel ${channel}`); }
                            return Float32Array.from(data);
                        } };
                    }),
                } as unknown as AudioContext;
            },
        };
        return { deps, close, created: () => created };
    };

    it('joins the chunks in order, and the rate is the one of the last', async () => {
        const { deps } = make({ a: { data: [0.5, 0.25], rate: 22050 }, b: { data: [-0.5], rate: 24000 }, c: { data: [1, 0], rate: 24000 } });
        const { samples, sampleRate } = await mergeChunks(['a', 'b', 'c'], deps);
        expect(Array.from(samples)).toEqual([0.5, 0.25, -0.5, 1, 0]);
        expect(sampleRate).toBe(24000);
    });

    it('is as long as all of them, also a lot of samples', async () => {
        const big = Array.from({ length: 250_000 }, (_, i) => i % 7);
        const { deps } = make({ a: { data: big, rate: 24000 }, b: { data: big, rate: 24000 } });
        const { samples } = await mergeChunks(['a', 'b'], deps);
        expect(samples).toHaveLength(500_000);
        expect(samples[250_001]).toBe(1);
    });

    it('uses one audio context for all, and closes it', async () => {
        const { deps, close, created } = make({ a: { data: [1], rate: 1 }, b: { data: [1], rate: 1 } });
        await mergeChunks(['a', 'b'], deps);
        expect(created()).toBe(1);
        expect(close).toHaveBeenCalledOnce();
    });

    it('closes it when a chunk cannot be decoded, and the error is the caller\'s', async () => {
        const { deps, close } = make({ a: { data: [1], rate: 1 } }, 'b');
        await expect(mergeChunks(['a', 'b'], deps)).rejects.toThrow('cannot decode');
        expect(close).toHaveBeenCalledOnce();
    });

    it('with no chunks it is empty, at the default rate', async () => {
        const { deps, close } = make({});
        const { samples, sampleRate } = await mergeChunks([], deps);
        expect([samples.length, sampleRate]).toEqual([0, 44100]);
        expect(close).toHaveBeenCalledOnce();
    });
});
