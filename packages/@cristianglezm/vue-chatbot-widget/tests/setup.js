import { afterEach, beforeEach, vi } from 'vitest';

// The tests share one jsdom and one module registry (`isolate: false`, see vitest.config.ts), that is what makes
// them fast: jsdom is loaded once instead of once per file. Everything a test can leave behind is reset here,
// so a test never depends on the one that ran before it, whatever the order.
// A warning of Vue is a mistake of the component or of the test (a store that cannot be found, a prop of the wrong type, an id
// that is used twice), and in a log of hundreds of lines nobody sees it: it fails the test that caused it. Anything else that is
// written with console.warn goes on to the console as it was.
let vueWarnings = [];
let warn;
let canvas;
beforeEach(() => {
    // jsdom has no canvas: without this it writes "Not implemented: HTMLCanvasElement's getContext()" to the log for every call, and
    // a component that draws (the audio player of each message) is mounted in hundreds of tests. What the components do with `null`
    // is what they did with the `undefined` that jsdom gave; a test that needs a context gives its own (AudioPlayer.test.js).
    // (some files run without a DOM)
    canvas = typeof HTMLCanvasElement === 'undefined' ? null : vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    localStorage.clear();
    sessionStorage.clear();
    vueWarnings = [];
    const write = console.warn.bind(console);
    warn = vi.spyOn(console, 'warn').mockImplementation((...args) => {
        if(typeof args[0] === 'string' && args[0].startsWith('[Vue warn]')){
            vueWarnings.push(args[0]);
        }else{
            write(...args);
        }
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    // a test can have restored the mocks already (restoreAllMocks): restoring twice is harmless
    warn.mockRestore();
    canvas?.mockRestore();
    if(vueWarnings.length){
        const warnings = vueWarnings;
        vueWarnings = [];
        throw new Error(`Vue warned ${warnings.length} time(s):\n${[...new Set(warnings)].join('\n')}`);
    }
});
