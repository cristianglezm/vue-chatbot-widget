/**
 * What makes a vector what it is. Two vectors can only be compared (and one can only stand in for the other) when the same model,
 * with the same settings, made them from the same text: this is what says so, as a name that is the same every time.
 */
export interface EmbeddingConfig {
    /** the model: a Hugging Face id for the one of the browser, the model name that a server is asked for */
    model: string;
    /** where it runs: `local` for the browser, the url of the server otherwise (a server may change what a model name means) */
    source: string;
    /** a version of the files of the model when they can change under the same name */
    revision?: string;
    dtype?: string;
    /** how the vector of the tokens becomes one: `mean`, `cls` */
    pooling: string;
    /** whether the vector is scaled to length 1 */
    normalize: boolean;
    /** the size of the vectors it makes */
    dimensions: number;
    /** added before a text that is searched for, and before one that is searched: some models are trained with them */
    queryPrefix?: string;
    documentPrefix?: string;
    /** the version of {@link normalizeText} and of anything else done to a text before the model sees it */
    preprocessing: string;
}

/** The version of {@link normalizeText}: it goes in the config so that a change to the function is a new config. */
export const PREPROCESSING_VERSION = 'nfc-ws-v1';

/**
 * What is done to a text before it is embedded and before it is hashed, the same in both places, so that the hash says what the
 * model saw: composed unicode, one space for any run of whitespace, no space at the ends.
 */
export const normalizeText = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * JSON with the keys in order and nothing that is `undefined`, so that the same value is the same text however it was built.
 * An array keeps its order (it is a list), an object does not (it is a set of fields).
 */
export const canonicalize = (value: unknown): string => {
    if(value === undefined){
        return 'null';
    }
    if(value === null || typeof value !== 'object'){
        return JSON.stringify(value);
    }
    if(Array.isArray(value)){
        return `[${value.map(canonicalize).join(',')}]`;
    }
    const fields = Object.entries(value as Record<string, unknown>)
        .filter(([, field]) => field !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, field]) => `${JSON.stringify(key)}:${canonicalize(field)}`);
    return `{${fields.join(',')}}`;
};

const K = Uint32Array.from([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

/** SHA-256 in plain JavaScript, for the pages that have no `crypto.subtle` (it only exists on https and localhost). */
export const sha256Bytes = (data: Uint8Array): Uint8Array => {
    const h = Uint32Array.from([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    // the message, a 1 bit, zeros, and its length in bits as 64 bits, in blocks of 64 bytes
    const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
    padded.set(data);
    padded[data.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor((data.length * 8) / 0x100000000));
    view.setUint32(padded.length - 4, (data.length * 8) >>> 0);
    const w = new Uint32Array(64);
    for(let block = 0; block < padded.length; block += 64){
        for(let i = 0; i < 16; i++){
            w[i] = view.getUint32(block + i * 4);
        }
        for(let i = 16; i < 64; i++){
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        let [a, b, c, d, e, f, g, hh] = h;
        for(let i = 0; i < 64; i++){
            const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
            const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    h.forEach((word, i) => outView.setUint32(i * 4, word));
    return out;
};

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** The SHA-256 of a text, in hex, from the browser when it has it and from {@link sha256Bytes} when it does not: the same either way. */
export const sha256Hex = async (text: string): Promise<string> => {
    const data = new TextEncoder().encode(text);
    const subtle = globalThis.crypto?.subtle;
    if(!subtle){
        return hex(sha256Bytes(data));
    }
    return hex(new Uint8Array(await subtle.digest('SHA-256', data)));
};

/** The name of an embedding configuration: the same for the same fields in any order, another when any field is another. */
export const embeddingConfigId = (config: EmbeddingConfig): Promise<string> => sha256Hex(canonicalize(config));

/** The hash of what the model sees of a text: the text after {@link normalizeText}, and with the prefix that its use asks for. */
export const textHash = (text: string, prefix = ''): Promise<string> => sha256Hex(prefix + normalizeText(text));

/** The key of a vector in a cache: what made it and what it was made of. A text alone is not a key: two models give two vectors. */
export const embeddingCacheKey = (configId: string, hash: string): string => `${configId}:${hash}`;
