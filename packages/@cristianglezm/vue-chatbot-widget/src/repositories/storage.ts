/**
 * What the widget keeps in the storage of the browser, and how it reads it back. What is saved can be anything: it was written by an
 * older version that had fewer fields, it can be corrupt, and in some browsers (a private window, a blocked storage) it cannot be read
 * or written at all. None of those may stop the widget from starting or a click from working, so what cannot be used is the default,
 * and what cannot be saved is only not saved.
 */

/** What every key begins with unless the app says otherwise: the keys that the widget has always had. */
export const DEFAULT_PREFIX = 'FlowerEvolver';
/** The key of the options of the widget itself, as it was before the keys had a prefix. */
const LEGACY_WIDGET_KEY = 'chatbotWidget#Options';

/** The key of a setting under a prefix. */
export const settingKey = (name: string, prefix: string = DEFAULT_PREFIX): string => prefix + name;

/** The part of the storage that is used. It is a function because merely reading `localStorage` can throw. */
export type StorageSource = () => Pick<Storage, 'getItem' | 'setItem'>;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

// `undefined` when there is nothing, it cannot be read, or it is not JSON
const read = (storage: StorageSource, key: string): unknown => {
    try {
        const text = storage().getItem(key);
        return text === null ? undefined : JSON.parse(text);
    } catch {
        return undefined;
    }
};

const loadOptionsFrom = <T extends object>(storage: StorageSource, key: string, defaults: T): T => {
    const saved = read(storage, key);
    return isPlainObject(saved) ? { ...defaults, ...saved } : defaults;
};

const loadFlagFrom = (storage: StorageSource, key: string, fallback: boolean): boolean => {
    const saved = read(storage, key);
    return typeof saved === 'boolean' ? saved : fallback;
};

const browserStorage: StorageSource = () => localStorage;

/**
 * The options saved under `key` over the defaults: what was saved wins (also a 0, a false and an empty text), and a field that the
 * save does not have is the default. Fields that the defaults do not know are kept. Saved options that are not an object are the defaults.
 * The result is a new object, so the caller can edit it.
 */
export const loadOptions = <T extends object>(key: string, defaults: T): T => loadOptionsFrom(browserStorage, key, defaults);

/** A flag saved under `key`; anything that is not a boolean is `fallback`. */
export const loadFlag = (key: string, fallback: boolean): boolean => loadFlagFrom(browserStorage, key, fallback);

export interface SettingsRepositoryOptions {
    /** What the keys begin with (`FlowerEvolver` if not given). An app that has its own settings picks its own, so the widgets of two apps on a page do not share. */
    prefix?: string;
    /** Where the settings are kept (the `localStorage` of the browser if not given). */
    storage?: StorageSource;
}

/**
 * The settings of one widget: where they are kept and under which keys. A repository belongs to the pinia of the app that made it,
 * so two apps on a page with different prefixes read and write different keys.
 */
export class SettingsRepository {
    readonly prefix: string;
    readonly #storage: StorageSource;

    constructor({ prefix = DEFAULT_PREFIX, storage = browserStorage }: SettingsRepositoryOptions = {}) {
        this.prefix = prefix;
        this.#storage = storage;
    }

    /** The key of a setting of the stores (`ChatBotModelOptions`, `KokoroIsLocal`, ...). */
    key(name: string): string {
        return settingKey(name, this.prefix);
    }

    /** The key of the options of the widget itself: the one it always had under the default prefix, and under the prefix of the app otherwise. */
    get widgetKey(): string {
        return this.prefix === DEFAULT_PREFIX ? LEGACY_WIDGET_KEY : this.key('WidgetOptions');
    }

    loadOptions<T extends object>(key: string, defaults: T): T {
        return loadOptionsFrom(this.#storage, key, defaults);
    }

    loadFlag(key: string, fallback: boolean): boolean {
        return loadFlagFrom(this.#storage, key, fallback);
    }

    /** Keeps `value` under `key`. A storage that is full or blocked is not an error of the page: it says no, and what is in memory goes on. */
    save(key: string, value: unknown): boolean {
        try {
            this.#storage().setItem(key, JSON.stringify(value));
            return true;
        } catch {
            return false;
        }
    }
}

// each pinia has the repository of the app that made it; one that was never given one has the default
const repositories = new WeakMap<object, SettingsRepository>();
const defaults = new WeakMap<object, SettingsRepository>();

/** Gives the stores of `pinia` this repository. It has to be before they are created, as they read their settings then. */
export const registerSettings = (pinia: object, repository: SettingsRepository): void => {
    repositories.set(pinia, repository);
};

/** The repository of `pinia`: the one that was registered, or one with the defaults (the same each time). */
export const settingsFor = (pinia: object | null | undefined): SettingsRepository => {
    if(pinia){
        const registered = repositories.get(pinia);
        if(registered){
            return registered;
        }
        let fallback = defaults.get(pinia);
        if(!fallback){
            fallback = new SettingsRepository();
            defaults.set(pinia, fallback);
        }
        return fallback;
    }
    return new SettingsRepository();
};
