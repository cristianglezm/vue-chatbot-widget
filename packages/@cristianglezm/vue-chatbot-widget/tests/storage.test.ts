import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    DEFAULT_PREFIX, SettingsRepository, loadFlag, loadOptions, registerSettings, settingKey, settingsFor,
} from '../src/repositories/storage';
import type { StorageSource } from '../src/repositories/storage';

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

// a storage that is a Map: no browser, and what was written can be read
const memory = (initial: Record<string, string> = {}) => {
    const map = new Map(Object.entries(initial));
    const source: StorageSource = () => ({
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => { map.set(k, String(v)); },
    });
    return { map, source };
};

describe('settingKey', () => {
    it('is the prefix and the name, and the prefix is FlowerEvolver if none is given', () => {
        expect(DEFAULT_PREFIX).toBe('FlowerEvolver');
        expect(settingKey('ChatBotModelOptions')).toBe('FlowerEvolverChatBotModelOptions');
        expect(settingKey('ChatBotModelOptions', 'Acme')).toBe('AcmeChatBotModelOptions');
        expect(settingKey('IsLocal', '')).toBe('IsLocal');
    });
});

describe('SettingsRepository', () => {
    it('has the default prefix and the key of the widget that it always had', () => {
        const repo = new SettingsRepository();
        expect(repo.prefix).toBe('FlowerEvolver');
        expect(repo.key('KokoroIsLocal')).toBe('FlowerEvolverKokoroIsLocal');
        expect(repo.widgetKey).toBe('chatbotWidget#Options');
    });

    it('has the prefix that it is given, also for the key of the widget; an empty prefix is a prefix', () => {
        const repo = new SettingsRepository({ prefix: 'Acme' });
        expect(repo.key('KokoroIsLocal')).toBe('AcmeKokoroIsLocal');
        expect(repo.widgetKey).toBe('AcmeWidgetOptions');
        expect(new SettingsRepository({ prefix: '' }).key('X')).toBe('X');
        expect(new SettingsRepository({ prefix: '' }).widgetKey).toBe('WidgetOptions');
    });

    it('reads and writes the storage that it is given, and not the one of the browser', () => {
        const { map, source } = memory({ a: JSON.stringify({ b: 2 }), flag: 'false' });
        const repo = new SettingsRepository({ storage: source });
        expect(repo.loadOptions('a', { b: 1, c: 3 })).toEqual({ b: 2, c: 3 });
        expect(repo.loadFlag('flag', true)).toBe(false);
        expect(repo.save('new', { x: 1 })).toBe(true);
        expect(map.get('new')).toBe('{"x":1}');
        expect(localStorage.getItem('new')).toBeNull();
    });

    it('saves a flag as a flag, which is read back', () => {
        const { map, source } = memory();
        const repo = new SettingsRepository({ storage: source });
        repo.save('isLocal', false);
        expect(map.get('isLocal')).toBe('false');
        expect(repo.loadFlag('isLocal', true)).toBe(false);
    });

    it('two repositories with different prefixes in one storage do not meet', () => {
        const { map, source } = memory();
        const one = new SettingsRepository({ prefix: 'One', storage: source });
        const two = new SettingsRepository({ prefix: 'Two', storage: source });
        one.save(one.key('Options'), { v: 1 });
        two.save(two.key('Options'), { v: 2 });
        expect([...map.keys()].sort()).toEqual(['OneOptions', 'TwoOptions']);
        expect(one.loadOptions(one.key('Options'), { v: 0 }).v).toBe(1);
        expect(two.loadOptions(two.key('Options'), { v: 0 }).v).toBe(2);
    });

    it.each([['full', () => { throw new DOMException('full', 'QuotaExceededError'); }], ['blocked', () => { throw new DOMException('no', 'SecurityError'); }]])(
        'a storage that is %s says that it did not save, and does not throw', (_n, fail) => {
            const repo = new SettingsRepository({ storage: () => ({ getItem: () => null, setItem: fail }) });
            expect(repo.save('k', { a: 1 })).toBe(false);
        });

    it('a storage that cannot be reached at all can be neither read nor written, and says so', () => {
        const repo = new SettingsRepository({ storage: () => { throw new DOMException('denied', 'SecurityError'); } });
        expect(repo.loadOptions('k', { a: 1 })).toEqual({ a: 1 });
        expect(repo.loadFlag('k', true)).toBe(true);
        expect(repo.save('k', 1)).toBe(false);
    });

    it('a value that cannot be written as JSON is not saved, and does not throw', () => {
        const { map, source } = memory();
        const circular: Record<string, unknown> = {};
        circular.self = circular;
        expect(new SettingsRepository({ storage: source }).save('k', circular)).toBe(false);
        expect(map.size).toBe(0);
    });
});

describe('the repository of a pinia', () => {
    it('is the one that was registered for it', () => {
        const pinia = {};
        const repo = new SettingsRepository({ prefix: 'Acme' });
        registerSettings(pinia, repo);
        expect(settingsFor(pinia)).toBe(repo);
    });

    it('is one with the defaults for a pinia that was never given one, the same each time, and its own for each pinia', () => {
        const a = {};
        const b = {};
        expect(settingsFor(a).prefix).toBe('FlowerEvolver');
        expect(settingsFor(a)).toBe(settingsFor(a));
        expect(settingsFor(a)).not.toBe(settingsFor(b));
    });

    it('is one with the defaults when there is no pinia at all', () => {
        expect(settingsFor(undefined).prefix).toBe('FlowerEvolver');
        expect(settingsFor(null).key('X')).toBe('FlowerEvolverX');
    });

    it('a registered repository does not leak to another pinia', () => {
        const one = {};
        const two = {};
        registerSettings(one, new SettingsRepository({ prefix: 'One' }));
        expect(settingsFor(two).prefix).toBe('FlowerEvolver');
    });
});
