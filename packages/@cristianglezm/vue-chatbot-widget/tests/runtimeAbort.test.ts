import { describe, it, expect } from 'vitest';
import { describeAbort, errorEvent, isRuntimeAbort } from '../src/services/runtimeAbort';

describe('isRuntimeAbort', () => {
    it.each([
        ['Aborted()', true],
        ['Aborted(OOM). Build with -sASSERTIONS for more info.', true],
        ['RuntimeError: Aborted(native code called abort())', true],
        ['program has already aborted!', true],
        ['network down', false],
        ['Unsupported model type: qwen3_5', false],
        ['', false],
    ])('%j is %s', (text, expected) => {
        expect(isRuntimeAbort(new Error(text))).toBe(expected);
        expect(isRuntimeAbort(text)).toBe(expected);
    });

    it('is false for what is not an error with a text', () => {
        expect(isRuntimeAbort(undefined)).toBe(false);
        expect(isRuntimeAbort(1234)).toBe(false);
        expect(isRuntimeAbort({})).toBe(false);
    });
});

describe('describeAbort', () => {
    const options = { host: 'huggingface', model: 'onnx-community/Qwen3-0.6B-ONNX', device: 'CPU', dtype: 'q4' };

    it('says what was loading, so that a memory failure can be told from a file that the device cannot run', () => {
        const message = describeAbort(new Error('Aborted()'), options).message;
        for(const part of ['Aborted()', 'onnx-community/Qwen3-0.6B-ONNX', 'huggingface', 'CPU', 'q4']){
            expect(message).toContain(part);
        }
    });

    it('suggests what to try for the device that it was on', () => {
        expect(describeAbort(new Error('Aborted()'), options).message).toContain('q8 loaded where q4 aborted');
        expect(describeAbort(new Error('Aborted()'), options).message).not.toContain('q4 and q8 run');
        expect(describeAbort(new Error('Aborted()'), { ...options, device: 'GPU' }).message).toContain('the CPU');
    });

    it('copes with options that are missing', () => {
        expect(describeAbort('Aborted()', {}).message).toContain('Model: ?');
    });
});

describe('errorEvent', () => {
    const options = { host: 'huggingface', model: 'org/m', device: 'CPU', dtype: 'q8' };
    it('is the error as it was, with nothing added, for a failure that is not an abort', () => {
        const boom = new Error('network down');
        expect(errorEvent(boom, options)).toEqual({ jobType: 'error', error: boom });
    });
    it('says that it aborted, with what was loaded, for the runtime giving up', () => {
        const event = errorEvent(new Error('Aborted()'), options);
        expect(event).toMatchObject({ jobType: 'error', aborted: true });
        expect((event.error as Error).message).toContain('org/m');
    });
});
