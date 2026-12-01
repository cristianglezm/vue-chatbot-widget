import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadFlag, loadOptions } from '../src/repositories/storage';

interface Sample { a: number; b: string; c: boolean }
const defaults = (): Sample => ({ a: 1, b: 'x', c: true });

afterEach(() => vi.restoreAllMocks());

describe('loadOptions', () => {
    it('is the defaults when nothing was saved', () => {
        expect(loadOptions('k', defaults())).toEqual(defaults());
    });

    it('gives what was saved over the defaults, and the default of what the save does not have', () => {
        localStorage.setItem('k', JSON.stringify({ a: 5 }));
        expect(loadOptions('k', defaults())).toEqual({ a: 5, b: 'x', c: true });
    });

    it('keeps a 0, a false and an empty text that were saved: they are values, not missing ones', () => {
        localStorage.setItem('k', JSON.stringify({ a: 0, b: '', c: false }));
        expect(loadOptions('k', defaults())).toEqual({ a: 0, b: '', c: false });
    });

    it('keeps what the defaults do not know', () => {
        localStorage.setItem('k', JSON.stringify({ later: 'field' }));
        expect(loadOptions('k', defaults())).toEqual({ ...defaults(), later: 'field' });
    });

    it.each([['not json', '{nope'], ['null', 'null'], ['a number', '7'], ['a text', '"x"'], ['a list', '[1,2]'], ['a boolean', 'true']])(
        'is the defaults when what was saved is %s', (_name, saved) => {
            localStorage.setItem('k', saved);
            expect(loadOptions('k', defaults())).toEqual(defaults());
        });

    it('is the defaults when the browser does not let the page read its storage', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
        expect(loadOptions('k', defaults())).toEqual(defaults());
    });

    it('is a new object: editing it does not edit the defaults that were given, nor the next result', () => {
        localStorage.setItem('k', JSON.stringify({ a: 5 }));
        const given = defaults();
        const first = loadOptions('k', given);
        first.a = 99;
        expect(given.a).toBe(1);
        expect(loadOptions('k', defaults()).a).toBe(5);
    });
});

describe('loadFlag', () => {
    it.each([['true', true, false], ['false', false, true]])('reads %s', (saved, wanted, fallback) => {
        localStorage.setItem('k', saved);
        expect(loadFlag('k', fallback)).toBe(wanted);
    });

    it.each([['nothing', null], ['not json', '{nope'], ['a text', '"yes"'], ['a number', '1'], ['null', 'null']])(
        'is the fallback for %s', (_name, saved) => {
            if(saved !== null) { localStorage.setItem('k', saved); }
            expect(loadFlag('k', true)).toBe(true);
            expect(loadFlag('k', false)).toBe(false);
        });

    it('is the fallback when the browser does not let the page read its storage', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
        expect(loadFlag('k', true)).toBe(true);
    });
});
