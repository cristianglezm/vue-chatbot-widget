// The engine of the voice: which one the loader builds for the options, and what choosing one in the panel sets.
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { nextTick } from 'vue';
import mitt from 'mitt';

const lib = vi.hoisted(() => ({ pipeline: vi.fn(), from_pretrained: vi.fn() }));
vi.mock('@huggingface/transformers', () => ({ pipeline: lib.pipeline, env: {}, RawAudio: class {} }));
vi.mock('kokoro-js', () => ({ KokoroTTS: { from_pretrained: lib.from_pretrained }, TextSplitterStream: class {} }));
vi.mock('../src/stores/CacheManager', () => ({ CacheManager: class { async reload(){} size(){ return 0; } hasFiles(){ return false; } } }));

let m;
beforeAll(async () => {
    vi.resetModules();
    m = {
        ...await import('../src/stores/KokoroStore/Kokoro'),
        ...await import('../src/stores/KokoroStore'),
        ...await import('./helpers/mountWithPinia'),
        ...await import('pinia'),
        Panel: (await import('../src/components/KokoroModelOptions.vue')).default,
    };
});
beforeEach(() => {
    localStorage.clear();
    lib.pipeline.mockReset().mockResolvedValue(Object.assign(vi.fn(), { dispose: vi.fn() }));
    lib.from_pretrained.mockReset().mockResolvedValue({});
});

const SUPERTONIC = 'onnx-community/Supertonic-TTS-2-ONNX';
const options = { host: 'huggingface', model: SUPERTONIC, device: 'CPU', dtype: 'fp32', voice: 'F1' };

describe('the loader of the voice', () => {
    it('builds Supertonic with the pipeline of the library, and frees it on a reset', async () => {
        const voice = m.createKokoro();
        voice.setModelOptions(options);
        await voice.getInstance();
        expect(lib.pipeline).toHaveBeenCalledWith('text-to-speech', SUPERTONIC, expect.objectContaining({ dtype: 'fp32', device: 'wasm' }));
        expect(lib.from_pretrained).not.toHaveBeenCalled();
        await voice.reset();
        const built = await lib.pipeline.mock.results[0].value;
        await vi.waitFor(() => expect(built.dispose).toHaveBeenCalledOnce());
    });

    it('builds Kokoro for any other model', async () => {
        const voice = m.createKokoro();
        await voice.getInstance();
        expect(lib.from_pretrained).toHaveBeenCalledOnce();
        expect(lib.pipeline).not.toHaveBeenCalled();
    });

    it.each([
        ['huggingface', `https://huggingface.co/${SUPERTONIC}/resolve/main/voices/F1.bin`],
        ['localhost', `http://localhost/${SUPERTONIC}/voices/F1.bin`],
    ])('takes the voices from %s', async (host, url) => {
        const fetch = vi.fn(async () => new Response(new Float32Array([1]).buffer));
        vi.stubGlobal('fetch', fetch);
        const voice = m.createKokoro();
        voice.setModelOptions({ ...options, host });
        await (await voice.getInstance()).generate('hi', { voice: 'F1' });
        expect(fetch).toHaveBeenCalledWith(url);
        vi.unstubAllGlobals();
    });
});

describe('the engine in the voice options', () => {
    it('sets its model, voice, dtype and language, and Kokoro gets its own back', async () => {
        m.setActivePinia(m.createPinia());
        const store = m.useKokoroStore();
        const wrapper = m.mountWithPinia(m.Panel, { props: { emitter: mitt() }, global: { stubs: { CacheManager: true } } });
        const set = async (id, value) => { await wrapper.find(`#${id}`).setValue(value); await nextTick(); };
        const values = (id) => wrapper.findAll(`#${id} option`).map((o) => o.element.value);
        const saved = () => JSON.parse(localStorage.getItem('FlowerEvolverKokoroModelOptions'));
        expect(wrapper.find('#voice-language-select').exists()).toBe(false);

        await set('voice-engine-select', 'supertonic');
        expect(saved()).toMatchObject({ model: SUPERTONIC, voice: 'F1', dtype: 'fp32', language: 'en' });
        expect(values('kokoro-voice-select')).toContain('M5');
        expect(values('kokoro-quant-select-dtype')).toEqual(['fp32']);
        await set('voice-language-select', 'es');
        expect(saved().language).toBe('es');
        store.oldModelOptions = { ...store.modelOptions, language: 'en' };
        expect(store.hasModelOptionsChanged).toBe(true);

        await set('voice-engine-select', 'kokoro');
        expect(saved()).toMatchObject({ model: 'onnx-community/Kokoro-82M-v1.0-ONNX', voice: 'af_bella', dtype: 'q8' });
        expect(values('kokoro-voice-select')).toContain('af_bella');
        wrapper.unmount();
    });
});
